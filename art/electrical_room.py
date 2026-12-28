# Builds the electrical room machines as one glTF file.
#
#   python art/electrical_room.py
#
# Needs Blender's own Python package (pip install bpy==5.3.1). The game never
# runs this. Every design is invented. Each machine is made to the size it has in
# src/data/map.json and stays inside that box, because the box is what the player
# walks into. What hangs on the walls is made facing south, with its back at z 0.
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from parts import DARK, EAST, KERB, MOTOR, NORTH, SOUTH, STEEL, UP, WORN, dial, flange, make_room
from shapes import Model

CABINET = (0.33, 0.37, 0.36)
DOOR = (0.39, 0.43, 0.41)
GLASS = (0.028, 0.035, 0.04)
PALE = (0.60, 0.61, 0.57)
GREEN = (0.10, 0.26, 0.17)
HOT = (0.135, 0.115, 0.10)
JAR = (0.52, 0.57, 0.56)
PLATES = (0.20, 0.215, 0.21)
LEAD = (0.27, 0.275, 0.28)
CABLE = (0.035, 0.037, 0.04)

# What fills each metre of the switchgear, from north to south.
BAYS = ('drawers', 'drawers', 'drawers', 'relays', 'breaker', 'supply', 'breaker', 'breaker', 'supply', 'breaker')


def pilot(m, at, way, radius, paint):
    """A small round light in a dark ring."""
    end = [a + w * 0.016 for a, w in zip(at, way)]
    m.tube([at, end], radius, DARK, sides=6)
    right = (way[2], 0, -way[0])
    ring = [2 * math.pi * i / 6 for i in range(6)]
    m.face([(end[0] + way[0] * 0.002 + right[0] * math.cos(a) * radius * 0.72, end[1] + math.sin(a) * radius * 0.72, end[2] + way[2] * 0.002 + right[2] * math.cos(a) * radius * 0.72) for a in ring], paint)


