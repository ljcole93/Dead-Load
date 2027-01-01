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

from doors import Door
from parts import DARK, EAST, GLASS, KERB, MOTOR, NORTH, SOUTH, STEEL, UP, WEST, WORN, Plates, flange, make_room, slats
from shapes import Model

CABINET = (0.33, 0.37, 0.36)
DOOR = (0.39, 0.43, 0.41)
PALE = (0.60, 0.61, 0.57)
GREEN = (0.10, 0.26, 0.17)
HOT = (0.135, 0.115, 0.10)
JAR = (0.52, 0.57, 0.56)
GRIDS = (0.20, 0.215, 0.21)
LEAD = (0.27, 0.275, 0.28)
CABLE = (0.035, 0.037, 0.04)
NEWER = (0.35, 0.385, 0.385)
RESIN = (0.215, 0.175, 0.135)
COPPER = (0.27, 0.165, 0.105)
TANK = (0.22, 0.285, 0.265)
BARE = (0.40, 0.41, 0.405)
MOULD = (0.10, 0.29, 0.185)
WHITE = (1, 1, 1)

# How far a sign stands off its wall. Any closer, and the wall is drawn over it when seen from the side.
OFF_WALL = 0.03

# The gauge faces, signs and names, which the game draws.
PLATES = Plates('electrical-room.json')

# The doors whose breakers the player resets, each with a big handle. The game
# draws the handle itself, as it moves, where src/world/breakers.ts says.
HANDLED = ('Primary air fan', 'Feed pump A', 'Feed pump B', 'ID fan')
# The two with half-height doors, one over the other, where five drawers were, from the top down.
HALF_HEIGHT = (('Secondary air fan', 0.83, 1.515), ('FGR fan', 0.14, 0.825))
# The feeders' breakers are in the motor control center, each with a smaller handle.
FEEDERS = ('Fuel feeder A', 'Fuel feeder B')
# How high the handle's hub is, as src/world/breakers.ts has it.
HUB = 1.1

# What fills each metre of the switchgear, from north to south.
BAYS = (
    ('drawers', ('Turbine hall lights', 'Boiler house lights', 'Pump room lights', 'Lights and receptacles', 'Fence', 'Gate', 'Yard lights')),
    ('drawers', ('Control room', 'Safe room')),
    ('breaker', 'Primary air fan'),
    ('relays', 'Relays'),
    ('breaker', 'Feed pump A'),
    ('supply', 'Station service transformer'),
    ('breaker', 'Feed pump B'),
    ('breaker', 'Motor control center'),
    ('supply', 'Backup generator'),
    ('breaker', 'ID fan'),
)


# What the plate on each of the switchgear's upper doors says: the name, and what the board can't tell.
CUBICLES = {
    'Primary air fan': 'Primary air fan|F-1',
    'Secondary air fan': 'Secondary|air fan F-3',
    'FGR fan': 'FGR fan|F-4',
    'Relays': 'Relays',
    'Feed pump A': 'Feed pump A|P-1A',
    'Station service transformer': 'Station service transformer|Supply from T2',
    'Feed pump B': 'Feed pump B|P-1B',
    'Motor control center': 'Motor control center|MCC1',
    'Backup generator': 'Backup generator|Supply from DG1',
    'ID fan': 'ID fan|F-2',
}


def word(door, item, name):
    """A nameplate that fills its place on a door."""
    with door.item(item):
        PLATES.word(door.m, door.at(item, 0.003), door.way, door.size(item)[0], name, door.size(item)[1])


def meter(door, item, unit, out):
    """A round meter, its case filling its place."""
    with door.item(item):
        PLATES.dial(door.m, door.at(item, out), door.way, door.size(item)[0] / 2 / 1.12, unit)


def vent(door, item, count, tint, out=0.014):
    with door.item(item):
        slats(door.m, door.at(item), door.way, *door.size(item), count, tint, out=out)


def warning(door, item, name):
    with door.item(item):
        PLATES.sign(door.m, door.at(item, 0.002), door.way, door.size(item)[0], name)


def row(door, item, paints, radius):
    """Small round lights side by side, filling their place."""
    wide = door.size(item)[0]
    with door.item(item) as at:
        for i, paint in enumerate(paints):
            along = 0 if len(paints) == 1 else -wide / 2 + radius * 1.1 + i * (wide - radius * 2.2) / (len(paints) - 1)
            pilot(door.m, [a + door.right[k] * along for k, a in enumerate(at)], door.way, radius, paint)


def pilot(m, at, way, radius, paint):
    """A small round light in a dark ring."""
    end = [a + w * 0.012 for a, w in zip(at, way)]
    m.tube([at, end], [radius * 1.1, radius], DARK, sides=6, caps=False)
    light(m, end, way, radius, paint)


