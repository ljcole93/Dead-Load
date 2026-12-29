"""How the dead move. The game plays all of it slower than this, by an amount for each of them."""

import json
import math

import numpy as np

import ragdoll
from bones import BONES, NAMES, rotation
from places import WORK

J = {k: np.array(v) for k, v in json.load(open(f'{WORK}/joints.json')).items()}
# The floor, from the middle of the body down.
FLOOR = -0.847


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


# How fast the ground passes under each walking movement at pace 1, in metres a
# second, for a body of the model's own size. A foot on the ground goes back at
# just this, so that it stays where it is put while the game moves the body on.
SPEED = {'Walk': 0.65, 'Drag': 0.28, 'Chase': 1.3}
SECONDS = {'Walk': 1.45, 'Drag': 1.7, 'Chase': 1.0}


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

    def foot(s, phase, stay, high, out, x, knee):
        stride = SPEED['Walk'] * stay * SECONDS['Walk']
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

    foot('L', 0, 0.62, 0.055, 10, 0.150, 0.22)
    foot('R', 0.52, 0.68, 0.012, -24, -0.160, 0.35)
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
    # The good leg takes a short step, then the other is pulled up to it with its
    # toes turned out. Whichever is on the ground goes back with it.
    u = t % 1
    ground = SPEED['Drag'] * SECONDS['Drag']
    stride = ground * 0.64
    step = ease(u / 0.36) if u < 0.36 else 1 - (u - 0.36) / 0.64
    up = 0.060 * math.sin(math.pi * u / 0.36) if u < 0.36 else 0
    p.leg('L', (0.135, -0.02 + stride * (0.5 - step), J['footL'][2] + up), 12 * (1 - u / 0.2) if u < 0.2 else 0, 8, 0.2)
    # Pulled forward from 0.40 to 0.82 of the way, and left where it lies for the rest.
    planted = ground * 0.58
    lies = (u - 0.82) % 1
    back = lies / 0.58 if lies < 0.58 else 1 - ease((lies - 0.58) / 0.42)
    p.leg('R', (-0.175, 0.10 + planted * back, J['footR'][2] + 0.045), 24, -62, 0.75)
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


def mix(a, b, t):
    """Part of the way from one pose to another."""
    p = Pose()
    for n in NAMES:
        d = a.local[n].T @ b.local[n]
        axis = np.array([d[2, 1] - d[1, 2], d[0, 2] - d[2, 0], d[1, 0] - d[0, 1]])
        size = np.linalg.norm(axis)
        angle = math.atan2(size / 2, (np.trace(d) - 1) / 2)
        p.local[n] = a.local[n] if size < 1e-9 else a.local[n] @ rotation(axis / size, angle * t)
    p.lift = a.lift + (b.lift - a.lift) * t
    return p


def planted(p, stood):
    """Keeps the feet where they stand in another pose, however the body moves over them."""
    for s, out, knee in (('L', 10, 0.22), ('R', -24, 0.35)):
        foot = stood.world('foot' + s)
        p.leg(s, stood.at('foot' + s), 0, out, knee)
        p.face('foot' + s, foot)
    return p