def switchgear(name, w, h, d, bottom):
    """A row of steel cubicles that share out the station's power. The breakers are behind the middle doors."""
    m = Model(name)
    back, front = -w / 2 + 0.01, 0.36
    m.box((back, 0, -d / 2 + 0.03), (front - 0.03, 0.1, d / 2 - 0.03), DARK, step=1, skip='bottom west')
    # The dark behind the gaps between the cubicles, and the box over the bars that join them.
    m.box((back, 0.1, -d / 2 + 0.02), (front - 0.03, h - 0.12, d / 2 - 0.02), DARK, step=1, skip='bottom west')
    m.box((back, h - 0.1, -d / 2 + 0.06), (0.02, h, d / 2 - 0.06), CABINET, step=1, skip='bottom west')
    wide = d / len(BAYS)

    for i, kind in enumerate(BAYS):
        z0 = -d / 2 + i * wide
        mid = z0 + wide / 2
        # No two cubicles have aged quite alike.
        tone = 1 + 0.05 * math.sin(i * 2.4)
        shell, door = [tuple(c * tone for c in paint) for paint in (CABINET, DOOR)]
        m.box((back, 0.1, z0 + 0.008), (front, h - 0.1, z0 + wide - 0.008), shell, step=0.55, skip='bottom west')

        def slab(y0, y1, dz0=-0.45, dz1=0.45, deep=0.028, paint=door):
            m.box((front, y0, mid + dz0), (front + deep, y1, mid + dz1), paint, bevel=0.008)

        def lever(y, dz, tall=0.16):
            m.box((front + 0.028, y - 0.03, mid + dz - 0.022), (front + 0.045, y + 0.03, mid + dz + 0.022), DARK)
            m.box((front + 0.045, y - tall, mid + dz - 0.011), (front + 0.064, y + 0.02, mid + dz + 0.011), WORN)

        def plate(y, dz, across=0.2, up=0.045):
            m.box((front + 0.028, y - up / 2, mid + dz - across / 2), (front + 0.031, y + up / 2, mid + dz + across / 2), PALE, skip='west')

        def light(y, dz, paint):
            pilot(m, (front + 0.028, y, mid + dz), EAST, 0.017, paint)

        def switch(y, dz):
            m.tube([(front + 0.028, y, mid + dz), (front + 0.04, y, mid + dz)], 0.034, DARK, sides=10)
            m.box((front + 0.04, y - 0.036, mid + dz - 0.01), (front + 0.075, y + 0.02, mid + dz + 0.01), DARK, skip='west')

        def relay(y, dz):
            m.box((front + 0.028, y - 0.095, mid + dz - 0.065), (front + 0.075, y + 0.095, mid + dz + 0.065), DARK, bevel=0.008)
            m.box((front + 0.075, y - 0.07, mid + dz - 0.045), (front + 0.077, y + 0.07, mid + dz + 0.045), GLASS, skip='west')
            m.box((front + 0.077, y - 0.06, mid + dz - 0.03), (front + 0.078, y - 0.02, mid + dz + 0.03), PALE, skip='west')

        def louvres(y0, count, half=0.28):
            for k in range(count):
                y = y0 + k * 0.042
                m.box((front + 0.028, y, mid - half), (front + 0.038, y + 0.012, mid + half), shell, skip='west')
                m.box((front + 0.028, y - 0.016, mid - half), (front + 0.0295, y, mid + half), GLASS, skip='west')

        if kind == 'drawers':
            # Motor starters, each in a drawer of its own that can be pulled out and swapped.
            rows = ((0.14, 0.4), (0.42, 0.68), (0.7, 0.96), (0.98, 1.24), (1.26, 1.52), (1.54, 1.8), (1.82, 2.07))
            for y0, y1 in rows:
                y = (y0 + y1) / 2
                slab(y0, y1, -0.44, 0.3)
                m.tube([(front + 0.028, y, mid + 0.17), (front + 0.042, y, mid + 0.17)], 0.05, DARK, sides=8)
                m.box((front + 0.042, y - 0.048, mid + 0.159), (front + 0.066, y + 0.048, mid + 0.181), WORN, skip='west')
                plate(y + 0.05, -0.24, 0.22)
                light(y - 0.05, -0.32, GREEN)
                light(y - 0.05, -0.24, PALE)
                light(y - 0.05, -0.16, GLASS)
            # The cables of every drawer run down behind one tall door.
            slab(0.14, 2.07, 0.32, 0.46)
            lever(1.1, 0.425, 0.1)
            continue

        slab(0.14, 0.6)
        louvres(0.24, 7)
        slab(0.63, 1.4)
        slab(1.43, 2.07)
        for y in (0.74, 1.29, 1.53, 1.97):
            m.tube([(front + 0.02, y - 0.035, mid - 0.455), (front + 0.02, y + 0.035, mid - 0.455)], 0.013, DARK, sides=6)
        lever(1.06, 0.39)
        lever(1.8, 0.39, 0.1)
        plate(2.02, 0, 0.36, 0.05)
        # A window to see that the breaker behind it really is open.
        m.box((front + 0.028, 0.98, mid - 0.2), (front + 0.04, 1.28, mid + 0.2), DARK, bevel=0.008)
        m.box((front + 0.04, 1.005, mid - 0.175), (front + 0.042, 1.255, mid + 0.175), GLASS, skip='west')
        m.tube([(front + 0.028, 0.8, mid - 0.1), (front + 0.036, 0.8, mid - 0.1)], 0.036, DARK, sides=10)
        plate(0.8, 0.1, 0.16, 0.06)

        if kind == 'supply':
            for dz in (-0.27, 0, 0.27):
                dial(m, (front + 0.062, 1.83, mid + dz), EAST, 0.098)
            for dz, paint in ((-0.3, GREEN), (-0.22, PALE), (-0.14, GLASS)):
                light(1.58, dz, paint)
            switch(1.58, 0.02)
            switch(1.58, 0.19)
        elif kind == 'breaker':
            dial(m, (front + 0.062, 1.83, mid - 0.22), EAST, 0.098)
            relay(1.83, 0.02)
            relay(1.83, 0.2)
            for dz, paint in ((-0.3, GREEN), (-0.22, GLASS)):
                light(1.58, dz, paint)
            switch(1.58, 0.02)
        else:
            for y in (1.86, 1.62):
                for dz in (-0.28, -0.11, 0.06, 0.23):
                    relay(y, dz)

    # The bolted plate at each open end, and the lifting eyes.
    for s, way in ((-1, NORTH), (1, SOUTH)):
        z = s * (d / 2 - 0.02)
        for y in (0.3, 1.1, 1.9):
            for x in (back + 0.08, front - 0.08):
                m.stud((x, y, z), way, 0.01, DARK)
    return m