def switchgear(name, w, h, d, bottom):
    """A row of steel cubicles that share out the station's power. The breakers are behind the middle doors."""
    m = Model(name)
    back, front = -w / 2 + 0.01, 0.36
    m.box((back, 0, -d / 2 + 0.03), (front - 0.03, 0.1, d / 2 - 0.03), DARK, step=1, skip='bottom west')
    # The dark behind the gaps between the cubicles, and the box over the bars that join them.
    m.box((back, 0.1, -d / 2 + 0.02), (front - 0.03, h - 0.12, d / 2 - 0.02), DARK, step=1, skip='bottom west')
    m.box((back, h - 0.1, -d / 2 + 0.06), (0.02, h, d / 2 - 0.06), CABINET, step=1, skip='bottom west')
    wide = d / len(BAYS)

    for i, (kind, names) in enumerate(BAYS):
        z0 = -d / 2 + i * wide
        mid = z0 + wide / 2
        # No two cubicles have aged quite alike.
        tone = 1 + 0.05 * math.sin(i * 2.4)
        shell, door_paint = [tuple(c * tone for c in paint) for paint in (CABINET, DOOR)]
        m.box((back, 0.1, z0 + 0.008), (front, h - 0.1, z0 + wide - 0.008), shell, step=0.55, skip='bottom west')

        def slab(y0, y1, dz0=-0.45, dz1=0.45, deep=0.028, paint=door_paint):
            m.panel((front, (y0 + y1) / 2, mid + (dz0 + dz1) / 2), EAST, dz1 - dz0, y1 - y0, deep, paint, edge=0.01)

        def latch(door):
            _, x, _ = door.at('latch')
            y, z = door.at('latch')[1], door.at('latch')[2]
            tall = door.size('latch')[1]
            top = y + tall / 2
            with door.item('latch'):
                m.box((front + 0.028, top - 0.06, z - 0.022), (front + 0.045, top, z + 0.022), DARK)
                m.box((front + 0.045, top - tall, z - 0.011), (front + 0.064, top - 0.01, z + 0.011), WORN)

        def disc(door, item, paint=DARK):
            x, y, z = door.at(item)
            with door.item(item):
                m.tube([(x, y, z), (x + 0.008, y, z)], door.size(item)[0] / 2, paint, sides=10)

        def plate(door, item):
            x, y, z = door.at(item)
            wide, tall = door.size(item)
            with door.item(item):
                m.box((x, y - tall / 2, z - wide / 2), (x + 0.003, y + tall / 2, z + wide / 2), PALE, skip='west')

        def switch(door, item):
            x, y, z = door.at(item)
            with door.item(item):
                m.tube([(x, y, z), (x + 0.012, y, z)], 0.034, DARK, sides=10)
                m.box((x + 0.012, y - 0.035, z - 0.01), (x + 0.047, y + 0.02, z + 0.01), DARK, skip='west')

        def relay(door, item):
            x, y, z = door.at(item)
            with door.item(item):
                m.panel((x, y, z), EAST, *door.size(item), 0.047, DARK, edge=0.01)
                m.flat((x + 0.048, y, z), EAST, 0.09, 0.14, GLASS)
                m.flat((x + 0.049, y - 0.04, z), EAST, 0.06, 0.04, PALE)

        def hinges(door):
            for item in ('hingeLow', 'hingeHigh'):
                x, y, z = door.at(item, -0.008)
                with door.item(item):
                    m.tube([(x, y - 0.035, z), (x, y + 0.035, z)], 0.013, DARK, sides=6)

        def handle_plate(door, hub=None):
            """The plate a handle turns on, and its hub. The game draws the handle."""
            x, y, z = door.at('handle')
            across, tall = door.size('handle')
            with door.item('handle'):
                m.box((x, y - tall / 2, z - across / 2), (x + 0.008, y + tall / 2, z + across / 2), DARK, bevel=0.008)
                at = y if hub is None else hub
                m.tube([(x + 0.008, at, z), (x + 0.022, at, z)], 0.062, WORN, sides=14)

        def upright(kind, y0, y1, left=0.45, wide=0.9):
            """The door from y0 to y1, as seen from in front: its left edge is to the south."""
            return Door(m, kind, (front + 0.028, y0, mid + left), EAST, (wide, y1 - y0))

        if kind == 'drawers':
            # Motor starters, each in a drawer of its own that can be pulled out and swapped.
            rows = ((0.14, 0.4), (0.42, 0.68), (0.7, 0.96), (0.98, 1.24), (1.26, 1.52), (1.54, 1.8), (1.82, 2.07))
            for (y0, y1), name in zip(reversed(rows), names):
                slab(y0, y1, -0.44, 0.3)
                door = upright('switchgear drawer', y0, y1, 0.3, 0.74)
                word(door, 'name', name)
                x, y, z = door.at('knob')
                with door.item('knob'):
                    m.tube([(x, y, z), (x + 0.014, y, z)], 0.04, DARK, sides=8)
                    m.box((x + 0.014, y - 0.038, z - 0.011), (x + 0.038, y + 0.038, z + 0.011), WORN, skip='west')
                row(door, 'lamps', (GREEN, PALE, GLASS), 0.017)
                door.close()
            if len(names) < len(rows):
                for name, y0, y1 in HALF_HEIGHT:
                    slab(y0, y1, -0.44, 0.3)
                    door = upright('switchgear breaker half', y0, y1, 0.3, 0.74)
                    word(door, 'name', CUBICLES[name])
                    handle_plate(door)
                    warning(door, 'sign', 'Arc flash')
                    hinges(door)
                    door.close()
            # The cables of every drawer run down behind one tall door.
            slab(0.14, 2.07, 0.32, 0.46)
            door = upright('switchgear cable door', 0.14, 2.07, 0.46, 0.14)
            latch(door)
            door.close()
            continue

        slab(0.14, 0.6)
        door = upright('switchgear bottom', 0.14, 0.6)
        vent(door, 'vent', 7, door_paint)
        door.close()

        slab(0.63, 1.4)
        if names in HANDLED:
            door = upright('switchgear breaker middle', 0.63, 1.4)
            handle_plate(door, HUB)
            warning(door, 'sign', 'Arc flash')
        else:
            door = upright('switchgear window middle', 0.63, 1.4)
            # A window to see that the breaker behind it really is open.
            x, y, z = door.at('window')
            across, tall = door.size('window')
            with door.item('window'):
                m.box((x, y - tall / 2, z - across / 2), (x + 0.012, y + tall / 2, z + across / 2), DARK, bevel=0.008)
                m.box((x + 0.012, y - tall / 2 + 0.025, z - across / 2 + 0.025), (x + 0.014, y + tall / 2 - 0.025, z + across / 2 - 0.025), GLASS, skip='west')
            latch(door)
        disc(door, 'flag')
        plate(door, 'plate')
        hinges(door)
        door.close()

        slab(1.43, 2.07)
        layout = {'supply': 'supply', 'breaker': 'breaker', 'relays': 'relays'}[kind]
        door = upright(f'switchgear {layout} top', 1.43, 2.07)
        word(door, 'name', CUBICLES[names])
        latch(door)
        if kind == 'supply':
            for item, unit in (('meterA', 'MW'), ('meterB', 'A'), ('meterC', 'V')):
                meter(door, item, unit, 0.034)
            row(door, 'lamps', (GREEN, PALE, GLASS), 0.017)
            switch(door, 'switchA')
            switch(door, 'switchB')
        elif kind == 'breaker':
            meter(door, 'meter', 'A', 0.034)
            relay(door, 'relayA')
            relay(door, 'relayB')
            row(door, 'lamps', (GREEN, GLASS), 0.017)
            switch(door, 'switch')
        else:
            for column in range(4):
                for row_of in range(2):
                    relay(door, f'relay{column}{row_of}')
        hinges(door)
        door.close()

    # The bolted plate at each open end, and the lifting eyes.
    for s, way in ((-1, NORTH), (1, SOUTH)):
        z = s * (d / 2 - 0.02)
        for y in (0.3, 1.1, 1.9):
            for x in (back + 0.08, front - 0.08):
                m.stud((x, y, z), way, 0.01, DARK)
    PLATES.sign(m, ((back + front) / 2, 1.5, d / 2 - 0.004), SOUTH, 0.3, 'Arc flash')
    return m


def generator(name, w, h, d, bottom):
    """A diesel engine that turns a generator of its own, on a steel frame. Its controls face east."""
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
    # On each side of the radiator, where somebody walking past would put a hand or an ear.
    for s, way in ((-1, WEST), (1, EAST)):
        PLATES.sign(m, (s * 0.562, 1.24, 1.33), way, 0.22, 'Hot surface')
        PLATES.sign(m, (s * 0.562, 0.93, 1.33), way, 0.22, 'Hearing protection')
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
    door = Door(m, 'generator panel', (x + 0.018, 0.88, -0.62), EAST, (0.66, 0.54))
    for item, unit in (('meterA', '°F'), ('meterB', 'A'), ('meterC', 'V')):
        meter(door, item, unit, 0.032)
    row(door, 'lamps', (GREEN, PALE, GLASS, GLASS), 0.02)
    face, y, z = door.at('key')
    with door.item('key'):
        m.tube([(face, y, z), (face + 0.012, y, z)], 0.035, DARK, sides=12)
        m.box((face + 0.012, y - 0.035, z - 0.012), (face + 0.048, y + 0.035, z + 0.012), WORN, bevel=0.005)
    for item, paint in (('start', GREEN), ('stop', DARK)):
        face, y, z = door.at(item)
        with door.item(item):
            m.tube([(face, y, z), (face + 0.012, y, z)], 0.035, WORN, sides=12)
            m.tube([(face + 0.012, y, z), (face + 0.037, y, z)], 0.025, paint, sides=12)
    word(door, 'startPlate', 'Start')
    word(door, 'stopPlate', 'Stop')
    word(door, 'name', 'Backup generator|DG1 · 480 V')
    door.close()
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
                # Its neighbors hide its sides, and the row in front its face.
                hidden = ('' if i == 0 else ' west') + ('' if i == count - 1 else ' east')
                m.box((x - half, y, near), (x + half, y + tall, near + 0.185), JAR, skip='top bottom south' + (' north' if row else '') + hidden)
                if row == 0:
                    m.flat((x, y + tall / 2 - 0.04, near - 0.0015), NORTH, 2 * half - 0.024, tall - 0.16, GRIDS)
                m.box((x - half - 0.003, y + tall, near - 0.003), (x + half + 0.003, y + tall + 0.025, near + 0.188), DARK, skip='bottom south' + hidden)
                for dz in (0.045, 0.14):
                    m.box((x - 0.013, y + tall + 0.025, near + dz - 0.013), (x + 0.013, y + tall + 0.05, near + dz + 0.013), LEAD, skip='bottom south')
                # Each cell is joined to the next, first at the back and then at the front.
                if i < count - 1:
                    dz = (0.045, 0.14)[(i + row) % 2]
                    m.box((x - 0.018, y + tall + 0.05, near + dz - 0.014), (x + pitch + 0.018, y + tall + 0.058, near + dz + 0.014), WORN, skip='bottom south east west')
                m.box((x - 0.014, y + tall + 0.025, near + 0.078), (x + 0.014, y + tall + 0.045, near + 0.106), PALE, skip='bottom south east west')
    for z, y in steps:
        for dz in (0.1, 0.305):
            m.tube([(w / 2 - 0.17, y + tall + 0.055, z + dz), (w / 2 - 0.05, y + tall + 0.045, z + dz), (w / 2 - 0.03, y + tall - 0.1, z + dz), (w / 2 - 0.03, 0.02, z + dz)], 0.013, CABLE, sides=5, caps=False)
    return m


def light(m, at, way, radius, tint, material='paint'):
    """A flat round light, the fewest faces that still read as one."""
    m.face([(at[0] + way[2] * math.cos(a) * radius, at[1] + math.sin(a) * radius, at[2] - way[0] * math.cos(a) * radius) for a in (2 * math.pi * i / 6 for i in range(6))], tint, material)


