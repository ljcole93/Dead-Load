# Finds the grips: places each whole hand on the gun, closes each joint until
# the glove touches, and keeps the placement that holds best. The hand is never
# bent or stretched: only where it is, and its joint angles. It writes them to
# src/data/hands.json.
#
#   python art/hand_fit.py <MakeHuman's data folder> <a folder to keep the gun's distances in> [left] [right] [shell]
#
# A hand takes about a minute. It is seeded, so it finds the same every time.
# The two grips it finds are only where art/hand_seat.ts starts: that seats them
# against the model the game loads, and its grips are the ones in hands.json.

import json
import os
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hand_rig  # noqa: E402
import weapon  # noqa: E402
from hands import Body, glove  # noqa: E402

CELL = 0.0025
BOXES = {'left': ((-0.11, -0.14, -0.53), (0.11, 0.08, -0.25)), 'right': ((-0.11, -0.14, -0.14), (0.13, 0.08, 0.19))}
APART = 0.004  # between the points taken on a glove
SINK = 0.0008  # how far a glove's surface may press into what it holds


# --- How far anything is from the gun ---------------------------------------


class Gun:
    """How far every place near a hand is from the gun, less than nothing inside it."""

    def __init__(self, part, side, work):
        self.low, high = (np.array(v) for v in BOXES[side])
        self.shape = tuple(int(n) for n in np.ceil((high - self.low) / CELL) + 1)
        kept = os.path.join(work, f'gun-{side}.npy')
        if os.path.exists(kept):
            self.far = np.load(kept)
            return
        trees = []
        for bm, *_ in part.pieces:
            points = np.array([v.co for v in bm.verts])
            if (points.max(0) < self.low).any() or (points.min(0) > high).any():
                continue
            trees.append((weapon.solids(Only(bm), (0, 'gun'))[0], points.min(0) - 0.03, points.max(0) + 0.03))
        self.far = np.full(self.shape, 0.03, np.float32)
        for tree, low, top in trees:
            a = np.maximum(0, np.floor((low - self.low) / CELL)).astype(int)
            b = np.minimum(self.shape, np.ceil((top - self.low) / CELL) + 1).astype(int)
            for i in range(a[0], b[0]):
                for j in range(a[1], b[1]):
                    for k in range(a[2], b[2]):
                        p = Vector(self.low + CELL * np.array((i, j, k)))
                        far = tree.find_nearest(p, 0.03)[3]
                        if far is None:
                            continue
                        if weapon.within(tree, p):
                            far = -far
                        if far < self.far[i, j, k]:
                            self.far[i, j, k] = far
        np.save(kept, self.far)

    def __call__(self, points):
        at = (points - self.low) / CELL
        cell = np.floor(at).astype(int)
        out = np.full(len(points), 0.03)
        on = ((cell >= 0) & (cell < np.array(self.shape) - 1)).all(1)
        c, f = cell[on], (at - cell)[on]
        total = 0
        for di in (0, 1):
            for dj in (0, 1):
                for dk in (0, 1):
                    share = (f[:, 0] if di else 1 - f[:, 0]) * (f[:, 1] if dj else 1 - f[:, 1]) * (f[:, 2] if dk else 1 - f[:, 2])
                    total = total + share * self.far[c[:, 0] + di, c[:, 1] + dj, c[:, 2] + dk]
        out[on] = total
        return out


class Only:
    """One piece of the gun, as weapon.solids reads it."""

    def __init__(self, bm):
        self.pieces = [(bm, 0, 'gun', 1, None)]


# --- The glove --------------------------------------------------------------