def chase(t):
    """Comes on as fast as its stiff legs will carry it, leaning into it, both arms out for what it is after."""
    p = Pose()
    beat = math.cos(4 * math.pi * (t - 0.28))
    p.lift = np.array([0.038 * wave(t, -0.02), -0.03, -0.098 + 0.022 * beat])
    p.local['hips'] = turn(10, -5 * wave(t), 9 * wave(t, 0.28))
    p.local['belly'] = turn(8 + 2 * wave(t, 0.1, 2), 4 * wave(t), -4 * wave(t, 0.28))
    p.local['chest'] = turn(9 + 3 * wave(t, 0.15, 2), 5 * wave(t, -0.04), -8 * wave(t, 0.28))
    p.local['neck'] = turn(-2 + 2 * wave(t, 0.05, 2), 3 + 3 * wave(t, -0.12), 3 * wave(t, 0.2))
    p.local['head'] = turn(-24 + 3 * wave(t, -0.05, 2), 8 + 5 * wave(t, -0.16), 3 * wave(t, 0.12))
    p.local['jaw'] = turn(11 + 4 * wave(t, 0.3, 2))
    p.local['collarL'] = turn(0, -9 + 3 * wave(t, 0.1), -13)
    p.local['collarR'] = turn(0, 8 + 3 * wave(t, 0.1), 11)
    g = wave(t, 0.2)
    p.arm('L', (0.30, -0.97, -0.20 + 0.10 * g), (0.00, -0.95, 0.22 + 0.14 * g), (-18 + 10 * wave(t, 0.5), 0, 6), 35)
    g = wave(t, -0.25)
    p.arm('R', (-0.34, -0.90, -0.40 + 0.10 * g), (-0.06, -0.96, 0.12 + 0.14 * g), (-14 + 10 * wave(t), 0, -6), -35)

    def foot(s, phase, stay, high, out, x, knee):
        stride = SPEED['Chase'] * stay * SECONDS['Chase']
        q = (t - phase) % 1
        if q < stay:
            u = q / stay
            y = -stride * (0.5 - u)
            up = 0.075 * ease((u - 0.70) / 0.30)  # up on to its toes as it leaves
            toe = -8 * (1 - ease(u / 0.16)) + 30 * ease((u - 0.70) / 0.30)
        else:
            u = (q - stay) / (1 - stay)
            y = stride * (0.5 - ease(u))
            up = 0.075 * (1 - ease(u / 0.6)) + high * math.sin(math.pi * u)
            toe = 30 * (1 - ease(u / 0.6)) - 8 * ease((u - 0.6) / 0.4)
        p.leg(s, (x, y, J['foot' + s][2] + up), toe, out, knee)

    foot('L', 0, 0.56, 0.075, 8, 0.140, 0.15)
    foot('R', 0.50, 0.60, 0.035, -18, -0.145, 0.25)
    return p


def reach(t):
    """Has somebody in front of it: leans in with both arms out, and snatches with one hand after the other."""
    p = Pose()

    def snatch(at):
        u = (t - at) % 1  # out fast, then drawn back
        return ease(u / 0.18) if u < 0.18 else 1 - ease((u - 0.18) / 0.55)

    left, right = snatch(0.0), snatch(0.50)
    both = left + right
    p.lift = np.array([0.020 * (left - right), -0.050 - 0.040 * both, -0.055 - 0.008 * both])
    p.local['hips'] = turn(8 + 2 * both, 0, 6 * (right - left))
    p.local['belly'] = turn(7 + 3 * both, 3 * (right - left), 4 * (right - left))
    p.local['chest'] = turn(6 + 4 * both, 3 * (right - left), 9 * (right - left))
    p.local['neck'] = turn(4 + 3 * both, 4 + 3 * wave(t, 0.2), -3 * (right - left))
    p.local['head'] = turn(-20 - 4 * both, 7 * (left - right) + 5, 5 * (left - right))
    p.local['jaw'] = turn(10 + 8 * wave(t, 0.1, 2))
    for s, k, out in (('L', 1, left), ('R', -1, right)):
        p.local['collar' + s] = turn(0, -k * (8 + 5 * out), -k * (8 + 12 * out))
        upper = np.array([k * 0.46, -0.80, -0.34]) * (1 - out) + np.array([k * 0.20, -0.98, 0.04]) * out
        lower = np.array([-k * 0.20, -0.82, 0.52]) * (1 - out) + np.array([-k * 0.16, -0.99, 0.08]) * out
        p.arm(s, upper, lower, (-26 + 44 * out, 0, k * 8), k * (45 - 20 * out))
    p.leg('L', (0.160, -0.180, J['footL'][2]), out=10)
    p.leg('R', (-0.170, 0.160, J['footR'][2] + 0.012), 10, -22, 0.25)
    return p


# The hits that don't kill: the part struck is knocked back and rings, the foot
# on that side steps back to catch the weight, and it comes forward again to
# where walking goes on. A shot barely moves a body as a whole (a shotgun gives
# one of 80 kg less than 0.2 m/s), so it is the part that goes, not the whole.
def kick(t, at=0.0, rise=0.05, ring=0.30):
    """A jolt: nothing, then quickly as far as it goes, then back past and still."""
    u = t - at
    if u <= 0:
        return 0.0
    if u < rise:
        return math.sin(math.pi / 2 * u / rise)
    u -= rise
    return math.exp(-u / ring * 2.2) * math.cos(u / ring * 2.6)


HIT_SECONDS = 0.9


def snap(t, hold, gone):
    """All the way in two frames or so, held until hold, and nothing again at gone."""
    return ease(t / 0.048) * (1 - ease((t - hold) / (gone - hold)))


