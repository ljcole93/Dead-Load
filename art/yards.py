# Builds what stands out of doors: the fuel yard's machines, the gate yard's,
# the gate, the lamps and the fittings on the outside walls.
#
#   python art/yards.py
#
# Needs Blender's own Python package (pip install bpy==5.3.1). The game never
# runs this. Every design is invented. Each machine is made to the size it has in
# src/data/map.json and stays inside that box, because the box is what the player
# walks into. What goes on a wall is made facing south, with its back at z 0.
import json
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from parts import DARK, EAST, KERB, MOTOR, NORTH, PIPE, ROOT, SOUTH, STEEL, UP, WEST, WORN, Plates, flange, make_room
from shapes import Model

# The fuel is waste wood: broken pallets, offcuts and chips. Wet wood is darker.
DRY = (0.33, 0.24, 0.14)
DRY_PALE = (0.46, 0.37, 0.25)
WET = (0.140, 0.090, 0.046)
WET_PALE = (0.215, 0.145, 0.078)
CONCRETE = (0.30, 0.29, 0.27)
BRICK = (0.20, 0.175, 0.16)
TANK = (0.19, 0.23, 0.235)
PORCELAIN = (0.34, 0.33, 0.29)
RUBBER = (0.02, 0.022, 0.024)
GALVANIZED = (0.33, 0.35, 0.355)
GLASS = (0.012, 0.018, 0.028)
FRAME = (0.11, 0.125, 0.13)
WATER = (0.012, 0.022, 0.024)

with open(os.path.join(ROOT, 'src/data/yards.json')) as f:
    PLAN = json.load(f)
PLATES = Plates('yards.json')


def heap(name, w, h, d, tint, pale, material, seed, puddle=False):
    """A tipped load of broken wood: a lumpy mound of chips with boards sticking out of it."""
    m = Model(name)
    r = random.Random(seed)
    n = 18
    lumps = [[r.random() for _ in range(n + 1)] for _ in range(n + 1)]

    def height(i, j):
        u, v = i / n * 2 - 1, j / n * 2 - 1
        # Rounded at the corners, and highest a little off the middle.
        out = (abs(u - 0.05) ** 2.4 + abs(v + 0.08) ** 2.4) ** (1 / 2.4)
        if out >= 1:
            return 0.0
        return (h - 0.16) * (1 - out) ** 0.8 * (0.8 + 0.34 * lumps[i][j])

    def point(i, j):
        return (-w / 2 + w * i / n, height(i, j), -d / 2 + d * j / n)

    for i in range(n):
        for j in range(n):
            a, b, c, e = point(i, j), point(i, j + 1), point(i + 1, j + 1), point(i + 1, j)
            if max(a[1], b[1], c[1], e[1]) == 0:
                continue
            shade = 0.75 + 0.5 * r.random()
            paint = tuple(v * shade for v in tint)
            m.face([a, b, c], paint, material)
            m.face([a, c, e], paint, material)

    def board(at, turn, tip, long, wide, thick, paint):
        ux, uz = math.cos(turn) * math.cos(tip), math.sin(turn) * math.cos(tip)
        uy = math.sin(tip)
        side = (-math.sin(turn) * wide / 2, 0, math.cos(turn) * wide / 2)
        ends = [(at[0] + s * ux * long / 2, at[1] + s * uy * long / 2, at[2] + s * uz * long / 2) for s in (-1, 1)]
        low = [(e[0] + s * side[0], e[1], e[2] + s * side[2]) for e, s in ((ends[0], -1), (ends[0], 1), (ends[1], 1), (ends[1], -1))]
        high = [(p[0], p[1] + thick, p[2]) for p in low]
        # Kept inside the box that the player walks into.
        keep = lambda p: (max(-w / 2, min(w / 2, p[0])), max(0.005, min(h, p[1])), max(-d / 2, min(d / 2, p[2])))
        low, high = [keep(p) for p in low], [keep(p) for p in high]
        m.face([high[0], high[1], high[2], high[3]], paint, material)
        for i in range(4):
            j = (i + 1) % 4
            m.face([low[i], low[j], high[j], high[i]], paint, material)

    for k in range(90):
        i, j = r.randrange(2, n - 1), r.randrange(2, n - 1)
        x, y, z = point(i, j)
        if y == 0 and r.random() < 0.6:
            y = 0.01
        paint = tuple(v * (0.6 + 0.7 * r.random()) for v in (pale if k % 3 == 0 else tint))
        board((x, y + 0.02, z), r.random() * math.tau, (r.random() - 0.5) * 0.9, 0.35 + r.random() * 0.75, 0.07 + r.random() * 0.08, 0.025, paint)
    # A few pallets still hold together, lying on the slope.
    for x, z, turn, tip in ((-1.25, 0.9, 0.5, 0.35), (1.15, -1.0, 2.3, -0.3), (0.5, 1.5, 1.4, 0.15)):
        i, j = round((x / w + 0.5) * n), round((z / d + 0.5) * n)
        y = height(i, j) + 0.03
        paint = tuple(v * 0.9 for v in pale)
        for s in range(4):
            off = -0.33 + s * 0.22
            board((x - math.sin(turn) * off, y + 0.05, z + math.cos(turn) * off), turn, tip, 1.0, 0.11, 0.022, paint)
        for s in (-0.4, 0, 0.4):
            board((x + math.cos(turn) * s, y + s * math.sin(tip), z + math.sin(turn) * s), turn + math.pi / 2, 0, 0.8, 0.09, 0.045, paint)
    if puddle:
        for x, z, rx, rz in ((-1.7, -1.75, 0.65, 0.45), (1.75, 1.7, 0.55, 0.6), (-1.9, 1.5, 0.35, 0.5)):
            ring = [(x + math.cos(a) * rx * (0.8 + 0.3 * r.random()), 0.012, z - math.sin(a) * rz * (0.8 + 0.3 * r.random())) for a in (math.tau * i / 9 for i in range(9))]
            m.face(ring, WATER, 'water')
    return m