class Glove:
    def __init__(self, body, side, rig):
        made = glove(body, side, weapon.HAND_TRIANGLES)
        self.rig = rig
        self.names = made['names']
        points, weights = made['points'], made['weight']
        where, carried = [points], [weights]
        for face in made['faces']:
            a, b, c = points[face]
            steps = max(1, int(np.ceil(max(np.linalg.norm(a - b), np.linalg.norm(b - c), np.linalg.norm(c - a)) / APART)))
            for i in range(steps + 1):
                for j in range(steps + 1 - i):
                    share = np.array((i, j, steps - i - j)) / steps
                    where.append((share @ points[face])[None])
                    carried.append((share @ weights[face])[None])
        self.points = np.concatenate(where)
        self.weights = np.concatenate(carried)
        main = self.weights.argmax(1)
        # Which of a finger's three lengths each point is on: 0 for the palm.
        self.palm = np.nonzero(self.weights[:, 0] > 0.6)[0]
        self.parts = {}
        for name in hand_rig.FINGERS:
            for j in (1, 2, 3):
                on = np.nonzero((main == self.names.index(f'{name}{j}')) & (self.weights[:, 0] < 0.35))[0]
                self.parts[name, j] = on

    def posed(self, which, pose):
        return hand_rig.skin(self.points[which], self.weights[which], self.names, hand_rig.bones(self.rig, pose))

    def finger(self, name, angles, which):
        """Just one finger's points, or some of the palm's, with that finger at these angles."""
        moves = hand_rig.finger_bones(self.rig['fingers'][name], name, angles)
        weights = self.weights[which]
        points = self.points[which]
        out = weights[:, 0, None] * points
        rest = 1 - weights[:, 0]
        for j, (turn, shift) in enumerate(moves):
            w = weights[:, self.names.index(f'{name}{j + 1}')]
            out += w[:, None] * (points @ turn.T + shift)
            rest -= w
        return out + rest[:, None] * points


# --- Closing a finger ---------------------------------------------------------


def close(glove_, gun, place, name, start, most, rates, step, sink=SINK):
    """
    Turns a finger's joints on from start, all together, until each is stopped by
    what it would press into or by as far as it goes. place takes the hand's
    points to the gun's.
    """
    turn, at = place
    angles = list(start)
    # Which of the four numbers is each joint's, from the root.
    joints = (2, 3) if name == 'thumb' else (0, 1, 2)
    first = 1 if name == 'thumb' else 0
    free = [True] * len(joints)
    beyond = [np.concatenate([glove_.parts[name, k] for k in range(first + n + 1, 4)]) for n in range(len(joints))]
    deep = [np.minimum(gun(glove_.finger(name, angles, on) @ turn.T + at), -sink) if len(on) else np.zeros(0) for on in beyond]
    while any(free):
        for n, i in enumerate(joints):
            if not free[n]:
                continue
            tried = list(angles)
            tried[i] = min(most[n], angles[i] + step * rates[n])
            now = gun(glove_.finger(name, tried, beyond[n]) @ turn.T + at)
            if len(now) and (now < deep[n] - 1e-5).any():
                free[n] = False
                continue
            angles = tried
            if angles[i] >= most[n]:
                free[n] = False
    return angles


# --- A grip -----------------------------------------------------------------


def frame(along, palm):
    """The turn that lays a hand with its fingers along a line and its palm facing a way."""
    d = along / np.linalg.norm(along)
    p = palm - d * np.dot(palm, d)
    p /= np.linalg.norm(p)
    z, y = -d, -p
    return np.stack([np.cross(y, z), y, z], 1)


def rolled(vector_):
    """A small turn, as a rotation vector in degrees."""
    size = np.linalg.norm(vector_)
    return np.eye(3) if size < 1e-6 else hand_rig.about(vector_ / size, size)


with open(os.path.join(weapon.ROOT, 'src/data/weapon.json')) as f:
    WEAPON = json.load(f)


def held_at(*more):
    """Where the gun is from the eyes, and how turned, in the hold and a move from it."""
    pose = np.sum([WEAPON['place'], *more], 0)
    turn = hand_rig.about((0, 1, 0), pose[4]) @ hand_rig.about((1, 0, 0), pose[3]) @ hand_rig.about((0, 0, 1), pose[5])
    return pose[:3], turn


def unit(v):
    return v / np.linalg.norm(v)


def wrist_share(side, forearm, gun, turn, at):
    """How far the arm bends a hand's wrist, as a share of as far as it goes: the
    game's own sums (src/world/weapon-motion.ts), before it swings the elbow out."""
    arms = WEAPON['arms']
    fore, upper = arms['fore'], arms['upper']
    gun_at, gun_turn = gun
    wrist = gun_turn @ at + gun_at
    hand = gun_turn @ turn
    to = wrist - np.array(arms[side]['shoulder'])
    far = np.clip(np.linalg.norm(to), abs(upper - fore) + 0.001, upper + fore - 0.001)
    to = unit(to)
    reach = (upper**2 - fore**2 + far**2) / (2 * far)
    out = np.array(arms[side]['out'])
    aside = unit(out - to * np.dot(out, to))
    elbow = np.array(arms[side]['shoulder']) + to * reach + aside * np.sqrt(max(0.0, upper**2 - reach**2))
    way = unit(elbow - wrist)
    along = hand @ forearm
    behind = hand @ np.array((0.0, 1.0, 0.0))
    behind = unit(behind - along * np.dot(behind, along))
    flat = float(np.dot(unit(way - along * np.dot(way, along)), behind))
    bend, sideways = arms['wrist']['bend'], arms['wrist']['aside']
    most = 1 / np.sqrt((flat / bend) ** 2 + (1 - flat * flat) / sideways**2)
    return float(np.degrees(np.arccos(np.clip(np.dot(along, way), -1, 1))) / most)


