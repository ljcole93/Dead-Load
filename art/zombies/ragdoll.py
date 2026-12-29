"""A body falling: weighted parts, joined at joints that only go so far, on a floor.

Each part is a rigid body with the weight of that part of a person, touching the
floor with points taken from the model's own skin. It is solved a small step at a
time by moving the parts until the joints, their limits and the floor are all
satisfied, and reading the speeds off how far they moved (position based
dynamics, after Müller and others, "Detailed Rigid Body Simulation with Extended
Position Based Dynamics", 2020). Nothing here is left to chance, so the same
start gives the same fall.

Muscles are springs towards a pose, which weaken as they are told to. Forward is
-y, left is +x, up is +z, as in moves.py.
"""

import json
import math
import os

import numpy as np

from bones import BONES, NAMES, rotation

LIMITS = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'limits.json')))

# A third more than the earth's: the owner wants a fall to start fast and land
# hard, and at a phone's size a true one looks slow.
GRAVITY = np.array([0, 0, -9.81 * 1.3])
MASS = 75.0
RISE = 0.15  # m/s: the fastest anything goes up once the fall is under way
# What part of the whole each part weighs, after de Leva's tables of 1996.
SHARE = {
    'hips': 0.112, 'belly': 0.163, 'chest': 0.160, 'neck': 0.015, 'head': 0.055,
    'arm': 0.027, 'forearm': 0.016, 'hand': 0.006, 'thigh': 0.142, 'shin': 0.043, 'foot': 0.014,
}
# The collar bones go with the chest and the jaw with the head.
PARTS = [n for n in NAMES if not n.startswith('collar') and n != 'jaw']
INTO = {'collarL': 'chest', 'collarR': 'chest', 'jaw': 'head'}

kind = lambda n: n.rstrip('LR')
side = lambda n: 1 if n.endswith('L') else -1 if n.endswith('R') else 0
rad = math.radians


def above(n):
    """The part this one hangs from."""
    p = BONES[n][0]
    return INTO.get(p, p)


def cross(a, b):
    return np.array([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]])


def spin(v):
    """The turn by a vector: about it, by its length in radians."""
    a = math.sqrt(v @ v)
    if a < 1e-12:
        return np.eye(3)
    x, y, z = v / a
    k = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + math.sin(a) * k + (1 - math.cos(a)) * (k @ k)


def log(r):
    """The vector that spin would turn into this."""
    c = max(-1.0, min(1.0, (r[0, 0] + r[1, 1] + r[2, 2] - 1) / 2))
    v = np.array([r[2, 1] - r[1, 2], r[0, 2] - r[2, 0], r[1, 0] - r[0, 1]])
    a = math.acos(c)
    s = math.sqrt(v @ v)
    if s < 1e-9:
        if c > 0:
            return v / 2
        d = np.sqrt(((np.diag(r) + 1) / 2).clip(0))
        return d * a
    return v * (a / s)


def rx(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


def ry(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])


def rz(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])


def angles_xyz(r):
    """The turns about x, y and z which, in rx @ ry @ rz, make this one."""
    y = math.asin(max(-1.0, min(1.0, r[0, 2])))
    return math.atan2(-r[1, 2], r[2, 2]), y, math.atan2(-r[0, 1], r[0, 0])


def between(x, pair, flip=False):
    lo, hi = rad(pair[0]), rad(pair[1])
    if flip:
        lo, hi = -hi, -lo
    return min(hi, max(lo, x))


def twist_of(r, d):
    """How much of a turn is about the line d itself."""
    v = np.array([r[2, 1] - r[1, 2], r[0, 2] - r[2, 0], r[1, 0] - r[0, 1]])
    return math.remainder(2 * math.atan2(v @ d, 1 + r[0, 0] + r[1, 1] + r[2, 2]), 2 * math.pi)