def generator(name, w, h, d, bottom):
    """A diesel engine that turns a generator of its own, on a frame with the fuel in it. Its controls face east."""
    m = Model(name)
    m.box((-w / 2 + 0.03, 0, -d / 2 + 0.03), (w / 2 - 0.03, 0.09, d / 2 - 0.03), KERB, bevel=0.025)
    for z in (-1.35, 0, 1.35):
        for x in (-0.42, 0.42):
            m.tube([(x, 0.09, z), (x, 0.13, z)], 0.055, DARK, sides=10)
    m.box((-0.54, 0.13, -1.62), (0.54, 0.4, 1.62), MOTOR, bevel=0.02)
    for s in (-1, 1):
        lo, hi = sorted((s * 0.54, s * 0.565))
        m.box((lo, 0.35, -1.64), (hi, 0.42, 1.64), STEEL)
        m.box((lo, 0.12, -1.64), (hi, 0.17, 1.64), STEEL)
    m.tube([(0.36, 0.4, 1.12), (0.36, 0.47, 1.12)], 0.035, STEEL, sides=10)
    m.tube([(0.36, 0.47, 1.12), (0.36, 0.5, 1.12)], 0.05, DARK, sides=10)

    # The engine: six cylinders in line, from the flywheel in the north to the fan in the south.
    m.box((-0.17, 0.42, -0.2), (0.17, 0.58, 0.86), DARK, bevel=0.03)
    m.box((-0.24, 0.56, -0.26), (0.24, 0.92, 0.92), MOTOR, bevel=0.025)
    m.box((-0.19, 0.92, -0.24), (0.19, 1.04, 0.9), MOTOR, bevel=0.012)
    for i in range(6):
        z = -0.145 + i * 0.19
        m.box((-0.13, 1.04, z - 0.08), (0.13, 1.13, z + 0.08), WORN, bevel=0.022)
        m.tube([(0, 1.13, z), (0, 1.145, z)], 0.018, DARK, sides=6)
        # Hot gas leaves to the west and air comes in from the east.
        m.tube([(-0.18, 0.99, z), (-0.31, 0.99, z)], 0.036, HOT, sides=8, caps=False)
        m.tube([(0.18, 0.98, z), (0.27, 0.98, z)], 0.034, STEEL, sides=8, caps=False)
        # Fuel, in a thin steel pipe to each cylinder.
        m.tube([(0.3, 0.76, 0.06 + i * 0.045), (0.32, 0.86, 0.06 + i * 0.045), (0.21, 1.07, z), (0.1, 1.09, z)], 0.006, WORN, sides=4, caps=False)
    m.box((0.23, 0.925, -0.24), (0.34, 1.035, 0.9), STEEL, bevel=0.02)
    m.box((0.24, 0.6, 0.0), (0.35, 0.76, 0.36), STEEL, bevel=0.015)
    for z in (0.52, 0.68):
        m.tube([(0.31, 0.5, z), (0.31, 0.52, z), (0.31, 0.72, z), (0.31, 0.74, z)], [0.045, 0.055, 0.055, 0.04], PALE, sides=12)
        m.box((0.24, 0.74, z - 0.05), (0.36, 0.79, z + 0.05), DARK)
    m.tube([(-0.33, 0.99, -0.2), (-0.33, 0.99, 0.62)], 0.055, HOT, sides=10)
    # The turbocharger, which the hot gas spins on its way up the exhaust.
    m.tube([(-0.33, 1.02, 0.55), (-0.33, 1.14, 0.62), (-0.33, 1.2, 0.72)], 0.05, HOT, sides=10, caps=False)
    m.tube([(-0.33, 1.2, 0.66), (-0.33, 1.2, 0.68), (-0.33, 1.2, 0.77), (-0.33, 1.2, 0.79)], [0.08, 0.125, 0.125, 0.08], HOT, sides=14)
    m.tube([(-0.33, 1.2, 0.5), (-0.33, 1.2, 0.52), (-0.33, 1.2, 0.6), (-0.33, 1.2, 0.62)], [0.07, 0.115, 0.115, 0.07], STEEL, sides=14)
    m.tube([(-0.33, 1.2, 0.78), (-0.33, 1.2, 0.85), (-0.27, 1.3, 0.85), (-0.1, 1.38, 0.85), (0, 1.45, 0.85), (0, h - 0.02, 0.85)], 0.085, HOT, sides=12, caps=False)
    flange(m, (0, h - 0.05, 0.85), UP, 0.15, STEEL, bolts=8, thick=0.03, sides=14)
    # The air filter.
    m.tube([(-0.33, 1.2, 0.5), (-0.33, 1.24, 0.34), (-0.26, 1.33, 0.2), (-0.1, 1.36, 0.14)], 0.055, DARK, sides=10, caps=False)
    m.tube([(-0.12, 1.36, 0.14), (-0.1, 1.36, 0.14), (0.28, 1.36, 0.14), (0.3, 1.36, 0.14)], [0.12, 0.15, 0.15, 0.12], WORN, sides=16)
    for x in (-0.02, 0.18):
        m.tube([(x, 1.36, 0.14), (x + 0.02, 1.36, 0.14)], 0.155, STEEL, sides=16, caps=False)
    m.box((-0.03, 1.13, 0.11), (0.21, 1.23, 0.17), STEEL)

    # The fan, its belts, and the radiator it blows through.
    m.tube([(0, 0.62, 0.92), (0, 0.62, 0.99)], 0.12, STEEL, sides=14)
    m.tube([(0, 0.95, 0.92), (0, 0.95, 0.99)], 0.075, STEEL, sides=12)
    for s in (-1, 1):
        m.tube([(s * 0.118, 0.64, 0.965), (s * 0.074, 0.96, 0.965)], 0.011, CABLE, sides=4, caps=False)
    m.tube([(0, 0.95, 0.99), (0, 0.95, 1.12)], 0.05, DARK, sides=8)
    for i in range(6):
        a = 2 * math.pi * i / 6
        c, s = math.cos(a), math.sin(a)
        blade = [(c * 0.05 - s * 0.05, s * 0.05 + c * 0.05, 1.03), (c * 0.05 + s * 0.05, s * 0.05 - c * 0.05, 1.09), (c * 0.38 + s * 0.07, s * 0.38 - c * 0.07, 1.09), (c * 0.38 - s * 0.07, s * 0.38 + c * 0.07, 1.03)]
        points = [(x, 0.95 + y, z) for x, y, z in blade]
        m.face(points, PALE)
        m.face(points[::-1], PALE)
    m.tube([(0, 0.95, 1.05), (0, 0.95, 1.2)], [0.42, 0.45], STEEL, sides=20, caps=False)
    m.tube([(0, 0.95, 1.2), (0, 0.95, 1.05)], [0.44, 0.41], DARK, sides=20, caps=False)
    for r in (0.16, 0.28, 0.41):
        m.tube([(math.cos(a) * r, 0.95 + math.sin(a) * r, 1.02) for a in (2 * math.pi * i / 16 for i in range(17))], 0.005, WORN, sides=4, caps=False)
    for i in range(4):
        a = math.pi * i / 4
        u, v = math.cos(a) * 0.42, math.sin(a) * 0.42
        m.tube([(-u, 0.95 - v, 1.02), (u, 0.95 + v, 1.02)], 0.005, WORN, sides=4, caps=False)
    m.box((-0.56, 0.42, 1.2), (0.56, 1.46, 1.46), STEEL, bevel=0.015)
    m.box((-0.48, 0.5, 1.46), (0.48, 1.32, 1.465), GLASS, skip='north')
    for i in range(20):
        y = 0.52 + i * 0.041
        m.box((-0.48, y, 1.464), (0.48, y + 0.014, 1.478), STEEL, skip='north')
    for x in (-0.24, 0, 0.24):
        m.box((x - 0.012, 0.5, 1.464), (x + 0.012, 1.32, 1.49), STEEL, skip='north')
    m.tube([(0.3, 1.45, 1.33), (0.3, 1.5, 1.33)], 0.045, DARK, sides=10)
    m.tube([(0.12, 1.08, 0.86), (0.12, 1.24, 0.96), (0.12, 1.3, 1.2)], 0.038, CABLE, sides=8, caps=False)
    m.tube([(-0.2, 0.66, 0.9), (-0.3, 0.56, 1.02), (-0.3, 0.56, 1.2)], 0.038, CABLE, sides=8, caps=False)

    # The generator on the end of the shaft, with the box its cables leave from.
    cy = 0.78
    m.tube([(0, cy, -0.26), (0, cy, -0.3), (0, cy, -0.44), (0, cy, -0.46)], [0.3, 0.35, 0.35, 0.33], STEEL, sides=22)
    m.tube([(0, cy, -0.46), (0, cy, -1.2)], 0.335, CABINET, sides=22, caps=False)
    m.tube([(0, cy, -1.2), (0, cy, -1.34), (0, cy, -1.38)], [0.335, 0.31, 0.2], CABINET, sides=22)
    for z in (-0.52, -1.16):
        m.tube([(0, cy, z), (0, cy, z - 0.03)], 0.345, STEEL, sides=22, caps=False)
    for i in range(10):
        a = 2 * math.pi * i / 10
        u, v = math.cos(a) * 0.26, math.sin(a) * 0.26
        m.box((u - 0.03, cy + v - 0.012, -1.372), (u + 0.03, cy + v + 0.012, -1.34), GLASS)
    for z in (-0.62, -1.08):
        m.box((-0.3, 0.42, z - 0.05), (0.3, 0.56, z + 0.05), STEEL)
    m.box((-0.24, 1.06, -1.14), (0.24, 1.34, -0.56), CABINET, bevel=0.015)
    for x in (-0.19, 0.19):
        for z in (-1.09, -0.61):
            m.stud((x, 1.34, z), UP, 0.011, DARK)
    for i in range(4):
        x = -0.12 + i * 0.08
        m.tube([(x - 0.12, 1.2, -1.02 + i * 0.05), (-0.36, 1.16, -1.02 + i * 0.05), (-0.42, 1.0, -1.02 + i * 0.05), (-0.44, 0.4, -1.02 + i * 0.05)], 0.02, CABLE, sides=6, caps=False)

    # The controls, on a stand of their own so that they don't shake.
    x = 0.66
    for z in (-1.2, -0.7):
        m.box((0.56, 0.4, z - 0.025), (0.61, 0.9, z + 0.025), STEEL)
    m.box((0.46, 0.84, -1.32), (x, 1.46, -0.58), CABINET, bevel=0.012)
    m.box((x, 0.88, -1.28), (x + 0.018, 1.42, -0.62), DOOR, bevel=0.006)
    for z in (-1.14, -0.95, -0.76):
        dial(m, (x + 0.05, 1.29, z), EAST, 0.074)
    for i, paint in enumerate((GREEN, PALE, GLASS, GLASS)):
        z = -1.16 + i * 0.09
        pilot(m, (x + 0.018, 1.13, z), EAST, 0.02, paint)
    m.tube([(x + 0.018, 1.0, -1.1), (x + 0.03, 1.0, -1.1)], 0.045, DARK, sides=12)
    m.box((x + 0.03, 0.965, -1.112), (x + 0.066, 1.035, -1.088), WORN, bevel=0.005)
    for z, paint in ((-0.94, GREEN), (-0.8, DARK)):
        m.tube([(x + 0.018, 1.0, z), (x + 0.03, 1.0, z)], 0.045, WORN, sides=12)
        m.tube([(x + 0.03, 1.0, z), (x + 0.055, 1.0, z)], 0.032, paint, sides=12)
    m.box((x + 0.018, 1.11, -0.78), (x + 0.021, 1.15, -0.66), PALE, skip='west')
    for z in (-1.0, -0.95):
        m.tube([(0.5, 0.86, z), (0.44, 0.7, z), (0.4, 0.44, z)], 0.014, CABLE, sides=5, caps=False)

    # Two batteries to start it with.
    for z in (-0.02, 0.3):
        m.box((-0.52, 0.42, z), (-0.32, 0.62, z + 0.27), CABLE, bevel=0.01)
        m.box((-0.53, 0.58, z - 0.01), (-0.31, 0.65, z + 0.28), DARK, bevel=0.01)
        for s in (0.06, 0.21):
            m.tube([(-0.42, 0.65, z + s), (-0.42, 0.68, z + s)], 0.013, LEAD, sides=6)
    m.tube([(-0.42, 0.675, 0.19), (-0.42, 0.7, 0.27), (-0.42, 0.675, 0.36)], 0.011, CABLE, sides=5, caps=False)
    return m