def forearm_way(side, forearm, gun, turn, at):
    """Which way the forearm runs from the wrist, as the game's arm() has it."""
    arms = WEAPON['arms']
    fore, upper = arms['fore'], arms['upper']
    hand = gun[1] @ turn
    wrist = gun[1] @ at + gun[0]
    to = wrist - np.array(arms[side]['shoulder'])
    far = np.clip(np.linalg.norm(to), abs(upper - fore) + 0.001, upper + fore - 0.001)
    to = unit(to)
    reach = (upper**2 - fore**2 + far**2) / (2 * far)
    out = np.array(arms[side]['out'])
    elbow = np.array(arms[side]['shoulder']) + to * reach + unit(out - to * np.dot(out, to)) * np.sqrt(max(0.0, upper**2 - reach**2))
    way = unit(elbow - wrist)
    share = wrist_share(side, forearm, gun, turn, at)
    if share <= 1:
        return way
    along = hand @ forearm
    most = np.degrees(np.arccos(np.clip(np.dot(along, way), -1, 1))) / share
    return hand_rig.about(unit(np.cross(along, way)), most) @ along


def wrist_angles(side, forearm, gun, turn, at):
    """How far the arm as it stands bends a wrist forward or back, and to the side, in degrees."""
    arms = WEAPON['arms']
    fore, upper = arms['fore'], arms['upper']
    wrist = gun[1] @ at + gun[0]
    to = wrist - np.array(arms[side]['shoulder'])
    far = np.clip(np.linalg.norm(to), abs(upper - fore) + 0.001, upper + fore - 0.001)
    to = unit(to)
    reach = (upper**2 - fore**2 + far**2) / (2 * far)
    out = np.array(arms[side]['out'])
    elbow = np.array(arms[side]['shoulder']) + to * reach + unit(out - to * np.dot(out, to)) * np.sqrt(max(0.0, upper**2 - reach**2))
    way = (gun[1] @ turn).T @ unit(elbow - wrist)
    back = np.array((0.0, 1.0, 0.0))
    back = unit(back - forearm * np.dot(back, forearm))
    across = way - forearm * np.dot(way, forearm)
    angle = np.degrees(np.arccos(np.clip(np.dot(way, forearm), -1, 1)))
    across = across / max(np.linalg.norm(across), 1e-9)
    return float(angle * np.dot(across, back)), float(angle * np.dot(across, np.cross(forearm, back)))


class Grip:
    """One hand's search: what it is after, and how good a placement is."""

    def __init__(self, side, glove_, gun, limits):
        self.side, self.glove, self.gun, self.limits = side, glove_, gun, limits
        self.forearm = unit(np.array(glove_.rig['forearm']))
        self.held = held_at()

    def strained(self, turn, at, gun=None):
        """A mark against a wrist the arm cannot meet without swinging its elbow out."""
        return max(0.0, wrist_share(self.side, self.forearm, gun or self.held, turn, at) - 0.85) * 40

    def evaluate(self, turn, at, extra, fine=False):
        raise NotImplementedError


def search(score, start, spread, rounds, many, keep, seed):
    """Tries placements about the best so far, drawing in as they agree."""
    chance = np.random.default_rng(seed)
    mean, wide = np.array(start, float), np.array(spread, float)
    best = (score(mean), mean)
    for _ in range(rounds):
        tried = [mean + chance.standard_normal(len(mean)) * wide for _ in range(many)]
        marks = [score(t) for t in tried]
        order = np.argsort(marks)
        if marks[order[0]] < best[0]:
            best = (marks[order[0]], tried[order[0]])
        chosen = np.array([tried[i] for i in order[:keep]])
        mean, wide = chosen.mean(0), chosen.std(0) * 1.1 + np.array(spread) * 0.03
    return best[1], best[0]