def swing(a, b):
    c = cross(a, b)
    s = math.sqrt(c @ c)
    d = a @ b
    if s < 1e-9:
        return np.eye(3) if d > 0 else spin(np.array([math.pi, 0, 0]))
    return spin(c * (math.atan2(s, d) / s))


class Limits:
    """The nearest turn that each joint can make to the one it is asked for."""

    def __init__(self, joints):
        self.rest = {}
        for s in 'LR':
            for n, to in (('arm', 'forearm'), ('forearm', 'hand'), ('thigh', 'shin'), ('shin', 'foot')):
                d = joints[to + s] - joints[n + s]
                self.rest[n + s] = d / np.linalg.norm(d)
        # An elbow bends the hand forward. The model's arm is already a little bent.
        self.elbow = {}
        for s in 'LR':
            u, l = self.rest['arm' + s], self.rest['forearm' + s]
            axis = cross(u, np.array([0, -1.0, 0]))
            axis /= np.linalg.norm(axis)
            flat = lambda v: v - axis * (v @ axis)
            bent = math.atan2(cross(flat(u), flat(l)) @ axis, flat(u) @ flat(l))
            self.elbow[s] = (axis, bent)

    def clamp(self, n, r):
        k, s = kind(n), side(n)
        if k == 'shin':
            a = between(twist_of(r, np.array([1.0, 0, 0])), LIMITS['knee']['back'])
            return rx(a)
        if k == 'forearm':
            axis, bent = self.elbow[n[-1]]
            lo, hi = LIMITS['elbow']['bend']
            a = between(twist_of(r, axis), (lo - math.degrees(bent), hi - math.degrees(bent)))
            return spin(axis * a)
        if k == 'thigh':
            x, y, z = angles_xyz(r)
            lim = LIMITS['hip']
            return rx(between(x, lim['forward'], True)) @ ry(between(y, lim['out'], s > 0)) @ rz(between(z, lim['twist']))
        if k == 'arm':
            lim = LIMITS['shoulder']
            d = self.rest[n]
            c = np.array(lim['from']) * [s, 1, 1]
            c /= np.linalg.norm(c)
            to = r @ d
            off = math.acos(max(-1.0, min(1.0, to @ c)))
            if off > rad(lim['swing']):
                axis = cross(c, to)
                axis /= np.linalg.norm(axis) or 1
                to = spin(axis * rad(lim['swing'])) @ c
            high = lim['high']
            if to[2] > high:  # never up over the head
                flat = math.hypot(to[0], to[1]) or 1
                to = np.array([to[0] * math.sqrt(1 - high * high) / flat, to[1] * math.sqrt(1 - high * high) / flat, high])
            bend = swing(d, to)
            return bend @ spin(d * between(twist_of(bend.T @ r, d), lim['twist']))
        name = {'belly': 'spine', 'chest': 'spine', 'neck': 'neck', 'head': 'head', 'foot': 'ankle', 'hand': 'wrist'}[k]
        lim = LIMITS[name]
        x, y, z = angles_xyz(r)
        return rx(between(x, lim['forward'])) @ ry(between(y, lim['side'])) @ rz(between(z, lim['twist']))


class Body:
    """The model's parts: what each weighs, how it is shaped, and where it touches."""

    def __init__(self, joints, points, bone, share):
        self.J = joints
        self.limits = Limits(joints)
        whole = [INTO.get(n, n) for n in NAMES]
        main = bone[np.arange(len(points)), share.argmax(1)]
        self.com, self.inertia, self.mass, self.touch, self.capsule = {}, {}, {}, {}, {}
        ahead = np.array([[math.cos(2.399963 * i) * math.sqrt(1 - z * z), math.sin(2.399963 * i) * math.sqrt(1 - z * z), z] for i, z in enumerate(1 - 2 * (np.arange(96) + 0.5) / 96)])
        for n in PARTS:
            of = points[np.isin(main, [i for i, w in enumerate(whole) if w == n])]
            mid = (of.max(0) + of.min(0)) / 2
            d = of - mid
            c = d.T @ d / len(d)
            m = MASS * SHARE[kind(n)]
            self.com[n], self.mass[n] = mid, m
            # A skin's points are all on the outside, so a solid's weight lies closer in.
            self.inertia[n] = m * 0.7 * (np.trace(c) * np.eye(3) - c) + m * 0.0009 * np.eye(3)
            # The points furthest out every way: enough to lie on.
            self.touch[n] = of[np.unique((of @ ahead.T).argmax(0))] - mid
            val, vec = np.linalg.eigh(c)
            axis = vec[:, -1]
            along = d @ axis
            off = np.linalg.norm(d - np.outer(along, axis), axis=1)
            r = float(np.percentile(off, 60))
            half = max(0.0, (along.max() - along.min()) / 2 - r)
            self.capsule[n] = (axis * half, r)