def hit(where):
    """Struck on 'left', 'right' or the middle of the chest, from mid-stride."""
    k = {'left': 1, 'right': -1, 'middle': 0}[where]
    # The foot on the struck side goes back first, and the other after it.
    first, second = ('R', 'L') if where == 'right' else ('L', 'R')

    def between(t, a, b):
        return ease((t - a) / (b - a))

    def at(t):
        t *= HIT_SECONDS
        stood = walk(0)
        p = mix(stood, stood, 0)
        # The part struck is there by the second frame, stays a moment, and comes back.
        j = snap(t, 0.16, 0.62)
        # The head is left where it was, then whips after.
        lag = snap(t, 0.04, 0.12)
        whip = between(t, 0.05, 0.14) * (1 - between(t, 0.22, 0.62))
        # The arms are flung a moment behind.
        late = between(t, 0.0, 0.12) * (1 - between(t, 0.24, 0.70))
        more = lambda n, x=0, y=0, z=0: p.local.__setitem__(n, turn(x, y, z) @ p.local[n])
        if k:
            more('hips', -6 * j, 0, 10 * k * j)
            more('belly', -10 * j, -8 * k * j, 16 * k * j)
            more('chest', -14 * j, -10 * k * j, 20 * k * j)
            more('collar' + first, 0, -14 * k * j, 16 * k * j)
        else:
            more('hips', -12 * j)
            more('belly', -15 * j)
            more('chest', -18 * j)
            more('collarL', 0, 0, 22 * j)
            more('collarR', 0, 0, -22 * j)
        more('neck', 18 * lag - 22 * whip, 8 * k * lag, -16 * k * lag)
        more('head', 22 * lag - 24 * whip, 10 * k * lag, -20 * k * lag)
        more('jaw', 18 * j)
        # Two steps back under the weight, a moment there, then on again.
        back = {first: between(t, 0.04, 0.22), second: between(t, 0.22, 0.44)}
        again = {first: between(t, 0.50, 0.70), second: between(t, 0.70, 0.90)}
        up = lambda a, b: math.sin(math.pi * min(1, max(0, (t - a) / (b - a))))
        high = {first: up(0.04, 0.22) + up(0.50, 0.70), second: up(0.22, 0.44) + up(0.70, 0.90)}
        gone = between(t, 0.0, 0.36) * (1 - between(t, 0.50, HIT_SECONDS))
        jolt = between(t, 0.0, 0.05) * (1 - between(t, 0.05, 0.30))
        p.lift = stood.lift + np.array([-0.030 * k * gone, 0.500 * gone + 0.060 * jolt, -0.070 * gone])
        # Throws its weight forward to come on.
        come = between(t, 0.46, 0.62) * (1 - between(t, 0.70, HIT_SECONDS))
        more('belly', 8 * come)
        more('chest', 7 * come)
        for s, knee in (('L', 0.22), ('R', 0.35)):
            was = stood.world('foot' + s)
            to = stood.at('foot' + s).copy()
            gone_by = back[s] - again[s]
            far = 0.54 if s == first else 0.50
            to = to + np.array([0.05 * (1 if s == 'L' else -1) * gone_by, far * gone_by, 0.075 * high[s]])
            p.leg(s, to, 0, 10 if s == 'L' else -24, knee)
            p.face('foot' + s, turn(18 * high[s]) @ was)
        # Arms fly after the part that carries them, out and back; the struck one
        # furthest. Lowered by as much as the trunk has tipped, so none goes up
        # over the head.
        for s, sign in (('L', 1), ('R', -1)):
            out, down = (55, 55) if not k else (80, 52 if sign < 0 else 80) if k == sign else (12, 48)
            # Left pointing where they were as the trunk turns, then flung after it.
            more('arm' + s, down * snap(t, 0.20, 0.70), 0, sign * out * late - 36 * k * (j - late))
            more('forearm' + s, 14 * late)
        return p

    return at


# The falls are simulated (ragdoll.py): each starts in the pose and at the speed
# it was moving, takes the shot, and lets its muscles go. A spring of so many
# newton metres a radian holds each joint; about 400 at hips and knees is enough
# to stand, and 2 is a body with nobody in it.
BODY = None  # set by animate.py, which has the model
FALL_SECONDS = 1.4
FALL_FRAMES = 36
SETTLING, SETTLED = 0.95, 1.25
SPARE = math.radians(8)


def fading(k, over, start=0.0, rest=2.0):
    """A muscle of strength k that lets go, from start, over so many seconds."""
    return lambda t: k if t < start else rest + (k - rest) * max(0.0, 1 - (t - start) / over) ** 2


