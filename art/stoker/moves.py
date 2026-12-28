"""How he stands and how he walks. The game plays both at about half this speed."""

import json
import math

import numpy as np

from places import WORK
from shape import BONES, NAMES, rotation

J = {k: np.array(v) for k, v in json.load(open(f'{WORK}/joints.json')).items()}


def turn(x=0, y=0, z=0):
    return (
        rotation(np.array([0, 0, 1.0]), math.radians(z))
        @ rotation(np.array([1.0, 0, 0]), math.radians(x))
        @ rotation(np.array([0, 1.0, 0]), math.radians(y))
    )


def swing(a, b):
    a = a / np.linalg.norm(a)
    b = b / np.linalg.norm(b)
    c = np.cross(a, b)
    s = np.linalg.norm(c)
    return np.eye(3) if s < 1e-9 else rotation(c / s, math.atan2(s, a @ b))


wave = lambda t, at=0, n=1: math.sin(2 * math.pi * (n * t + at))


# Forward is -y, left is +x, up is +z. A lean forward turns about +x.
class Pose:
    def __init__(self):
        self.local = {n: np.eye(3) for n in NAMES}
        self.lift = np.zeros(3)

    def world(self, n):
        r = self.local[n]
        p = BONES[n][0]
        return r if p is None else self.world(p) @ r

    def at(self, n):
        p = BONES[n][0]
        return J[n] + self.lift if p is None else self.at(p) + self.world(p) @ (J[n] - J[p])

    def face(self, n, r):
        self.local[n] = self.world(BONES[n][0]).T @ r  # turn it to this, whatever carries it

    def arm(self, s, upper, lower, hand=(0, 0, 0), twist=0):
        a, f, h = J['arm' + s], J['forearm' + s], J['hand' + s]
        u = np.array(upper, float)
        l = np.array(lower, float)
        u /= np.linalg.norm(u)
        l /= np.linalg.norm(l)
        base = rotation(u, math.radians(twist)) @ swing(f - a, u)
        self.face('arm' + s, base)
        self.face('forearm' + s, swing(base @ (h - f), l) @ base)
        self.local['hand' + s] = turn(*hand)

    def leg(self, s, ankle, toe=0, out=0, knee_out=0.12):
        k = 1 if s == 'L' else -1
        hip = self.at('thigh' + s)
        a, b = np.linalg.norm(J['shin' + s] - J['thigh' + s]), np.linalg.norm(J['foot' + s] - J['shin' + s])
        ankle = np.array(ankle, float)
        d = ankle - hip
        L = min(np.linalg.norm(d), (a + b) * 0.9995)
        d /= np.linalg.norm(d)
        pole = np.array([k * knee_out, -1, 0])
        pole -= d * (pole @ d)
        pole /= np.linalg.norm(pole)
        c = (a * a + L * L - b * b) / (2 * a * L)
        knee = hip + d * a * c + pole * a * math.sqrt(max(0, 1 - c * c))
        ankle = hip + d * L
        self.face('thigh' + s, swing(J['shin' + s] - J['thigh' + s], knee - hip))
        self.face('shin' + s, swing(self.world('thigh' + s) @ (J['foot' + s] - J['shin' + s]), ankle - knee) @ self.world('thigh' + s))
        self.face('foot' + s, turn(toe, 0, out))


def ease(x):
    x = min(1, max(0, x))
    return x * x * (3 - 2 * x)