# What each section of the motor control center feeds, from the top down: how many twelfths of its height, and the name.
WEST_SIDE = (
    ((3, 'Oil pump'), (3, 'Stairway lights'), (3, 'Spare'), (3, 'Spare')),
    ((6, 'Battery charger'), (6, 'Battery charger')),
    ((4, 'Main oil pump'), (4, 'Spare'), (4, 'Turning gear')),
    ((4, 'Fuel feeder A'), (4, 'Fuel feeder B'), (4, 'Spare')),
    ((6, 'Conveyor'), (3, 'Ash hopper'), (3, 'Spare')),
    ((12, 'Spare'),),
    'relays',
    ((6, 'Spare'), (3, 'Spare'), (3, 'Spare')),
)
EAST_SIDE = (
    ((12, 'Circulating water pump A'),),
    'main',
    ((12, 'Circulating water pump B'),),
    ((6, 'Condensate pump A'), (6, 'Condensate pump B')),
    ((4, 'Vacuum pump'), (4, 'Makeup water pump'), (4, 'Chemical feed pump')),
    ((6, 'Bridge crane'), (6, 'Dust collector')),
    ((4, 'Traveling screens'), (4, 'Welding receptacles'), (4, 'Spare')),
    ((3, 'Door operators'), (3, 'Room fan'), (3, 'Spare'), (3, 'Spare')),
)


# What each unit door's plate says, on two lines where one would be small.
UNITS = {name: name for name in ('Spare', 'Conveyor', 'Ash hopper')}
UNITS.update({
    'Stairway lights': 'Stairway|lights', 'Battery charger': 'Battery|charger', 'Main oil pump': 'Main|oil pump',
    'Turning gear': 'Turning|gear', 'Fuel feeder A': 'Fuel|feeder A', 'Fuel feeder B': 'Fuel|feeder B',
    'Circulating water pump A': 'Circulating|water pump A', 'Circulating water pump B': 'Circulating|water pump B',
    'Condensate pump A': 'Condensate|pump A', 'Condensate pump B': 'Condensate|pump B',
    'Vacuum pump': 'Vacuum|pump', 'Makeup water pump': 'Makeup water|pump', 'Chemical feed pump': 'Chemical|feed pump',
    'Bridge crane': 'Bridge|crane', 'Dust collector': 'Dust|collector', 'Traveling screens': 'Traveling|screens',
    'Welding receptacles': 'Welding|receptacles', 'Door operators': 'Door|operators', 'Room fan': 'Room|fan', 'Oil pump': 'Oil|pump',
})


def motor_side(sections, h, d):
    """One face of the motor control center, made facing east. Each door has a switch, lights and a name of its own."""
    m = Model('side')
    front = 0.43
    m.box((0, 0, -d / 2 + 0.04), (front - 0.05, 0.08, d / 2 - 0.04), DARK, step=1, skip='bottom west top')
    m.box((0, 0.08, -d / 2 + 0.02), (front, h - 0.01, d / 2 - 0.02), DARK, step=1, skip='bottom west north south')
    wide = (d - 0.04) / len(sections)
    low, high = 0.25, 1.98
    for i, units in enumerate(sections):
        tone = 1 + 0.045 * math.sin(i * 2.1 + len(units))
        shell, door_paint = [tuple(c * tone for c in paint) for paint in (NEWER, tuple(c * 1.13 for c in NEWER))]
        z0 = -d / 2 + 0.02 + i * wide
        mid = z0 + wide / 2
        # The cables run along behind the covers at the top and the foot, and up behind the narrow door.
        m.panel((front, (high + h - 0.01) / 2 + 0.002, mid), EAST, wide - 0.006, h - 0.02 - high, 0.012, shell)
        m.panel((front, 0.165, mid), EAST, wide - 0.006, 0.16, 0.012, shell)
        if units in ('relays', 'main'):
            m.panel((front, (low + high) / 2, mid), EAST, wide - 0.006, high - low - 0.006, 0.022, door_paint)
            face = front + 0.022
            door = Door(m, f'motor cabinet {units}', (face, low + 0.003, mid + (wide - 0.006) / 2), EAST, (wide - 0.006, high - low - 0.006))
        if units == 'relays':
            word(door, 'name', 'Relays')
            vent(door, 'ventTop', 4, door_paint)
            vent(door, 'vent', 6, door_paint)
            x, y, z = door.at('latch')
            with door.item('latch'):
                m.box((x, y - 0.08, z - 0.0125), (x + 0.03, y + 0.08, z + 0.0125), DARK, skip='west')
            door.close()
            continue
        if units == 'main':
            word(door, 'name', 'Motor control center|MCC1 · 480 V|Fed from SG1')
            for item, unit in (('meterV', 'V'), ('meterA', 'A')):
                meter(door, item, unit, 0.03)
            x, y, z = door.at('handle')
            with door.item('handle'):
                m.panel((x, y, z), EAST, *door.size('handle'), 0.016, DARK)
                m.tube([(x + 0.016, y, z), (x + 0.024, y, z)], 0.06, WORN, sides=12)
                m.box((x + 0.024, y - 0.03, z - 0.016), (x + 0.044, y + 0.12, z + 0.016), WORN, skip='west')
            word(door, 'plate', 'Main breaker')
            warning(door, 'sign', 'Arc flash')
            vent(door, 'vent', 6, door_paint)
            door.close()
            continue
        m.panel((front, (low + high) / 2, z0 + 0.05), EAST, 0.094, high - low - 0.004, 0.012, shell)
        for y in (0.5, 1.7):
            m.stud((front + 0.012, y, z0 + 0.035), EAST, 0.01, DARK)
        mid, across = z0 + 0.1 + (wide - 0.1) / 2, wide - 0.106
        top = high
        for part, name in units:
            tall = (high - low) * part / 12
            spare = name == 'Spare'
            m.panel((front, top - tall / 2, mid), EAST, across, tall - 0.005, 0.02, door_paint)
            face = front + 0.02
            feeder = name in FEEDERS
            door = Door(m, f'motor cabinet {"breaker" if feeder else "unit"} {part}', (face, top - tall + 0.0025, mid + across / 2), EAST, (across, tall - 0.005))
            word(door, 'name', UNITS[name])
            if feeder:
                x, y, z = door.at('handle')
                wide_of, high_of = door.size('handle')
                with door.item('handle'):
                    m.box((x, y - high_of / 2, z - wide_of / 2), (x + 0.008, y + high_of / 2, z + wide_of / 2), DARK, bevel=0.006)
                    m.tube([(x + 0.008, y, z), (x + 0.015, y, z)], 0.034, WORN, sides=10)
            else:
                # The switch, on the left of the door. It can't be opened with the switch up.
                x, y, z = door.at('switch')
                with door.item('switch'):
                    m.flat((x + 0.001, y, z), EAST, 0.052, 0.12, DARK)
                    at = y + (-0.015 if spare else 0.015)
                    m.box((x, at - 0.026, z - 0.009), (x + 0.044, at + 0.026, z + 0.009), WORN, skip='west')
            x, y, z = door.at('lamps')
            with door.item('lamps'):
                m.flat((x + 0.001, y, z), EAST, 0.2, 0.046, DARK)
                light(m, (x + 0.004, y, z + 0.07), EAST, 0.013, GLASS if spare else WHITE, 'paint' if spare else 'glow')
                light(m, (x + 0.004, y, z + 0.02), EAST, 0.013, GREEN)
                m.flat((x + 0.004, y, z - 0.045), EAST, 0.02, 0.026, WORN)
            if part == 12:
                # A big motor is brought up to speed gently, and that takes the whole height.
                meter(door, 'meter', 'A', 0.03)
                warning(door, 'sign', 'Arc flash')
                vent(door, 'vent', 4, door_paint, out=0.01)
                vent(door, 'ventLow', 3, door_paint, out=0.01)
            elif part >= 4 and not feeder:
                vent(door, 'vent', 3, door_paint, out=0.01)
            door.close()
            top -= tall
    return m