def bent(n, degrees):
    """A turn of one joint, to pull it towards."""
    s = 1 if n.endswith('L') else -1
    if n.startswith('shin'):
        return turn(degrees)
    if n.startswith('forearm'):
        axis, was = BODY.limits.elbow[n[-1]]
        return rotation(axis, math.radians(degrees) - was)
    if n.startswith('thigh'):
        return turn(-degrees[0], -s * degrees[1])
    return turn(*degrees)


def simulate(start, speed, muscles, blows=(), shove=None, thrown=None, jolt=(), seconds=FALL_SECONDS):
    """A fall from the pose start(0), which was coming on at speed m/s."""
    pose, later = start[0](0), start[0](0.01)
    over = 0.01 * start[1]
    at = {n: pose.at(n) for n in NAMES}
    turns = {n: pose.world(n) for n in NAMES}
    moving = {n: (later.at(n) - at[n]) / over + np.array([0, -speed, 0]) for n in NAMES}
    turning = {n: ragdoll.log(later.world(n) @ turns[n].T) / over for n in NAMES}
    if thrown:
        # What the blow sends off, each part at its own speed (m/s back and up),
        # so what it didn't reach is left behind, and tipping over backwards.
        speeds, tip = thrown
        for n in NAMES:
            back, up = speeds.get(n.rstrip('LR'), (0, 0))
            moving[n] = np.array([0.0, back, up])
            turning[n] = np.array([-tip if back else 0, 0, 0])
    sim = ragdoll.Fall(BODY, FLOOR)
    sim.start(at, turns, moving, turning)
    quiet = lambda n: (lambda t: 2.0, None)

    def of(t, n):
        k, to = muscles.get(n) or muscles.get(n.rstrip('LR')) or (lambda t: 2.0, None)
        to = to(t) if callable(to) else to
        if to is not None and not isinstance(to, np.ndarray):
            to = bent(n, to)
        return k(t), to

    # It stops stirring towards the end, and is still for the last of it.
    damp = lambda t: (5.0 + 10.0 * ease((t - 0.7) / 0.4), 40.0 * ease((t - 1.0) / 0.3))
    hits = [(when, part, np.array(point, float), np.array(p, float)) for when, part, point, p in blows]
    frames = round(FALL_FRAMES * seconds / FALL_SECONDS)
    poses = []
    for where, faced in sim.run(seconds, frames, of, hits, damp, push=shove):
        p = Pose()
        for n in NAMES:
            if n == 'hips':
                p.local[n] = faced[n]
            elif n in faced:
                p.face(n, faced[n])
            else:
                p.local[n] = pose.local[n]
        p.local['jaw'] = turn(4 + 14 * ease(len(poses) / 8))
        p.lift = where['hips'] - J['hips']
        # A turn that is there on the first frame: the simulation alone takes a
        # tenth of a second and more to move anything that can be seen.
        much = snap(FALL_SECONDS * len(poses) / FALL_FRAMES, 0.10, 0.36)
        for n, degrees in jolt:
            p.local[n] = turn(*(much * np.atleast_1d(degrees))) @ p.local[n]
        jointed_right(p, FALL_SECONDS * len(poses) / FALL_FRAMES)
        poses.append(p)
    return settled(poses)


def jointed_right(p, t):
    """
    The simulation lets a joint give under a hard landing. More than SPARE past
    its end is taken back, once the fall has had time to leave the pose it began
    in (those are posed by eye, and bend some joints further).
    """
    much = ease((t - 0.1) / 0.4)
    for n in ragdoll.PARTS:  # each after the one it hangs from
        above = ragdoll.above(n)
        if not above:
            continue
        r = p.world(above).T @ p.world(n)
        back = ragdoll.log(BODY.limits.clamp(n, r) @ r.T)
        size = math.sqrt(back @ back)
        if size > SPARE:
            p.face(n, p.world(above) @ ragdoll.spin(back * (much * (size - SPARE) / size)) @ r)


def settled(poses):
    """
    Comes to rest: from SETTLING each pose goes less of the way to where the
    simulation has it, and from SETTLED on nothing moves. Without this a slack
    foot can go on stirring against its neighbour.
    """
    at = lambda k: FALL_SECONDS * k / FALL_FRAMES
    for k in range(1, len(poses)):
        keep = 1 - ease((at(k) - SETTLING) / (SETTLED - SETTLING))
        was, p = poses[k - 1], poses[k]
        for n, r in p.local.items():
            p.local[n] = ragdoll.spin(ragdoll.log(r @ was.local[n].T) * keep) @ was.local[n]
        p.lift = was.lift + (p.lift - was.lift) * keep
    return poses


