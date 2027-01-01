# Builds the boiler house machines as one glTF file.
#
#   python art/boiler_house.py
#
# Needs Blender's own Python package (pip install bpy==5.3.1). The game never
# runs this. Every design is invented. Each machine is made to the size it has in
# src/data/map.json and stays inside that box, because the box is what the player
# walks into.
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from parts import CASING, CHIPS, DARK, EAST, GLASS, GRIP, KERB, LAGGING, MOTOR, NORTH, PIPE, SOOT, SOUTH, STEEL, UP, WEST, WORN, Plates, controller, flange, hatch, make_room, wheel
from shapes import Model


# The gauge faces, signs and names, which the game draws.
PLATES = Plates('boiler-house.json', slim=True)


def painted(m, at, way, wide, name, pins=0.0):
    """A sign or a nameplate on a flat steel back of its own, held off what is behind by pins this long."""
    PLATES.plate(m, at, way, wide, name, pins=pins, flat=True)


# Heights on the casing, in metres from the floor (docs/BOILER.md).
WINDBOX = (0.4, 1.6)
BURNERS = 3.4
OVERFIRE = (4.5, 6.6)  # the secondary and tertiary air ports
# The steel belts that hold the furnace's walls from bulging.
BUCKSTAYS = (1.85, 2.9, 5.5, 7.7, 9.45, 11.1, 12.55)


def port(m, at, way):
    """
    An overfire air port, open: a short nozzle with the dark inside it and the
    lever of its damper turned up. There are many, so each has only the faces that can be seen.
    """
    along = (way[2], 0, -way[0])
    step = lambda out, aside=0, up=0: [p + w * out + u * aside + (up if i == 1 else 0) for i, (p, w, u) in enumerate(zip(at, way, along))]
    for start, end, radius, paint in ((0, 0.04, 0.2, STEEL), (0.04, 0.11, 0.13, WORN)):
        m.tube([step(start), step(end)], radius, paint, sides=8, caps=False)
        turns = [2 * math.pi * i / 8 for i in range(8)]
        m.face([step(end, math.cos(a) * radius, math.sin(a) * radius) for a in turns], SOOT if paint == WORN else paint)
    m.tube([step(0.11), step(0.11, 0, 0.26)], 0.012, GRIP, sides=3, caps=False)


def boiler(name, w, h, d, bottom=0):
    """
    The furnace casing: riveted plate behind steel belts, on a concrete kerb. From
    the bottom: the windbox, the burners on the face that looks at the other half,
    two rows of overfire air ports, and room for the gas to finish burning. Made
    with the aisle to the south; the map turns the other half round.
    """
    if bottom > 0:
        return bridge(name, w, h, d, bottom)
    m = Model(name)
    x, z = w / 2, d / 2
    inset = 0.15
    cx, cz = x - inset, z - inset
    low, high = WINDBOX
    m.box((-cx, 0.25, -cz), (cx, h, cz), CASING, 'plate', step=1.35, skip='top bottom')
    m.box((-x + 0.02, 0, -z + 0.02), (x - 0.02, 0.25, z - 0.02), KERB, bevel=0.03)
    for sx in (-1, 1):
        for sz in (-1, 1):
            lo = sorted((sx * (x - 0.26), sx * (x - 0.005)))
            hi = sorted((sz * (z - 0.26), sz * (z - 0.005)))
            m.box((lo[0], 0.25, hi[0]), (lo[1], h, hi[1]), STEEL, step=2.6, skip='top bottom')
    # The windbox: a deeper band that the primary air is blown into, ribbed against its pressure.
    out = 0.09
    deep = tuple(c * 0.8 for c in CASING)
    for sx, way in ((1, EAST), (-1, WEST)):
        lo, hi = sorted((sx * cx, sx * (cx + out)))
        m.box((lo, low, -cz + 0.12), (hi, high, cz - 0.12), deep, 'plate', step=1.4, skip='bottom')
        for y in (low, high - 0.06):
            a, b = sorted((sx * cx, sx * (cx + out + 0.035)))
            m.box((a, y, -cz + 0.1), (b, y + 0.06, cz - 0.1), STEEL, step=2.4)
        for i in range(5):
            dz = -cz + 0.3 + i * (2 * cz - 0.6) / 4
            a, b = sorted((sx * (cx + out), sx * (cx + out + 0.025)))
            m.box((a, low + 0.06, dz - 0.025), (b, high - 0.06, dz + 0.025), STEEL)
    for sz, way in ((1, SOUTH), (-1, NORTH)):
        lo, hi = sorted((sz * cz, sz * (cz + out)))
        m.box((-cx + 0.12, low, lo), (cx - 0.12, high, hi), deep, 'plate', step=1.4, skip='bottom')
        for y in (low, high - 0.06):
            a, b = sorted((sz * cz, sz * (cz + out + 0.035)))
            m.box((-cx + 0.1, y, a), (cx - 0.1, y + 0.06, b), STEEL, step=2.4)
        for i in range(4):
            dx = -cx + 0.3 + i * (2 * cx - 0.6) / 3
            a, b = sorted((sz * (cz + out), sz * (cz + out + 0.025)))
            m.box((dx - 0.025, low + 0.06, a), (dx + 0.025, high - 0.06, b), STEEL)
    for y in BUCKSTAYS:
        for sx, way in ((1, EAST), (-1, WEST)):
            m.beam((sx * cx, y, -cz + 0.1), (sx * cx, y, cz - 0.1), way, 0.17, inset - 0.01, STEEL)
        for sz, way in ((1, SOUTH), (-1, NORTH)):
            m.beam((-cx + 0.1, y, sz * cz), (cx - 0.1, y, sz * cz), way, 0.17, inset - 0.01, STEEL)
    # Platework: a standing seam between the sheets, clear of the ports.
    for y0, y1 in ((2.99, 4.1), (7.79, 9.36), (9.54, 11.01), (11.19, 12.46)):
        for sx in (-1, 1):
            for dz in (-1.75, 0.65):
                a, b = sorted((sx * cx, sx * (cx + 0.02)))
                m.box((a, y0, dz - 0.02), (b, y1, dz + 0.02), STEEL)
    # Inspection doors on every side, low where the bed is and high up the furnace.
    for sx, way in ((1, EAST), (-1, WEST)):
        for dz in (-2.0, 1.9):
            hatch(m, (sx * cx, 2.32, dz), way, 0.46, 0.46, backed=False)
        hatch(m, (sx * cx, 8.55, -1.1), way, 0.6, 0.6, backed=False, plain=True)
        hatch(m, (sx * cx, 11.8, 1.2), way, 0.6, 0.6, backed=False, plain=True)
    for sz, way in ((1, SOUTH), (-1, NORTH)):
        hatch(m, (-1.7, 2.32, sz * cz), way, 0.46, 0.46, backed=False)
        hatch(m, (1.5, 4.15, sz * cz), way, 0.46, 0.46, backed=False)
        hatch(m, (-0.4, 8.55, sz * cz), way, 0.6, 0.6, backed=False, plain=True)
        hatch(m, (0.9, 11.8, sz * cz), way, 0.46, 0.46, backed=False, plain=True)
    for sx, way in ((1, EAST), (-1, WEST)):
        for y in OVERFIRE:
            for i in range(5):
                port(m, (sx * cx, y, -2.4 + i * 1.2), way)
    # Heads of the bed temperature probes: two over the aisle and one on each side.
    for at, way in (((-0.35, 2.22, cz), SOUTH), ((1.75, 2.22, cz), SOUTH), ((cx + 0.09, 2.08, 0.55), EAST), ((-cx - 0.09, 2.08, -0.55), WEST)):
        # The ones on the sides stand out from the windbox's top.
        base = tuple(p - w * (0.09 if way[0] else 0) for p, w in zip(at, way))
        step = lambda out: tuple(p + w * out for p, w in zip(base, way))
        m.tube([step(0), step(0.08)], 0.028, STEEL, sides=5, caps=False)
        head = step(0.11)
        m.box(tuple(c - 0.04 for c in head), tuple(c + 0.04 for c in head), MOTOR, skip='north' if way == SOUTH else 'west' if way == EAST else 'east')
    # Pipes up the faces, held off by clips, from the windbox to the top.
    for sx in (1, -1):
        for dz, r, paint in ((-0.66, 0.055, LAGGING), (-0.52, 0.035, PIPE), (3.02, 0.055, LAGGING)):
            m.tube([(sx * (cx + r + 0.012), high, dz), (sx * (cx + r + 0.012), h, dz)], r, paint, sides=8, caps=False)
    for sz in (1, -1):
        for dx, r, paint in ((-2.55, 0.055, LAGGING), (-0.85, 0.04, PIPE), (2.35, 0.055, LAGGING)):
            m.tube([(dx, high, sz * (cz + r + 0.012)), (dx, h, sz * (cz + r + 0.012))], r, paint, sides=8, caps=False)
    # A header round the top, where the water walls end.
    for sx in (1, -1):
        m.tube([(sx * (cx + 0.07), 12.15, -cz + 0.3), (sx * (cx + 0.07), 12.15, cz - 0.3)], 0.065, LAGGING, sides=10)
    for sz in (1, -1):
        m.tube([(-cx + 0.3, 12.15, sz * (cz + 0.07)), (cx - 0.3, 12.15, sz * (cz + 0.07))], 0.065, LAGGING, sides=10)
    # What is written on it, between the two lowest belts, where it is read from the floor.
    for sx, way in ((1, EAST), (-1, WEST)):
        painted(m, (sx * (cx + 0.008), 2.32, 0.0), way, 0.5, 'Boiler|B-1')
        painted(m, (sx * (cx + 0.008), 2.32, 1.3 if sx > 0 else 1.1), way, 0.3, 'Hot surface')
    # The end away from the aisle, and the side on it, where the burners are.
    painted(m, (0.7, 2.32, -cz - 0.008), NORTH, 0.3, 'Hot surface')
    painted(m, (1.5, 2.32, -cz - 0.008), NORTH, 0.5, 'Boiler|B-1')
    painted(m, (-1.15, 2.32, cz + 0.008), SOUTH, 0.3, 'Hot surface')
    painted(m, (0.55, 2.32, cz + 0.008), SOUTH, 0.3, 'No open flame')
    painted(m, (1.15, 2.32, cz + 0.008), SOUTH, 0.36, 'DIESEL')
    # A junction box and its conduit, by the low door.
    for sx in (1, -1):
        lo = sorted((sx * cx, sx * (cx + 0.11)))
        m.box((lo[0], 2.0, -1.35), (lo[1], 2.36, -1.03), MOTOR, bevel=0.012)
        m.tube([(sx * (cx + 0.04), 2.36, -1.19), (sx * (cx + 0.04), 4.2, -1.19)], 0.016, WORN, sides=6, caps=False)
    return m


