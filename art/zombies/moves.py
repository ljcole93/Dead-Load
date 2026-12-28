"""How the dead move. The game plays all of it slower than this, by an amount for each of them."""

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


def drag(t):
    """Bent over and twisted, hauling a dead leg along behind, one arm out and the other hanging."""
    p = Pose()
    haul = wave(t, -0.06)
    p.lift = np.array([0.045 + 0.030 * wave(t, 0.02), -0.02, -0.105 + 0.022 * wave(t, 0.30) - 0.008 * wave(t, 0.1, 2)])
    p.local['hips'] = turn(13 + 2 * haul, 7 - 5 * wave(t, 0.02), -14 + 6 * wave(t, 0.28))
    p.local['belly'] = turn(13 + 3 * haul, 4 + 3 * haul, -5)
    p.local['chest'] = turn(13 + 4 * haul, 6 + 3 * haul, -8 - 4 * wave(t, 0.28))
    p.local['neck'] = turn(-3 + 2 * haul, -7 + 3 * wave(t, 0.1), 9)
    p.local['head'] = turn(-23 - 3 * haul, -13 + 4 * wave(t, 0.06), 11 + 3 * wave(t, 0.2))
    p.local['jaw'] = turn(9 + 4 * wave(t, 0.2))
    p.local['collarL'] = turn(0, -8 + 3 * haul, -14)
    p.local['collarR'] = turn(0, 15, 4)
    g = wave(t, 0.1)
    p.arm('L', (0.24, -0.90 + 0.05 * g, -0.42 + 0.10 * g), (0.05, -0.93, 0.16 + 0.12 * g), (-14 + 12 * wave(t, 0.4), 0, 5), 25)
    g = wave(t, -0.2)  # dead weight, a beat behind the rest of him
    p.arm('R', (-0.16 + 0.05 * g, -0.10 - 0.10 * g, -1), (-0.05 + 0.10 * g, -0.12 - 0.17 * g, -1), (6 + 6 * g, 0, 0), -8)
    # The good leg takes a short step, then the other is pulled up to it with its toes turned out.
    u = t % 1
    step = ease(u / 0.36) if u < 0.36 else 1 - ease((u - 0.36) / 0.64)
    up = 0.060 * math.sin(math.pi * u / 0.36) if u < 0.36 else 0
    p.leg('L', (0.135, 0.13 - 0.30 * step, J['footL'][2] + up), 12 * (1 - u / 0.2) if u < 0.2 else 0, 8, 0.2)
    pull = ease((u - 0.40) / 0.42) if u < 0.86 else 1 - (u - 0.86) / 0.14
    p.leg('R', (-0.175, 0.33 - 0.13 * pull, J['footR'][2] + 0.022), 24, -62, 0.75)
    return p


def listen(t):
    """Droops as if asleep on its feet. Something wakes it: the head comes up, looks one way, then the other."""
    p = Pose()
    awake = ease((t - 0.20) / 0.035) - ease((t - 0.86) / 0.12)
    look = ease((t - 0.27) / 0.07) - 1.9 * ease((t - 0.52) / 0.06) + 0.9 * ease((t - 0.84) / 0.12)
    start = math.exp(-(((t - 0.225) / 0.016) ** 2)) + 0.6 * math.exp(-(((t - 0.545) / 0.016) ** 2))
    breath = wave(t, 0.1, 3)
    sway = wave(t)
    p.lift = np.array([0.018 * sway - 0.006, 0.012 * (1 - awake), -0.028 + 0.012 * awake - 0.002 * breath])
    p.local['hips'] = turn(4 - 2 * awake, -2 * sway, -5 + 5 * look)
    p.local['belly'] = turn(9 - 6 * awake + breath, 2 + sway, 2 + 4 * look)
    p.local['chest'] = turn(13 - 9 * awake + 1.4 * breath - 3 * start, 3 + 1.4 * sway, 4 + 7 * look)
    p.local['neck'] = turn(24 - 21 * awake - 4 * start, 6 - 5 * awake, 12 * look)
    p.local['head'] = turn(17 - 25 * awake - 7 * start, 11 - 4 * awake + 7 * look, 26 * look)
    p.local['jaw'] = turn(9 - 5 * awake + 7 * start + breath)
    p.local['collarL'] = turn(0, 4 - 9 * awake - 5 * start, -3)
    p.local['collarR'] = turn(0, -4 + 9 * awake + 5 * start, 3)
    p.arm('L', (0.30 + 0.10 * awake, -0.16, -1), (0.10 + 0.08 * awake, -0.28 - 0.38 * awake, -1 + 0.12 * awake), (-3 - 10 * start, 0, 4), 10)
    p.arm('R', (-0.28 - 0.10 * awake, -0.10, -1), (-0.10 - 0.10 * awake, -0.20 - 0.24 * awake, -1), (-2 - 10 * start, 0, -4), -12)
    p.leg('L', (0.185, -0.045, J['footL'][2]), out=12)
    p.leg('R', (-0.180, 0.045, J['footR'][2]), out=-20, knee_out=0.25)
    return p


def pound(t):
    """Leans at a wall or a door and beats on it, one slow arm after the other."""
    p = Pose()

    def blow(at):
        u = (t - at) % 1  # hangs back, falls fast, then slides off
        return ease(u / 0.10) if u < 0.10 else 1 - ease((u - 0.16) / 0.62)

    left, right = blow(0.16), blow(0.60)
    both = left + right
    p.lift = np.array([0.022 * (left - right), -0.055 - 0.030 * both, -0.050 - 0.008 * both])
    p.local['hips'] = turn(7 + 2 * both, 0, 5 * (right - left))
    p.local['belly'] = turn(5 + 4 * both, 3 * (right - left), 4 * (right - left))
    p.local['chest'] = turn(2 + 7 * both, 4 * (right - left), 9 * (right - left))
    p.local['neck'] = turn(5 + 4 * both, 5 + 2 * wave(t, 0.2), -3 * (right - left))
    p.local['head'] = turn(-6 + 9 * both, 8 * (left - right) + 4, 6 * (left - right))
    p.local['jaw'] = turn(6 + 6 * both)
    for s, k, hit in (('L', 1, left), ('R', -1, right)):
        p.local['collar' + s] = turn(0, -k * (20 - 14 * hit), -k * (4 + 8 * hit))
        upper = np.array([k * 0.50, -0.62, 0.42]) * (1 - hit) + np.array([k * 0.26, -0.97, -0.10]) * hit
        lower = np.array([k * 0.02, -0.26, 0.96]) * (1 - hit) + np.array([-k * 0.10, -0.80, 0.52]) * hit
        p.arm(s, upper, lower, (-30 + 22 * hit, 0, 0), k * 20)
    p.leg('L', (0.150, -0.150, J['footL'][2]), out=10)
    p.leg('R', (-0.165, 0.170, J['footR'][2] + 0.012), 10, -22, 0.25)
    return p


# Each one's poses, how many seconds it lasts, and how many poses to keep.
CLIPS = {'Idle': (idle, 2.4, 24), 'Walk': (walk, 1.45, 20), 'Drag': (drag, 1.7, 22), 'Listen': (listen, 5.2, 44), 'Pound': (pound, 1.7, 24)}