# A muscle far weaker than the body's weight doesn't hold anything up. It only
# says which way a joint folds as it gives.
def fall_legs():
    """Stopped, or hit low: the legs give way and it folds down on itself."""
    return simulate(
        (walk, SECONDS['Walk']),
        0.0,
        {
            'shin': (fading(22, 0.5), 140),
            'thigh': (fading(45, 0.45), (8, 4)),
            'belly': (fading(90, 0.45, 0.15), (25, 0, 0)),
            'chest': (fading(90, 0.45, 0.15), (15, 0, 0)),
            'neck': (fading(20, 0.4), (30, 0, 0)),
            'head': (fading(12, 0.4), (20, 0, 0)),
            'arm': (fading(18, 0.3), None),
            'forearm': (fading(6, 0.4), 30),
        },
        [(0.0, 'chest', (0, -0.1, 0.1), (0, 16, 0))],
        jolt=(('belly', 14), ('chest', 8), ('head', 14)),
        shove=sink(220, 0.25, shoved([('hips', (-150, -220, 0), 0.05, 0.45), ('chest', (-190, -190, 0), 0.15, 0.7), ('chest~', (0, -45, 0), 0.2, 0.75)])),
    )


def shoved(pushes):
    """Pushes of the body's own: (part, newtons, from, to), each swelling and dying."""

    def push(t):
        out = {}
        for n, f, begin, end in pushes:
            if begin < t < end:
                out[n] = out.get(n, 0) + np.array(f, float) * math.sin(math.pi * (t - begin) / (end - begin))
        return out

    return push


def sink(newtons, seconds, more=None):
    """The legs don't only stop holding: they snatch the body down, hard and short."""

    def push(t):
        out = dict(more(t)) if more else {}
        if t < seconds:
            out['hips'] = out.get('hips', 0) + np.array([0, 0, -newtons])
        return out

    return push


def fall_chest():
    """Coming on, and hit in the chest: stopped short, down on its knees, and then over on its face."""

    return simulate(
        (chase, SECONDS['Chase']),
        SPEED['Chase'],
        {
            'shin': (fading(380, 0.25, 0.45), 78),
            'thigh': (fading(400, 0.3, 0.5), (0, 5)),
            'foot': (fading(6, 0.5), (25, 0, 0)),
            'belly': (fading(400, 0.3, 0.5), (0, 0, 0)),
            'chest': (fading(400, 0.3, 0.5), (-8, 0, 0)),
            'neck': (fading(30, 0.6), (-10, 0, 0)),
            'head': (fading(20, 0.6), (-8, 0, 0)),
            'arm': (fading(15, 0.35), None),
            'forearm': (fading(6, 0.5), 25),
        },
        [(0.0, 'chest', (0, -0.1, 0.1), (0, 20, 0))],
        jolt=(('belly', -10), ('chest', -16), ('head', 14)),
        shove=sink(150, 0.2, shoved([('hips', (0, -150, 0), 0.0, 0.3), ('chest', (0, -240, 0), 0.3, 0.85), ('head', (0, -30, 0), 0.35, 0.85)])),
    )


def fall_shoulder(where):
    """Hit in one shoulder: it is wrenched round that way, and goes down on that side."""
    k = 1 if where == 'left' else -1
    near, far = ('L', 'R') if k > 0 else ('R', 'L')

    # The body's own start away from the blow, which a shot alone is too light to
    # give: round at the shoulders, and over towards the side that was struck.
    wrench = shoved([
        ('chest', (0, 140, 0), 0.0, 0.22),
        ('arm' + near, (30 * k, 40, 0), 0.0, 0.22),
        ('arm' + far, (0, -80, 0), 0.0, 0.22),
        ('hips', (110 * k, -20, 0), 0.0, 0.4),
        ('chest', (80 * k, 0, 0), 0.2, 0.6),
        # Round (about the upright) and over on to that side.
        ('chest~', (0, 55 * k, 35 * k), 0.05, 0.7),
        ('hips~', (0, 55 * k, 20 * k), 0.15, 0.75),
    ])

    return simulate(
        (walk, SECONDS['Walk']),
        SPEED['Walk'],
        {
            'shin' + near: (fading(14, 0.25), 90),
            'shin' + far: (fading(90, 0.4, 0.15), 40),
            'thigh' + near: (fading(30, 0.3), (25, 5)),
            'thigh' + far: (fading(90, 0.4, 0.1), (5, 8)),
            'belly': (fading(90, 0.5, 0.2), (4, 0, 14 * k)),
            'chest': (fading(90, 0.5, 0.2), (0, 0, 22 * k)),
            'neck': (fading(20, 0.6), None),
            'head': (fading(12, 0.6), None),
            'arm': (fading(12, 0.4), None),
            'forearm': (fading(5, 0.4), 35),
        },
        [(0.0, 'chest', (0.2 * k, -0.05, 0.14), (0, 24, 0))],
        shove=sink(120, 0.2, wrench),
        jolt=(('belly', (-6, 0, 10 * k)), ('chest', (-10, 0, 20 * k)), ('head', (12, 0, -14 * k))),
    )