def bridge(name, w, h, d, bottom):
    """The boiler's middle, carried between its two halves over the aisle."""
    m = Model(name)
    x, z = w / 2, d / 2
    inset = 0.15
    cx = x - inset
    m.box((-cx, 0.22, -z), (cx, h, z), CASING, 'plate', step=0.9, skip='top bottom north south')
    # Seen from below: plate between beams, with a drain line slung under it.
    m.quad((-cx, 0.22, -z), (2 * cx, 0, 0), (0, 0, d), (0.36, 0.38, 0.36), 'plate', step=0.7)
    for i in range(6):
        dz = -z + 0.5 + i * (d - 1) / 5
        m.beam((-x + 0.02, 0.22, dz), (x - 0.02, 0.22, dz), (0, -1, 0), 0.16, 0.2, STEEL)
    for sx, out in ((1, EAST), (-1, WEST)):
        for y in (0.35, *(b - bottom for b in BUCKSTAYS if b > bottom)):
            m.beam((sx * cx, y, -z), (sx * cx, y, z), out, 0.17, inset - 0.01, STEEL)
        for y, dz in ((1.6, -2.6), (1.6, 2.6), (3.95, 0), (7.2, -1.8)):
            hatch(m, (sx * cx, y, dz), out, 0.5, 0.5, backed=False, plain=y + bottom > 8)
        m.tube([(sx * (cx + 0.07), 12.15 - bottom, -z), (sx * (cx + 0.07), 12.15 - bottom, z)], 0.065, LAGGING, sides=10, caps=False)
        for dz, r, paint in ((-1.2, 0.055, LAGGING), (1.35, 0.04, PIPE)):
            m.tube([(sx * (cx + r + 0.012), 0.25, dz), (sx * (cx + r + 0.012), h, dz)], r, paint, sides=8, caps=False)
    for dx, r in ((-1.6, 0.05), (1.9, 0.07)):
        m.tube([(dx, 0.08, -z), (dx, 0.08, z)], r, LAGGING, sides=8, caps=False)
    return m


def drum(name, w, h, d, bottom=0):
    """The steam drum in its lagging, on saddles, with the risers coming up into it."""
    m = Model(name)
    r = 0.56
    cy = h - r - 0.03
    end = d / 2
    body = end - 0.42
    ring = [(0, cy, -body + i * (2 * body) / 9) for i in range(10)]
    m.tube(ring, r, LAGGING, sides=22, caps=False)
    for s, way in ((1, SOUTH), (-1, NORTH)):
        dome = [(0, cy, s * (body + 0.33 * math.sin(a))) for a in (0, 0.5, 0.95, 1.3)]
        sizes = [r * math.cos(a) for a in (0, 0.5, 0.95, 1.3)]
        m.tube(dome, sizes, LAGGING, sides=22, caps=True)
        flange(m, (0, cy, s * (body + 0.31)), way, 0.23, STEEL, bolts=10, thick=0.05, sides=16)
        m.tube([(0, cy + 0.13, s * (body + 0.38)), (0, cy + 0.03, s * (body + 0.41)), (0, cy - 0.07, s * (body + 0.38))], 0.012, DARK, sides=5)
    # Bands between the points where its shading is kept, or they would black those out.
    for i in range(9):
        dz = -body + (i + 0.5) * (2 * body) / 9
        m.tube([(0, cy, dz - 0.025), (0, cy, dz + 0.025)], r + 0.012, WORN, sides=22, caps=False)
    for dz in (-3.7, 0.15, 3.7):
        m.box((-0.62, 0, dz - 0.16), (0.62, 0.07, dz + 0.16), STEEL, bevel=0.015)
        m.box((-0.52, 0.07, dz - 0.12), (0.52, 0.3, dz + 0.12), STEEL)
    for i in range(9):
        dz = -4.55 + i * 9.1 / 8
        for s in (-1, 1):
            if s > 0 and any(abs(dz - g) < 0.35 for g in (-3.25, -0.25, 2.75)):
                continue
            m.tube([(s * 0.86, 0, dz), (s * 0.86, 0.3, dz), (s * 0.76, 0.46, dz), (s * 0.5, 0.52, dz)], 0.06, PIPE, sides=7, caps=False)
            m.disc((s * 0.86, 0, dz), UP, 0.1, 0.03, STEEL, sides=8)
    # What is written on it faces the walkway on each side, clear of the bands and the gauges' pipes.
    for at, side, wide, words in ((-1.7, 1, 0.3, 'High pressure steam'), (1.7, 1, 0.3, 'High pressure steam'), (0.565, 1, 0.5, 'Steam drum|D-1'),
                                  (1.7, -1, 0.3, 'High pressure steam'), (-1.7, -1, 0.5, 'Steam drum|D-1'),
                                  (-2.82, 1, 0.42, 'Safety valve|PSV-2'), (3.9, 1, 0.42, 'Safety valve|PSV-3')):
        painted(m, (side * 0.62, cy, at), EAST if side > 0 else WEST, wide, words, pins=0.06)
    # Where the main steam pipe and the two safety valves stand on it.
    for dz, size in ((-4.5, 0.3), (-3.2, 0.2), (2.8, 0.2)):
        m.tube([(0, cy + r - 0.04, dz), (0, h - 0.035, dz)], size * 0.8, STEEL, sides=14, caps=False)
        flange(m, (0, h - 0.035, dz), UP, size, STEEL, bolts=0, thick=0.03)
    return m