def motor_control_center(name, w, h, d, bottom):
    """Two rows of motor starters back to back. The cables come in from the tray above."""
    m = motor_side(EAST_SIDE, h, d)
    m.name = name
    west = motor_side(WEST_SIDE, h, d)
    m.add(west.turned(180))
    for s, way in ((-1, NORTH), (1, SOUTH)):
        z = s * (d / 2 - 0.02)
        m.flat((0, h / 2 + 0.035, z), way, 0.86, h - 0.09, DARK)
        for x in (-0.215, 0.215):
            m.panel((x, h / 2 + 0.035, z), way, 0.424, h - 0.1, 0.012, NEWER)
        # Two doors, seen from the end of the row. The plate is on the one to the left.
        for x in (-0.215, 0.215):
            side = 'left' if x * way[2] < 0 else 'right'
            door = Door(m, f'motor cabinet end, {side}', (x - 0.212 * way[2], h / 2 + 0.035 - (h - 0.1) / 2, z + s * 0.012), way, (0.424, h - 0.1))
            for i in range(3):
                with door.item(f'screw{i}') as at:
                    m.stud(at, way, 0.008, DARK)
            if side == 'left':
                word(door, 'name', 'Motor control|center|MCC1')
            else:
                warning(door, 'sign', 'Arc flash')
            door.close()
    return m


def station_service_transformer(name, w, h, d, bottom):
    """Brings the power down to what the station's own machines run on. Three coils in resin, cooled by the air
    that rises through its louvres. It faces east, and joins the end of the switchgear to the south."""
    m = Model(name)
    front, north, south = 0.4, -0.92, 0.82
    m.box((-0.47, 0, north), (front + 0.03, 0.1, south), KERB, bevel=0.02)
    m.box((-0.47, 0.1, north), (front, 2.02, north + 0.02), NEWER)
    m.box((-0.47, 0.1, south - 0.02), (front, 2.02, south), NEWER)
    m.box((-0.48, 2.02, north - 0.01), (front + 0.05, 2.07, south), NEWER, step=0.5)
    m.flat((-0.3, 1.06, (north + south) / 2), EAST, south - north - 0.04, 1.92, (0.03, 0.032, 0.033))
    m.box((-0.3, 0.1, north + 0.02), (front, 0.105, south - 0.02), (0.03, 0.032, 0.033), skip='bottom north south east west')

    # The iron core, and a coil on each of its three legs.
    m.box((-0.12, 0.26, north + 0.06), (0.12, 0.44, south - 0.06), STEEL, step=0.6)
    m.box((-0.12, 1.66, north + 0.06), (0.12, 1.84, south - 0.06), STEEL, step=0.6)
    spots = (-0.6, -0.05, 0.5)
    for z in spots:
        m.tube([(0, 0.44, z), (0, 1.66, z)], 0.16, COPPER, sides=14, caps=False)
        m.tube([(0, 0.52, z), (0, 0.55, z), (0, 1.55, z), (0, 1.58, z)], [0.215, 0.235, 0.235, 0.215], RESIN, sides=16, caps=False)
        # The bolted links that set how far the power is stepped down.
        m.box((0.2, 0.86, z - 0.05), (0.252, 1.24, z + 0.05), RESIN, skip='west')
        for k in range(5):
            m.stud((0.252, 0.92 + k * 0.065, z), EAST, 0.011, COPPER)
        for y in (0.6, 1.5):
            m.tube([(0.2, y, z), (0.29, y, z)], 0.02, RESIN, sides=6)
    for a, b in zip(spots, spots[1:]):
        m.tube([(0.28, 1.5, a), (0.28, 0.6, b)], 0.011, COPPER, sides=5, caps=False)

    # Two doors. Each is louvred at the foot and the top, with bars between.
    middle = (north + south) / 2
    for i, z in enumerate((middle - 0.43, middle + 0.43)):
        m.panel((front, 0.36, z), EAST, 0.85, 0.5, 0.025, DOOR)
        m.panel((front, 1.8, z), EAST, 0.85, 0.42, 0.025, DOOR)
        for s in (-1, 1):
            m.panel((front, 1.1, z + s * 0.385), EAST, 0.08, 0.98, 0.025, DOOR)
        slats(m, (front + 0.025, 0.36, z), EAST, 0.66, 0.36, 7, DOOR)
        for k in range(15):
            m.flat((front + 0.008, 1.1, z - 0.322 + k * 0.046), EAST, 0.011, 0.98, WORN)
        for y in (0.86, 1.1, 1.34):
            m.flat((front + 0.006, y, z), EAST, 0.69, 0.014, WORN)
        m.box((front + 0.025, 1.02, z + (0.375 if i == 0 else -0.395)), (front + 0.05, 1.16, z + (0.395 if i == 0 else -0.375)), DARK, bevel=0.004)
    face = front + 0.025
    # The upper doors, seen from in front: the one to the south is on the left.
    door = Door(m, 'station transformer left', (face, 1.59, middle + 0.855), EAST, (0.85, 0.42))
    vent(door, 'vent', 5, DOOR)
    warning(door, 'sign', 'High voltage')
    door.close()
    door = Door(m, 'station transformer right', (face, 1.59, middle - 0.005), EAST, (0.85, 0.42))
    word(door, 'name', 'Station service transformer T2|13.8 kV to 480 V')
    x, y, z = door.at('gauge')
    with door.item('gauge'):
        m.panel((x, y, z), EAST, *door.size('gauge'), 0.02, CABINET)
        PLATES.dial(m, (x + 0.045, y, z + 0.08), EAST, 0.07, '°F')
        for k, paint in enumerate((GREEN, PALE, GLASS)):
            light(m, (x + 0.022, y + 0.04 - k * 0.04, z - 0.07), EAST, 0.012, paint)
    door.close()

    # The box its cables come down into, and the closed bars that run on to the switchgear.
    m.box((-0.27, 2.07, -0.38), (0.07, h, 0.08), NEWER, bevel=0.01)
    m.box((-0.4, 0.5, south), (0.28, 1.86, d / 2), CABINET, skip='north')
    for z in (south, d / 2 - 0.025):
        for x0, x1, y0, y1 in ((-0.44, 0.32, 0.46, 0.5), (-0.44, 0.32, 1.86, 1.9), (0.28, 0.32, 0.5, 1.86)):
            m.box((x0, y0, z), (x1, y1, z + 0.025), STEEL)
    for y in (0.62, 0.94, 1.26, 1.58):
        m.stud((0.32, y, south + 0.013), EAST, 0.009, DARK)
    return m