def batteries(name, w, h, d, bottom):
    """Rows of cells on a stepped rack, which keep the controls alive with everything else out. Faces north."""
    m = Model(name)
    steps = ((-0.45, 0.12), (0.03, 0.46))
    for z, y in steps:
        for dz in (0.0, 0.41):
            m.box((-w / 2 + 0.03, y - 0.045, z + dz - 0.02), (w / 2 - 0.03, y, z + dz + 0.02), MOTOR, step=1)
        m.box((-w / 2 + 0.03, y, z - 0.028), (w / 2 - 0.03, y + 0.05, z - 0.02), MOTOR, step=1)
    for i in range(5):
        x = -w / 2 + 0.06 + i * (w - 0.12) / 4
        for z, y in steps:
            for dz in (0.0, 0.41):
                m.box((x - 0.022, 0.03, z + dz - 0.022), (x + 0.022, y - 0.045, z + dz + 0.022), MOTOR)
                m.box((x - 0.04, 0, z + dz - 0.04), (x + 0.04, 0.03, z + dz + 0.04), DARK, skip='bottom')
            m.box((x - 0.018, y - 0.075, z), (x + 0.018, y - 0.045, z + 0.41), MOTOR)
    count, tall = 20, 0.37
    pitch = (w - 0.16) / count
    for z, y in steps:
        for row in (0, 1):
            near = z + 0.008 + row * 0.205
            for i in range(count):
                x = -w / 2 + 0.08 + (i + 0.5) * pitch
                half = pitch / 2 - 0.013
                m.box((x - half, y, near), (x + half, y + tall, near + 0.185), JAR, skip='bottom south')
                m.box((x - half + 0.012, y + 0.04, near - 0.0015), (x + half - 0.012, y + tall - 0.12, near), PLATES, skip='south top bottom east west')
                m.box((x - half - 0.003, y + tall, near - 0.003), (x + half + 0.003, y + tall + 0.025, near + 0.188), DARK, skip='bottom')
                for dz in (0.045, 0.14):
                    m.box((x - 0.013, y + tall + 0.025, near + dz - 0.013), (x + 0.013, y + tall + 0.05, near + dz + 0.013), LEAD, skip='bottom')
                # Each cell is joined to the next, first at the back and then at the front.
                if i < count - 1:
                    dz = (0.045, 0.14)[(i + row) % 2]
                    m.box((x - 0.018, y + tall + 0.05, near + dz - 0.014), (x + pitch + 0.018, y + tall + 0.058, near + dz + 0.014), WORN, skip='bottom')
                m.box((x - 0.014, y + tall + 0.025, near + 0.078), (x + 0.014, y + tall + 0.045, near + 0.106), PALE, skip='bottom')
    for z, y in steps:
        for dz in (0.1, 0.305):
            m.tube([(w / 2 - 0.17, y + tall + 0.055, z + dz), (w / 2 - 0.05, y + tall + 0.045, z + dz), (w / 2 - 0.03, y + tall - 0.1, z + dz), (w / 2 - 0.03, 0.02, z + dz)], 0.013, CABLE, sides=5, caps=False)
    return m