def safety_valve(name, w, h, d, bottom=0):
    m = Model(name)
    flange(m, (0, 0, 0), UP, 0.2, STEEL, bolts=0, thick=0.035)
    m.bolts((0, 0.035, 0), UP, 0.165, 8, DARK)
    m.tube([(0, 0.03, 0), (0, 0.1, 0), (0, 0.2, 0)], [0.09, 0.13, 0.12], PIPE, sides=14)
    m.tube([(0.05, 0.13, 0), (0.24, 0.13, 0)], 0.08, PIPE, sides=12)
    flange(m, (0.24, 0.13, 0), EAST, 0.125, STEEL, bolts=0, thick=0.03)
    m.tube([(0, 0.2, 0), (0, 0.23, 0)], 0.14, STEEL, sides=14)
    m.tube([(0, 0.23, 0), (0, 0.27, 0), (0, 0.45, 0), (0, 0.5, 0)], [0.1, 0.085, 0.085, 0.06], MOTOR, sides=12)
    m.tube([(0, 0.5, 0), (0, 0.575, 0)], 0.035, WORN, sides=8)
    m.box((-0.24, 0.525, -0.014), (0.05, 0.55, 0.014), WORN)
    return m


def level_gauge(name, w, h, d, bottom=0):
    """A round-faced gauge on a post, facing the walkway to the east."""
    m = Model(name)
    m.box((-0.13, 0, -0.16), (0.13, 0.02, 0.16), STEEL)
    m.tube([(-0.02, 0.02, 0), (-0.02, 0.72, 0)], 0.032, STEEL, sides=8, caps=False)
    m.box((-0.1, 0.62, -0.235), (0.08, 1.09, 0.235), MOTOR, bevel=0.02)
    # The game puts the face and its needle on this, as the needle moves.
    m.tube([(0.08, 0.855, 0), (0.115, 0.855, 0)], 0.205, DARK, sides=24)
    m.tube([(-0.02, 0.1, 0.09), (-0.06, 0.4, 0.09), (-0.06, 0.66, 0.09)], 0.012, WORN, sides=6, caps=False)
    m.tube([(-0.02, 0.1, -0.09), (-0.06, 0.4, -0.09), (-0.06, 0.66, -0.09)], 0.012, WORN, sides=6, caps=False)
    return m


def sight_glass(name, w, h, d, bottom=0):
    """Two valves with a glass between them, which never lies about the level."""
    m = Model(name)
    m.box((-0.15, 0, -0.1), (0.15, 0.03, 0.1), STEEL)
    m.tube([(-0.1, 0.03, 0), (-0.1, 1.16, 0)], 0.04, PIPE, sides=10)
    for y in (0.3, 1.0):
        m.tube([(-0.1, y, 0), (0.06, y, 0)], 0.026, STEEL, sides=8)
        m.box((0.02, y - 0.045, -0.045), (0.11, y + 0.045, 0.045), WORN, bevel=0.012)
        wheel(m, (0.065, y, 0.125), SOUTH, 0.05)
    # The glass itself is drawn by the game, with the water standing in it.
    m.box((0.04, 0.345, -0.032), (0.09, 0.955, 0.032), DARK, bevel=0.008)
    return m


def fuel_bin(name, w, h, d, bottom=0):
    """An open bin with sloping sides, ribbed against the weight of the wood."""
    m = Model(name)
    x, z = w / 2 - 0.1, d / 2 - 0.1
    waist = h * 0.42
    toe = -0.35
    m.box((-x, waist, -z), (x, h - 0.04, z), CASING, 'plate', step=0.7, skip='top bottom')
    # The inside, down to the wood.
    for corner, across in (((-x, waist, z), (0, 0, -2 * z)), ((x, waist, -z), (0, 0, 2 * z)), ((-x, waist, -z), (2 * x, 0, 0)), ((x, waist, z), (-2 * x, 0, 0))):
        m.quad(corner, across, (0, h - 0.04 - waist, 0), SOOT, 'plate', step=1.2)
    # The hopper underneath: one side straight, the other sloping back to the chutes.
    slope = (toe - x, -waist + 0.04, 0)
    m.quad((x + slope[0], 0.04, z), (0, 0, -2 * z), (-slope[0], waist - 0.04, 0), CASING, 'plate', step=0.7)
    m.quad((-x, 0.04, -z), (0, 0, 2 * z), (0, waist - 0.04, 0), CASING, 'plate', step=0.7)
    for s in (-1, 1):
        points = [(-x, 0.04, s * z), (toe, 0.04, s * z), (x, waist, s * z), (-x, waist, s * z)]
        m.face(points if s > 0 else points[::-1], CASING, 'plate')
    m.quad((-x, 0.04, -z), (x + toe, 0, 0), (0, 0, 2 * z), STEEL, step=0.8)
    for i in range(8):
        dz = -z + 0.25 + i * (2 * z - 0.5) / 7
        m.box((x, waist, dz - 0.03), (x + 0.075, h - 0.12, dz + 0.03), STEEL, skip='west')
        m.box((-x - 0.075, 0.1, dz - 0.03), (-x, h - 0.12, dz + 0.03), STEEL, skip='east')
        a, b = (x, waist, dz), (toe, 0.06, dz)
        m.beam(b, a, (waist, -(x - toe), 0), 0.06, 0.06, STEEL)
    for i in range(3):
        dx = -x + 0.4 + i * (2 * x - 0.8) / 2
        for s in (-1, 1):
            lo = sorted((s * z, s * (z + 0.075)))
            m.box((dx - 0.03, waist, lo[0]), (dx + 0.03, h - 0.12, lo[1]), STEEL)
    painted(m, (x + 0.008, 1.5, 0), EAST, 0.8, 'Fuel bin|BN-1')
    rim = 0.09
    for lo, hi in (((-x - rim, -z - rim), (x + rim, -z + 0.02)), ((-x - rim, z - 0.02), (x + rim, z + rim)), ((-x - rim, -z), (-x + 0.02, z)), ((x - 0.02, -z), (x + rim, z))):
        m.box((lo[0], h - 0.12, lo[1]), (hi[0], h - 0.005, hi[1]), STEEL)
    # Chipped waste wood, heaped where the belt drops it.
    random.seed(11)
    nx, nz = 7, 20
    grid = [[None] * (nz + 1) for _ in range(nx + 1)]
    for i in range(nx + 1):
        for j in range(nz + 1):
            px, pz = -x + 2 * x * i / nx, -z + 2 * z * j / nz
            away = math.hypot(px, (pz + 3.0) * 0.55)
            heap = max(0, 0.55 - 0.22 * away)
            grid[i][j] = (px, h - 0.95 + heap + random.uniform(-0.05, 0.05), pz)
    for i in range(nx):
        for j in range(nz):
            t = random.uniform(0.7, 1.25)
            tint = tuple(c * t for c in CHIPS)
            m.face([grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]], tint)
    return m