def fuel_tank(name, w, h, d, bottom):
    """A day's fuel for the generator, standing in a steel tray that would catch a spill. It faces north."""
    m = Model(name)
    x, z, thick, rim = w / 2 - 0.01, d / 2 - 0.01, 0.014, 0.3
    for lo, hi in (((-x, 0, -z), (x, rim, -z + thick)), ((-x, 0, z - thick), (x, rim, z)), ((-x, 0, -z), (-x + thick, rim, z)), ((x - thick, 0, -z), (x, rim, z))):
        m.box(lo, hi, MOTOR, step=0.5, skip='bottom')
    m.box((-x, 0, -z), (x, 0.02, z), (0.055, 0.06, 0.058), step=0.4, skip='bottom north south east west')
    m.box((-x - 0.004, rim - 0.03, -z - 0.004), (x + 0.004, rim, -z), WORN, skip='south')
    m.tube([(0.6, 0.07, -z + 0.01), (0.6, 0.07, -z - 0.008)], 0.03, DARK, sides=8)

    mid, y, r = 0.1, 1.18, 0.36
    for px in (-0.42, 0.42):
        for pz in (-0.2, 0.4):
            m.box((px - 0.03, 0.03, pz - 0.03), (px + 0.03, 0.8, pz + 0.03), STEEL, skip='bottom top')
            m.box((px - 0.06, 0.02, pz - 0.06), (px + 0.06, 0.035, pz + 0.06), STEEL, skip='bottom')
        m.box((px - 0.035, 0.76, -0.25), (px + 0.035, 0.98, 0.45), STEEL)
        m.tube([(px - 0.025, y, mid), (px + 0.025, y, mid)], r + 0.007, STEEL, sides=24)
    for pz in (-0.2, 0.4):
        m.box((-0.42, 0.42, pz - 0.018), (0.42, 0.47, pz + 0.018), STEEL, skip='east west')
    m.tube([(-0.685, y, mid), (-0.67, y, mid), (-0.6, y, mid), (0.6, y, mid), (0.67, y, mid), (0.685, y, mid)], [0.16, 0.26, r, r, 0.26, 0.16], TANK, sides=24)

    # What goes in and out: fuel to and from the engine at the end, and the fill and the vent on top.
    for py, pz in ((0.92, 0.1), (1.45, 0.3)):
        m.tube([(-0.55, py, pz), (-0.76, py, pz)], 0.024, WORN, sides=8)
        m.tube([(-0.7, py, pz), (-0.73, py, pz)], 0.04, STEEL, sides=6)
    for px in (-0.25, 0.35):
        m.tube([(px, y + r - 0.03, mid), (px, 1.6, mid)], 0.045, STEEL, sides=10)
        m.tube([(px, 1.59, mid), (px, 1.62, mid)], 0.058, STEEL, sides=6)
    # The hatch, and the float inside that says how full it is.
    m.tube([(0.05, y + r - 0.02, mid), (0.05, 1.56, mid)], 0.1, TANK, sides=14, caps=False)
    flange(m, (0.05, 1.55, mid), UP, 0.13, STEEL, bolts=8, thick=0.022, sides=16)
    m.box((0.0, 1.572, mid - 0.05), (0.1, 1.66, mid + 0.05), CABINET, bevel=0.01)
    m.tube([(0.1, 1.62, mid), (0.16, 1.62, mid), (0.16, 1.72, mid + 0.05), (0.16, 1.72, d / 2 - 0.005)], 0.012, WORN, sides=6, caps=False)

    # A glass tube beside it shows the level.
    gx, gz = -0.52, -0.31
    for gy, reach in ((0.95, -0.16), (1.41, -0.16)):
        m.tube([(gx, gy, reach), (gx, gy, gz - 0.02)], 0.014, WORN, sides=6)
        m.box((gx - 0.022, gy - 0.022, gz - 0.022), (gx + 0.022, gy + 0.022, gz + 0.022), COPPER)
        m.tube([(gx + 0.022, gy, gz), (gx + 0.05, gy, gz)], 0.018, DARK, sides=6)
    m.tube([(gx, 0.972, gz), (gx, 1.25, gz)], 0.009, (0.19, 0.115, 0.045), sides=6, caps=False)
    m.tube([(gx, 1.25, gz), (gx, 1.388, gz)], 0.009, PALE, sides=6, caps=False)
    m.flat((gx - 0.045, 1.18, gz + 0.004), NORTH, 0.04, 0.4, PALE)
    for k in range(9):
        m.flat((gx - 0.045 - (0.004 if k % 4 else 0), 1.0 + k * 0.045, gz + 0.003), NORTH, 0.03 if k % 4 == 0 else 0.018, 0.005, DARK)

    front = mid - r - 0.006
    m.panel((0, 1.16, mid - r + 0.05), NORTH, 0.42, 0.44, 0.054, STEEL)
    PLATES.word(m, (0, 1.305, front), NORTH, 0.34, 'Diesel')
    PLATES.sign(m, (0, 1.104, front), NORTH, 0.22, 'No open flame')

    # A hand pump, for filling it out of a drum.
    px, pz = 0.66, -0.3
    m.box((0.42, 0.68, -0.23), (px + 0.04, 0.74, -0.18), STEEL)
    m.tube([(px, 0.72, -0.2), (px, 0.72, pz)], 0.085, MOTOR, sides=14)
    m.tube([(px, 0.72, pz), (px, 0.72, pz - 0.03)], 0.03, WORN, sides=8)
    m.tube([(px, 0.72, pz - 0.025), (px + 0.05, 0.94, pz - 0.03), (px + 0.055, 0.97, pz - 0.03)], 0.011, WORN, sides=6)
    m.tube([(px + 0.055, 0.96, pz - 0.03), (px + 0.075, 1.06, pz - 0.03)], 0.02, DARK, sides=8)
    m.tube([(px, 0.8, -0.24), (px, 1.32, -0.24), (0.56, 1.36, -0.16)], 0.018, WORN, sides=6, caps=False)
    m.tube([(px, 0.64, -0.24), (px, 0.4, -0.24), (px, 0.36, -0.3)], 0.018, WORN, sides=6)
    m.tube([(px, 0.375, -0.28), (px, 0.345, -0.325)], 0.03, DARK, sides=8)
    return m


def spare_breaker(name, w, h, d, bottom):
    """A breaker ready to be wheeled to the switchgear and slid in, on the truck that lifts it. Its handles are to the south."""
    m = Model(name)
    for s in (-1, 1):
        m.box((s * 0.36 - 0.03, 0.1, -0.44), (s * 0.36 + 0.03, 0.17, 0.4), MOTOR)
        for z in (-0.38, 0.34):
            m.box((s * 0.36 - 0.035, 0.07, z - 0.03), (s * 0.36 + 0.035, 0.1, z + 0.03), WORN, skip='top')
            m.tube([(s * 0.36 - 0.02, 0.055, z + 0.02), (s * 0.36 + 0.02, 0.055, z + 0.02)], 0.055, CABLE, sides=12)
        # The mast, a channel that the platform climbs.
        m.box((s * 0.33 - 0.025, 0.17, 0.2), (s * 0.33 + 0.025, 1.27, 0.26), MOTOR)
        m.box((s * 0.33 - 0.012, 0.2, 0.199), (s * 0.33 + 0.012, 1.24, 0.2), DARK, skip='south')
        m.tube([(s * 0.33, 0.95, 0.25), (s * 0.33, 1.0, 0.4), (s * 0.33, 1.0, 0.44)], 0.014, WORN, sides=6)
    m.box((-0.36, 0.1, 0.2), (0.36, 0.17, 0.28), MOTOR)
    m.box((-0.355, 1.21, 0.195), (0.355, 1.27, 0.265), MOTOR)
    m.tube([(-0.34, 1.0, 0.44), (0.34, 1.0, 0.44)], 0.016, DARK, sides=8)
    # The winch and its wire.
    m.box((-0.09, 0.72, 0.2), (0.09, 0.9, 0.27), WORN, bevel=0.008)
    m.box((-0.33, 0.76, 0.215), (0.33, 0.8, 0.245), MOTOR)
    m.tube([(-0.07, 0.81, 0.32), (0.07, 0.81, 0.32)], 0.05, STEEL, sides=12)
    m.tube([(0.07, 0.81, 0.32), (0.13, 0.81, 0.32), (0.135, 0.96, 0.32), (0.2, 0.96, 0.32)], 0.01, WORN, sides=6)
    m.tube([(0.16, 0.96, 0.32), (0.24, 0.96, 0.32)], 0.018, DARK, sides=8)
    m.tube([(0, 0.86, 0.32), (0, 1.2, 0.23)], 0.004, WORN, sides=4, caps=False)
    m.tube([(-0.02, 1.2, 0.23), (0.02, 1.2, 0.23)], 0.045, STEEL, sides=10)

    # The breaker on its platform: the front with its handle, and behind it three arms above and three below.
    m.box((-0.31, 0.3, -0.36), (0.31, 0.33, 0.19), STEEL)
    m.box((-0.28, 0.33, -0.12), (0.28, 0.95, 0.12), CABINET, bevel=0.008)
    m.panel((0, 0.64, 0.12), SOUTH, 0.6, 0.66, 0.025, DOOR)
    at = 0.145
    PLATES.word(m, (-0.155, 0.9, at + 0.002), SOUTH, 0.26, 'Spare breaker')
    m.panel((-0.12, 0.7, at), SOUTH, 0.2, 0.22, 0.012, DARK)
    for y, paint in ((0.75, GREEN), (0.66, PALE)):
        m.box((-0.18, y - 0.025, at + 0.012), (-0.06, y + 0.025, at + 0.02), paint, skip='north')
    m.box((0.1, 0.5, at), (0.13, 0.74, at + 0.03), WORN, bevel=0.005)
    m.box((0.075, 0.74, at + 0.005), (0.155, 0.775, at + 0.045), DARK, bevel=0.008)
    m.panel((-0.1, 0.44, at), SOUTH, 0.24, 0.1, 0.01, GLASS)
    for x in (-0.19, 0, 0.19):
        m.box((x - 0.06, 0.4, -0.2), (x + 0.06, 0.9, -0.12), RESIN, skip='south')
        for y in (0.5, 0.8):
            m.tube([(x, y, -0.18), (x, y, -0.3), (x, y, -0.32)], [0.045, 0.036, 0.036], RESIN, sides=8, caps=False)
            m.tube([(x, y, -0.32), (x, y, -0.33), (x, y, -0.4), (x, y, -0.42)], [0.036, 0.05, 0.05, 0.043], COPPER, sides=8)
            light(m, (x, y, -0.422), NORTH, 0.027, DARK)
    for x in (-0.095, 0.095):
        m.box((x - 0.004, 0.36, -0.34), (x + 0.004, 0.93, -0.12), CABLE, skip='south')
    for s in (-1, 1):
        for z in (-0.06, 0.07):
            m.tube([(s * 0.27, 0.36, z), (s * 0.3, 0.36, z)], 0.032, WORN, sides=10)
    return m