def sunk(far, allow=SINK):
    """A mark against points that are inside the gun."""
    over = np.maximum(0, -far - allow) * 1000
    return float((over**2).sum() * 0.05 + over.max(initial=0) * 2)


def gap(far):
    """How far the nearest of them stands off, in millimetres."""
    return max(0.0, float(far.min(initial=0.03))) * 1000


class Left(Grip):
    """Under the fore-end at a slant: the palm cupping it from below, the fingers
    up the far side, the thumb forward up the near one, the wrist below and behind."""

    start_at = (-0.040, -0.052, -0.325)
    along = (0.62, 0.12, -0.78)
    palm = (0.45, 0.89, 0.0)

    def place(self, x):
        turn = rolled(x[3:6]) @ frame(np.array(self.along), np.array(self.palm))
        return turn, np.array(self.start_at) + x[:3]

    def pose(self, x, step):
        turn, at = self.place(x)
        pose = {'thumb': [float(np.clip(x[6], *self.limits['thumb'][0])), float(np.clip(x[7], *self.limits['thumb'][1])), 0.0, 0.0]}
        pose['thumb'] = close(self.glove, self.gun, (turn, at), 'thumb', pose['thumb'], (self.limits['thumb'][2][1], self.limits['thumb'][3][1]), (1, 1), step)
        for k, name in enumerate(hand_rig.FINGERS[1:]):
            # The fingers lie together round the wood: a little splay, evenly.
            side = float(np.clip(x[8] + x[9] * (k - 1.5), -15, 15))
            pose[name] = close(self.glove, self.gun, (turn, at), name, [-10.0, 0.0, 0.0, side], (90, 105, 75), (1.0, 1.15, 0.7), step)
        return turn, at, pose

    def evaluate(self, x, step=5.0):
        turn, at, pose = self.pose(x, step)
        mark = 0.0
        placed = lambda on: self.glove.posed(on, pose) @ turn.T + at
        palm = self.gun(placed(self.glove.palm))
        mark += sunk(palm, 0.0012) * 2
        # The palm lies on the wood over a good part of it, not at one corner.
        near = np.sort(np.maximum(0, palm))[:80]
        mark += float(near.mean()) * 1000 * 1.5
        for name in hand_rig.FINGERS:
            for j in (1, 2, 3):
                if name == 'thumb' and j == 1:
                    continue
                far = self.gun(placed(self.glove.parts[name, j]))
                mark += sunk(far) + gap(far) * (1.0 if j == 3 else 0.7)
            angles = pose[name]
            if name != 'thumb':
                # An easy curl, shared by the joints: not flat at one and doubled at the next.
                # The forefinger wraps with the rest, not left pointing forward.
                much = 4 if name == 'index' else 1
                mark += (max(0, 20 - angles[0]) * 0.08 + max(0, 30 - angles[1]) * 0.08) * much + max(0, angles[2] - angles[1]) * 0.05
                tip = hand_rig.joints(self.glove.rig, pose, name)[3] @ turn.T + at
                # Up the far side of the wood.
                mark += max(0.0, 0.012 - tip[0]) * 300 + max(0.0, -0.018 - tip[1]) * 250
                mark += max(0.0, -0.468 - tip[2]) * 500
        tip = hand_rig.joints(self.glove.rig, pose, 'thumb')[3] @ turn.T + at
        # Up the near side and forward.
        mark += max(0.0, tip[0] + 0.015) * 300 + max(0.0, -0.022 - tip[1]) * 250 + max(0.0, tip[2] + 0.375) * 120
        # The wrist below and behind, and the arm coming from where it does.
        mark += self.strained(turn, at)
        mark += max(0.0, at[1] + 0.045) * 200 + max(0.0, -0.355 - at[2]) * 200
        mark += abs(x[8]) * 0.12 + abs(x[9]) * 0.1
        return mark

    starts, wide = 150, 1.2
    start = (0, 0, 0, 0, 0, 0, 5, 0, 0, 0)
    spread = (0.012, 0.012, 0.020, 14, 14, 14, 14, 12, 5, 3)