def chute(name, w, h, d, bottom=0):
    """The drop from the bin to a feeder. It plugs, so it has a door to clear it."""
    m = Model(name)
    x, z = w / 2 - 0.115, d / 2 - 0.115
    m.box((-x, 0.1, -z), (x, h - 0.05, z), CASING, 'plate', step=0.6, skip='top bottom')
    for y in (0.1, 1.12, 2.0, h - 0.1):
        m.box((-w / 2 + 0.005, y - 0.035, -d / 2 + 0.01), (w / 2 - 0.005, y, d / 2 - 0.01), STEEL)
        m.box((-w / 2 + 0.005, y + 0.005, -d / 2 + 0.01), (w / 2 - 0.005, y + 0.04, d / 2 - 0.01), STEEL)
        for i in range(4):
            dz = -z + 0.06 + i * (2 * z - 0.12) / 3
            m.stud((x + 0.035, y + 0.04, dz), UP, 0.014, DARK)
    hatch(m, (x, 1.56, 0), EAST, 0.4, 0.5, WORN)
    for s, way in ((1, SOUTH), (-1, NORTH)):
        hatch(m, (0, 1.56, s * z), way, 0.2, 0.4, WORN)
    return m


def feeder(name, w, h, d, bottom=0):
    """Pushes wood into the furnace: a trough, a gearbox and a motor under a guard."""
    m = Model(name)
    x, z = w / 2, d / 2
    for dz in (-z + 0.12, z - 0.2):
        m.box((-x + 0.04, 0, dz - 0.05), (x - 0.08, 0.3, dz + 0.05), STEEL)
    m.box((-x + 0.01, 0.3, -z + 0.03), (x - 0.12, 0.82, z - 0.32), MOTOR, bevel=0.03)
    m.box((-x + 0.01, 0.82, -z + 0.08), (x - 0.18, 0.87, z - 0.37), STEEL)
    hatch(m, (x - 0.12, 0.56, -0.2), EAST, 0.42, 0.28, WORN)
    # Gearbox, shaft and motor along the south end.
    m.box((-0.2, 0.3, z - 0.31), (0.12, 0.66, z - 0.1), WORN, bevel=0.025)
    m.tube([(0.12, 0.5, z - 0.2), (0.17, 0.5, z - 0.2)], 0.035, DARK, sides=8, caps=False)
    m.tube([(0.17, 0.5, z - 0.2), (0.38, 0.5, z - 0.2)], 0.092, MOTOR, sides=14)
    for i in range(4):
        dx = 0.2 + i * 0.045
        m.tube([(dx, 0.5, z - 0.2), (dx + 0.012, 0.5, z - 0.2)], 0.098, STEEL, sides=14, caps=False)
    m.disc((-0.04, 0.5, z - 0.1), SOUTH, 0.15, 0.06, WORN, sides=18)
    m.bolts((-0.04, 0.5, z - 0.04), SOUTH, 0.115, 6, DARK, size=0.014)
    m.box((-x + 0.05, 0.9 - 0.03, -z + 0.2), (x - 0.35, 0.98, -z + 0.5), STEEL, bevel=0.015)
    # Tipped up at whoever stands over it on the walkway.
    unit = name.split()[2]
    PLATES.leaning(m, (0.28, 0.925, -0.12), EAST, 0.4, f'Fuel feeder {unit}|M-5{unit}|Fed from MCC1', 0.82)
    PLATES.leaning(m, (0.29, 0.91, 0.21), EAST, 0.17, 'Remote start', 0.8)
    return m


def fan(name, w, h, d, bottom=0):
    """A big snail-shell fan on a concrete base, its motor on the same shaft."""
    m = Model(name)
    size = min(h, 2.0) / 2.0
    base = 0.16
    x, z = w / 2, d / 2
    m.box((-x + 0.03, 0, -z + 0.03), (x - 0.03, base, z - 0.03), KERB, bevel=0.02)
    cx, cy = 0.12, base + 0.86 * size
    back, front = -0.1, 0.62
    # The shell grows as it goes round, then leaves as a straight duct.
    shell = []
    turns = 12
    for i in range(turns + 1):
        a = math.radians(-90 + 270 * i / turns)
        r = (0.55 + 0.29 * i / turns) * size
        shell.append((cx + math.cos(a) * r, cy + math.sin(a) * r))
    left = shell[-1][0]
    top = h - 0.03
    shell += [(left, top - 0.03), (left + 0.62 * size, top - 0.03), (left + 0.62 * size, cy + 0.3 * size)]
    middle = (cx, cy)
    for i in range(len(shell)):
        a, b = shell[i], shell[(i + 1) % len(shell)]
        if i >= turns + 1:
            continue
        m.face([(a[0], a[1], front), (a[0], a[1], back), (b[0], b[1], back), (b[0], b[1], front)], CASING, 'plate')
    ring = shell[: turns + 1]
    for side, z_at in ((1, front), (-1, back)):
        for i in range(turns):
            a, b = ring[i], ring[i + 1]
            tri = [(*middle, z_at), (*a, z_at), (*b, z_at)]
            m.face(tri if side > 0 else tri[::-1], CASING, 'plate')
        rect = [(left, cy, z_at), (left + 0.62 * size, cy, z_at), (left + 0.62 * size, top - 0.03, z_at), (left, top - 0.03, z_at)]
        m.face([(p[0], p[1], z_at + side * 0.003) for p in (rect if side > 0 else rect[::-1])], CASING, 'plate')
        # Stiffening rims.
        for i in range(0, turns):
            a, b = ring[i], ring[i + 1]
            grow = lambda p, k: (cx + (p[0] - cx) * k, cy + (p[1] - cy) * k)
            lo, hi = sorted((z_at, z_at + side * 0.03))
            p0, p1 = grow(a, 1.05), grow(b, 1.05)
            m.face([(*p0, hi), (*p0, lo), (*p1, lo), (*p1, hi)], STEEL)
            flat = [(*a, hi if side > 0 else lo), (*p0, hi if side > 0 else lo), (*p1, hi if side > 0 else lo), (*b, hi if side > 0 else lo)]
            m.face(flat if side > 0 else flat[::-1], STEEL)
    m.box((left - 0.05, top - 0.07, back - 0.05), (left + 0.62 * size + 0.05, top, front + 0.05), STEEL)
    # Inlet, bolted to the front.
    flange(m, (cx, cy, front + 0.004), SOUTH, 0.43 * size, STEEL, bolts=6, thick=0.03, sides=12)
    m.tube([(cx, cy, front + 0.03), (cx, cy, front + 0.16), (cx, cy, z - 0.12)], [0.3 * size, 0.33 * size, 0.4 * size], WORN, sides=10, caps=False)
    m.disc((cx, cy, front + 0.05), SOUTH, 0.31 * size, 0.004, DARK, sides=10)
    for i in range(3):
        a = math.pi * i / 3
        u, v = math.cos(a) * 0.35 * size, math.sin(a) * 0.35 * size
        m.tube([(cx - u, cy - v, z - 0.16), (cx + u, cy + v, z - 0.16)], 0.01, STEEL, sides=4, caps=False)
    # Its name and the warning. The shell's rim curves in front of its inlet side, so there
    # they stand on two legs at the clear end of the base. The two fans that can be walked
    # behind say it again on the flat of the shell, over the bearing.
    kind, tag = next((k, t) for k, t in (('Primary air fan', 'F-1'), ('ID fan', 'F-2'), ('Secondary air fan', 'F-3'), ('FGR fan', 'F-4')) if name.startswith(k))
    words = f'{kind}|{tag}|Fed from SG1'
    long = w > 2.2
    stand = -x + (0.28 if long else 0.22)
    PLATES.leaning(m, (stand, 1.31, z - 0.1), SOUTH, 0.4 if long else 0.32, words, base, lean=0)
    PLATES.leaning(m, (stand, 1.02, z - 0.1), SOUTH, 0.24 if long else 0.22, 'Remote start', base, lean=0)
    if tag in ('F-1', 'F-2'):
        up = cy + (0.3 if size == 1 else 0.27)
        painted(m, (cx - 0.17, up, back - 0.012), NORTH, 0.42, words)
        painted(m, (cx + 0.16, up, back - 0.012), NORTH, 0.2, 'Remote start')
    # Bearing and motor behind. The coupling between them turns, so it is made apart.
    m.box((cx - 0.2, base, -0.24), (cx + 0.2, cy - 0.1, -0.12), STEEL, bevel=0.02)
    m.box((cx - 0.13, cy - 0.12, -0.23), (cx + 0.13, cy + 0.11, -0.11), WORN, bevel=0.03)
    m.tube([(cx, cy, -0.5), (cx, cy, back)], 0.045, WORN, sides=10, caps=False)
    m.box((cx - 0.26, base, -z + 0.08), (cx + 0.26, cy - 0.24 * size, -0.5), STEEL, bevel=0.02)
    m.tube([(cx, cy, -z + 0.1), (cx, cy, -0.5)], 0.25 * size, MOTOR, sides=10)
    for i in range(4):
        dz = -z + 0.14 + i * 0.09
        m.tube([(cx, cy, dz), (cx, cy, dz + 0.014)], 0.265 * size, MOTOR, sides=10, caps=False)
    m.box((cx + 0.2 * size, cy - 0.08, -0.78), (cx + 0.36 * size, cy + 0.12, -0.56), STEEL, bevel=0.015)
    for dx in (-0.72, 0.8):
        m.box((cx + dx - 0.06, base, 0.1), (cx + dx + 0.06, cy - 0.3 * size, 0.42), STEEL)
    return m