def dry_pile(name, w, h, d, bottom):
    return heap(name, w, h, d, DRY, DRY_PALE, 'chips', 11)


def wet_pile(name, w, h, d, bottom):
    return heap(name, w, h, d, WET, WET_PALE, 'wet', 23, puddle=True)


def conveyor(name, w, h, d, bottom):
    """The belt along the yard, or the drive it tips onto."""
    m = Model(name)
    r = random.Random(5)
    if w > 2:
        # A hopper over the foot of the raised belt, with the motor beside it.
        m.box((-1.45, 0, -0.95), (1.45, 0.12, 0.95), CONCRETE, 'concrete', bevel=0.02)
        for x in (-1.3, 0.2):
            for z in (-0.82, 0.82):
                m.box((x - 0.05, 0.12, z - 0.05), (x + 0.05, 1.0, z + 0.05), STEEL)
        top = [(-1.42, 1.77, -0.97), (-1.42, 1.77, 0.97), (0.32, 1.77, 0.97), (0.32, 1.77, -0.97)]
        low = [(-1.0, 0.75, -0.55), (-1.0, 0.75, 0.55), (-0.1, 0.75, 0.55), (-0.1, 0.75, -0.55)]
        for i in range(4):
            j = (i + 1) % 4
            m.face([low[i], low[j], top[j], top[i]], TANK)
            m.face([top[i], top[j], low[j], low[i]], DARK)
        m.face(list(reversed(low)), DARK)
        for i in range(4):
            m.tube([top[i], top[(i + 1) % 4]], 0.025, STEEL, sides=4, caps=False)
        for k in range(26):
            x, z = -1.2 + r.random() * 1.3, -0.75 + r.random() * 1.5
            m.box((x - 0.09, 1.55, z - 0.03), (x + 0.09, 1.6 + r.random() * 0.1, z + 0.03), tuple(v * (0.7 + 0.6 * r.random()) for v in DRY), 'chips')
        m.box((-1.08, 1.5, -0.83), (-0.0, 1.55, 0.83), tuple(v * 0.6 for v in DRY), 'chips', skip='bottom')
        m.box((0.45, 0.12, -0.45), (1.42, 0.4, 0.45), STEEL, bevel=0.02)
        m.box((0.55, 0.4, -0.35), (0.95, 0.8, 0.35), TANK, bevel=0.03)
        m.tube([(0.95, 0.6, 0), (1.35, 0.6, 0)], 0.22, MOTOR, sides=12)
        for x in (1.02, 1.1, 1.18, 1.26):
            m.tube([(x, 0.6, 0), (x + 0.025, 0.6, 0)], 0.245, MOTOR, sides=12, caps=False)
        # The hopper's sides slope, so the name has a flat board between the legs.
        PLATES.plate(m, (-0.55, 0.55, 0.9), SOUTH, 0.9, 'Fuel conveyor|CV-1|Fed from MCC1', flat=True, board=1.46)
        return m
    half = d / 2
    for z in [-half + 0.25 + i * (d - 0.5) / 5 for i in range(6)]:
        for x in (-0.42, 0.42):
            m.box((x - 0.03, 0, z - 0.03), (x + 0.03, 0.78, z + 0.03), STEEL)
            m.box((x - 0.07, 0, z - 0.07), (x + 0.07, 0.02, z + 0.07), STEEL, skip='bottom')
        m.box((-0.42, 0.35, z - 0.02), (0.42, 0.41, z + 0.02), STEEL, skip='east west')
    for x in (-0.47, 0.43):
        m.box((x, 0.72, -half + 0.05), (x + 0.04, 0.9, half - 0.05), TANK, step=1.5)
    for i in range(13):
        z = -half + 0.3 + i * (d - 0.6) / 12
        m.tube([(-0.43, 0.8, z), (0.43, 0.8, z)], 0.045, WORN, sides=6, caps=False)
    # The belt, dished a little, carrying the wood.
    xs, ys = (-0.4, -0.2, 0.2, 0.4), (0.95, 0.86, 0.86, 0.95)
    parts = 9
    for k in range(parts):
        z0, z1 = -half + 0.1 + k * (d - 0.2) / parts, -half + 0.1 + (k + 1) * (d - 0.2) / parts
        for i in range(3):
            m.face([(xs[i], ys[i], z0), (xs[i], ys[i], z1), (xs[i + 1], ys[i + 1], z1), (xs[i + 1], ys[i + 1], z0)], RUBBER)
    for z in (-half + 0.13, half - 0.13):
        m.tube([(-0.44, 0.82, z), (0.44, 0.82, z)], 0.11, STEEL, sides=10)
    for k in range(70):
        z = -half + 0.35 + k * (d - 0.7) / 70
        x, y = (r.random() - 0.5) * 0.45, 0.88 + r.random() * 0.1
        a = r.random() * math.pi
        u, v = math.cos(a) * 0.11, math.sin(a) * 0.11
        paint = tuple(c * (0.7 + 0.7 * r.random()) for c in DRY)
        m.face([(x - u, y, z - v), (x - v * 0.4, y + 0.03, z + u * 0.4), (x + u, y + 0.02, z + v), (x + v * 0.4, y + 0.04, z - u * 0.4)], paint, 'chips')
    return m