def conduits(m, y0, y1, spots, z=0.06, radius=0.021):
    """Steel pipes for cables, from the top of a cabinet up the wall."""
    for x in spots:
        m.tube([(x, y0, z), (x, y1, z)], radius, WORN, sides=8, caps=False)
        m.tube([(x, y0, z), (x, y0 + 0.035, z)], radius + 0.012, STEEL, sides=8)
    lo, hi = min(spots) - 0.05, max(spots) + 0.05
    for i in range(1, 1 + int((y1 - y0) / 0.6)):
        m.box((lo, y0 + i * 0.6 - 0.015, 0), (hi, y0 + i * 0.6 + 0.015, z + radius + 0.004), STEEL)


# How far a wall cabinet's foot is under the tray that its cables go up to.
RUN = 2.05


def distribution_board(name):
    """Small breakers for lights, sockets and motors, behind a frame."""
    m = Model(name)
    w, h, deep = 0.8, 1.1, 0.15
    m.box((-w / 2, 0, 0), (w / 2, h, deep), CABINET, bevel=0.01)
    m.box((-w / 2 + 0.03, 0.03, deep), (w / 2 - 0.03, h - 0.03, deep + 0.02), DOOR, bevel=0.006)
    m.box((-0.25, 0.2, deep + 0.02), (0.25, 0.95, deep + 0.024), DARK, skip='north')
    for i in range(10):
        y = 0.235 + i * 0.07
        for s in (-1, 1):
            lo, hi = sorted((s * 0.03, s * 0.2))
            m.box((lo, y, deep + 0.024), (hi, y + 0.052, deep + 0.034), CABLE, skip='north')
            x = s * (0.085 if (i * 7 + s) % 5 else 0.06)
            m.box((x - 0.014, y + 0.014, deep + 0.034), (x + 0.014, y + 0.038, deep + 0.048), PALE, skip='north')
    m.box((-0.12, 1.0, deep + 0.02), (0.12, 1.045, deep + 0.023), PALE, skip='north')
    m.box((0.3, 0.52, deep + 0.02), (0.33, 0.64, deep + 0.045), DARK, bevel=0.005)
    for y in (0.2, 0.9):
        m.box((-0.385, y - 0.04, deep + 0.004), (-0.365, y + 0.04, deep + 0.03), DARK)
    conduits(m, h, RUN, (-0.22, -0.13, 0.05, 0.2))
    return m