def fan_turning(tall):
    """What is seen to turn on a fan this tall: the coupling on its shaft, and the wheel inside its inlet."""

    def make(name):
        m = Model(name)
        size = min(tall, 2.0) / 2.0
        cx, cy = 0.12, 0.16 + 0.86 * size
        r = 0.22 * size
        for z in (-0.45, -0.34):
            m.tube([(cx, cy, z), (cx, cy, z + 0.07)], r, STEEL, sides=10)
        # A pale key on one side of the rim and a dark one opposite, for the eye to follow.
        m.box((cx - 0.045, cy + r - 0.01, -0.46), (cx + 0.045, cy + r + 0.035, -0.26), GRIP)
        m.box((cx - 0.025, cy - r - 0.018, -0.45), (cx + 0.025, cy - r + 0.01, -0.27), DARK)
        # The wheel, one blade of it painted pale.
        z = 0.73
        m.disc((cx, cy, z - 0.02), SOUTH, 0.08 * size, 0.05, STEEL, sides=10)
        for i in range(5):
            a = 2 * math.pi * i / 5
            at = lambda out, turn, deep: (cx + math.cos(a + turn) * out * size, cy + math.sin(a + turn) * out * size, z + deep)
            m.face([at(0.07, -0.3, 0), at(0.29, -0.12, 0), at(0.29, 0.34, 0.02), at(0.07, 0.4, 0.02)], GRIP if i == 0 else WORN)
        return m

    return make


def feeder_turning(name):
    """The end of the feeder motor's shaft, with a pale key across it."""
    m = Model(name)
    y, z = 0.5, 0.4
    m.disc((0.38, y, z), EAST, 0.095, 0.012, STEEL, sides=12)
    m.box((0.39, y - 0.02, z - 0.03), (0.399, y + 0.14, z + 0.03), GRIP)
    m.box((0.39, y - 0.08, z - 0.024), (0.397, y - 0.02, z + 0.024), DARK)
    return m


def ash_hopper(name, w, h, d, bottom=0):
    """Catches ash and lets it down through a gate, on four braced legs."""
    m = Model(name)
    x, z = w / 2 - 0.04, d / 2 - 0.04
    waist = h * 0.56
    m.box((-x + 0.08, waist, -z + 0.05), (x - 0.08, h - 0.02, z - 0.05), CASING, 'plate', step=0.6, skip='bottom')
    top = [(-x + 0.08, waist, z - 0.05), (x - 0.08, waist, z - 0.05), (x - 0.08, waist, -z + 0.05), (-x + 0.08, waist, -z + 0.05)]
    low = [(-0.22, 0.52, 0.22), (0.22, 0.52, 0.22), (0.22, 0.52, -0.22), (-0.22, 0.52, -0.22)]
    for i in range(4):
        a, b, c, e = low[i], low[(i + 1) % 4], top[(i + 1) % 4], top[i]
        m.face([a, b, c, e], CASING, 'plate')
    m.box((-0.27, 0.46, -0.27), (0.27, 0.52, 0.27), STEEL)
    m.box((-0.2, 0.36, -0.2), (0.2, 0.46, 0.2), SOOT)
    m.box((0.2, 0.4, -0.035), (0.62, 0.43, 0.035), WORN)
    for sx in (-1, 1):
        for sz in (-1, 1):
            lo, hi = sorted((sx * x, sx * (x - 0.1))), sorted((sz * z, sz * (z - 0.1)))
            m.box((lo[0], 0, hi[0]), (lo[1], h - 0.02, hi[1]), STEEL, skip='top bottom')
        m.tube([(sx * (x - 0.05), 0.12, -z + 0.08), (sx * (x - 0.05), waist, z - 0.08)], 0.018, STEEL, sides=4, caps=False)
    m.box((-x, waist - 0.05, -z), (x, waist, z), STEEL, skip='')
    hatch(m, (x - 0.08, waist + 0.38, 0.1), EAST, 0.5, 0.42, WORN)
    # Hot ash: said on the three sides that are walked past, and its name on two.
    words = 'Ash hopper|H-1|Fed from MCC1'
    painted(m, (x - 0.072, 1.39, -0.55), EAST, 0.24, 'Hot surface')
    painted(m, (x - 0.072, 1.39, 0.62), EAST, 0.36, words)
    painted(m, (-0.3, 1.39, z - 0.042), SOUTH, 0.3, 'Hot surface')
    painted(m, (0.25, 1.39, z - 0.042), SOUTH, 0.36, words)
    painted(m, (0, 1.39, -z + 0.042), NORTH, 0.3, 'Hot surface')
    # A steel bin underneath to take it away.
    m.box((-0.34, 0.02, -0.42), (0.34, 0.3, 0.42), MOTOR, bevel=0.02)
    return m