def pull_cord(name, w, h, d, bottom):
    """The wire along the belt that stops it. Grey, as red is for alarms."""
    m = Model(name)
    half = d / 2
    posts = [-half + 0.05 + i * (d - 0.1) / 4 for i in range(5)]
    for z in posts:
        m.tube([(0, 0, z), (0, h - 0.08, z)], 0.022, GALVANIZED, sides=6)
        m.box((-0.045, h - 0.14, z - 0.035), (0.045, h - 0.06, z + 0.035), STEEL)
    for a, b in zip(posts, posts[1:]):
        m.tube([(0, h - 0.06, a), (0, h - 0.11, (a + b) / 2), (0, h - 0.06, b)], 0.012, WORN, sides=5, caps=False)
    for z in (posts[0], posts[-1]):
        m.box((-0.048, h - 0.3, z - 0.045), (0.048, h - 0.14, z + 0.045), TANK, bevel=0.008)
    # Signs on the posts, under the wire, facing the side it is reached from.
    for z, sign in zip(posts[1:4], ('May start', 'Emergency stop', 'Conveyor pinch point')):
        PLATES.plate(m, (0.028, 0.78, z), EAST, 0.3, sign, flat=True)
    return m


def stack(name, w, h, d, bottom):
    """The chimney: a lined steel tube on a concrete foot, with a ladder up one side."""
    m = Model(name)
    m.box((-1.5, 0, -1.5), (1.5, 0.3, 1.5), CONCRETE, 'concrete', bevel=0.06)
    ys = [0.3 + i * (h - 0.3) / 9 for i in range(10)]
    radius = lambda y: 1.22 - 0.28 * y / h
    m.tube([(0, y, 0) for y in ys], [radius(y) for y in ys], BRICK, sides=20, caps=False)
    for y in [ys[i] for i in (1, 3, 5, 7)] + [h - 0.25]:
        m.tube([(0, y - 0.05, 0), (0, y + 0.05, 0)], radius(y) + 0.045, STEEL, sides=20, caps=False)
    m.tube([(0, h - 0.2, 0), (0, h, 0)], radius(h) + 0.07, DARK, sides=20, caps=False)
    m.face([(math.cos(a) * radius(h), h - 0.02, -math.sin(a) * radius(h)) for a in (math.tau * i / 20 for i in range(20))], RUBBER)
    # A door at the foot, for raking out what settles.
    m.box((-0.38, 0.3, 1.14), (0.38, 1.35, 1.27), STEEL, bevel=0.015)
    m.panel((0, 0.83, 1.27), SOUTH, 0.6, 0.85, 0.03, TANK)
    m.bolts((0, 0.83, 1.3), SOUTH, 0.3, 8, DARK, size=0.02)
    for x in (-0.2, 0.2):
        m.tube([(1.2 + 0.1, 0.4, x), (radius(h) + 0.1, h - 0.3, x)], 0.022, GALVANIZED, sides=5, caps=False)
    y = 0.6
    while y < h - 0.4:
        out = 1.2 + 0.1 + (radius(h) + 0.1 - 1.3) * (y - 0.4) / (h - 0.7)
        m.tube([(out, y, -0.2), (out, y, 0.2)], 0.012, GALVANIZED, sides=3, caps=False)
        y += 0.36
    return m


