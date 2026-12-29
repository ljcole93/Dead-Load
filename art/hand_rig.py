# A hand as a skeleton: where its joints are, which way each turns, and where a
# pose of joint angles puts them. No Blender, so fitting a grip is quick. The
# game does the same sums in src/world/hands.ts.
#
# A hand has its own directions, from the wrist: -z along the hand to the
# knuckles, y out of its back, x across. Angles are in degrees.
import json
import os

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RIG = os.path.join(ROOT, 'src/data/hand-rig.json')
HANDS = os.path.join(ROOT, 'src/data/hands.json')
FINGERS = ('thumb', 'index', 'middle', 'ring', 'little')


def rig():
    with open(RIG) as f:
        return json.load(f)


def data():
    with open(HANDS) as f:
        return json.load(f)


def about(axis, degrees):
    """The turn about a line, as a matrix."""
    x, y, z = axis
    a = np.radians(degrees)
    c, s = np.cos(a), np.sin(a)
    k = 1 - c
    return np.array(((c + x * x * k, x * y * k - z * s, x * z * k + y * s),
                     (y * x * k + z * s, c + y * y * k, y * z * k - x * s),
                     (z * x * k - y * s, z * y * k + x * s, c + z * z * k)))


def turns(finger, name, angles):
    """Each joint's own turn, from MakeHuman's hand at rest."""
    if name == 'thumb':
        swing, lift, mcp, ip = angles
        root = about(finger['swing'], swing) @ about(finger['lift'], lift) @ about(finger['own'], finger['twist'] * swing)
        return [root, about(finger['bend'][0], mcp - finger['rest'][0]), about(finger['bend'][1], ip - finger['rest'][1])]
    knuckle, middle, end, side = angles
    bend = finger['bend']
    return [about(finger['side'], side) @ about(bend, knuckle - finger['rest'][0]), about(bend, middle - finger['rest'][1]), about(bend, end - finger['rest'][2])]


def finger_bones(finger, name, angles):
    """Turn and shift of each of a finger's three bones: a point p goes to R p + t."""
    joints = [np.array(p) for p in finger['joints']]
    out, turn, at = [], np.eye(3), joints[0]
    for i, own in enumerate(turns(finger, name, angles)):
        turn = turn @ own
        out.append((turn, at - turn @ joints[i]))
        at = at + turn @ (joints[i + 1] - joints[i])
    return out


def bones(side, pose):
    """Every bone of one hand: 'hand', then thumb1 to little3."""
    out = {'hand': (np.eye(3), np.zeros(3))}
    for name in FINGERS:
        for i, move in enumerate(finger_bones(side['fingers'][name], name, pose[name])):
            out[f'{name}{i + 1}'] = move
    return out


def joints(side, pose, name):
    """A finger's four joints and tip, posed."""
    finger = side['fingers'][name]
    moves = finger_bones(finger, name, pose[name])
    points = [np.array(p) for p in finger['joints']]
    return [moves[min(i, 2)][0] @ points[i] + moves[min(i, 2)][1] for i in range(4)]


def skin(points, weights, names, moved):
    """Points carried by the bones: weights is points by names."""
    out = np.zeros_like(points)
    for k, name in enumerate(names):
        on = weights[:, k] > 0
        if on.any():
            turn, shift = moved[name]
            out[on] += weights[on, k, None] * (points[on] @ turn.T + shift)
    return out


def matrix(q):
    x, y, z, w = q
    return np.array(((1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)),
                     (2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)),
                     (2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y))))


def quaternion(m):
    w = np.sqrt(max(0.0, 1 + m[0, 0] + m[1, 1] + m[2, 2])) / 2
    x = np.copysign(np.sqrt(max(0.0, 1 + m[0, 0] - m[1, 1] - m[2, 2])) / 2, m[2, 1] - m[1, 2])
    y = np.copysign(np.sqrt(max(0.0, 1 - m[0, 0] + m[1, 1] - m[2, 2])) / 2, m[0, 2] - m[2, 0])
    z = np.copysign(np.sqrt(max(0.0, 1 - m[0, 0] - m[1, 1] + m[2, 2])) / 2, m[1, 0] - m[0, 1])
    return np.array((x, y, z, w))
