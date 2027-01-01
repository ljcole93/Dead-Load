# Builds the pump room machines as one glTF file.
#
#   python art/pump_room.py
#
# Needs Blender's own Python package (pip install bpy==5.3.1). The game never
# runs this. Every design is invented. Each machine is made to the size it has in
# src/data/map.json and stays inside that box, because the box is what the player
# walks into.
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from boiler_house import safety_valve
from parts import DARK, EAST, GRIP, KERB, LAGGING, MOTOR, NORTH, PIPE, SOUTH, STEEL, UP, WEST, WORN, controller, Plates, flange, make_room
from shapes import Model

# The gauge face and the signs, which the game draws.
PLATES = Plates('pump-room.json')

def feed_pump(name, w, h, d, bottom):
    """A pump in stages bolted end to end, with its motor on the same shaft. Water comes in from the east."""
    m = Model(name)
    x, z = w / 2, d / 2
    cy = 0.6
    m.box((-x + 0.02, 0, -z + 0.02), (x - 0.02, 0.13, z - 0.02), KERB, bevel=0.025)
    for s in (-1, 1):
        lo, hi = sorted((s * 0.25, s * 0.35))
        m.box((-x + 0.08, 0.13, lo), (x - 0.12, 0.23, hi), STEEL, bevel=0.01)
    for dx in (-0.8, -0.25, 0.08, 0.48):
        m.box((dx - 0.04, 0.14, -0.26), (dx + 0.04, 0.21, 0.26), STEEL)
    for dx in (-0.86, 0.8):
        for s in (-1, 1):
            m.stud((dx, 0.23, s * 0.3), UP, 0.018, DARK)

    # The motor: ribbed to shed heat, with a cowl over its fan.
    m.box((-0.72, 0.21, -0.25), (-0.28, cy - 0.17, 0.25), MOTOR, bevel=0.02)
    m.tube([(-0.8, cy, 0), (-0.79, cy, 0), (-0.21, cy, 0), (-0.17, cy, 0)], [0.24, 0.25, 0.25, 0.17], MOTOR, sides=20)
    for i in range(20):
        a = 2 * math.pi * (i + 0.5) / 20
        out, side = (math.cos(a), math.sin(a)), (-math.sin(a) * 0.006, math.cos(a) * 0.006)
        at = lambda dx, r, k: (dx, cy + out[0] * r + side[0] * k, out[1] * r + side[1] * k)
        near, far, west, east = 0.245, 0.285, -0.74, -0.25
        m.face([at(west, far, -1), at(west, far, 1), at(east, far, 1), at(east, far, -1)], MOTOR)
        m.face([at(west, near, 1), at(east, near, 1), at(east, far, 1), at(west, far, 1)], MOTOR)
        m.face([at(east, near, -1), at(west, near, -1), at(west, far, -1), at(east, far, -1)], MOTOR)
        m.face([at(east, near, -1), at(east, far, -1), at(east, far, 1), at(east, near, 1)], MOTOR)
        m.face([at(west, near, 1), at(west, far, 1), at(west, far, -1), at(west, near, -1)], MOTOR)
    m.tube([(-0.93, cy, 0), (-0.91, cy, 0), (-0.78, cy, 0)], [0.25, 0.28, 0.28], STEEL, sides=20)
    m.disc((-0.93, cy, 0), WEST, 0.19, 0.003, DARK, sides=20)
    for i in range(4):
        a = math.pi * i / 4
        u, v = math.cos(a) * 0.2, math.sin(a) * 0.2
        m.tube([(-0.938, cy - u, -v), (-0.938, cy + u, v)], 0.006, STEEL, sides=4, caps=False)
    m.box((-0.62, cy - 0.06, 0.24), (-0.36, cy + 0.15, 0.42), MOTOR, bevel=0.015)
    m.box((-0.6, cy - 0.04, 0.42), (-0.38, cy + 0.13, 0.43), WORN)
    m.tube([(-0.49, cy - 0.06, 0.34), (-0.49, 0.13, 0.34)], 0.022, WORN, sides=8, caps=False)
    ring = [(-0.5 + math.cos(a) * 0.035, cy + 0.31 + math.sin(a) * 0.035, 0) for a in (2 * math.pi * i / 8 for i in range(9))]
    m.tube(ring, 0.009, STEEL, sides=5, caps=False)

    # The pump. Each ring is a stage that lifts the pressure a little more.
    m.box((0.1, 0.21, -0.19), (0.46, cy - 0.17, 0.19), PIPE, bevel=0.02)
    m.tube([(0.0, cy, 0), (0.05, cy, 0), (0.06, cy, 0), (0.1, cy, 0)], [0.1, 0.11, 0.2, 0.255], PIPE, sides=22)
    for i in range(4):
        a = 0.1 + i * 0.088
        m.tube([(a, cy, 0), (a + 0.068, cy, 0)], 0.258, PIPE, sides=22, caps=False)
        m.tube([(a + 0.068, cy, 0), (a + 0.069, cy, 0), (a + 0.087, cy, 0), (a + 0.088, cy, 0)], [0.258, 0.24, 0.24, 0.258], DARK, sides=22, caps=False)
    m.tube([(0.452, cy, 0), (0.5, cy, 0), (0.57, cy, 0)], [0.258, 0.25, 0.185], PIPE, sides=22, caps=False)
    flange(m, (0.57, cy, 0), EAST, 0.225, STEEL, bolts=10, thick=0.035, sides=20)
    m.tube([(0.605, cy, 0), (0.64, cy, 0)], 0.215, STEEL, sides=20)
    for i in range(8):
        a = 2 * math.pi * (i + 0.5) / 8
        y, dz = cy + math.cos(a) * 0.276, math.sin(a) * 0.276
        m.tube([(0.075, y, dz), (0.48, y, dz)], 0.011, WORN, sides=6, caps=False)
        m.stud((0.48, y, dz), EAST, 0.02, DARK)
        m.stud((0.075, y, dz), WEST, 0.02, DARK)

    # Water leaves to the north and turns up into the pipe the map puts there.
    m.tube([(0.16, cy + 0.06, -0.2), (0.16, cy + 0.06, -0.36), (0.16, cy + 0.09, -0.45), (0.16, cy + 0.17, -0.5), (0.16, 0.95, -0.5)], 0.08, PIPE, sides=12, caps=False)
    flange(m, (0.16, cy + 0.06, -0.3), NORTH, 0.125, STEEL, bolts=8, thick=0.025, sides=16)
    flange(m, (0.16, 0.92, -0.5), UP, 0.13, STEEL, bolts=8, thick=0.03, sides=16)

    for s in (0.3, 0.36):
        m.tube([(-0.3, 0.25, s), (0.02, 0.25, s), (0.05, 0.36, s - 0.09)], 0.01, WORN, sides=5, caps=False)
    m.box((0.18, 0.31, 0.19), (0.38, 0.41, 0.196), WORN)
    # On both long sides of the skid, as it is walked round: the name by the motor, the warning by the pump.
    unit = name.split()[2]
    for s, way in ((1, SOUTH), (-1, NORTH)):
        PLATES.leaning(m, (-0.45, 0.19, s * 0.6), way, 0.42, f'Feed pump {unit}|P-1{unit}|Fed from SG1', 0.13)
        PLATES.leaning(m, (0.28, 0.23, s * 0.6), way, 0.2, 'Remote start', 0.13)
    return m


