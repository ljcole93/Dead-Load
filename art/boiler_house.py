# Builds the boiler house machines as one glTF file.
#
#   python art/boiler_house.py
#
# Needs Blender's own Python package (pip install bpy==5.3.1). The game never
# runs this. Every design is invented. Each machine is made to the size it has in
# src/data/map.json and stays inside that box, because the box is what the player
# walks into.
import json
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy

from shapes import Model, build, contact_shade, export, triangles

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'src/assets/models/boiler-house.glb')

# Muted paint, as light in linear terms. No reds or ambers: those are alarms.
CASING = (0.50, 0.54, 0.50)
STEEL = (0.17, 0.185, 0.19)
DARK = (0.055, 0.06, 0.065)
PIPE = (0.20, 0.235, 0.21)
LAGGING = (0.40, 0.40, 0.375)
MOTOR = (0.10, 0.155, 0.165)
WORN = (0.30, 0.30, 0.29)
KERB = (0.23, 0.225, 0.21)
CHIPS = (0.17, 0.115, 0.07)
SOOT = (0.10, 0.095, 0.09)

EAST, WEST, SOUTH, NORTH, UP = (1, 0, 0), (-1, 0, 0), (0, 0, 1), (0, 0, -1), (0, 1, 0)


def hatch(m, at, way, wide, tall, tint=WORN, dogs=2):
    """A bolted access door on a wall, with hinges and clamps."""
    x, y, z = at
    facing_x = abs(way[0]) > 0
    s = way[0] + way[2]

    def slab(a0, a1, b0, b1, c0, c1, paint, bevel=0.0):
        lo, hi = sorted((s * c0, s * c1))
        if facing_x:
            m.box((x + lo, y + b0, z + a0), (x + hi, y + b1, z + a1), paint, bevel=bevel)
        else:
            m.box((x + a0, y + b0, z + lo), (x + a1, y + b1, z + hi), paint, bevel=bevel)

    w, h = wide / 2, tall / 2
    slab(-w - 0.05, w + 0.05, -h - 0.05, h + 0.05, 0, 0.03, STEEL)
    slab(-w, w, -h, h, 0.03, 0.07, tint)
    for b in (-h * 0.6, h * 0.6):
        slab(-w - 0.045, -w + 0.09, b - 0.02, b + 0.02, 0.07, 0.085, DARK)
    for i in range(dogs):
        b = -h * 0.6 + i * (h * 1.2 / max(1, dogs - 1))
        slab(w - 0.05, w + 0.04, b - 0.015, b + 0.015, 0.07, 0.1, DARK)
    slab(w * 0.35, w * 0.35 + 0.025, -0.07, 0.07, 0.07, 0.11, DARK)


def flange(m, at, way, radius, tint=STEEL, bolts=8, thick=0.03, sides=14):
    m.disc(at, way, radius, thick, tint, sides=sides)
    if bolts:
        face = [a + w * thick for a, w in zip(at, way)]
        m.bolts(face, way, radius * 0.82, bolts, DARK, size=min(0.018, radius * 0.12))


def wheel(m, at, way, radius, tint=WORN):
    """A small handwheel on its spindle."""
    x, y, z = at
    ring = []
    for i in range(11):
        a = 2 * math.pi * i / 10
        u, v = math.cos(a) * radius, math.sin(a) * radius
        ring.append((x, y + u, z + v) if way[0] else ((x + u, y + v, z) if way[2] else (x + u, y, z + v)))
    m.tube(ring, 0.011, tint, sides=5, caps=False)
    for i in (0, 5):
        m.tube([ring[i], ring[i + 2 if i else 3]], 0.007, tint, sides=4, caps=False)
    m.tube([[p - w * 0.06 for p, w in zip(at, way)], at], 0.014, DARK, sides=6)