class Right(Grip):
    """A shooter's hand on the wrist of the stock: it lies on a slant, the wrist
    behind, right and low, the web on the top rear, three fingers under on a
    slant, the thumb over the top and the forefinger reaching on to the trigger."""

    start_at = (0.062, -0.040, 0.085)
    along = (-0.67, 0.02, -0.74)
    # Left and somewhat up, so that the fingers curl in under the stock.
    palm = (-0.65, 0.5, 0.58)
    # The front of the trigger, where the end of the forefinger rests.
    trigger = np.array((0.002, -0.050, -0.0735))
    # Where the two knuckles either side of the web lie, at the top rear of the stock's wrist.
    web = np.array((0.012, 0.006, 0.050))
    # As far as this wrist is let bend and go to the side.
    most_bend, most_aside = 30.0, 20.0

    def place(self, x):
        # Rolled about the line of the hand as the hold asks, and hardly off its slant.
        lies = frame(np.array(self.along), np.array(self.palm))
        roll = hand_rig.about(unit(np.array(self.along)), float(np.clip(x[3], -40, 40)))
        turn = roll @ rolled(np.clip((0.0, x[4], x[5]), -10, 10)) @ lies
        return turn, np.array(self.start_at) + x[:3]

    def pose(self, x, step):
        turn, at = self.place(x)
        limits = self.limits
        pose = {'thumb': [float(np.clip(x[6], *limits['thumb'][0])), float(np.clip(x[7], *limits['thumb'][1])), 0.0, 0.0]}
        pose['thumb'] = close(self.glove, self.gun, (turn, at), 'thumb', pose['thumb'], (limits['thumb'][2][1], limits['thumb'][3][1]), (1, 0.8), step)
        for name, side in (('middle', x[12]), ('ring', x[13]), ('little', x[14])):
            pose[name] = close(self.glove, self.gun, (turn, at), name, [-10.0, 0.0, 0.0, float(np.clip(side, -15, 15))], (90, 105, 75), (1.0, 1.1, 0.7), step)
        # A finger ready on a trigger is bent at every joint, not held stiff.
        pose['index'] = [float(np.clip(v, *r)) for v, r in zip((x[8], x[9], x[10], x[11]), ((8, 60), (30, 90), (10, 45), (-15, 15)))]
        return turn, at, pose

    def pad(self, turn, at, pose):
        """The middle of the end length of the forefinger, on its palm side."""
        joints = hand_rig.joints(self.glove.rig, pose, 'index')
        along = joints[3] - joints[2]
        bend = hand_rig.finger_bones(self.glove.rig['fingers']['index'], 'index', pose['index'])[2][0] @ np.array(self.glove.rig['fingers']['index']['bend'])
        under = np.cross(bend, along / np.linalg.norm(along))
        return (joints[2] + along * 0.55 + under * 0.008) @ turn.T + at

    def evaluate(self, x, step=5.0):
        turn, at, pose = self.pose(x, step)
        mark = 0.0
        placed = lambda on: self.glove.posed(on, pose) @ turn.T + at
        palm = self.gun(placed(self.glove.palm))
        mark += sunk(palm, 0.0012) * 2
        mark += float(np.sort(np.maximum(0, palm))[:60].mean()) * 1000 * 1.2
        for name in ('thumb', 'middle', 'ring', 'little'):
            for j in (1, 2, 3):
                if name == 'thumb' and j == 1:
                    continue
                far = self.gun(placed(self.glove.parts[name, j]))
                # A finger through the wood is no grip at all.
                mark += sunk(far) * 2.5 + gap(far) * (1.2 if j == 3 else 0.7)
            if name != 'thumb':
                angles = pose[name]
                mark += max(0, 30 - angles[0]) * 0.06 + max(0, 40 - angles[1]) * 0.06
                mark += max(0, angles[0] - 75) * 0.15 + max(0, angles[1] - 90) * 0.15
                # No finger hooked at its end with the rest of it open.
                mark += max(0, angles[2] - min(angles[1], 50)) * 0.2
                tip = hand_rig.joints(self.glove.rig, pose, name)[3] @ turn.T + at
                # Under and round to the far side, behind the guard.
                mark += max(0.0, tip[0] - 0.004) * 200 + max(0.0, -0.045 - tip[2]) * 300
        for j in (1, 2, 3):
            mark += sunk(self.gun(placed(self.glove.parts['index', j])), 0.0012) * 1.5
        mark += float(np.linalg.norm(self.pad(turn, at, pose) - self.trigger)) * 1000 * 0.8
        # The thumb over the top and down the near side.
        tip = hand_rig.joints(self.glove.rig, pose, 'thumb')[3] @ turn.T + at
        mark += max(0.0, tip[0] + 0.006) * 400 + max(0.0, -0.022 - tip[1]) * 400
        web = (hand_rig.joints(self.glove.rig, pose, 'thumb')[1] + hand_rig.joints(self.glove.rig, pose, 'index')[0]) / 2
        mark += float(np.linalg.norm(web @ turn.T + at - self.web)) * 450
        mark += (max(0.0, pose['thumb'][0] - 35) + max(0.0, pose['thumb'][1] - 30)) * 0.5
        # A hand whose wrist the arm cannot meet is no grip.
        bend, aside = wrist_angles(self.side, self.forearm, self.held, turn, at)
        mark += max(0.0, abs(bend) - self.most_bend + 2) * 1.5 + max(0.0, abs(aside) - self.most_aside + 2) * 1.5
        return mark

    # The stock can be taken hold of in many ways, so many are tried first.
    starts, wide = 300, 2.5
    start = (0, 0, 0, 0, 0, 0, 10, 5, 20, 45, 20, 0, 0, 0, 0)
    spread = (0.012, 0.012, 0.016, 20, 6, 6, 14, 12, 18, 20, 15, 6, 6, 6, 6)