def pump_turning(name):
    """What is seen to turn on a feed pump: the coupling between motor and pump, and a key on the far end of the motor."""
    m = Model(name)
    cy = 0.6
    m.tube([(-0.19, cy, 0), (0.01, cy, 0)], 0.045, WORN, sides=10, caps=False)
    for x in (-0.16, -0.075):
        m.tube([(x, cy, 0), (x + 0.055, cy, 0)], 0.135, STEEL, sides=16)
    m.box((-0.16, cy + 0.125, -0.028), (-0.02, cy + 0.16, 0.028), GRIP)
    m.box((-0.16, cy - 0.15, -0.022), (-0.02, cy - 0.125, 0.022), DARK)
    m.disc((-0.946, cy, 0), WEST, 0.065, 0.014, STEEL, sides=12)
    m.box((-0.975, cy - 0.03, -0.028), (-0.96, cy + 0.19, 0.028), GRIP)
    m.box((-0.972, cy - 0.09, -0.022), (-0.96, cy - 0.03, 0.022), DARK)
    return m


def deaerator(name, w, h, d, bottom):
    """A long tank slung from the roof that boils the air out of the feedwater, with its spray dome on top."""
    m = Model(name)
    r, cy = 0.74, 0.86
    body = d / 2 - 0.75
    m.tube([(0, cy, -body + i * (2 * body) / 8) for i in range(9)], r, LAGGING, sides=26, caps=False)
    for s, way in ((1, SOUTH), (-1, NORTH)):
        steps = (0, 0.45, 0.85, 1.2)
        m.tube([(0, cy, s * (body + 0.42 * math.sin(a))) for a in steps], [r * math.cos(a) for a in steps], LAGGING, sides=26)
        flange(m, (0, cy, s * (body + 0.38)), way, 0.29, STEEL, bolts=12, thick=0.05, sides=18)
        m.tube([(0, cy + 0.15, s * (body + 0.44)), (0, cy + 0.04, s * (body + 0.48)), (0, cy - 0.08, s * (body + 0.44))], 0.013, DARK, sides=5)
    # Bands between the points where its shading is kept, or they would black those out.
    for i in range(8):
        dz = -body + (i + 0.5) * (2 * body) / 8
        m.tube([(0, cy, dz - 0.025), (0, cy, dz + 0.025)], r + 0.012, WORN, sides=26, caps=False)
    # What it hangs in. The rods up to the roof are made by the game.
    for s in (-1, 1):
        dz = s * 0.29 * d
        m.box((-w / 2 + 0.06, 0, dz - 0.1), (w / 2 - 0.06, 0.03, dz + 0.1), STEEL)
        m.box((-w / 2 + 0.06, 0.03, dz - 0.02), (w / 2 - 0.06, 0.15, dz + 0.02), STEEL)
        m.box((-w / 2 + 0.06, 0.15, dz - 0.1), (w / 2 - 0.06, 0.18, dz + 0.1), STEEL)
        m.box((-0.56, 0.18, dz - 0.09), (0.56, 0.42, dz + 0.09), STEEL)
    # The dome, where the water is sprayed through steam.
    m.tube([(0, cy + 0.55, 1.0), (0, 1.74, 1.0), (0, 1.86, 1.0), (0, 1.9, 1.0)], [0.44, 0.44, 0.34, 0.2], LAGGING, sides=22)
    m.tube([(0, 1.62, 1.0), (0, 1.67, 1.0)], 0.5, STEEL, sides=22)
    m.bolts((0, 1.67, 1.0), UP, 0.47, 12, DARK, size=0.018)
    m.tube([(0, 1.88, 1.0), (0, 1.95, 1.0)], 0.06, STEEL, sides=10)
    # On pins off the side facing the walkway, under the water pipe, between the bands.
    for at, wide, words in ((0, 0.7, 'Deaerator|DA-1'), (-0.815, 0.36, 'Hot surface'), (0.815, 0.38, 'Relief valve|PSV-5')):
        PLATES.plate(m, (-0.8, 0.52, at), WEST, wide, words, back=0.01, pins=0.15, flat=True)
    # Pipes in: steam from the east, water along the side facing the walkway.
    m.tube([(0.4, 1.5, 1.0), (0.95, 1.5, 1.0), (1.05, 1.5, 0.9), (1.05, 1.5, -3.4)], 0.09, LAGGING, sides=12)
    flange(m, (0.56, 1.5, 1.0), EAST, 0.15, STEEL, bolts=8, sides=16)
    m.tube([(-0.95, 0.95, -3.5), (-0.95, 0.95, 0.8), (-0.88, 1.05, 0.95), (-0.6, 1.45, 1.0), (-0.36, 1.5, 1.0)], 0.06, PIPE, sides=10)
    for dz in (-2.6, -1.0, 0.5):
        m.box((-0.98, 0.86, dz - 0.03), (-0.68, 0.9, dz + 0.03), STEEL)
        m.box((0.6, 1.36, dz - 0.03), (1.08, 1.4, dz + 0.03), STEEL)
    # The way out at the bottom, to the pumps.
    m.tube([(0.5, 0.45, 1.7), (0.5, 0.02, 1.7)], 0.15, PIPE, sides=16, caps=False)
    flange(m, (0.5, 0.12, 1.7), UP, 0.225, STEEL, bolts=10, sides=18)
    # Its level and pressure, to be read from the walkway.
    m.tube([(-0.6, 0.42, 1.55), (-0.86, 0.42, 1.55), (-0.86, 1.3, 1.55), (-0.6, 1.3, 1.55)], 0.022, STEEL, sides=8, caps=False)
    m.box((-0.9, 0.55, 1.51), (-0.83, 1.17, 1.59), DARK, bevel=0.01)
    m.box((-0.905, 0.59, 1.53), (-0.9, 0.85, 1.57), (0.42, 0.55, 0.56))
    m.box((-0.905, 0.85, 1.53), (-0.9, 1.13, 1.57), (0.75, 0.78, 0.76))
    m.tube([(-0.7, 0.62, 2.0), (-0.84, 0.62, 2.0)], 0.02, STEEL, sides=6)
    PLATES.dial(m, (-0.87, 0.62, 2.0), WEST, 0.12, 'psi')
    return m