def boiler(name, w, h, d):
    """The furnace casing: riveted plate behind steel belts, on a concrete kerb."""
    m = Model(name)
    x, z = w / 2, d / 2
    inset = 0.15
    cx, cz = x - inset, z - inset
    m.box((-cx, 0.25, -cz), (cx, h, cz), CASING, 'plate', step=0.65, skip='top bottom')
    m.box((-x + 0.02, 0, -z + 0.02), (x - 0.02, 0.25, z - 0.02), KERB, bevel=0.03)
    for sx in (-1, 1):
        for sz in (-1, 1):
            lo = sorted((sx * (x - 0.26), sx * (x - 0.005)))
            hi = sorted((sz * (z - 0.26), sz * (z - 0.005)))
            m.box((lo[0], 0.25, hi[0]), (lo[1], h, hi[1]), STEEL, step=1.2, skip='top bottom')
    for y in (1.75, 3.35, 4.95, 6.55):
        for sx, out in ((1, EAST), (-1, WEST)):
            m.beam((sx * cx, y, -cz + 0.1), (sx * cx, y, cz - 0.1), out, 0.17, inset - 0.01, STEEL)
        for sz, out in ((1, SOUTH), (-1, NORTH)):
            m.beam((-cx + 0.1, y, sz * cz), (cx - 0.1, y, sz * cz), out, 0.17, inset - 0.01, STEEL)
    # Doors on every side somebody can walk along.
    for sx, way in ((1, EAST), (-1, WEST)):
        for dz in (-2.0, 1.9):
            hatch(m, (sx * cx, 0.98, dz), way, 0.62, 0.72)
        hatch(m, (sx * cx, 2.55, 0.1), way, 0.46, 0.46, WORN)
        hatch(m, (sx * cx, 5.75, -1.4), way, 0.6, 0.6)
    for sz, way in ((1, SOUTH), (-1, NORTH)):
        hatch(m, (-1.7, 0.98, sz * cz), way, 0.62, 0.72)
        hatch(m, (1.5, 2.55, sz * cz), way, 0.46, 0.46)
        hatch(m, (0.3, 4.15, sz * cz), way, 0.46, 0.46)
        # A lighting-up burner: a round plate, its cone and its valve.
        at = (0.55, 1.02, sz * cz)
        flange(m, at, way, 0.4, STEEL, bolts=12, sides=18)
        m.tube([(0.55, 1.02, sz * (cz + 0.03)), (0.55, 1.02, sz * (cz + 0.1))], [0.27, 0.17], WORN, sides=16)
        m.tube([(0.55, 1.02, sz * (cz + 0.1)), (0.55, 1.02, sz * (cz + 0.13))], 0.06, DARK, sides=8)
    # Pipes up the faces, held off by clips.
    for sx in (1, -1):
        for dz, r, paint in ((-0.72, 0.055, LAGGING), (-0.54, 0.035, PIPE), (3.02, 0.055, LAGGING)):
            m.tube([(sx * (cx + r + 0.012), 0.25, dz), (sx * (cx + r + 0.012), h, dz)], r, paint, sides=8, caps=False)
    for sz in (1, -1):
        for dx, r, paint in ((-2.55, 0.055, LAGGING), (-0.75, 0.04, PIPE)):
            m.tube([(dx, 0.25, sz * (cz + r + 0.012)), (dx, h, sz * (cz + r + 0.012))], r, paint, sides=8, caps=False)
    # A junction box and its conduit, by the lower door.
    for sx in (1, -1):
        lo = sorted((sx * cx, sx * (cx + 0.11)))
        m.box((lo[0], 1.98, -1.35), (lo[1], 2.36, -1.03), MOTOR, bevel=0.012)
        m.tube([(sx * (cx + 0.04), 2.36, -1.19), (sx * (cx + 0.04), 3.26, -1.19)], 0.016, WORN, sides=6, caps=False)
    return m


def bridge(name, w, h, d):
    """The boiler's middle, carried between its two halves over the aisle."""
    m = Model(name)
    x, z = w / 2, d / 2
    inset = 0.15
    cx = x - inset
    m.box((-cx, 0.22, -z), (cx, h, z), CASING, 'plate', step=0.7, skip='top bottom north south')
    # Seen from below: plate between beams, with a drain line slung under it.
    m.quad((-cx, 0.22, -z), (2 * cx, 0, 0), (0, 0, d), (0.36, 0.38, 0.36), 'plate', step=0.7)
    for i in range(6):
        dz = -z + 0.5 + i * (d - 1) / 5
        m.beam((-x + 0.02, 0.22, dz), (x - 0.02, 0.22, dz), (0, -1, 0), 0.16, 0.2, STEEL)
    for sx, out in ((1, EAST), (-1, WEST)):
        for y in (0.35, 1.95):
            m.beam((sx * cx, y, -z), (sx * cx, y, z), out, 0.17, inset - 0.01, STEEL)
        hatch(m, (sx * cx, 1.15, 0), out, 0.6, 0.6)
        for dz in (-2.6, 2.6):
            hatch(m, (sx * cx, 1.15, dz), out, 0.4, 0.4)
    for dx, r in ((-1.6, 0.05), (1.9, 0.07)):
        m.tube([(dx, 0.08, -z), (dx, 0.08, z)], r, LAGGING, sides=8, caps=False)
    return m