def transfer_switch(name):
    """Swaps the station from the town's power to the backup generator's, and back."""
    m = Model(name)
    w, h, deep = 0.95, 1.3, 0.17
    m.box((-w / 2, 0, 0), (w / 2, h, deep), CABINET, bevel=0.012)
    m.box((-w / 2 + 0.03, 0.03, deep), (w / 2 - 0.03, h - 0.03, deep + 0.022), DOOR, bevel=0.006)
    at = deep + 0.022
    m.disc((0, 0.62, at), SOUTH, 0.13, 0.012, DARK, sides=20)
    m.tube([(0, 0.62, at + 0.012), (0, 0.62, at + 0.04)], 0.045, STEEL, sides=12)
    m.tube([(0, 0.62, at + 0.03), (0.1, 0.76, at + 0.034), (0.15, 0.83, at + 0.034)], [0.02, 0.016, 0.02], PALE, sides=8)
    for x in (-0.17, 0.17):
        m.box((x - 0.05, 0.85, at), (x + 0.05, 0.885, at + 0.003), PALE, skip='north')
        dial(m, (x * 1.35, 1.08, at + 0.034), SOUTH, 0.085)
    for x, paint in ((-0.08, GREEN), (0, GLASS), (0.08, GREEN)):
        pilot(m, (x, 0.35, at), SOUTH, 0.019, paint)
    for k in range(4):
        m.box((-0.3, 0.12 + k * 0.035, at), (0.3, 0.132 + k * 0.035, at + 0.008), STEEL, skip='north')
    conduits(m, h, RUN, (-0.3, -0.18, 0.18, 0.3), radius=0.028)
    return m