def conduits(m, y0, y1, spots, z=0.06, radius=0.021):
    """Steel pipes for cables, from the top of a cabinet up the wall."""
    for x in spots:
        m.tube([(x, y0, z), (x, y1, z)], radius, WORN, sides=7, caps=False)
        m.tube([(x, y0, z), (x, y0 + 0.03, z), (x, y0 + 0.035, z)], [radius + 0.012, radius + 0.012, radius], STEEL, sides=7, caps=False)
    lo, hi = min(spots) - 0.05, max(spots) + 0.05
    for i in range(1, 1 + int((y1 - y0) / 0.6)):
        m.box((lo, y0 + i * 0.6 - 0.015, 0), (hi, y0 + i * 0.6 + 0.015, z + radius + 0.004), STEEL)


# How far a wall cabinet's foot is under the tray that its cables go up to.
RUN = 2.05


def distribution_board(name, tag):
    """Small breakers for lights, receptacles and motors, behind a frame."""
    m = Model(name)
    w, h, deep = 0.8, 1.1, 0.15
    m.box((-w / 2, 0, 0), (w / 2, h, deep), CABINET, bevel=0.01)
    m.box((-w / 2 + 0.03, 0.03, deep), (w / 2 - 0.03, h - 0.03, deep + 0.02), DOOR, bevel=0.006)
    face = deep + 0.02
    door = Door(m, 'lighting panel', (-w / 2 + 0.03, 0.03, face), SOUTH, (w - 0.06, h - 0.06))
    x, y, _ = door.at('breakers')
    wide, tall = door.size('breakers')
    with door.item('breakers'):
        m.box((x - wide / 2, y - tall / 2, face), (x + wide / 2, y + tall / 2, face + 0.004), DARK, skip='north')
        # Ten breakers, as many as the lines on the card beside it.
        for i in range(5):
            foot = y - 0.272 + i * 0.11
            for s in (-1, 1):
                lo, hi = sorted((s * 0.03, s * 0.2))
                m.flat(((lo + hi) / 2, foot + 0.045, face + 0.006), SOUTH, hi - lo, 0.09, CABLE)
                toggle = s * (0.085 if (i * 7 + s) % 5 else 0.06)
                m.box((toggle - 0.014, foot + 0.031, face + 0.006), (toggle + 0.014, foot + 0.059, face + 0.025), PALE, skip='north')
    word(door, 'name', f'Lighting panel {tag}|208Y/120 V · Fed from T3')
    x, y, _ = door.at('latch')
    wide, tall = door.size('latch')
    with door.item('latch'):
        m.box((x - wide / 2, y - tall / 2, face), (x + wide / 2, y + tall / 2, face + 0.025), DARK, bevel=0.005)
    for item in ('hingeLow', 'hingeHigh'):
        x, y, _ = door.at(item)
        with door.item(item):
            m.box((x - 0.01, y - 0.04, deep + 0.004), (x + 0.01, y + 0.04, deep + 0.03), DARK)
    door.close()
    conduits(m, h, RUN, (-0.22, -0.13, 0.05, 0.2))
    return m


def transfer_switch(name):
    """Swaps the station from the town's power to the backup generator's, and back."""
    m = Model(name)
    w, h, deep = 0.95, 1.3, 0.17
    m.box((-w / 2, 0, 0), (w / 2, h, deep), CABINET, bevel=0.012)
    m.box((-w / 2 + 0.03, 0.03, deep), (w / 2 - 0.03, h - 0.03, deep + 0.022), DOOR, bevel=0.006)
    at = deep + 0.022
    door = Door(m, 'transfer switch', (-w / 2 + 0.03, 0.03, at), SOUTH, (w - 0.06, h - 0.06))
    x, y, _ = door.at('handle')
    x, y = x + 0.02, y - 0.05
    with door.item('handle'):
        m.disc((x, y, at), SOUTH, 0.13, 0.012, DARK, sides=20)
        m.tube([(x, y, at + 0.012), (x, y, at + 0.04)], 0.045, STEEL, sides=12)
        m.tube([(x, y, at + 0.03), (x - 0.1, y + 0.14, at + 0.034), (x - 0.15, y + 0.21, at + 0.034)], [0.02, 0.016, 0.02], PALE, sides=8)
    word(door, 'name', 'Transfer switch TS1|Picks SG1 supply')
    for item, dial, source in (('sourceA', 'meterA', 'Station service|transformer'), ('sourceB', 'meterB', 'Backup|generator')):
        word(door, item, source)
        meter(door, dial, 'V', 0.034)
    row(door, 'lamps', (GREEN, GLASS, GREEN), 0.019)
    _, y, _ = door.at('vent')
    with door.item('vent'):
        for k in range(4):
            foot = y - 0.0585 + k * 0.035
            m.box((-0.3, foot, at), (0.3, foot + 0.012, at + 0.008), STEEL, skip='north')
    warning(door, 'sign', 'Arc flash')
    door.close()
    conduits(m, h, RUN, (-0.3, -0.18, 0.18, 0.3), radius=0.028)
    return m


def battery_charger(name, tag):
    """Keeps the batteries full while the station has power."""
    m = Model(name)
    w, h, deep = 0.7, 1.15, 0.18
    m.box((-w / 2, 0, 0), (w / 2, h, deep), CABINET, bevel=0.012)
    m.box((-w / 2 + 0.03, 0.03, deep), (w / 2 - 0.03, h - 0.03, deep + 0.018), DOOR, bevel=0.006)
    at = deep + 0.018
    door = Door(m, 'battery charger', (-w / 2 + 0.03, 0.03, at), SOUTH, (w - 0.06, h - 0.06))
    word(door, 'name', f'Battery charger {tag}|480 V in · 125 V DC out')
    for item, unit in (('meterV', 'V'), ('meterA', 'A')):
        meter(door, item, unit, 0.034)
    # Four lamps, each named: on AC and floating, with nothing to report. The switch stands at float.
    for item, paint, words in (('acOn', GREEN, 'AC ON'), ('float', GREEN, 'FLOAT'), ('equalize', GLASS, 'EQUALIZE'), ('alarm', GLASS, 'ALARM')):
        row(door, f'{item}Lamp', (paint,), door.size(f'{item}Lamp')[0] / 2.2)
        word(door, f'{item}Plate', words)
    word(door, 'toFloat', 'FLOAT')
    word(door, 'toEqualize', 'EQUALIZE')
    x, y, _ = door.at('knob')
    with door.item('knob'):
        m.tube([(x, y, at), (x, y, at + 0.022)], [0.04, 0.035], DARK, sides=12)
        m.tube([(x + 0.018, y - 0.018, at + 0.028), (x - 0.024, y + 0.024, at + 0.028)], 0.007, WORN, sides=6)
    _, y, _ = door.at('vent')
    with door.item('vent'):
        for k in range(8):
            foot = y - 0.152 + k * 0.042
            m.box((-0.24, foot, at), (0.24, foot + 0.013, at + 0.011), CABINET, skip='north')
            m.box((-0.24, foot - 0.017, at), (0.24, foot, at + 0.0015), GLASS, skip='north')
    x, y, _ = door.at('hinge')
    with door.item('hinge'):
        m.box((x - 0.01, y - 0.075, deep + 0.004), (x + 0.01, y + 0.075, deep + 0.03), DARK)
    door.close()
    conduits(m, h, RUN, (-0.12, 0.12))
    return m