def drum(name, w, h, d):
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
    for i in range(10):
        dz = -body + 0.02 + i * (2 * body - 0.09) / 9
        m.tube([(0, cy, dz), (0, cy, dz + 0.05)], r + 0.012, WORN, sides=22, caps=False)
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
    # Where the main steam pipe and the two safety valves stand on it.
    for dz, size in ((-4.5, 0.3), (-3.2, 0.2), (2.8, 0.2)):
        m.tube([(0, cy + r - 0.04, dz), (0, h - 0.035, dz)], size * 0.8, STEEL, sides=14, caps=False)
        flange(m, (0, h - 0.035, dz), UP, size, STEEL, bolts=0, thick=0.03)
    return m


def safety_valve(name, w, h, d):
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


def level_gauge(name, w, h, d):
    """A round-faced gauge on a post, facing the walkway to the east."""
    m = Model(name)
    m.box((-0.13, 0, -0.16), (0.13, 0.02, 0.16), STEEL)
    m.tube([(-0.02, 0.02, 0), (-0.02, 0.72, 0)], 0.032, STEEL, sides=8, caps=False)
    m.box((-0.1, 0.62, -0.235), (0.08, 1.09, 0.235), MOTOR, bevel=0.02)
    m.tube([(0.08, 0.855, 0), (0.115, 0.855, 0)], 0.205, DARK, sides=24)
    face = []
    for i in range(24):
        a = 2 * math.pi * i / 24
        face.append((math.cos(a), math.sin(a)))
    # Seen from the east, south is on the left.
    m.face([(0.117, 0.855 + b * 0.185, -a * 0.185) for a, b in face], (1, 1, 1), 'dial', uvs=[(0.5 + a / 2, 0.5 + b / 2) for a, b in face])
    m.tube([(-0.02, 0.1, 0.09), (-0.06, 0.4, 0.09), (-0.06, 0.66, 0.09)], 0.012, WORN, sides=6, caps=False)
    m.tube([(-0.02, 0.1, -0.09), (-0.06, 0.4, -0.09), (-0.06, 0.66, -0.09)], 0.012, WORN, sides=6, caps=False)
    return m


def sight_glass(name, w, h, d):
    """Two valves with a glass between them, which never lies about the level."""
    m = Model(name)
    m.box((-0.15, 0, -0.1), (0.15, 0.03, 0.1), STEEL)
    m.tube([(-0.1, 0.03, 0), (-0.1, 1.16, 0)], 0.04, PIPE, sides=10)
    for y in (0.3, 1.0):
        m.tube([(-0.1, y, 0), (0.06, y, 0)], 0.026, STEEL, sides=8)
        m.box((0.02, y - 0.045, -0.045), (0.11, y + 0.045, 0.045), WORN, bevel=0.012)
        wheel(m, (0.065, y, 0.125), SOUTH, 0.05)
    m.box((0.04, 0.345, -0.032), (0.09, 0.955, 0.032), DARK, bevel=0.008)
    m.box((0.05, 0.38, 0.032), (0.08, 0.66, 0.036), (0.42, 0.55, 0.56))
    m.box((0.05, 0.66, 0.032), (0.08, 0.92, 0.036), (0.75, 0.78, 0.76))
    m.box((0.05, 0.38, -0.036), (0.08, 0.66, -0.032), (0.42, 0.55, 0.56))
    m.box((0.05, 0.66, -0.036), (0.08, 0.92, -0.032), (0.75, 0.78, 0.76))
    return m


def fuel_bin(name, w, h, d):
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


def chute(name, w, h, d):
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


def feeder(name, w, h, d):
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
    return m