def idle(t):
    """Stands stiffly with its feet apart, swaying, its arms a little away from its sides."""
    p = Pose()
    sway = wave(t)
    breath = wave(t, 0.1, 2)
    jerk = math.exp(-(((t - 0.62) / 0.028) ** 2)) - 0.5 * math.exp(-(((t - 0.70) / 0.04) ** 2))
    p.lift = np.array([0.026 * sway - 0.006, 0.010 * wave(t, 0.3), -0.020 - 0.003 * breath])
    p.local['hips'] = turn(2 + 1.0 * wave(t, 0.2), -2.6 * sway, -5 + 2 * sway)
    p.local['belly'] = turn(4 + 1.0 * breath, 2 + 1.6 * sway, 2)
    p.local['chest'] = turn(6 + 1.6 * breath, 3 + 1.6 * sway, 4 - 2 * sway)
    p.local['neck'] = turn(8 + 1.5 * wave(t, 0.35), 5 + 4 * jerk, -4 + 3 * wave(t, 0.15))
    p.local['head'] = turn(-9 + 2.5 * wave(t, 0.4) - 6 * jerk, 9 + 3.5 * wave(t, 0.05) + 9 * jerk, -3 + 5 * wave(t, 0.15) - 8 * jerk)
    p.local['jaw'] = turn(2 + 2.5 * breath + 8 * max(0, jerk))
    p.local['collarL'] = turn(0, -5 + 1.2 * breath, -3)
    p.local['collarR'] = turn(0, 5 - 1.2 * breath, 3)
    p.arm('L', (0.40, -0.16 + 0.03 * sway, -1), (0.20, -0.70 + 0.05 * wave(t, 0.12), -0.80 + 0.04 * wave(t, 0.12)), (-6 + 5 * wave(t, 0.2), 0, 4), 10)
    p.arm('R', (-0.36, -0.02 + 0.03 * wave(t, 0.05), -1), (-0.20, -0.34 + 0.05 * wave(t, 0.2), -1), (-4 + 5 * wave(t, 0.3), 0, -4), -12)
    p.leg('L', (0.185, -0.045, J['footL'][2]), out=12)
    p.leg('R', (-0.180, 0.045, J['footR'][2]), out=-20, knee_out=0.25)
    return p


def walk(t):
    """Lurches along on bent legs, its weight falling from side to side, both hands up and groping."""
    p = Pose()
    beat = math.cos(4 * math.pi * (t - 0.30))
    p.lift = np.array([0.050 * wave(t, -0.02) + 0.004, 0.0, -0.072 + 0.020 * beat - 0.010 * wave(t, 0.25)])
    p.local['hips'] = turn(8, -6 * wave(t, 0.0), 7 * wave(t, 0.28))
    p.local['belly'] = turn(7 + 1.5 * wave(t, 0.1, 2), 5 * wave(t, 0.0) + 1, -3 * wave(t, 0.28))
    p.local['chest'] = turn(9 + 3 * wave(t, 0.15, 2), 6 * wave(t, -0.04) + 2, -7 * wave(t, 0.28) + 2)
    p.local['neck'] = turn(5 + 2 * wave(t, 0.05, 2), 4 + 4 * wave(t, -0.12), 3 * wave(t, 0.2))
    p.local['head'] = turn(-17 + 3.5 * wave(t, -0.05, 2), 7 + 6 * wave(t, -0.16), 4 * wave(t, 0.12))
    p.local['jaw'] = turn(4 + 3 * wave(t, 0.3, 2))
    p.local['collarL'] = turn(0, -11 + 3 * wave(t, 0.1), -10)
    p.local['collarR'] = turn(0, 9 + 3 * wave(t, 0.1), 8)
    g, q = wave(t, 0.16), wave(t, 0.55)
    p.arm('L', (0.42, -0.92 + 0.07 * g, -0.42 + 0.09 * g), (0.02 + 0.08 * g, -0.72, 0.66 + 0.12 * g), (-24 + 9 * q, 6 * g, 6), 20)
    g, q = wave(t, -0.22), wave(t, 0.05)
    p.arm('R', (-0.46, -0.72 + 0.07 * g, -0.72 + 0.08 * g), (-0.16 + 0.07 * g, -0.90, 0.30 + 0.13 * g), (-20 + 9 * q, 6 * g, -6), -20)

    def foot(s, phase, stay, stride, high, out, x, knee):
        q = (t - phase) % 1
        z = J['foot' + s][2]
        if q < stay:
            u = q / stay
            y = -stride * (0.5 - u)
            up = 0
            toe = -5 * (1 - ease(u / 0.16)) + 16 * ease((u - 0.82) / 0.18)
            lift = 0.040 * ease((u - 0.82) / 0.18)
        else:
            u = (q - stay) / (1 - stay)
            y = stride * (0.5 - ease(u))
            up = high * math.sin(math.pi * u)
            toe = 16 * (1 - ease(u / 0.55)) - 5 * ease((u - 0.55) / 0.45)
            lift = 0.040 * (1 - ease(u / 0.5))
        if s == 'R':
            toe = abs(toe) * 0.75 * (1 if q > stay * 0.7 else 0.25)
        p.leg(s, (x, y, z + up + lift), toe, out, knee)

    foot('L', 0, 0.62, 0.40, 0.055, 10, 0.150, 0.22)
    foot('R', 0.52, 0.68, 0.30, 0.012, -24, -0.160, 0.35)
    return p


# Each one's poses, how many seconds it lasts, and how many poses to keep.
CLIPS = {'Idle': (idle, 2.4, 24), 'Walk': (walk, 1.45, 20)}