def transformer(name, w, h, d, bottom):
    """The main transformer: a tank of oil with its coolers down both sides."""
    m = Model(name)
    m.box((-1.5, 0, -2.0), (1.5, 0.14, 2.0), CONCRETE, 'concrete', bevel=0.03)
    for x in (-0.6, 0.6):
        m.box((x - 0.12, 0.14, -1.45), (x + 0.12, 0.3, 1.45), STEEL)
    m.box((-0.85, 0.3, -1.4), (0.85, 1.75, 1.4), TANK, bevel=0.07)
    m.box((-0.92, 1.72, -1.47), (0.92, 1.8, 1.47), TANK, bevel=0.015)
    for k in range(12):
        m.stud((-0.82 + k * 0.149, 1.8, 1.4), UP, 0.022, DARK)
        m.stud((-0.82 + k * 0.149, 1.8, -1.4), UP, 0.022, DARK)
    for s in (-1, 1):
        for y in (0.5, 1.55):
            m.tube([(s * 0.85, y, -1.05), (s * 1.18, y, -1.05), (s * 1.18, y, 1.05), (s * 0.85, y, 1.05)], 0.05, PIPE, sides=8, caps=False)
        for k in range(11):
            z = -1.0 + k * 0.2
            lo, hi = sorted((s * 0.98, s * 1.42))
            m.box((lo, 0.45, z - 0.022), (hi, 1.6, z + 0.022), TANK, bevel=0.01)
    # The high side's three bushings, and the low side's cable box.
    for z in (-0.85, -0.25, 0.35):
        m.tube([(-0.35, 1.8, z), (-0.35, 1.9, z)], 0.14, STEEL, sides=10)
        for k in range(4):
            y = 1.9 + k * 0.11
            m.tube([(-0.35, y, z), (-0.35, y + 0.05, z), (-0.35, y + 0.11, z)], [0.055, 0.105, 0.055], PORCELAIN, sides=10, caps=False)
        m.tube([(-0.35, 2.34, z), (-0.35, 2.4, z)], 0.03, WORN, sides=6)
    m.box((0.35, 1.8, -1.0), (0.85, 2.1, 0.1), TANK, bevel=0.03)
    # The oil conservator, on brackets at one end.
    for x in (-0.45, 0.45):
        m.box((x - 0.035, 1.8, 0.85), (x + 0.035, 2.0, 0.93), STEEL)
    m.tube([(-0.72, 2.14, 0.9), (0.72, 2.14, 0.9)], 0.22, TANK, sides=14)
    m.tube([(0.2, 1.8, 1.2), (0.2, 2.02, 1.2), (0.2, 2.04, 1.0)], 0.035, PIPE, sides=8, caps=False)
    m.box((-0.45, 0.55, 1.4), (0.45, 1.35, 1.55), STEEL, bevel=0.015)
    PLATES.word(m, (0, 1.19, 1.56), SOUTH, 0.7, 'Main transformer T1|13.8 kV · to town line')
    PLATES.sign(m, (0, 0.81, 1.56), SOUTH, 0.38, 'Keep out 13.8 kV')
    PLATES.sign(m, (0, 1.05, -1.41), NORTH, 0.5, 'Keep out 13.8 kV')
    return m