def fan(name, w, h, d):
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
    turns = 22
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
    flange(m, (cx, cy, front + 0.004), SOUTH, 0.43 * size, STEEL, bolts=12, thick=0.03, sides=20)
    m.tube([(cx, cy, front + 0.03), (cx, cy, front + 0.16), (cx, cy, z - 0.12)], [0.3 * size, 0.33 * size, 0.4 * size], WORN, sides=20, caps=False)
    m.disc((cx, cy, front + 0.05), SOUTH, 0.31 * size, 0.004, DARK, sides=20)
    for i in range(3):
        a = math.pi * i / 3
        u, v = math.cos(a) * 0.35 * size, math.sin(a) * 0.35 * size
        m.tube([(cx - u, cy - v, z - 0.16), (cx + u, cy + v, z - 0.16)], 0.01, STEEL, sides=4, caps=False)
    # Pedestal, coupling and motor behind.
    m.box((cx - 0.2, base, -0.44), (cx + 0.2, cy - 0.1, -0.2), STEEL, bevel=0.02)
    m.box((cx - 0.13, cy - 0.12, -0.42), (cx + 0.13, cy + 0.11, -0.22), WORN, bevel=0.03)
    m.tube([(cx, cy, -0.5), (cx, cy, back)], 0.045, WORN, sides=10, caps=False)
    m.box((cx - 0.26, base, -z + 0.08), (cx + 0.26, cy - 0.24 * size, -0.5), STEEL, bevel=0.02)
    m.tube([(cx, cy, -z + 0.1), (cx, cy, -0.5)], 0.25 * size, MOTOR, sides=20)
    for i in range(6):
        dz = -z + 0.14 + i * 0.055
        m.tube([(cx, cy, dz), (cx, cy, dz + 0.014)], 0.265 * size, MOTOR, sides=20, caps=False)
    m.box((cx + 0.2 * size, cy - 0.08, -0.78), (cx + 0.36 * size, cy + 0.12, -0.56), STEEL, bevel=0.015)
    for dx in (-0.72, 0.8):
        m.box((cx + dx - 0.06, base, 0.1), (cx + dx + 0.06, cy - 0.3 * size, 0.42), STEEL)
    return m


def ash_hopper(name, w, h, d):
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
    # A steel bin underneath to take it away.
    m.box((-0.34, 0.02, -0.42), (0.34, 0.3, 0.42), MOTOR, bevel=0.02)
    return m


def lamp(name, w, h, d):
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


MAKERS = {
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
    'Exhaust fan': fan,
    'Air fan': fan,
    'Ash hopper': ash_hopper,
}


def main():
    with open(os.path.join(ROOT, 'src/data/map.json')) as f:
        station = json.load(f)
    house = next(a for a in station['areas'] if a['name'] == 'Boiler house')
    models = {}
    for e in station['equipment']:
        if not (house['x'] <= e['x'] < house['x'] + house['w'] and house['z'] <= e['z'] < house['z'] + house['d']):
            continue
        w, h, d = e['w'], round(e['h'] - e['bottom'], 3), e['d']
        # Machines of one kind and size share a model. The game finds it by this name.
        kind = e['name'][:-2] if e['name'][-2:] in (' A', ' B') else e['name']
        name = f'{kind} {w:g}x{h:g}x{d:g}'
        make = MAKERS[e['name']]
        if e['name'] == 'Boiler' and e['bottom'] > 0:
            make = bridge
        if name not in models:
            models[name] = (make(name, w, h, d), (w, h, d), e['bottom'] % 4 == 0)
    models['Lamp'] = (lamp('Lamp', 0, 0, 0), None, False)

    total = 0
    for name, (m, box, _) in models.items():
        count = triangles(m)
        total += count
        points = [p for f in m.faces for p in f[0]]
        low = [min(p[i] for p in points) for i in range(3)]
        high = [max(p[i] for p in points) for i in range(3)]
        print(f'{name:28} {count:6} triangles')
        if box:
            limit = ((-box[0] / 2, box[0] / 2), (0, box[1]), (-box[2] / 2, box[2] / 2))
            for i, axis in enumerate('xyz'):
                if low[i] < limit[i][0] - 0.002 or high[i] > limit[i][1] + 0.002:
                    raise SystemExit(f'{name} sticks out of its box along {axis}: {low[i]:.3f} to {high[i]:.3f}')
    print(f'{"All models":28} {total:6} triangles')

    bpy.ops.wm.read_factory_settings(use_empty=True)
    shades = contact_shade([m for m, _, floor in models.values() if floor])
    shades.update(contact_shade([m for m, _, floor in models.values() if not floor], floor=False))
    build([m for m, _, _ in models.values()], shades)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    export(OUT)
    print(f'{os.path.getsize(OUT) / 1e6:.2f} MB written')


if __name__ == '__main__':
    main()