def dust_collector(name, w, h, d, bottom=0):
    """Spins the smoke so that its dust flies out and drops down a hopper into a bin. Smoke comes in from the south and leaves to the west."""
    m = Model(name)
    x, z = w / 2 - 0.12, d / 2 - 0.12
    low, high = 3.0, h - 0.04
    m.box((-x, low, -z), (x, high, z), CASING, 'plate', step=0.9, skip='bottom')
    # The hopper, down to a turning lock that lets out dust and no air.
    top = [(-x, low, z), (x, low, z), (x, low, -z), (-x, low, -z)]
    neck = 0.17
    foot = [(-neck, 1.5, neck), (neck, 1.5, neck), (neck, 1.5, -neck), (-neck, 1.5, -neck)]
    for i in range(4):
        m.face([foot[i], foot[(i + 1) % 4], top[(i + 1) % 4], top[i]], CASING, 'plate')
        a, b = [(foot[i][k] + foot[(i + 1) % 4][k]) / 2 for k in range(3)], [(top[i][k] + top[(i + 1) % 4][k]) / 2 for k in range(3)]
        out = (0, -0.4, 1) if i == 0 else (1, -0.4, 0) if i == 1 else (0, -0.4, -1) if i == 2 else (-1, -0.4, 0)
        m.beam(a, b, out, 0.08, 0.05, STEEL)
    m.box((-0.24, 1.44, -0.24), (0.24, 1.5, 0.24), STEEL)
    m.tube([(-0.22, 1.27, 0), (0.22, 1.27, 0)], 0.17, PIPE, sides=12)
    m.tube([(0.22, 1.27, 0), (0.5, 1.27, 0)], 0.1, MOTOR, sides=10)
    m.box((-0.24, 1.04, -0.24), (0.24, 1.1, 0.24), STEEL)
    # A canvas sleeve, and the bin that takes the dust away.
    m.tube([(0, 1.04, 0), (0, 0.86, 0)], 0.15, SOOT, sides=10, caps=False)
    m.tube([(0, 0.06, 0), (0, 0.8, 0)], 0.36, MOTOR, sides=14, caps=False)
    m.tube([(0, 0.8, 0), (0, 0.86, 0)], [0.38, 0.3], WORN, sides=14)
    for y in (0.3, 0.56):
        m.tube([(0, y, 0), (0, y + 0.03, 0)], 0.372, STEEL, sides=14, caps=False)
    PLATES.leaning(m, (0, 0.93, 0.33), SOUTH, 0.4, 'Dust collector|CY-1|Fed from MCC1', 0.81)
    painted(m, (0.45, 3.45, z + 0.012), SOUTH, 0.3, 'Hot surface')
    painted(m, (x + 0.012, 3.45, 0.5), EAST, 0.3, 'Hot surface')
    # Legs, braced on the sides that nobody walks up to.
    for sx in (-1, 1):
        for sz in (-1, 1):
            lo, hi = sorted((sx * (x + 0.02), sx * (x - 0.12))), sorted((sz * (z + 0.02), sz * (z - 0.12)))
            m.box((lo[0], 0, hi[0]), (lo[1], low, hi[1]), STEEL, step=1.5, skip='top bottom')
            m.box((sx * (x - 0.05) - 0.13, 0, sz * (z - 0.05) - 0.13), (sx * (x - 0.05) + 0.13, 0.03, sz * (z - 0.05) + 0.13), STEEL)
        for sz in (-1, 1):
            # In lengths, as an end inside a leg is black and would darken all of it.
            m.tube([(sx * (x - 0.05), 0.2 + t * (low - 0.4), sz * (z - 0.05) * (2 * t - 1)) for t in (0, 0.1, 0.5, 0.9, 1)], 0.022, STEEL, sides=4, caps=False)
    # Belts round the box, a door to clean it by, and a collar for each duct.
    for y in (low, 4.1, 5.1, high - 0.12):
        for s, way in ((1, EAST), (-1, WEST)):
            m.beam((s * x, y, -z), (s * x, y, z), way, 0.1, 0.08, STEEL)
        for s, way in ((1, SOUTH), (-1, NORTH)):
            m.beam((-x, y, s * z), (x, y, s * z), way, 0.1, 0.08, STEEL)
    hatch(m, (x, 3.55, -0.1), EAST, 0.6, 0.6)
    hatch(m, (-0.35, 3.55, z), SOUTH, 0.6, 0.6)
    m.box((-0.28, 5.27, z), (0.88, 6.23, z + 0.04), STEEL, skip='north')
    m.box((-x - 0.04, 4.17, -0.23), (-x, 5.03, 0.63), STEEL, skip='east')
    return m


def blowdown_tank(name, w, h, d, bottom=0):
    """Hot water let out of the boiler boils off in here. The steam goes up the vent, and what is left cools before it drains."""
    m = Model(name)
    r = 0.5
    m.tube([(0, y, 0) for y in (0.36, 0.42, 0.6, 1.0, 1.72, 2.2, 2.36, 2.42)], [0.2, 0.36, r, r, r, r, 0.36, 0.2], LAGGING, sides=20)
    for y in (0.72, 2.0):
        m.tube([(0, y, 0), (0, y + 0.05, 0)], r + 0.012, WORN, sides=20, caps=False)
    for i in range(3):
        a = 2 * math.pi * (i + 0.25) / 3
        c, s = math.cos(a) * 0.44, math.sin(a) * 0.44
        m.box((c - 0.045, 0, s - 0.045), (c + 0.045, 0.72, s + 0.045), STEEL, skip='top bottom')
        m.box((c - 0.1, 0, s - 0.1), (c + 0.1, 0.025, s + 0.1), STEEL, skip='bottom')
    # Where the vent and the pipes go in.
    m.tube([(0, 2.38, 0), (0, 2.52, 0)], 0.16, PIPE, sides=12, caps=False)
    flange(m, (0, 2.5, 0), UP, 0.24, STEEL, bolts=8, thick=0.04, sides=16)
    flange(m, (0, 1.75, 0.49), SOUTH, 0.14, STEEL, bolts=6, thick=0.05, sides=12)
    flange(m, (-0.49, 2.0, 0), WEST, 0.1, STEEL, bolts=0, thick=0.05, sides=10)
    flange(m, (0, 0.75, -0.49), NORTH, 0.17, STEEL, bolts=6, thick=0.05, sides=12)
    # A manhole, a glass for the level and a thermometer, for whoever comes past.
    a = math.radians(48)
    way = (math.cos(a), 0, math.sin(a))
    at = lambda out, y: (way[0] * out, y, way[2] * out)
    m.tube([at(0.44, 1.35), at(0.55, 1.35)], 0.2, PIPE, sides=14, caps=False)
    m.disc(at(0.53, 1.35), way, 0.23, 0.035, STEEL, sides=14)
    m.tube([at(0.565, 1.35), at(0.575, 1.35)], 0.17, WORN, sides=14)
    m.tube([(0.48, 0.85, -0.12), (0.55, 0.85, -0.12), (0.55, 1.75, -0.12), (0.48, 1.75, -0.12)], 0.016, STEEL, sides=6, caps=False)
    m.box((0.53, 0.98, -0.14), (0.57, 1.62, -0.1), (0.42, 0.55, 0.56))
    m.tube([(0.46, 1.95, 0.05), (0.545, 1.95, 0.05)], 0.02, STEEL, sides=6)
    PLATES.dial(m, (0.575, 1.95, 0.05), EAST, 0.08, '°F')
    painted(m, (-0.12, 1.38, 0.57), SOUTH, 0.34, 'Blowdown tank|TK-3', pins=0.09)
    painted(m, (-0.12, 1.05, 0.57), SOUTH, 0.22, 'Hot surface', pins=0.09)
    painted(m, (0.57, 0.98, 0.1), EAST, 0.2, 'Hot surface', pins=0.08)
    return m