def searched(grip, seed):
    """One search: the best of many very different placements, then closer about it."""
    x = np.array(grip.start, float)
    chance = np.random.default_rng(seed)
    starts = [x] + [x + chance.standard_normal(len(x)) * np.array(grip.spread) * grip.wide for _ in range(grip.starts)]
    x = min(starts, key=lambda v: grip.evaluate(v, 10.0))
    for round_, (rounds, spread, step) in enumerate(((16, 1.0, 7.0), (10, 0.35, 3.0))):
        x, mark = search(lambda v: grip.evaluate(v, step), x, np.array(grip.spread) * spread, rounds, 32, 8, seed + round_)
        print(f'{grip.side} from {seed}: {mark:.1f}', flush=True)
    return x


def fit(side, body, part, work):
    data = hand_rig.data()
    rig = hand_rig.rig()[side]
    grip = (Left if side == 'left' else Right)(side, Glove(body, 'L' if side == 'left' else 'R', rig), Gun(part, side, work), data['limits'])
    # More than one search, from different beginnings: the best is kept.
    found = [searched(grip, seed) for seed in (5, 17, 29)]
    x = min(found, key=lambda v: grip.evaluate(v, 2.0))
    turn, at, pose = grip.pose(x, 1.0)
    data[side]['grip'] = {
        'at': [round(float(v), 4) for v in at],
        'turn': [round(float(v), 5) for v in hand_rig.quaternion(turn)],
        'pose': {name: [round(float(v), 1) for v in pose[name]] for name in hand_rig.FINGERS},
    }
    if side == 'right':
        # The same, with the forefinger drawn back on the trigger.
        knuckle, middle, end, aside = data[side]['grip']['pose']['index']
        data[side]['pull'] = {**data[side]['grip']['pose'], 'index': [knuckle + 6, middle + 18, end + 10, aside]}
    keep(data)
    print(json.dumps(data[side]['grip']))
    print('wrist bend and aside:', [round(v, 1) for v in wrist_angles(side, grip.forearm, grip.held, turn, at)])


# --- Holding and pushing a shell --------------------------------------------

SHELL_RADIUS, SHELL_HALF = 0.0102, 0.034


def shell_far(points, at, turn):
    """How far points are from a shell, whose length runs along its own z."""
    local = (points - at) @ turn
    out = np.hypot(local[:, 0], local[:, 1]) - SHELL_RADIUS
    end = np.abs(local[:, 2]) - SHELL_HALF
    return np.hypot(np.maximum(out, 0), np.maximum(end, 0)) + np.minimum(np.maximum(out, end), 0)


def pads(glove_, pose, name, share=0.55, out=0.008):
    """The middle of the palm side of a finger's end, and the way that end runs."""
    joints = hand_rig.joints(glove_.rig, pose, name)
    finger = glove_.rig['fingers'][name]
    along = joints[3] - joints[2]
    bend = finger['bend'][1] if name == 'thumb' else finger['bend']
    bend = hand_rig.finger_bones(finger, name, pose[name])[2][0] @ np.array(bend)
    under = np.cross(bend, along / np.linalg.norm(along))
    under /= np.linalg.norm(under)
    return joints[2] + along * share + under * out, along / np.linalg.norm(along)