def dc_panel(name):
    """Shares out what the batteries hold to the few things that must not go dark."""
    m = Model(name)
    w, h, deep = 0.78, 1.15, 0.16
    m.box((-w / 2, 0, 0), (w / 2, h, deep), CABINET, bevel=0.01)
    m.panel((0, h / 2, deep), SOUTH, w - 0.05, h - 0.05, 0.02, DOOR)
    at = deep + 0.02
    # The breakers stand in a dark recess.
    m.flat((0, 0.4, at + 0.001), SOUTH, 0.66, 0.67, DARK)
    door = Door(m, 'battery panel', (-w / 2 + 0.025, 0.025, at), SOUTH, (w - 0.05, h - 0.05))
    word(door, 'name', 'DC PANEL DP-1|125 V DC · from batteries')
    meter(door, 'meterV', 'V', 0.034)
    # The batteries' ammeter has its zero in the middle, to show them charging or draining.
    meter(door, 'meterA', 'DC A', 0.034)
    # Two lamps that burn alike as long as neither side of the supply touches the building's steel.
    x, y, _ = door.at('lamps')
    with door.item('lamps'):
        for across, sign in ((x - 0.043, '+'), (x + 0.043, '−')):
            m.tube([(across, y + 0.025, at), (across, y + 0.025, at + 0.014)], 0.027, DARK, sides=8)
            light(m, (across, y + 0.025, at + 0.016), SOUTH, 0.018, WHITE, 'glow')
            PLATES.word(m, (across, y - 0.035, at + 0.003), SOUTH, 0.034, sign, 0.034)
    word(door, 'ground', 'DC GROUND')
    names = ('Emergency|lights', 'Board|instruments', 'Switchgear|control', 'Emergency|oil pump', 'Protective|relays', 'Turbine|trip', 'Generator|field flash', 'Spare')
    for i, name in enumerate(names):
        # Two poles, one for plus and one for minus, tied together. Down is off.
        up = -0.012 if name == 'Spare' else 0.012
        x, y, _ = door.at(f'breaker{i}')
        with door.item(f'breaker{i}'):
            m.panel((x, y, at + 0.001), SOUTH, *door.size(f'breaker{i}'), 0.026, CABLE)
            for across in (x - 0.036, x + 0.036):
                m.box((across - 0.014, y + up - 0.014, at + 0.026), (across + 0.014, y + up + 0.014, at + 0.042), PALE, skip='north')
            m.box((x - 0.022, y + up - 0.005, at + 0.032), (x + 0.022, y + up + 0.005, at + 0.044), PALE, skip='north east west')
        word(door, f'label{i}', name)
    door.close()
    conduits(m, h, RUN, (-0.25, -0.12, 0.12), radius=0.021)
    return m


def battery_disconnect(name):
    """Fuses and a switch between the batteries and everything that lives off them. Its cables come from the rack
    beside it and go up to the tray."""
    m = Model(name)
    low, high, w, deep = 0.72, 1.16, 0.26, 0.13
    m.box((-w / 2, low, 0), (w / 2, high, deep), CABINET, bevel=0.01)
    m.panel((-0.01, (low + high) / 2, deep), SOUTH, w - 0.05, high - low - 0.04, 0.016, DOOR)
    door = Door(m, 'battery switch', (-w / 2 + 0.015, low + 0.02, deep + 0.016), SOUTH, (w - 0.05, high - low - 0.04))
    word(door, 'name', 'Battery|disconnect')
    for item in ('slotA', 'slotB'):
        with door.item(item):
            m.flat(door.at(item, 0.001), SOUTH, *door.size(item), DARK)
    door.close()
    # The handle is on the side, and up is on.
    m.tube([(-w / 2, 0.94, 0.07), (-w / 2 - 0.02, 0.94, 0.07)], 0.024, DARK, sides=8)
    m.box((-w / 2 - 0.036, 0.93, 0.058), (-w / 2 - 0.02, 1.07, 0.082), WORN, bevel=0.004)
    for x, z in ((0.04, 0.045), (0.085, 0.085)):
        m.tube([(0.24, 0.02, 0.16 + x), (0.17, 0.0, 0.1 + x), (x, 0.06, z), (x, low, z)], 0.017, CABLE, sides=6, caps=False)
        m.tube([(x, low - 0.03, z), (x, low + 0.005, z)], 0.026, STEEL, sides=8)
    m.box((0.0, 0.3, 0), (0.13, 0.33, 0.105), STEEL)
    conduits(m, high, 2.42, (-0.05, 0.05))
    return m


def fan_and_louvre(name):
    """Fresh air for the engine comes in through the louvre, and the fan clears out the gas that charging batteries
    give off. The fan stands still until it is needed."""
    m = Model(name)
    dark = (0.012, 0.014, 0.017)

    def frame(x0, x1, y0, y1, thick, deep):
        for lo, hi in (((x0, y0, 0), (x1, y0 + thick, deep)), ((x0, y1 - thick, 0), (x1, y1, deep)), ((x0, y0 + thick, 0), (x0 + thick, y1 - thick, deep)), ((x1 - thick, y0 + thick, 0), (x1, y1 - thick, deep))):
            m.box(lo, hi, WORN, skip='north')

    # The louvre: blades that slope down toward the outside keep the rain out.
    x0, x1, y0, y1 = -0.98, 0.02, 0.05, 0.95
    frame(x0, x1, y0, y1, 0.05, 0.07)
    m.flat(((x0 + x1) / 2, (y0 + y1) / 2, 0.002), SOUTH, x1 - x0 - 0.1, y1 - y0 - 0.1, dark)
    count = 9
    pitch = (y1 - y0 - 0.1) / count
    for k in range(count):
        y = y0 + 0.05 + k * pitch
        a, b = (x0 + 0.05, x1 - 0.05)
        m.face([(a, y + pitch * 0.12, 0.004), (b, y + pitch * 0.12, 0.004), (b, y + pitch * 0.72, 0.055), (a, y + pitch * 0.72, 0.055)][::-1], STEEL)
        m.face([(a, y + pitch * 0.12, 0.004), (b, y + pitch * 0.12, 0.004), (b, y + pitch * 0.72, 0.055), (a, y + pitch * 0.72, 0.055)], WORN)
        m.flat(((a + b) / 2, y + pitch * 0.8, 0.055), SOUTH, b - a, pitch * 0.16, WORN)
    m.box(((x0 + x1) / 2 - 0.012, y0 + 0.05, 0.05), ((x0 + x1) / 2 + 0.012, y1 - 0.05, 0.062), WORN, skip='north')

    # The fan in its own frame, with its motor in front and a guard over it all.
    cx, cy, half = 0.52, 0.5, 0.42
    frame(cx - half, cx + half, cy - half, cy + half, 0.045, 0.06)
    r = 0.33
    ring = [(cx + math.cos(a), cy + math.sin(a)) for a in (2 * math.pi * i / 24 for i in range(25))]
    m.flat((cx, cy, 0.03), SOUTH, 2 * half - 0.09, 2 * half - 0.09, STEEL)
    m.face([(cx + math.cos(a) * r, cy + math.sin(a) * r, 0.032) for a in (2 * math.pi * i / 24 for i in range(24))], dark)
    m.tube([(cx, cy, 0.03), (cx, cy, 0.075)], [r + 0.025, r + 0.008], WORN, sides=24, caps=False)
    m.tube([(cx, cy, 0.075), (cx, cy, 0.033)], [r + 0.008, r], STEEL, sides=24, caps=False)
    for i in range(6):
        a = 2 * math.pi * i / 6 + 0.2
        c, s = math.cos(a), math.sin(a)
        spot = lambda along, side, z: (cx + c * along - s * side, cy + s * along + c * side, z)
        m.face([spot(0.05, -0.045, 0.075), spot(r - 0.015, -0.1, 0.07), spot(r - 0.03, 0.09, 0.036), spot(0.05, 0.035, 0.045)], WORN)
    m.tube([(cx, cy, 0.04), (cx, cy, 0.085)], 0.06, STEEL, sides=12)
    m.tube([(cx, cy, 0.085), (cx, cy, 0.09), (cx, cy, 0.2), (cx, cy, 0.215)], [0.06, 0.078, 0.078, 0.055], MOTOR, sides=14)
    m.box((cx - half + 0.02, cy - 0.105, 0.09), (cx + half - 0.02, cy - 0.08, 0.13), STEEL)
    for x in (cx - half + 0.02, cx + half - 0.05):
        m.box((x, cy - 0.105, 0.05), (x + 0.03, cy - 0.08, 0.09), STEEL, skip='north south')
    for size in (0.17, 0.27, 0.36):
        for (ax, ay), (bx, by) in zip(ring[::2], ring[2::2]):
            m.tube([(cx + (ax - cx) * size, cy + (ay - cy) * size, 0.135), (cx + (bx - cx) * size, cy + (by - cy) * size, 0.135)], 0.004, WORN, sides=3, caps=False)
    for i in range(4):
        a = math.pi * i / 4 + 0.39
        for s in (-1, 1):
            far = (cx + s * math.cos(a) * 0.36, cy + s * math.sin(a) * 0.36)
            m.tube([(cx + s * math.cos(a) * 0.08, cy + s * math.sin(a) * 0.08, 0.135), (*far, 0.135), (*far, 0.06)], 0.004, WORN, sides=3, caps=False)
    m.box((cx + 0.2, 0.96, 0), (cx + 0.32, 1.07, 0.08), CABINET, bevel=0.008)
    PLATES.word(m, (cx + 0.02, 1.0, OFF_WALL + 0.002), SOUTH, 0.24, 'Room fan')
    m.box((cx - 0.105, 0.965, 0), (cx + 0.145, 1.035, OFF_WALL), STEEL, skip='north')
    m.tube([(cx + 0.26, 1.06, 0.045), (cx + 0.26, 1.32, 0.045)], 0.014, WORN, sides=6, caps=False)
    m.tube([(cx + 0.3, 0.97, 0.05), (cx + 0.3, cy - 0.02, 0.11), (cx + 0.07, cy + 0.01, 0.16)], 0.009, CABLE, sides=5, caps=False)
    # Kept in sight of anybody working on the batteries.
    m.box((-0.14, -0.358, 0), (0.14, -0.042, OFF_WALL), STEEL, skip='north')
    PLATES.sign(m, (0, -0.2, OFF_WALL + 0.002), SOUTH, 0.25, 'No open flame')
    return m