def sample_cooler(name, w, h, d, bottom=0):
    """Cools a trickle of boiler water so that it can be caught in a bottle and tested."""
    m = Model(name)
    back = -w / 2 + 0.015
    for dz in (-0.24, 0.24):
        m.box((back, 0, dz - 0.02), (back + 0.04, h - 0.02, dz + 0.02), STEEL, skip='bottom')
    m.box((back + 0.04, 0.72, -0.26), (back + 0.055, h - 0.06, 0.26), MOTOR)
    # The coil is in this shell, with cold water round it.
    cx = -0.05
    m.tube([(cx, 0.92, -0.05), (cx, 0.96, -0.05), (cx, 1.3, -0.05), (cx, 1.34, -0.05)], [0.05, 0.085, 0.085, 0.05], PIPE, sides=12)
    for y in (0.99, 1.25):
        m.tube([(cx, y, -0.05), (cx, y + 0.025, -0.05)], 0.095, STEEL, sides=12, caps=False)
    m.tube([(0, 1.46, -0.05), (0, 1.4, -0.05), (cx, 1.36, -0.05), (cx, 1.3, -0.05)], 0.024, PIPE, sides=6, caps=False)
    m.tube([(cx, 0.94, -0.05), (cx, 0.86, -0.05), (0.05, 0.84, -0.1), (0.05, 0.79, -0.12)], 0.02, PIPE, sides=6, caps=False)
    PLATES.dial(m, (cx + 0.06, 1.18, 0.15), EAST, 0.065, '°F')
    PLATES.leaning(m, (0.19, 0.87, -0.08), EAST, 0.3, 'Sample cooler|E-3', 0.8)
    m.tube([(cx - 0.1, 1.18, 0.15), (cx + 0.04, 1.18, 0.15)], 0.014, STEEL, sides=5, caps=False)
    # The sink it runs into, with two sample bottles on its edge.
    m.box((back + 0.02, 0.66, -0.27), (0.23, 0.7, 0.27), WORN)
    for lo, hi in (((back + 0.02, -0.27), (0.23, -0.25)), ((back + 0.02, 0.25), (0.23, 0.27)), ((0.21, -0.25), (0.23, 0.25))):
        m.box((lo[0], 0.7, lo[1]), (hi[0], 0.8, hi[1]), WORN, skip='bottom')
    for dx, dz in ((-0.06, 0.12), (0.03, 0.17)):
        m.tube([(dx, 0.7, dz), (dx, 0.8, dz), (dx, 0.83, dz), (dx, 0.87, dz)], [0.03, 0.03, 0.013, 0.013], (0.42, 0.55, 0.56), sides=8)
    m.tube([(0, 0.66, 0.05), (0, 0.4, 0.05), (back + 0.03, 0.3, 0.05)], 0.02, PIPE, sides=6, caps=False)
    return m


def chemical_feed(name, w, h, d, bottom=0):
    """A tank of water treatment, stirred from the top, and the little pump that pushes it into the drum."""
    m = Model(name)
    x, z = w / 2, d / 2
    # A tray to catch drips.
    m.box((-x + 0.01, 0, -z + 0.01), (x - 0.01, 0.06, z - 0.01), KERB, skip='bottom')
    for lo, hi in (((-x + 0.01, -z + 0.01), (-x + 0.05, z - 0.01)), ((x - 0.05, -z + 0.01), (x - 0.01, z - 0.01)), ((-x + 0.05, -z + 0.01), (x - 0.05, -z + 0.05)), ((-x + 0.05, z - 0.05), (x - 0.05, z - 0.01))):
        m.box((lo[0], 0.06, lo[1]), (hi[0], 0.15, hi[1]), KERB, skip='bottom')
    tz, r = 0.31, 0.4
    for dx, dz in ((-0.24, 0.07), (0.24, 0.07), (-0.24, 0.55), (0.24, 0.55)):
        m.box((dx - 0.03, 0.06, dz - 0.03), (dx + 0.03, 0.32, dz + 0.03), STEEL, skip='top bottom')
    m.tube([(0, 0.28, tz), (0, 0.34, tz), (0, 0.75, tz), (0, 1.16, tz)], [0.26, r, r, r], (0.36, 0.38, 0.40), sides=20)
    for y in (0.36, 1.1):
        m.tube([(0, y, tz), (0, y + 0.04, tz)], r + 0.012, STEEL, sides=20, caps=False)
    m.box((-0.2, 1.16, tz + 0.05), (0.12, 1.185, tz + 0.3), WORN)
    m.tube([(0.05, 1.16, tz - 0.12), (0.05, 1.24, tz - 0.12)], 0.05, STEEL, sides=8)
    m.tube([(0.05, 1.24, tz - 0.12), (0.05, 1.46, tz - 0.12)], 0.075, MOTOR, sides=12)
    # How much is left in it.
    m.box((-r - 0.025, 0.42, tz - 0.02), (-r - 0.005, 1.04, tz + 0.02), (0.42, 0.55, 0.56))
    # The pump: a motor on its side, a gearbox and the plunger's head, from which the pipe goes up.
    m.box((-0.26, 0.06, -0.68), (0.36, 0.3, -0.34), STEEL, skip='bottom')
    m.tube([(0.02, 0.44, -0.5), (0.32, 0.44, -0.5)], 0.11, MOTOR, sides=14)
    m.tube([(0.32, 0.44, -0.5), (0.36, 0.44, -0.5)], 0.095, STEEL, sides=14)
    m.box((-0.2, 0.3, -0.62), (0.02, 0.56, -0.38), WORN, bevel=0.02)
    m.box((-0.17, 0.3, -0.68), (-0.03, 0.62, -0.62), STEEL)
    m.tube([(-0.1, 0.56, -0.5), (-0.1, 0.7, -0.5)], 0.045, PIPE, sides=8)
    m.tube([(-0.1, 0.7, -0.5), (-0.1, 1.0, -0.5)], 0.025, PIPE, sides=8, caps=False)
    m.disc((-0.1, 0.74, -0.5), UP, 0.055, 0.03, STEEL, sides=8)
    m.tube([(-0.1, 0.84, -0.5), (-0.22, 0.84, -0.5)], 0.012, STEEL, sides=5)
    PLATES.dial(m, (-0.25, 0.84, -0.5), WEST, 0.065, 'drum psi')
    # Their names, on the tray's edge.
    PLATES.leaning(m, (-0.44, 0.23, 0.45), WEST, 0.36, 'Chemical feed tank|TK-4', 0.15)
    PLATES.leaning(m, (-0.44, 0.23, -0.42), WEST, 0.36, 'Chemical feed pump|P-9|Fed from MCC1', 0.15)
    m.tube([(-0.12, 0.33, tz - 0.32), (-0.12, 0.24, tz - 0.38), (-0.12, 0.24, -0.3), (-0.12, 0.34, -0.36)], 0.022, PIPE, sides=6, caps=False)
    return m


def drain_wheel(name):
    """The wheel of the boiler drain, pale like the other wheels to turn. It turns about its own z, so it is made about its middle."""
    m = Model(name)
    r = 0.2
    m.tube([(math.cos(a) * r, math.sin(a) * r, 0) for a in (2 * math.pi * i / 16 for i in range(17))], 0.019, GRIP, sides=6, caps=False)
    m.tube([(0, 0, -0.04), (0, 0, 0.022)], 0.036, GRIP, sides=8)
    for i in range(3):
        a = math.pi / 2 + 2 * math.pi * i / 3
        m.tube([(0, 0, -0.008), (math.cos(a) * r, math.sin(a) * r, 0)], [0.016, 0.012], GRIP, sides=5, caps=False)
    # A knob that shows how far it has gone.
    m.tube([(0, r, 0.01), (0, r, 0.045)], 0.022, DARK, sides=8)
    return m