def firewall(name, w, h, d, bottom):
    """Cast concrete between the transformer and the building."""
    m = Model(name)
    for k in range(3):
        z0 = -3 + k * 2
        m.box((-0.22, 0, z0 + 0.015), (0.22, h - 0.12, z0 + 1.985), CONCRETE, 'concrete', bevel=0.02)
    m.box((-0.18, 0, -3), (0.18, h - 0.12, 3), KERB, 'concrete', skip='top bottom')
    m.box((-0.25, h - 0.12, -3), (0.25, h, 3), KERB, 'concrete', bevel=0.02)
    for x, way in ((-0.222, -1), (0.222, 1)):
        for z in (-2.5, -1.5, -0.5, 0.5, 1.5, 2.5):
            for y in (0.6, 1.8, 3.0):
                m.disc((x, y, z), (way, 0, 0), 0.035, 0.006, DARK, sides=8)
    return m


def basin(m, w, d, h, wall):
    """A concrete tank let into the ground, with a kerb round it."""
    x, z = w / 2, d / 2
    for low, high in (((-x, 0, -z), (x, h, -z + wall)), ((-x, 0, z - wall), (x, h, z)), ((-x, 0, -z + wall), (-x + wall, h, z - wall)), ((x - wall, 0, -z + wall), (x, h, z - wall))):
        m.box(low, high, CONCRETE, 'concrete', bevel=0.025, step=1.0)
    ix, iz = x - wall, z - wall
    m.quad((-ix, h * 0.55, iz), (2 * ix, 0, 0), (0, 0, -2 * iz), WATER, 'water', step=1.5)


def intake(name, w, h, d, bottom):
    """Where the cooling water is drawn from: an open tank with a screen and bars over its pumps' end."""
    m = Model(name)
    basin(m, w, d, h, 0.3)
    # Gratings over the end that the pumps draw from.
    for x in [-4.6 + i * 0.16 for i in range(58)]:
        m.box((x - 0.012, h - 0.045, -1.72), (x + 0.012, h - 0.012, -0.75), GALVANIZED, skip='bottom north south')
    for z in (-1.72, -1.23, -0.75):
        m.box((-4.7, h - 0.07, z - 0.025), (4.7, h - 0.03, z + 0.025), STEEL, skip='bottom')
    # The screen that stops sticks.
    for x in [-4.6 + i * 0.3 for i in range(32)]:
        m.box((x - 0.015, h * 0.3, -0.62), (x + 0.015, h, -0.58), DARK, skip='bottom')
    m.box((-4.7, h - 0.02, -0.65), (4.7, h, -0.55), STEEL)
    PLATES.word(m, (-w / 2 - 0.001, 0.36, -0.9), WEST, 0.6, 'Traveling screens|SC-1|Fed from MCC1', 0.214)
    return m