class Holding:
    """A shell in the fingers, lying along them, its brass towards the palm."""

    def __init__(self, glove_, limits):
        self.glove, self.limits = glove_, limits

    def read(self, x):
        limits = self.limits
        clip = lambda v, r: float(np.clip(v, *r))
        pose = {'thumb': [clip(v, r) for v, r in zip(x[5:9], limits['thumb'])]}
        # The fore and middle fingers lie side by side, bent nearly alike.
        for name, knuckle, middle in (('index', x[9], x[10]), ('middle', x[9] + clip(x[11], (-6, 10)), x[10] + clip(x[12], (-8, 12)))):
            knuckle, middle = clip(knuckle, (25, 48)), clip(middle, (25, 70))
            pose[name] = [knuckle, middle, clip(middle * 0.55, (5, 50)), 0.0]
        # The other two curl loosely after them, each a little more.
        for name, after in (('ring', 'middle'), ('little', 'ring')):
            knuckle, middle = pose[after][0] + 12, pose[after][1] + 8
            pose[name] = [knuckle, min(middle, 85), min(middle * 0.55, 50), 0.0]
        turn = hand_rig.about((0, 1, 0), x[3]) @ hand_rig.about((1, 0, 0), x[4])
        return pose, x[:3], turn

    def evaluate(self, x):
        pose, at, turn = self.read(x)
        mark = 0.0
        points = self.glove.posed(slice(None), pose)
        mark += sunk(shell_far(points, at, turn), 0.001)
        near = lambda name, j: shell_far(points[self.glove.parts[name, j]], at, turn)
        # Held by the thumb's end against the fore and middle fingers.
        for name, j, much in (('thumb', 3, 2.0), ('index', 2, 1.2), ('index', 3, 1.2), ('middle', 2, 1.2), ('middle', 3, 1.2)):
            mark += gap(near(name, j)) * much
        pad, _ = pads(self.glove, pose, 'thumb')
        mark += max(0.0, float(shell_far(pad[None], at, turn)[0]) - 0.004) * 800
        # The nose forward, a little past the fingers' second joints.
        mark += abs(at[2] + 0.125) * 150 + abs(x[3]) * 0.05 + abs(x[4]) * 0.05
        # A thumb at ease, not at the end of what it can do.
        for v, (low, high) in zip(pose['thumb'], self.limits['thumb']):
            mark += max(0.0, low + 6 - v) * 0.1 + max(0.0, v - high + 8) * 0.1
        return mark

    start = (0.015, -0.03, -0.12, 0, 0, 20, 20, 15, 20, 35, 45, 0, 0)
    spread = (0.012, 0.010, 0.014, 12, 10, 14, 12, 14, 18, 12, 18, 6, 8)