def valve(name):
    """The body of the hand valve, on a pipe up the wall behind it. The wheel is its own piece."""
    m = Model(name)
    m.tube([(0, -0.17, 0), (0, -0.09, 0), (0, 0.09, 0), (0, 0.17, 0)], [0.066, 0.088, 0.088, 0.066], PIPE, sides=16, caps=False)
    for y, way in ((0.17, UP), (-0.17, (0, -1, 0))):
        m.tube([(0, y, 0), (0, y + way[1] * 0.045, 0)], 0.098, STEEL, sides=16)
    for y in (0.2, -0.2):
        for i in range(6):
            a = 2 * math.pi * i / 6
            m.stud((math.cos(a) * 0.084, y + (0.015 if y > 0 else -0.015), math.sin(a) * 0.084), UP if y > 0 else (0, -1, 0), 0.011, DARK)
    m.tube([(0.05, 0, 0), (0.115, 0, 0)], 0.066, PIPE, sides=14, caps=False)
    flange(m, (0.11, 0, 0), EAST, 0.092, STEEL, bolts=6, thick=0.022, sides=16)
    for s in (-1, 1):
        m.box((0.13, -0.014, min(s * 0.042, s * 0.056)), (0.2, 0.014, max(s * 0.042, s * 0.056)), WORN)
    m.box((0.195, -0.02, -0.06), (0.212, 0.02, 0.06), WORN)
    m.tube([(0.13, 0, 0), (0.25, 0, 0)], 0.013, STEEL, sides=8)
    return m