def fall_head():
    """Hit in the head: it snaps back, everything goes at once, and it drops where it is."""
    down = [(n + s, (0, 0, -f), 0.05, 0.6) for s in 'LR' for n, f in (('forearm', 30), ('hand', 10))]
    return simulate(
        (walk, SECONDS['Walk']),
        SPEED['Walk'] * 0.5,
        {
            'shin': (lambda t: 18.0 if t < 0.4 else 3.0, 140),
            'thigh': (lambda t: 14.0 if t < 0.4 else 3.0, (0, 8)),
            'belly': (lambda t: 10.0, (25, 0, 0)),
            'chest': (lambda t: 10.0, (15, 0, 0)),
            'arm': (fading(4, 0.2), None),
        },
        [(0.0, 'head', (0, -0.08, 0.06), (0, 12, 0))],
        sink(230, 0.25, shoved([('hips', (40, -330, 0), 0.0, 0.35), ('chest', (70, -240, 0), 0.15, 0.65)] + down)),
        jolt=(('neck', -30), ('head', -28), ('chest', -12)),
    )


def fall_back():
    """
    Killed from close by: off its feet and back about a metre, onto its back. No
    shot does this to a real body. The owner wants the blow felt, as in the games
    that do it, and nothing is thrown further than that.
    """
    return simulate(
        (walk, SECONDS['Walk']),
        0.0,
        {
            'shin': (fading(30, 0.5), 45),
            'thigh': (fading(50, 1.11), (15, 8)),
            'belly': (fading(200, 1.11), (0, 0, 0)),
            'chest': (fading(200, 1.11), (0, 0, 0)),
            'neck': (fading(45, 1.11), (20, 0, 0)),
            'head': (fading(25, 1.11), (15, 0, 0)),
            'arm': (fading(3, 0.3), None),
            'forearm': (fading(2, 0.3), 20),
        },
        # The chest first and hardest (m/s back, m/s up); the head, the legs and
        # last the arms follow. Tried over and over until it landed flat.
        thrown=(
            {
                'chest': (4.38, 0.91), 'belly': (3.57, 0.91), 'hips': (2.76, 0.91), 'neck': (3.5, 0.91),
                'head': (3.07, 0.73), 'thigh': (1.24, 0.73), 'shin': (0.62, 0.46), 'foot': (0.3, 0.3),
            },
            1.57,
        ),
        jolt=(('belly', 12), ('chest', 16), ('neck', 16)),
    )


FALLS = {
    'FallLegs': fall_legs,
    'FallChest': fall_chest,
    'FallLeft': lambda: fall_shoulder('left'),
    'FallRight': lambda: fall_shoulder('right'),
    'FallHead': fall_head,
    'FallBack': fall_back,
}
baked = {}


def fall(name):
    def at(t):
        if name not in baked:
            baked[name] = FALLS[name]()
        return baked[name][round(t * FALL_FRAMES)]

    return at


# Each one's poses, how many seconds it lasts, how many poses to keep, and
# whether it goes round and round or is done once.
CLIPS = {
    'Idle': (idle, 2.4, 24, True),
    'Walk': (walk, SECONDS['Walk'], 24, True),
    'Drag': (drag, SECONDS['Drag'], 22, True),
    'Listen': (listen, 5.2, 44, True),
    'Pound': (pound, 1.7, 24, True),
    'Chase': (chase, SECONDS['Chase'], 20, True),
    'Reach': (reach, 1.6, 24, True),
    'Hit': (hit('middle'), HIT_SECONDS, 27, False),
    'HitLeft': (hit('left'), HIT_SECONDS, 27, False),
    'HitRight': (hit('right'), HIT_SECONDS, 27, False),
    **{n: (fall(n), FALL_SECONDS, FALL_FRAMES, False) for n in FALLS},
}