def lamp(name):
    """A caged bulkhead lamp. It hangs on a wall behind it, to the west."""
    m = Model(name)
    m.box((-0.09, -0.1, -0.2), (-0.05, 0.1, 0.2), STEEL, bevel=0.01)
    m.box((-0.05, -0.075, -0.17), (-0.01, 0.075, 0.17), MOTOR, bevel=0.012)
    m.box((-0.01, -0.055, -0.145), (0.05, 0.055, 0.145), (1, 1, 1), 'glow', bevel=0.02, skip='west')
    for dz in (-0.09, 0, 0.09):
        m.tube([(-0.02, -0.075, dz), (0.065, -0.06, dz), (0.065, 0.06, dz), (-0.02, 0.075, dz)], 0.006, STEEL, sides=4, caps=False)
    m.tube([(0.066, 0, -0.16), (0.066, 0, 0.16)], 0.006, STEEL, sides=4, caps=False)
    m.tube([(-0.07, 0.1, 0), (-0.07, 0.6, 0)], 0.014, WORN, sides=6, caps=False)
    return m


def burner(name, w, h, d, bottom=0):
    """
    A startup oil burner on the casing behind it, to the north, firing down into
    the bed, with its igniter, its flame scanner and beside it a sight port. The
    game lights the port. Where it and the oil pipe meet it is in the map.
    """
    m = Model(name)
    back = -d / 2
    ax, port = -0.2, 0.4
    mid = 0.5
    flange(m, (ax, mid, back), SOUTH, 0.24, STEEL, bolts=0, thick=0.04, sides=10)
    # The barrel, tipped so that its nose looks down at the bed.
    nose, tail = (ax, 0.46, back + 0.06), (ax, 0.68, back + 0.4)
    m.tube([nose, tail], 0.1, WORN, sides=8, caps=False)
    lean = [(b - a) for a, b in zip(nose, tail)]
    size = math.sqrt(sum(v * v for v in lean))
    way = tuple(v / size for v in lean)
    m.disc(tail, way, 0.13, 0.04, STEEL, sides=8)
    # The igniter on top and the flame scanner to one side, each with its cable to the casing.
    m.box((ax - 0.07, 0.72, back + 0.14), (ax + 0.07, 0.84, back + 0.28), MOTOR, skip='bottom')
    m.tube([(ax, 0.84, back + 0.18), (ax, 0.93, back + 0.12), (ax, 0.93, back + 0.014)], 0.012, DARK, sides=3, caps=False)
    m.tube([(ax - 0.16, 0.5, back + 0.03), (ax - 0.16, 0.6, back + 0.2)], 0.035, MOTOR, sides=6)
    m.tube([(ax - 0.16, 0.6, back + 0.2), (ax - 0.22, 0.72, back + 0.14), (ax - 0.22, 0.72, back + 0.012)], 0.01, DARK, sides=3, caps=False)
    # The sight port: a bolted ring round a dark glass.
    flange(m, (port, mid, back), SOUTH, 0.13, STEEL, bolts=0, thick=0.05, sides=10)
    m.disc((port, mid, back + 0.05), SOUTH, 0.085, 0.004, GLASS, sides=10)
    unit = name.split()[1]
    painted(m, (port + 0.03, 0.215, back + 0.02), SOUTH, 0.39, f'Burner {unit}|BR-1{unit}')
    return m


def oil_pump(name, w, h, d, bottom=0):
    """
    The burners' oil pump on its base: the motor, the pump it drives, the
    strainer on the way in and a pressure gauge on the way out. The game turns
    its needle. Made facing south, the oil coming in from the west end.
    """
    m = Model(name)
    x, z = w / 2, d / 2
    m.box((-x + 0.03, 0, -z + 0.04), (x - 0.03, 0.1, z - 0.04), KERB, bevel=0.02)
    axis, line = 0.36, -0.075
    # The motor, ribbed, on the east end.
    m.tube([(0.14, axis, line), (0.55, axis, line)], 0.17, MOTOR, sides=12)
    for i in range(4):
        m.tube([(0.2 + i * 0.08, axis, line), (0.22 + i * 0.08, axis, line)], 0.185, MOTOR, sides=12, caps=False)
    m.box((0.18, 0.1, line - 0.13), (0.5, 0.22, line + 0.13), STEEL, skip='bottom')
    m.box((0.27, 0.52, line - 0.07), (0.42, 0.6, line + 0.07), STEEL, skip='bottom')
    # The guard over the coupling, and the gear pump.
    m.box((0.02, 0.28, line - 0.07), (0.14, 0.44, line + 0.07), WORN, skip='bottom')
    m.box((-0.15, 0.1, line - 0.1), (0.02, 0.48, line + 0.1), STEEL, bevel=0.02, skip='bottom')
    # In through the strainer, a pot with a lid to lift out its basket.
    m.tube([(-0.6, 0.45, line), (-0.15, 0.45, line)], 0.024, PIPE, sides=6, caps=False)
    m.tube([(-0.42, 0.22, line), (-0.42, 0.52, line)], 0.08, PIPE, sides=10)
    m.tube([(-0.42, 0.52, line), (-0.42, 0.56, line)], 0.095, STEEL, sides=10)
    m.tube([(-0.42, 0.1, line), (-0.42, 0.22, line)], 0.03, STEEL, sides=6, caps=False)
    # Out of the top of the pump, with the gauge on a stub toward whoever starts it.
    m.tube([(-0.05, 0.48, line), (-0.05, 0.84, line)], 0.024, PIPE, sides=6, caps=False)
    m.tube([(-0.05, 0.72, line), (-0.05, 0.72, line + 0.1), (-0.05, 0.76, line + 0.1)], 0.012, WORN, sides=4, caps=False)
    PLATES.dial(m, (-0.05, 0.84, line + 0.13), SOUTH, 0.085, 'oil psi')
    PLATES.leaning(m, (0, 0.18, 0.255), SOUTH, 0.4, 'Oil pump|P-8|Fed from MCC1', 0.1)
    return m


def oil_pump_needle(name):
    """The gauge's needle at no pressure, where the pump's own gauge is. The game turns it about the middle of the face."""
    m = Model(name)
    a = math.radians(225)
    way, across = (math.cos(a), math.sin(a)), (-math.sin(a), math.cos(a))
    spot = lambda out, side: (-0.05 + way[0] * out + across[0] * side, 0.84 + way[1] * out + across[1] * side, -0.075 + 0.13 + 0.006)
    m.face([spot(-0.018, -0.008), spot(0.07, 0), spot(-0.018, 0.008)], DARK)
    return m


MAKERS = {
    'Motor controller': controller,
    'Boiler': boiler,
    'Steam drum': drum,
    'Safety valves': safety_valve,
    'Level gauge': level_gauge,
    'Sight glass': sight_glass,
    'Fuel bin': fuel_bin,
    'Fuel chute A': chute,
    'Fuel chute B': chute,
    'Fuel feeder A': feeder,
    'Fuel feeder B': feeder,
    'ID fan': fan,
    'Primary air fan': fan,
    'Secondary air fan': fan,
    'FGR fan': fan,
    'Ash hopper': ash_hopper,
    'Dust collector': dust_collector,
    'Blowdown tank': blowdown_tank,
    'Sample cooler': sample_cooler,
    'Chemical feed tank and pump': chemical_feed,
    'Burner A': burner,
    'Burner B': burner,
    'Oil pump': oil_pump,
}


if __name__ == '__main__':
    make_room('Boiler house', MAKERS, 'boiler-house.glb', {
        'Lamp': lamp,
        'Drain wheel': drain_wheel,
        'Primary air fan turning': fan_turning(1.6),
        'ID fan turning': fan_turning(2.0),
        'Fuel feeder turning': feeder_turning,
        'Oil pump needle': oil_pump_needle,
    })