def battery_charger(name):
    """Keeps the batteries full while the station has power."""
    m = Model(name)
    w, h, deep = 0.7, 1.15, 0.18
    m.box((-w / 2, 0, 0), (w / 2, h, deep), CABINET, bevel=0.012)
    m.box((-w / 2 + 0.03, 0.03, deep), (w / 2 - 0.03, h - 0.03, deep + 0.018), DOOR, bevel=0.006)
    at = deep + 0.018
    for x in (-0.14, 0.14):
        dial(m, (x, 0.9, at + 0.034), SOUTH, 0.09)
    for x, paint in ((-0.2, GREEN), (-0.12, PALE), (-0.04, GLASS)):
        pilot(m, (x, 0.7, at), SOUTH, 0.019, paint)
    m.tube([(0.16, 0.7, at), (0.16, 0.7, at + 0.03)], [0.045, 0.038], DARK, sides=12)
    for k in range(9):
        y = 0.13 + k * 0.045
        m.box((-0.24, y, at), (0.24, y + 0.013, at + 0.011), CABINET, skip='north')
        m.box((-0.24, y - 0.017, at), (0.24, y, at + 0.0015), GLASS, skip='north')
    m.box((-0.33, 0.45, deep + 0.004), (-0.31, 0.6, deep + 0.03), DARK)
    conduits(m, h, RUN, (-0.12, 0.12))
    return m