class Pushing(Grip):
    """The thumb's end behind the shell, under the port, on its way up the tube."""

    pad_at = np.array((-0.004, -0.050, -0.128))
    way = np.array((0.05, 0.16, -1.0))
    start_at = (-0.055, -0.095, -0.045)
    along = (0.55, 0.2, -0.8)
    palm = (0.85, 0.5, 0.0)

    def read(self, x):
        clip = lambda v, r: float(np.clip(v, *r))
        pose = {'thumb': [clip(v, r) for v, r in zip(x[6:10], ((5, 40), (-10, 28), (5, 40), (0, 45)))]}
        curl = x[10]
        for k, name in enumerate(hand_rig.FINGERS[1:]):
            share = 1 + k * 0.14
            pose[name] = [clip(curl * share, (10, 80)), clip(curl * 1.2 * share, (15, 95)), clip(curl * 0.6 * share, (5, 60)), 0.0]
        turn = rolled(x[3:6]) @ frame(np.array(self.along), np.array(self.palm))
        return turn, np.array(self.start_at) + x[:3], pose

    def below(self, turn, at, gun):
        """How steeply the forearm runs down the player's view, in degrees under level."""
        wrist = gun[1] @ at + gun[0]
        way = forearm_way(self.side, self.forearm, gun, turn, at)
        seen = lambda p: p[:2] / max(0.05, -p[2])
        down = seen(wrist + way * 0.1) - seen(wrist)
        return float(np.degrees(np.arctan2(-down[1], abs(down[0])))) if down[0] < 0 else 0.0

    def evaluate(self, x, step=0):
        turn, at, pose = self.read(x)
        points = self.glove.posed(slice(None), pose) @ turn.T + at
        mark = sunk(self.gun(points), 0.001)
        pad, along = pads(self.glove, pose, 'thumb', 0.7, 0.006)
        pad, along = pad @ turn.T + at, turn @ along
        way = self.way / np.linalg.norm(self.way)
        mark += float(np.linalg.norm(pad - self.pad_at)) * 1000 * 0.8
        mark += float(np.degrees(np.arccos(np.clip(along @ way, -1, 1)))) * 0.15
        loading = held_at(WEAPON['load']['pose'])
        mark += self.strained(turn, at, loading)
        # From the player's eyes the forearm leaves downwards, to the bottom left.
        for moved in ((0, 0, 0), (-0.02, -0.06, 0.02)):
            mark += max(0.0, 45 - self.below(turn, at + np.array(moved), loading)) * 0.5
        out = turn @ np.array((0.0, 1.0, 0.0))
        mark += max(0.0, np.degrees(np.arccos(np.clip(out @ np.array((-0.8, -0.6, 0.0)), -1, 1))) - 30) * 0.1
        mark += abs(x[10] - 45) * 0.08
        return mark

    start = (0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 45)
    spread = (0.02, 0.02, 0.03, 30, 30, 30, 20, 15, 15, 20, 15)


def tidy(pose):
    return {name: [round(float(v), 1) for v in pose[name]] for name in hand_rig.FINGERS}


def placed(turn, at):
    return {'at': [round(float(v), 4) for v in at], 'turn': [round(float(v), 5) for v in hand_rig.quaternion(turn)]}


def fit_shell(body, part, work):
    data = hand_rig.data()
    rig = hand_rig.rig()['left']
    glove_ = Glove(body, 'L', rig)
    holding = Holding(glove_, data['limits'])
    found = [search(holding.evaluate, holding.start, holding.spread, 40, 60, 12, seed) for seed in (3, 9, 21)]
    x, mark = min(found, key=lambda f: f[1])
    pose, at, turn = holding.read(x)
    print(f'shell: {mark:.1f}')
    data['poses']['shell'] = {'pose': tidy(pose), 'shell': placed(turn, at)}

    pushing = Pushing('left', glove_, Gun(part, 'left', work), data['limits'])
    chance = np.random.default_rng(4)
    found = []
    for seed in (4, 8, 15):
        starts = [np.array(pushing.start, float)] + [pushing.start + chance.standard_normal(11) * np.array(pushing.spread) for _ in range(300)]
        best = min(starts, key=pushing.evaluate)
        found.append(search(pushing.evaluate, best, np.array(pushing.spread) * 0.5, 30, 48, 10, seed))
    x, mark = min(found, key=lambda f: f[1])
    turn, at, pose = pushing.read(x)
    print(f'push: {mark:.1f}')
    pad, along = pads(glove_, pose, 'thumb', 0.7, 0.006)
    # The shell goes on ahead of the thumb, its brass against it.
    z = -along / np.linalg.norm(along)
    x_ = np.cross((0.0, 1.0, 0.0), z)
    x_ /= np.linalg.norm(x_)
    shell = np.stack([x_, np.cross(z, x_), z], 1)
    data['poses']['push'] = {'pose': tidy(pose), 'shell': placed(shell, pad - z * (SHELL_HALF + 0.001)), 'hand': placed(turn, at)}
    keep(data)


def keep(data):
    """Writes hands.json with each pose on a line."""
    text = json.dumps(data, indent=2)
    import re

    text = re.sub(r'\[\s+([^\[\]{}]*?)\s+\]', lambda m: '[' + ', '.join(v.strip() for v in m.group(1).split(',')) + ']', text)
    with open(hand_rig.HANDS, 'w') as f:
        f.write(text + '\n')


def main():
    data, work, *sides = sys.argv[1:]
    os.makedirs(work, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    part = weapon.Part()
    weapon.gun(part)
    weapon.forend(part)
    body = Body(data)
    for side in sides or ('left', 'right', 'shell'):
        fit_shell(body, part, work) if side == 'shell' else fit(side, body, part, work)


if __name__ == '__main__':
    main()