def pump(name, w, h, d, bottom):
    """A circulating water pump: motor at the back, casing in front, on a steel base."""
    m = Model(name)
    unit = name.split()[3]
    m.box((-0.6, 0, -0.9), (0.6, 0.1, 0.9), CONCRETE, 'concrete', bevel=0.02)
    m.box((-0.45, 0.1, -0.82), (0.45, 0.17, 0.82), STEEL, bevel=0.01)
    for x in (-0.36, 0.36):
        for z in (-0.72, -0.1, 0.72):
            m.stud((x, 0.17, z), UP, 0.025, DARK)
    # The motor lies north of the casing, with cooling ribs along it.
    m.tube([(0, 0.6, -0.55), (0, 0.6, 0.12)], 0.3, MOTOR, sides=16)
    for k in range(7):
        z = -0.48 + k * 0.085
        m.tube([(0, 0.6, z), (0, 0.6, z + 0.028)], 0.335, MOTOR, sides=16, caps=False)
    m.tube([(0, 0.6, -0.72), (0, 0.6, -0.56)], 0.25, DARK, sides=14)
    for x in (-0.24, 0.24):
        m.box((x - 0.05, 0.17, -0.45), (x + 0.05, 0.4, 0.05), MOTOR)
    m.box((0.2, 0.75, -0.3), (0.4, 0.98, -0.05), MOTOR, bevel=0.015)
    m.tube([(0, 0.6, 0.12), (0, 0.6, 0.34)], 0.075, WORN, sides=10, caps=False)
    m.tube([(0, 0.6, 0.15), (0, 0.6, 0.3)], 0.14, GALVANIZED, sides=12, caps=False)
    # The casing, with its foot, its cover bolts and the two flanges that the pipes meet.
    m.tube([(0, 0.6, 0.34), (0, 0.6, 0.62)], 0.42, PIPE, sides=20)
    m.tube([(0, 0.6, 0.3), (0, 0.6, 0.34)], 0.3, PIPE, sides=20)
    m.bolts((0, 0.6, 0.62), SOUTH, 0.36, 10, DARK, size=0.022)
    m.box((-0.2, 0.17, 0.36), (0.2, 0.3, 0.6), PIPE)
    m.tube([(0, 0.4, 0.6), (0, 0.4, 0.82)], 0.2, PIPE, sides=14, caps=False)
    flange(m, (0, 0.4, 0.82), SOUTH, 0.27, thick=0.05)
    m.tube([(0, 0.6, 0.34), (0, 0.6, -0.78)], 0.02, PIPE, sides=5, caps=False)
    flange(m, (0, 0.6, -0.78), NORTH, 0.27, thick=0.05)
    m.tube([(0, 0.95, 0.48), (0, 1.11, 0.48)], 0.03, PIPE, sides=8)
    PLATES.dial(m, (0, 1.11, 0.53), SOUTH, 0.072, 'psi')
    for s, way in ((-1, WEST), (1, EAST)):
        PLATES.plate(m, (s * 0.436, 0.6, 0.47), way, 0.48, f'Circulating water pump {unit}|P-3{unit}|Fed from MCC1')
    return m


def outfall(name, w, h, d, bottom):
    """Where the warm water goes back: a tank with a lip that the pipe pours over."""
    m = Model(name)
    basin(m, w, d, h, 0.25)
    m.box((-0.45, 0, 1.02), (0.45, h * 0.9, 1.25), KERB, 'concrete', bevel=0.02)
    ring = [(math.cos(a) * 0.7, h * 0.55 + 0.004, 0.55 - math.sin(a) * 0.4) for a in (math.tau * i / 12 for i in range(12))]
    m.face(ring, (0.09, 0.11, 0.11), 'water')
    return m


def fill_box(name, w, h, d, bottom):
    """Where the delivery hose goes on for the day tank."""
    m = Model(name)
    for x in (-0.18, 0.18):
        m.box((x - 0.025, 0, -0.04), (x + 0.025, 0.65, 0.04), STEEL)
    m.box((-0.25, 0.65, -0.14), (0.25, 1.3, 0.12), TANK, bevel=0.02)
    m.panel((0, 0.97, 0.12), SOUTH, 0.4, 0.55, 0.02, TANK)
    m.box((0.12, 0.92, 0.14), (0.15, 1.02, 0.15), DARK)
    PLATES.sign(m, (0, 1.07, 0.142), SOUTH, 0.2, 'No open flame')
    PLATES.word(m, (0, 0.81, 0.142), SOUTH, 0.26, 'DIESEL')
    return m