def cable_drop(name):
    """Cables coming down out of a tray into the top of a cubicle. Its foot is on the cubicle."""
    m = Model(name)
    m.box((-0.2, 0, -0.1), (0.2, 0.05, 0.1), STEEL, bevel=0.008)
    for i, x in enumerate((-0.14, -0.05, 0.04, 0.13)):
        m.tube([(x, 0.05, 0), (x, 0.08, 0)], 0.034, DARK, sides=8)
        m.tube([(x, 0.05, 0), (x, 0.52, 0.0), (x + 0.02, 0.62, 0.03 - i * 0.02), (x + 0.1, 0.67, 0.05 - i * 0.03)], 0.024, CABLE, sides=7, caps=False)
    return m


def silencer(name):
    """The fat drum in the exhaust that takes the roar out of it, slung from the ceiling. It lies north to south."""
    m = Model(name)
    m.tube([(0, 0, -0.8), (0, 0, -0.64), (0, 0, 0.64), (0, 0, 0.8)], [0.12, 0.21, 0.21, 0.12], HOT, sides=20)
    for z, way in ((-0.8, NORTH), (0.8, SOUTH)):
        flange(m, (0, 0, z), way, 0.17, STEEL, bolts=8, thick=0.03, sides=16)
    for z in (-0.42, 0.42):
        m.tube([(0, 0, z - 0.03), (0, 0, z + 0.03)], 0.22, STEEL, sides=20, caps=False)
        for x in (-0.215, 0.215):
            m.tube([(x, 0, z), (x, 0.6, z)], 0.011, WORN, sides=6, caps=False)
    return m


def lamp(name):
    """Two bright tubes under a folded steel shade, hung close under a low ceiling."""
    m = Model(name)
    half = 0.62
    for s in (-1, 1):
        m.quad((-half, 0.0, s * 0.17), (2 * half, 0, 0), (0, 0.075, -s * 0.11), MOTOR) if s > 0 else m.quad((half, 0.0, s * 0.17), (-2 * half, 0, 0), (0, 0.075, -s * 0.11), MOTOR)
        # The inside of the shade is white.
        m.quad((half, 0.0, s * 0.168), (-2 * half, 0, 0), (0, 0.073, -s * 0.11), PALE) if s > 0 else m.quad((-half, 0.0, s * 0.168), (2 * half, 0, 0), (0, 0.073, -s * 0.11), PALE)
        m.tube([(-half + 0.05, 0.015, s * 0.07), (half - 0.05, 0.015, s * 0.07)], 0.019, (1, 1, 1), 'glow', sides=8)
        m.box((s * half - 0.02, -0.005, -0.1), (s * half + 0.02, 0.075, 0.1), STEEL)
    m.box((-half, 0.062, -0.065), (half, 0.13, 0.065), STEEL, bevel=0.01)
    for x in (-0.42, 0.42):
        m.tube([(x, 0.13, 0), (x, 0.4, 0)], 0.008, WORN, sides=5, caps=False)
    return m


MAKERS = {'Switchgear': switchgear, 'Backup generator': generator, 'Batteries': batteries}
LOOSE = {
    'Hanging lamp': lamp,
    'Distribution board': distribution_board,
    'Transfer switch': transfer_switch,
    'Battery charger': battery_charger,
    'Cable drop': cable_drop,
    'Silencer': silencer,
}

if __name__ == '__main__':
    # The control room is right above, so only what stands on this floor is wanted.
    make_room('Electrical room', MAKERS, 'electrical-room.glb', LOOSE, top=3.8)