# What can't pass through what.
APART = [('shinL', 'shinR'), ('thighL', 'shinR'), ('thighR', 'shinL'), ('footL', 'footR'), ('footL', 'shinR'), ('footR', 'shinL')]
for s in 'LR':
    for limb in ('forearm', 'hand'):
        APART += [(limb + s, t) for t in ('chest', 'belly', 'hips', 'thighL', 'thighR', 'head')]
APART += [('handL', 'handR'), ('forearmL', 'forearmR'), ('head', 'thighL'), ('head', 'thighR')]


def nearest_on(a0, a1, b0, b1):
    """The closest points of two stretches of line."""
    u, v, w = a1 - a0, b1 - b0, a0 - b0
    a, b, c, d, e = u @ u, u @ v, v @ v, u @ w, v @ w
    s = min(1.0, max(0.0, (b * e - c * d) / (a * c - b * b))) if a * c - b * b > 1e-9 else 0.0
    t = min(1.0, max(0.0, (b * s + e) / c)) if c > 1e-9 else 0.0
    s = min(1.0, max(0.0, (b * t - d) / a)) if a > 1e-9 else 0.0
    return a0 + u * s, b0 + v * t


class Fall:
    """One fall. floor is the height of the floor, in the model's own measure."""

    def __init__(self, body, floor, rate=1500):
        self.b, self.floor, self.h = body, floor, 1.0 / rate

    def start(self, at, turns, moving, turning):
        """Each bone's place and turn, and how fast it is moving and turning."""
        b = self.b
        self.R, self.x, self.v, self.w = {}, {}, {}, {}
        for n in PARTS:
            r = turns[n]
            arm = r @ (b.com[n] - b.J[n])
            self.R[n] = r.copy()
            self.x[n] = at[n] + arm
            self.v[n] = moving[n] + cross(turning[n], arm)
            self.w[n] = turning[n].copy()
        self.from_ = {n: turns[above(n)].T @ turns[n] for n in PARTS if above(n)}
        # A pose made by eye can bend a joint further than it goes. That much is
        # let off at first, and taken back over the first moments of the fall.
        self.slack = {n: float(np.linalg.norm(log(self.b.limits.clamp(n, r) @ r.T))) for n, r in self.from_.items()}

    def inv(self, n):
        r = self.R[n]
        return r @ self.local_inv[n] @ r.T

    def push(self, a, ra, b, rb, gap, soft=0.0):
        """Draws two points together: ra from the middle of a, rb from that of b. gap is from a's to b's."""
        c = math.sqrt(gap @ gap)
        if c < 1e-7:
            return
        n = gap / c
        ia, ib = self.inv(a), self.inv(b)
        ma, mb = self.b.mass[a], self.b.mass[b]
        ka, kb = cross(ra, n), cross(rb, n)
        lam = c / (1 / ma + 1 / mb + ka @ ia @ ka + kb @ ib @ kb + soft / self.h**2)
        p = n * lam
        self.x[a] = self.x[a] + p / ma
        self.R[a] = spin(ia @ cross(ra, p)) @ self.R[a]
        self.x[b] = self.x[b] - p / mb
        self.R[b] = spin(-(ib @ cross(rb, p))) @ self.R[b]

    def twist(self, a, b, v, soft=0.0):
        """Turns b by v against a."""
        c = math.sqrt(v @ v)
        if c < 1e-6:
            return
        n = v / c
        ia, ib = self.inv(a), self.inv(b)
        lam = c / (n @ ia @ n + n @ ib @ n + soft / self.h**2)
        self.R[a] = spin(ia @ n * -lam) @ self.R[a]
        self.R[b] = spin(ib @ n * lam) @ self.R[b]

    def run(self, seconds, frames, muscles, blows=(), damp=lambda t: 2.0, grip=1.0, push=None):
        """
        Falls for so long, and gives the parts' places and turns at frames + 1
        even moments. muscles(t, part) is (stiffness in newton metres a radian,
        the turn against the part above that it pulls towards, or None for how it
        started). blows are (time, part, point of it from its joint, momentum).
        push(t) gives forces of the body's own, as {part: newtons}, and turning
        ones, as {part + '~': newton metres}.
        """
        b, h = self.b, self.h
        self.local_inv = {n: np.linalg.inv(b.inertia[n]) for n in PARTS}
        steps = round(seconds / h)
        keep = {round(k * steps / frames) for k in range(frames + 1)}
        out = []
        left = list(blows)
        jointed = [n for n in PARTS if above(n)]
        for step in range(steps + 1):
            t = step * h
            while left and left[0][0] <= t:
                _, n, point, p = left.pop(0)
                r = self.R[n] @ (point - (b.com[n] - b.J[n]))
                self.v[n] = self.v[n] + p / b.mass[n]
                self.w[n] = self.w[n] + self.inv(n) @ cross(r, p)
            if step in keep:
                out.append(({n: self.x[n] - self.R[n] @ (b.com[n] - b.J[n]) for n in PARTS}, {n: self.R[n].copy() for n in PARTS}))
            forces = push(t) if push else {}
            was_x, was_R = dict(self.x), {n: self.R[n].copy() for n in PARTS}
            for n in PARTS:
                self.v[n] = self.v[n] + h * (GRAVITY + forces.get(n, 0) / b.mass[n])
                self.x[n] = self.x[n] + h * self.v[n]
                if n + '~' in forces:
                    self.w[n] = self.w[n] + h * (self.inv(n) @ forces[n + '~'])
                self.R[n] = spin(h * self.w[n]) @ self.R[n]
            for n in jointed:
                p = above(n)
                k, to = muscles(t, n)
                if k > 0.01:
                    want = self.R[p] @ (self.from_[n] if to is None else to)
                    self.twist(p, n, log(want @ self.R[n].T), 1.0 / k)
                rel = self.R[p].T @ self.R[n]
                ok = b.limits.clamp(n, rel)
                over = log(self.R[p] @ ok @ self.R[n].T)
                size = math.sqrt(over @ over)
                let = self.slack[n] * max(0.0, 1 - t / 0.5) + 0.002
                if size > let:
                    # A little each step: pushed back all at once, a joint bent
                    # past its end would throw the body into the air.
                    self.twist(p, n, over * (min(0.012, size - let) / size), 0.00002)
            for n in jointed:
                p = above(n)
                ra = self.R[p] @ (b.J[n] - b.com[p])
                rb = self.R[n] @ (b.J[n] - b.com[n])
                self.push(p, ra, n, rb, (self.x[n] + rb) - (self.x[p] + ra))
            if step % 3 == 0:
                self.apart()
            touching = self.ground(was_x, was_R, grip)
            for n in PARTS:
                self.v[n] = (self.x[n] - was_x[n]) / h
                self.w[n] = log(self.R[n] @ was_R[n].T) / h
                if t > 0.35:
                    # Nothing gets up again. The joints and the floor together can
                    # lever a slack part back into the air, which reads as alive.
                    self.v[n][2] = min(self.v[n][2], RISE)
                if n in touching:
                    # Flesh gives: a part that lands stays, and doesn't bounce.
                    self.v[n] = self.v[n] * np.array([1 - 3 * h, 1 - 3 * h, 1 - 4 * h if self.v[n][2] < 0 else 0.6])
                    self.w[n] = self.w[n] * (1 - 3 * h)
            d, still = damp(t)
            for n in jointed:
                p = above(n)
                ip, ic = self.inv(p), self.inv(n)
                dw = self.w[n] - self.w[p]
                size = math.sqrt(dw @ dw)
                if size > 1e-6:
                    u = dw / size
                    wp, wc = u @ ip @ u, u @ ic @ u
                    j = u * (size * min(1.0, d * h) / (wp + wc))
                    self.w[n] = self.w[n] - ic @ j
                    self.w[p] = self.w[p] + ip @ j
            if still:
                # Coming to rest. Only what is already slow is stopped, so that
                # nothing still on its way down hangs in the air.
                # By the end it is all on the floor, and everything is stopped.
                last = min(1.0, max(0.0, (t - 1.08) / 0.2))
                for n in PARTS:
                    if self.v[n] @ self.v[n] < 0.12 + 40 * last:
                        self.v[n] = self.v[n] * max(0.0, 1 - still * h)
                    if self.w[n] @ self.w[n] < 2.0 + 300 * last:
                        self.w[n] = self.w[n] * max(0.0, 1 - still * h)
        return out

    def ground(self, was_x, was_R, grip):
        """Holds every part above the floor, and lets it slide only as far as it can."""
        b = self.b
        hit = set()
        for n in PARTS:
            low = self.x[n][2] + b.touch[n] @ self.R[n][2]
            under = np.nonzero(low < self.floor)[0]
            if not len(under):
                continue
            hit.add(n)
            # The deepest few, one after another.
            for i in under[np.argsort(low[under])][:6]:
                local = b.touch[n][i]
                r = self.R[n] @ local
                at = self.x[n] + r
                before = was_x[n] + was_R[n] @ local
                deep = self.floor - at[2]
                if deep <= 0:
                    continue
                # What has just gone under comes straight back. What was already
                # under comes up slowly, or it would be flung.
                deep = min(deep, max(0.0, before[2] - at[2]) + 0.4 * self.h)
                slid = at - before
                slid[2] = 0
                far = math.sqrt(slid @ slid)
                hold = grip * 1.2 * deep
                back = -slid * (min(1.0, hold / far) if far > 1e-9 else 0)
                self.fix(n, r, np.array([0, 0, deep]))
                self.fix(n, self.R[n] @ local, back)
        return hit

    def fix(self, n, r, move):
        """Moves one point of a part, against something that doesn't give."""
        c = math.sqrt(move @ move)
        if c < 1e-9:
            return
        u = move / c
        i = self.inv(n)
        k = cross(r, u)
        lam = c / (1 / self.b.mass[n] + k @ i @ k)
        self.x[n] = self.x[n] + u * (lam / self.b.mass[n])
        self.R[n] = spin(i @ k * lam) @ self.R[n]

    def apart(self):
        b = self.b
        for n, m in APART:
            (a, ra), (c, rc) = b.capsule[n], b.capsule[m]
            room = (ra + rc) * 0.85
            reach = math.sqrt(a @ a) + math.sqrt(c @ c) + room
            gap = self.x[n] - self.x[m]
            if gap @ gap > reach * reach:
                continue
            ea, ec = self.R[n] @ a, self.R[m] @ c
            p, q = nearest_on(self.x[n] - ea, self.x[n] + ea, self.x[m] - ec, self.x[m] + ec)
            d = p - q
            far = math.sqrt(d @ d)
            if far >= room or far < 1e-6:
                continue
            want = d / far * min(room - far, 0.004)
            # Softly, so that what starts out touching comes apart without a jump.
            self.push(n, p - self.x[n], m, q - self.x[m], want, 0.00015)