def valve_wheel(name):
    """The wheel to turn, facing south on its own middle, with a knob that shows how far it has gone."""
    m = Model(name)
    r = 0.262
    m.tube([(math.cos(a) * r, math.sin(a) * r, 0) for a in (2 * math.pi * i / 28 for i in range(29))], 0.019, GRIP, sides=8, caps=False)
    m.tube([(0, 0, -0.035), (0, 0, 0.02)], 0.042, GRIP, sides=12)
    m.tube([(0, 0, 0.02), (0, 0, 0.034)], 0.022, DARK, sides=6)
    for i in range(5):
        a = math.pi / 2 + 2 * math.pi * i / 5
        c, s = math.cos(a), math.sin(a)
        m.tube([(c * 0.035, s * 0.035, -0.012), (c * r * 0.55, s * r * 0.55, -0.014), (c * r, s * r, 0)], [0.017, 0.012, 0.013], GRIP, sides=6, caps=False)
    m.tube([(0, r, 0.012), (0, r, 0.022), (0, r, 0.05)], [0.014, 0.023, 0.02], DARK, sides=10)
    return m


def lamp(name):
    """A shaded lamp that hangs from above."""
    m = Model(name)
    m.tube([(0, 0, 0), (0, 0.09, 0), (0, 0.17, 0), (0, 0.22, 0)], [0.25, 0.22, 0.13, 0.075], MOTOR, sides=20, caps=False)
    m.tube([(0, -0.012, 0), (0, 0.01, 0)], 0.256, STEEL, sides=20, caps=False)
    m.tube([(0, -0.03, 0), (0, -0.01, 0), (0, 0.012, 0)], [0.12, 0.2, 0.25], (1, 1, 1), 'glow', sides=20)
    m.tube([(0, 0.2, 0), (0, 0.24, 0), (0, 0.38, 0), (0, 0.41, 0)], [0.07, 0.085, 0.085, 0.04], STEEL, sides=14)
    m.tube([(0, 0.4, 0), (0, 0.47, 0)], 0.016, WORN, sides=6)
    return m


MAKERS = {'Motor controller': controller, 'Feed pump A': feed_pump, 'Feed pump B': feed_pump, 'Deaerator': deaerator, 'Relief valve': safety_valve}

if __name__ == '__main__':
    make_room('Pump room', MAKERS, 'pump-room.glb', {'Hanging lamp': lamp, 'Valve': valve, 'Valve wheel': valve_wheel, 'Feed pump turning': pump_turning})