def fence_light(name, w, h, d, bottom):
    """A fence light's post, or the floodlight on top of it."""
    m = Model(name)
    if bottom == 0:
        m.box((-0.125, 0, -0.125), (0.125, 0.12, 0.125), CONCRETE, 'concrete', bevel=0.02)
        m.tube([(0, 0.12, 0), (0, 1.9, 0), (0, h, 0)], [0.085, 0.072, 0.055], GALVANIZED, sides=8, caps=False)
        m.box((-0.05, 0.6, 0.06), (0.05, 0.95, 0.11), STEEL)
        return m
    m.box((-0.06, 0, -0.06), (0.06, 0.12, 0.06), STEEL)
    for x in (-0.16, 0.16):
        m.box((x - 0.14, 0.1, -0.2), (x + 0.14, 0.36, 0.12), STEEL, bevel=0.035)
        m.box((x - 0.15, 0.34, -0.22), (x + 0.15, 0.4, 0.26), STEEL, bevel=0.012)
        for z in (-0.16, -0.1, -0.04):
            m.box((x - 0.11, 0.4 - 0.001, z), (x + 0.11, 0.4, z + 0.02), DARK, skip='bottom')
    return m


def lamp_post(name):
    """A yard lamp's post. The lamp glows under the hood, where the game puts it."""
    m = Model(name)
    m.box((-0.1, 0, -0.1), (0.1, 0.1, 0.1), CONCRETE, 'concrete', bevel=0.015)
    m.tube([(0, 0.1, 0), (0, 1.1, 0), (0, 4.34, 0)], [0.075, 0.062, 0.05], GALVANIZED, sides=8, caps=False)
    m.box((-0.045, 0.7, 0.05), (0.045, 1.0, 0.09), STEEL)
    return m


def lamp_hood(name):
    """The hood over a lamp, about the lamp's middle."""
    m = Model(name)
    top = [(-0.14, 0.2, -0.14), (-0.14, 0.2, 0.14), (0.14, 0.2, 0.14), (0.14, 0.2, -0.14)]
    low = [(-0.26, 0.085, -0.26), (-0.26, 0.085, 0.26), (0.26, 0.085, 0.26), (0.26, 0.085, -0.26)]
    for i in range(4):
        j = (i + 1) % 4
        m.face([low[i], low[j], top[j], top[i]], STEEL)
        m.face([top[i], top[j], low[j], low[i]], DARK)
    m.face(top, STEEL)
    return m


def lamp_arm(name):
    """A bracket holding a lamp out from a wall or post 0.3 m behind it, about the lamp's middle."""
    m = lamp_hood(name)
    m.tube([(0, 0.18, -0.1), (0, 0.3, -0.2), (0, 0.3, -0.28)], 0.025, STEEL, sides=6, caps=False)
    m.box((-0.09, 0.14, -0.3), (0.09, 0.46, -0.26), STEEL, bevel=0.01)
    return m


def gate(name):
    """The shut gate, 4 m of bars between two tall posts, along z."""
    m = Model(name)
    for z in (-2, 2):
        m.box((-0.17, 0, z - 0.17), (0.17, 3.4, z + 0.17), STEEL, bevel=0.025)
        m.box((-0.2, 3.4, z - 0.2), (0.2, 3.48, z + 0.2), DARK, bevel=0.02)
    for side in (-1, 1):
        z0, z1 = sorted((side * 0.03, side * 1.8))
        for y in (0.18, 1.2, 2.34):
            m.box((-0.035, y - 0.045, z0), (0.035, y + 0.045, z1), GALVANIZED, step=1.0)
        for i in range(8):
            z = z0 + 0.03 + i * (z1 - z0 - 0.06) / 7
            m.tube([(0, 0.1, z), (0, 2.42, z)], 0.022, GALVANIZED, sides=5)
        m.tube([(0, 0.25, z0 + 0.03), (0, 2.28, z1 - 0.03)], 0.018, GALVANIZED, sides=4, caps=False)
        for y in (0.45, 2.1):
            m.box((-0.05, y - 0.05, side * 1.78 - 0.07), (0.05, y + 0.05, side * 1.78 + 0.07), DARK)
    # The bar across and its padlock, on the inside.
    m.box((-0.09, 1.08, -0.5), (-0.045, 1.14, 0.5), DARK)
    m.box((-0.12, 0.96, -0.05), (-0.07, 1.06, 0.05), WORN, bevel=0.008)
    return m