def eye_wash(name):
    """A tank of clean water with a tray that pulls down, for somebody splashed by battery acid."""
    m = Model(name)
    m.box((-0.19, 0.1, 0), (0.19, 0.52, 0.03), STEEL, skip='north')
    m.box((-0.18, 0.16, 0.025), (0.18, 0.56, 0.2), MOULD, bevel=0.035)
    m.box((-0.15, 0.52, 0.06), (0.15, 0.585, 0.17), MOULD, bevel=0.02)
    m.tube([(0, 0.58, 0.115), (0, 0.61, 0.115)], 0.045, DARK, sides=12)
    # The tray, folded out, and the two jets that meet over it.
    m.box((-0.16, 0.04, 0.03), (0.16, 0.075, 0.245), PALE, bevel=0.012)
    m.box((-0.135, 0.075, 0.055), (0.135, 0.08, 0.225), WORN, skip='bottom')
    m.box((-0.1, 0.1, 0.14), (0.1, 0.15, 0.19), PALE, bevel=0.012)
    for s in (-1, 1):
        m.tube([(s * 0.06, 0.12, 0.185), (s * 0.05, 0.135, 0.215)], [0.018, 0.024], MOULD, sides=10)
        m.box((s * 0.172 - 0.008, 0.05, 0.04), (s * 0.172 + 0.008, 0.2, 0.07), WORN)
    m.tube([(0.1, 0.05, 0.06), (0.1, 0.0, 0.06), (0.1, -0.12, 0.05)], 0.013, CABLE, sides=6)
    m.box((-0.135, 0.65, 0), (0.135, 0.962, OFF_WALL), STEEL, skip='north')
    PLATES.sign(m, (0, 0.806, OFF_WALL + 0.002), SOUTH, 0.25, 'Eye wash')
    return m


def extinguisher(name):
    """Smothers a fire in live cabinets, where water can't be used. Bare steel, as red is kept for alarms."""
    m = Model(name)
    z = 0.095
    m.box((-0.05, 0.12, 0), (0.05, 0.62, 0.02), STEEL, skip='north')
    m.tube([(0, 0.03, z), (0, 0.04, z), (0, 0.5, z), (0, 0.545, z), (0, 0.575, z), (0, 0.6, z)], [0.055, 0.07, 0.07, 0.058, 0.032, 0.024], BARE, sides=14, caps=False)
    for y in (0.17, 0.42):
        m.tube([(0, y, z), (0, y + 0.022, z)], 0.073, DARK, sides=14, caps=False)
    m.tube([(0, 0.31, z), (0, 0.38, z)], 0.0712, PALE, sides=14, caps=False)
    m.box((-0.022, 0.6, z - 0.022), (0.022, 0.655, z + 0.022), COPPER, bevel=0.005)
    # The two levers that are squeezed together, and the pin that stops it.
    m.box((-0.012, 0.65, z - 0.02), (0.012, 0.665, z + 0.105), DARK)
    m.face([(-0.012, 0.685, z - 0.01), (0.012, 0.685, z - 0.01), (0.012, 0.715, z + 0.11), (-0.012, 0.715, z + 0.11)][::-1], DARK)
    m.face([(-0.012, 0.685, z - 0.01), (0.012, 0.685, z - 0.01), (0.012, 0.715, z + 0.11), (-0.012, 0.715, z + 0.11)], DARK)
    m.box((-0.012, 0.66, z - 0.02), (0.012, 0.695, z), DARK)
    m.tube([(0.012, 0.672, z + 0.01), (0.035, 0.672, z + 0.01), (0.045, 0.655, z + 0.01)], 0.004, WORN, sides=4)
    # A stiff hose and the horn, clipped to the side.
    m.tube([(0.02, 0.628, z), (0.06, 0.632, z), (0.1, 0.6, z), (0.112, 0.52, z), (0.112, 0.4, z)], 0.012, CABLE, sides=6, caps=False)
    m.tube([(0.112, 0.4, z), (0.112, 0.36, z), (0.112, 0.33, z), (0.112, 0.13, z)], [0.016, 0.018, 0.022, 0.047], DARK, sides=10)
    m.box((-0.135, 0.8, 0), (0.135, 1.112, OFF_WALL), STEEL, skip='north')
    PLATES.sign(m, (0, 0.956, OFF_WALL + 0.002), SOUTH, 0.25, 'Fire extinguisher')
    return m


def cable_drop(name):
    """Cables coming down out of a tray into the top of a cubicle. Its foot is on the cubicle."""
    m = Model(name)
    m.box((-0.2, 0, -0.1), (0.2, 0.05, 0.1), STEEL, skip='bottom')
    for i, x in enumerate((-0.14, -0.05, 0.04, 0.13)):
        m.tube([(x, 0.05, 0), (x, 0.075, 0), (x, 0.085, 0)], [0.036, 0.034, 0.024], DARK, sides=6, caps=False)
        m.tube([(x, 0.05, 0), (x, 0.52, 0.0), (x + 0.02, 0.62, 0.03 - i * 0.02), (x + 0.1, 0.67, 0.05 - i * 0.03)], 0.024, CABLE, sides=6, caps=False)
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


MAKERS = {
    'Switchgear': switchgear,
    'Backup generator': generator,
    'Batteries': batteries,
    'Station service transformer': station_service_transformer,
    'Motor control center': motor_control_center,
    'Fuel day tank': fuel_tank,
    'Spare breaker': spare_breaker,
}
LOOSE = {
    'Hanging lamp': lamp,
    # One model each, as each has its own tag.
    'Lighting panel 1': lambda name: distribution_board(name, 'LP-1'),
    'Lighting panel 2': lambda name: distribution_board(name, 'LP-2'),
    'Lighting panel 3': lambda name: distribution_board(name, 'LP-3'),
    'Transfer switch': transfer_switch,
    'Battery charger 1': lambda name: battery_charger(name, 'CH-1'),
    'Battery charger 2': lambda name: battery_charger(name, 'CH-2'),
    'DC panel': dc_panel,
    'Battery disconnect': battery_disconnect,
    'Fan and louvre': fan_and_louvre,
    'Eye wash': eye_wash,
    'Fire extinguisher': extinguisher,
    'Cable drop': cable_drop,
    'Silencer': silencer,
}

if __name__ == '__main__':
    # The control room is right above, so only what stands on this floor is wanted.
    make_room('Electrical room', MAKERS, 'electrical-room.glb', LOOSE, top=3.8)