def tall_window(name):
    """The outside of the turbine hall's windows: dark glass in a steel frame."""
    m = Model(name)
    wide, tall = 2.2, 3.6
    m.quad((-wide / 2, 0, 0.012), (wide, 0, 0), (0, tall, 0), GLASS, step=1.2)
    for x in (-wide / 2, -wide / 6, wide / 6, wide / 2):
        m.box((x - 0.04, 0, 0), (x + 0.04, tall, 0.06), FRAME, skip='north')
    for k in range(4):
        y = k * tall / 3
        m.box((-wide / 2, y - 0.035, 0), (wide / 2, y + 0.035, 0.05), FRAME, skip='north')
    m.box((-wide / 2 - 0.08, -0.12, 0), (wide / 2 + 0.08, -0.03, 0.1), KERB, 'concrete', bevel=0.012)
    m.box((-wide / 2 - 0.08, tall + 0.03, 0), (wide / 2 + 0.08, tall + 0.14, 0.08), KERB, 'concrete', bevel=0.012)
    return m


def louvre(name):
    """A vent in a wall."""
    m = Model(name)
    m.box((-0.62, 0, 0), (0.62, 0.9, 0.035), STEEL, skip='north')
    for k in range(7):
        y = 0.1 + k * 0.112
        m.face([(-0.54, y, 0.075), (0.54, y, 0.075), (0.54, y + 0.075, 0.037), (-0.54, y + 0.075, 0.037)], GALVANIZED)
        m.face([(-0.54, y - 0.012, 0.036), (0.54, y - 0.012, 0.036), (0.54, y, 0.075), (-0.54, y, 0.075)], DARK)
    for x in (-0.58, 0.58):
        m.box((x - 0.035, 0.03, 0.035), (x + 0.035, 0.87, 0.08), STEEL, skip='north')
    return m


def downpipe(name):
    """Rainwater from the roof, clipped down the wall."""
    m = Model(name)
    m.tube([(0, 11.1, 0.07), (0, 7.5, 0.07), (0, 3.8, 0.07), (0, 0.22, 0.07), (0, 0.06, 0.19)], 0.055, FRAME, sides=6, caps=False)
    for y in (1.2, 3.8, 6.4, 9.0):
        m.box((-0.085, y - 0.025, 0), (0.085, y + 0.025, 0.085), STEEL, skip='north')
    m.box((-0.11, 11.0, 0), (0.11, 11.2, 0.15), FRAME, bevel=0.015)
    return m


def door_frame(name):
    """The steel frame round an outside door, 2 m wide and 2.3 m high."""
    m = Model(name)
    for x in (-1.07, 1.07):
        m.box((x - 0.07, 0, 0), (x + 0.07, 2.44, 0.05), STEEL, skip='north')
    m.box((-1.14, 2.3, 0), (1.14, 2.44, 0.055), STEEL, skip='north')
    # A lip over the door, to shed the rain.
    m.box((-1.2, 2.46, 0), (1.2, 2.51, 0.16), GALVANIZED, skip='north')
    return m


MAKERS = {
    'Dry fuel pile': dry_pile,
    'Wet fuel pile': wet_pile,
    'Conveyor': conveyor,
    'Pull cord': pull_cord,
    'Stack': stack,
    'Main transformer': transformer,
    'Firewall': firewall,
    'Cooling water intake': intake,
    'Circulating water pump A': pump,
    'Circulating water pump B': pump,
    'Warm water outfall': outfall,
    'Fuel fill box': fill_box,
    'Fence light': fence_light,
}

LOOSE = {
    'Lamp post': lamp_post,
    'Lamp hood': lamp_hood,
    'Lamp arm': lamp_arm,
    'Gate': gate,
    'Tall window': tall_window,
    'Louvre': louvre,
    'Downpipe': downpipe,
    'Door frame': door_frame,
}

make_room(None, MAKERS, 'yards.glb', LOOSE, wanted=lambda e: e['name'] in MAKERS)
