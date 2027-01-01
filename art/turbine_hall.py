# Builds the turbine hall machines, and the steel of the hall, as one glTF file.
#
#   python art/turbine_hall.py
#
# Needs Blender's own Python package (pip install bpy==5.3.1). The game never
# runs this. Every design is invented. Each machine is made to the size it has in
# src/data/map.json and stays inside that box, because the box is what the player
# walks into. What goes on the walls is made facing south, with its back at z 0.
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from boiler_house import safety_valve
from electrical_room import light, pilot, slats
from mathutils import Vector

from doors import Door
from parts import DARK, EAST, KERB, MOTOR, NORTH, PIPE, SOUTH, STEEL, UP, WEST, WORN, Plates, flange, make_room, wheel, GRIP
from pump_room import GRIP
from shapes import Model

DOWN = (0, -1, 0)
CASE = (0.265, 0.33, 0.29)
DEEP = (0.125, 0.165, 0.15)
SHEET = (0.40, 0.41, 0.395)
BRIGHT = (0.46, 0.46, 0.44)
SHELL = (0.175, 0.215, 0.205)
WATERBOX = (0.13, 0.165, 0.19)
OIL = (0.215, 0.205, 0.18)
TANK = (0.27, 0.315, 0.32)
CABINET = (0.215, 0.25, 0.24)
DOOR = (0.25, 0.29, 0.275)
CRANE = (0.33, 0.345, 0.30)
IRON = (0.15, 0.17, 0.175)
GLASS = (0.028, 0.035, 0.04)
PANE = (0.010, 0.015, 0.023)
PALE = (0.60, 0.61, 0.57)
GREEN = (0.10, 0.26, 0.17)
BRASS = (0.31, 0.26, 0.15)

PLATES = Plates('turbine-hall.json')


def arch(m, z0, z1, r, cy, tint, sides=12, ends='', to=None):
    """The upper half of a drum that lies north to south, or of a cone if it has another size to grow to. ends names the ends to close."""
    turn = [math.pi * i / sides for i in range(sides + 1)]
    size = lambda z: r + ((r if to is None else to) - r) * (z - z0) / (z1 - z0)
    at = lambda a, z: (math.cos(a) * size(z), cy + math.sin(a) * size(z), z)
    out = lambda a: Vector((math.cos(a), math.sin(a), 0))
    parts = max(1, round((z1 - z0) / 0.9))
    for k in range(parts):
        a0, a1 = z0 + (z1 - z0) * k / parts, z0 + (z1 - z0) * (k + 1) / parts
        for a, b in zip(turn, turn[1:]):
            m.face([at(a, a0), at(b, a0), at(b, a1), at(a, a1)], tint, normals=[out(a), out(b), out(b), out(a)])
    if 'south' in ends:
        m.face([at(a, z1) for a in turn], tint)
    if 'north' in ends:
        m.face([at(a, z0) for a in reversed(turn)], tint)


def hoop(m, z0, z1, low, high, cy, tint, sides=12):
    """A rib over the upper half of a drum."""
    arch(m, z0, z1, high, cy, tint, sides)
    turn = [math.pi * i / sides for i in range(sides + 1)]
    at = lambda a, r, z: (math.cos(a) * r, cy + math.sin(a) * r, z)
    for a, b in zip(turn, turn[1:]):
        m.face([at(a, low, z1), at(a, high, z1), at(b, high, z1), at(b, low, z1)], tint)
        m.face([at(b, low, z0), at(b, high, z0), at(a, high, z0), at(a, low, z0)], tint)


def ring(m, z0, z1, low, high, cy, tint, sides=24):
    """A rib all the way round a drum that lies north to south."""
    m.tube([(0, cy, z0), (0, cy, z0 + 0.001), (0, cy, z1 - 0.001), (0, cy, z1)], [low, high, high, low], tint, sides=sides, caps=False)


def strut(m, a, b, wide, tint, deep=None):
    """A square bar between two points, with nothing on its ends."""
    a, b = Vector(a), Vector(b)
    way = (b - a).normalized()
    side = way.cross(Vector((0, 0, 1)))
    side = (side if side.length > 0.1 else way.cross(Vector((1, 0, 0)))).normalized()
    other = way.cross(side)
    u, v = side * (wide / 2), other * ((deep or wide) / 2)
    corners = [-u - v, u - v, u + v, -u + v]
    for i in range(4):
        p, q = corners[i], corners[(i + 1) % 4]
        m.face([a + q, a + p, b + p, b + q], tint)


def bays(m, way, face, across, up, tint, gap=0.045):
    """
    Plates between the ribs on a flat side. A plain side would only have corners
    under the ribs, where it is darkest, and so would be dark all over.
    """
    for a0, a1 in zip(across, across[1:]):
        for y0, y1 in zip(up, up[1:]):
            mid, y = (a0 + a1) / 2, (y0 + y1) / 2
            at = (mid, y, face) if way[2] else (face, y, mid)
            m.flat(at, way, a1 - a0 - 2 * gap, y1 - y0 - 2 * gap, tint)


def turbine(name, w, h, d, bottom):
    """
    Steam comes in from the north, through the chest on top of the narrow end. It
    grows as it pushes round wheel after wheel, and leaves down through the floor.
    """
    m = Model(name)
    cy = 0.8
    m.box((-0.76, 0, -2.48), (0.76, 0.1, 2.48), DEEP, bevel=0.02)
    for s in (-1, 1):
        for z in (-2.3, -1.5, 1.6, 2.3):
            m.stud((s * 0.7, 0.1, z), UP, 0.022, DARK)

    # The front bearing, with the speed governor on the end of the shaft.
    m.box((-0.42, 0.1, -2.44), (0.42, 0.74, -1.98), CASE, bevel=0.025)
    m.box((-0.46, 0.72, -2.46), (0.46, 0.8, -1.97), CASE, bevel=0.008)
    arch(m, -2.42, -2.0, 0.3, 0.8, CASE, 10, 'north south')
    for x in (-0.4, 0.4):
        for z in (-2.36, -2.08):
            m.stud((x, 0.8, z), UP, 0.02, DARK)
    flange(m, (0, 0.8, -2.44), NORTH, 0.19, STEEL, bolts=6, thick=0.03, sides=14)
    m.tube([(0, 0.8, -2.47), (0, 0.8, -2.495)], 0.07, BRASS, sides=10)
    # Its oil relay lifts the valves on the chest through a rod.
    m.tube([(-0.32, 0.8, -2.24), (-0.32, 1.02, -2.24)], 0.075, CASE, sides=12)
    m.disc((-0.32, 1.02, -2.24), UP, 0.09, 0.025, STEEL, sides=12)
    m.tube([(-0.32, 1.04, -2.24), (-0.32, 1.4, -2.24)], 0.014, BRIGHT, sides=6, caps=False)
    m.box((-0.35, 1.38, -2.27), (-0.29, 1.43, -1.62), WORN)
    m.box((-0.46, 1.36, -1.72), (-0.3, 1.45, -1.62), DARK)
    # The lever that trips it by hand.
    m.disc((0.42, 0.55, -2.2), EAST, 0.06, 0.02, DARK, sides=10)
    m.tube([(0.45, 0.55, -2.2), (0.46, 0.78, -2.28)], 0.014, WORN, sides=6)
    m.tube([(0.46, 0.76, -2.273), (0.463, 0.84, -2.3)], 0.024, GRIP, sides=8)
    for z, unit in ((-2.33, 'psi'), (-2.1, '°F')):
        PLATES.dial(m, (-0.452, 0.52, z), WEST, 0.075, unit)

    # The glands, where steam keeps the air out round the shaft.
    m.tube([(0, cy, -1.98), (0, cy, -1.8)], 0.27, IRON, sides=16, caps=False)
    m.tube([(0.45, 1.13, -2.15), (0.45, 0.98, -2.15), (0.43, 0.9, -1.92), (0.2, 0.86, -1.89)], 0.045, PIPE, sides=8, caps=False)
    m.tube([(0, 1.73, 1.4), (0, 1.0, 1.4)], 0.045, PIPE, sides=8, caps=False)
    flange(m, (0, 1.42, 1.4), UP, 0.085, STEEL, bolts=0, sides=10)

    # The high-pressure end, wrapped against the heat in bright sheet steel.
    m.tube([(0, cy, z) for z in (-1.83, -1.8, -1.74, -1.4, -1.05, -0.74)], [0.34, 0.5, 0.565, 0.575, 0.59, 0.6], SHEET, sides=26, caps=False)
    m.tube([(0, cy, -1.83), (0, cy, -1.829)], [0.2, 0.34], SHEET, sides=26, caps=False)
    for z in (-1.57, -1.22, -0.88):
        m.tube([(0, cy, z), (0, cy, z + 0.03)], 0.605, IRON, sides=26, caps=False)
    for s in (-1, 1):
        lo, hi = sorted((s * 0.5, s * 0.74))
        m.box((lo, cy - 0.065, -1.76), (hi, cy + 0.065, -0.72), STEEL, bevel=0.012)
        for i in range(8):
            m.stud((s * 0.675, cy + 0.065, -1.69 + i * 0.128), UP, 0.024, DARK)

    # The steam chest and its row of valves, opened one after another as the load grows.
    m.box((-0.38, 1.2, -1.92), (0.38, 1.7, -1.4), CASE, bevel=0.05)
    flange(m, (0, 1.45, -1.92), NORTH, 0.33, STEEL, bolts=10, thick=0.05, sides=18)
    m.box((-0.33, 1.695, -1.8), (0.33, 1.715, -1.5), STEEL)
    for i in range(5):
        x = -0.26 + i * 0.13
        m.tube([(x, 1.71, -1.65), (x, 1.76, -1.65), (x, 1.797, -1.65)], [0.05, 0.05, 0.03], WORN, sides=8)
        m.stud((x, 1.715, -1.54), UP, 0.012, DARK)
        m.stud((x, 1.715, -1.76), UP, 0.012, DARK)
    for s in (-1, 1):
        for y in (1.32, 1.58):
            m.stud((s * 0.38, y, -1.82), EAST if s > 0 else WEST, 0.018, DARK)
            m.stud((s * 0.38, y, -1.5), EAST if s > 0 else WEST, 0.018, DARK)

    # The casing widens as the steam spreads out.
    arch(m, -0.72, -0.36, 0.66, cy, CASE, 16, to=0.945)
    m.tube([(0, cy, -0.76), (0, cy, -0.72)], [0.68, 0.68], STEEL, sides=26)

    # The exhaust hood: round on top, square below where it sits on the pipe to the condenser.
    arch(m, -0.36, 1.2, 0.945, cy, CASE, 16, 'south')
    for z in (-0.36, 0.17, 0.7, 1.16):
        hoop(m, z, z + 0.04, 0.94, 0.98, cy, CASE, 16)
    m.box((-0.94, 0.1, -0.84), (0.94, 0.76, 1.2), CASE, step=0.7, skip='bottom')
    m.box((-0.995, 0.74, -0.38), (0.995, 0.86, 1.235), CASE, bevel=0.012)
    for s in (-1, 1):
        for i in range(10):
            m.stud((s * 0.968, 0.86, -0.3 + i * 0.16), UP, 0.017, DARK)
        lo, hi = sorted((s * 0.94, s * 0.985))
        for z in (-0.8, -0.38, 0.05, 0.48, 0.91, 1.17):
            m.box((lo, 0.1, z - 0.014), (hi, 0.74, z + 0.014), CASE, skip='bottom top')
    # A thin plate on top that bursts if the condenser is ever shut off.
    m.disc((0, 1.735, 0.46), UP, 0.27, 0.035, STEEL, sides=18)
    m.bolts((0, 1.77, 0.46), UP, 0.235, 10, DARK, size=0.014)
    m.disc((0, 1.765, 0.46), UP, 0.17, 0.02, WORN, sides=14)
    # The way in, for looking at the last row of blades.
    m.disc((-0.52, 1.13, 1.2), SOUTH, 0.2, 0.035, STEEL, sides=14)
    m.bolts((-0.52, 1.13, 1.235), SOUTH, 0.165, 8, DARK, size=0.015)
    for y in (1.13,):
        m.tube([(-0.6, y, 1.24), (-0.6, y, 1.275), (-0.44, y, 1.275), (-0.44, y, 1.24)], 0.01, WORN, sides=5, caps=False)
    m.tube([(0, cy, 1.2), (0, cy, 1.46)], 0.29, IRON, sides=16, caps=False)
    # Each between two of the ribs on the flat side of the exhaust hood.
    for s, way in ((-1, WEST), (1, EAST)):
        PLATES.plate(m, (s * 0.956, 0.43, 0.265), way, 0.36, 'Turbine|ST-1', back=0.016)
        PLATES.plate(m, (s * 0.956, 0.43, -0.165), way, 0.3, 'Hot surface', back=0.016)

    # The rear bearing, shared with the generator, and the gear that turns the shaft slowly while it cools.
    m.box((-0.5, 0.1, 1.46), (0.5, 0.74, 2.44), CASE, bevel=0.025)
    m.box((-0.54, 0.72, 1.45), (0.54, 0.8, 2.45), CASE, bevel=0.008)
    arch(m, 1.5, 2.04, 0.34, 0.8, CASE, 10, 'north south')
    arch(m, 2.04, 2.42, 0.27, 0.8, CASE, 10, 'south')
    for x in (-0.47, 0.47):
        for z in (1.55, 1.95, 2.35):
            m.stud((x, 0.8, z), UP, 0.02, DARK)
    m.tube([(0, 1.14, 1.77), (0, 1.2, 1.77)], 0.05, BRASS, sides=10)
    for z, unit in ((1.72, '°F'), (1.98, '°F')):
        PLATES.dial(m, (-0.532, 0.52, z), WEST, 0.075, unit)
    m.box((0.5, 0.28, 1.6), (0.84, 0.86, 2.1), DEEP, bevel=0.03)
    m.tube([(0.67, 0.86, 1.85), (0.67, 0.9, 1.85), (0.67, 1.24, 1.85), (0.67, 1.28, 1.85)], [0.15, 0.14, 0.14, 0.09], MOTOR, sides=14)
    m.disc((0.67, 0.86, 1.85), UP, 0.17, 0.025, STEEL, sides=14)
    m.box((0.77, 0.98, 1.78), (0.87, 1.14, 1.92), MOTOR, bevel=0.01)
    wheel(m, (0.67, 1.34, 1.85), UP, 0.09)
    PLATES.word(m, (0.845, 0.62, 1.85), EAST, 0.3, 'Turning gear|TG-1|Fed from MCC1', 0.11)
    # Oil to and from the bearings.
    for z in (-2.44, 2.44):
        s = -1 if z < 0 else 1
        way = NORTH if s < 0 else SOUTH
        for x, r in ((-0.4, 0.05), (0.4, 0.065)) if s < 0 else ((0.0, 0.05), (0.4, 0.065)):
            flange(m, (x, 0.4 if r < 0.06 else 0.3, z - s * 0.005), way, r + 0.035, STEEL, bolts=0, thick=0.03, sides=10)
    return m


def generator(name, w, h, d, bottom):
    """A drum of iron and copper with a magnet turning inside it. The small machine to the south feeds the magnet."""
    m = Model(name)
    cy = 0.8
    m.box((-0.97, 0, -2.2), (0.97, 0.1, 1.24), DEEP, bevel=0.02)
    m.box((-0.62, 0, 1.2), (0.62, 0.1, 2.22), DEEP, bevel=0.02)
    # The square frame below holds the coolers. Each has a cover on either side.
    m.box((-0.92, 0.1, -1.68), (0.92, 0.66, 0.93), CASE, step=0.9, skip='bottom')
    m.box((-0.95, 0.6, -1.71), (0.95, 0.67, 0.96), CASE, bevel=0.01)
    for s, way in ((-1, WEST), (1, EAST)):
        for i in range(3):
            z = -1.24 + i * 0.865
            m.panel((s * 0.92, 0.345, z), way, 0.76, 0.4, 0.025, DEEP, edge=0.008)
            for dz in (-0.33, 0, 0.33):
                for y in (0.18, 0.51):
                    m.stud((s * 0.945, y, z + dz), way, 0.013, DARK)
            m.tube([(s * 0.945, 0.35, z - 0.09), (s * 0.975, 0.35, z - 0.09), (s * 0.975, 0.35, z + 0.09), (s * 0.945, 0.35, z + 0.09)], 0.01, WORN, sides=5, caps=False)

    # The body, with the ribs that stiffen it.
    m.tube([(0, cy, -1.7), (0, cy, -0.8), (0, cy, 0.05), (0, cy, 0.95)], 0.76, CASE, sides=28, caps=False)
    for z in (-1.72, -1.05, -0.4, 0.25, 0.91):
        ring(m, z, z + 0.05, 0.75, 0.795, cy, CASE, sides=28)
    for s, z in ((-1, -1.72), (1, 0.96)):
        way = NORTH if s < 0 else SOUTH
        steps = ((0, 0.775), (0.05, 0.775), (0.055, 0.73), (0.15, 0.69), (0.2, 0.56), (0.215, 0.3))
        m.tube([(0, cy, z + s * dz) for dz, _ in steps], [r for _, r in steps], CASE, sides=26, caps=False)
        for i in range(12):
            a = 2 * math.pi * (i + 0.5) / 12
            m.stud((math.cos(a) * 0.75, cy + math.sin(a) * 0.75, z + s * 0.05), way, 0.015, DARK)
        # Slots that let the air back in.
        for i in range(8):
            a = 2 * math.pi * (i + 0.5) / 8
            c, t = math.cos(a), math.sin(a)
            at = lambda r, k: (c * r - t * k, cy + t * r + c * k, z + s * 0.2145)
            points = [at(0.34, -0.05), at(0.5, -0.075), at(0.5, 0.075), at(0.34, 0.05)]
            m.face(points if s > 0 else points[::-1], GLASS)
    m.tube([(0, cy, -1.93), (0, cy, -2.05), (0, cy, -2.06), (0, cy, -2.2)], [0.3, 0.3, 0.24, 0.24], IRON, sides=16)
    m.tube([(0, cy, -2.2), (0, cy, -2.248)], 0.13, BRIGHT, sides=12)
    # Eyes to lift it by.
    for z in (-1.38, 0.58):
        m.box((-0.05, cy + 0.75, z - 0.025), (0.05, cy + 0.795, z + 0.025), STEEL)
    PLATES.plate(m, (-0.81, 0.86, -0.72), WEST, 0.38, 'Generator|G1 · 13.8 kV', back=0.008, pins=0.045)
    PLATES.plate(m, (0.81, 0.86, -1.38), EAST, 0.38, 'Generator|G1 · 13.8 kV', back=0.008, pins=0.045)
    # The side away from the terminal box has no flat, so its sign stands off the shell.
    PLATES.plate(m, (-0.815, 0.95, -0.05), WEST, 0.26, 'High voltage 13.8 kV', back=0.008, pins=0.1)

    # The box where its power comes out, on the side of the breaker.
    m.box((0.66, 0.67, -0.35), (0.985, 1.2, 0.55), CASE, bevel=0.015)
    m.panel((0.985, 0.935, 0.1), EAST, 0.78, 0.42, 0.012, DOOR)
    for z in (-0.24, 0.44):
        for y in (0.77, 1.1):
            m.stud((0.9845, y, z), EAST, 0.012, DARK)
    PLATES.sign(m, (0.9985, 0.95, 0.1), EAST, 0.26, 'High voltage 13.8 kV')

    # The far bearing.
    m.box((-0.4, 0.1, 1.22), (0.4, 0.74, 1.56), CASE, bevel=0.025)
    m.box((-0.44, 0.72, 1.21), (0.44, 0.79, 1.57), CASE, bevel=0.008)
    arch(m, 1.23, 1.55, 0.27, 0.79, CASE, 10, 'north south')
    PLATES.dial(m, (-0.432, 0.5, 1.39), WEST, 0.075, '°F')
    m.tube([(0, 0.8, 1.55), (0, 0.8, 1.66)], 0.1, BRIGHT, sides=12, caps=False)
    # The exciter. Its brushes can be seen through the open end.
    m.box((-0.45, 0.1, 1.62), (0.45, 0.46, 2.2), DEEP, bevel=0.02)
    m.tube([(0, cy, 1.64), (0, cy, 1.65), (0, cy, 1.93), (0, cy, 1.94)], [0.33, 0.4, 0.4, 0.33], DEEP, sides=20)
    for i in range(6):
        a = 2 * math.pi * (i + 0.5) / 6
        m.stud((math.cos(a) * 0.395, cy + math.sin(a) * 0.395, 1.79), (math.cos(a), math.sin(a), 0), 0.024, DARK)
    m.tube([(0, cy, 1.94), (0, cy, 2.1)], 0.2, (0.24, 0.17, 0.12), sides=18, caps=False)
    m.tube([(0, cy, 2.1), (0, cy, 2.11), (0, cy, 2.17), (0, cy, 2.2)], [0.2, 0.33, 0.33, 0.16], DEEP, sides=20)
    for i in range(4):
        a = math.pi * (i + 0.5) / 2
        c, t = math.cos(a), math.sin(a)
        m.tube([(c * 0.31, cy + t * 0.31, 1.94), (c * 0.31, cy + t * 0.31, 2.11)], 0.016, WORN, sides=5, caps=False)
        m.tube([(c * 0.31, cy + t * 0.31, 2.02), (c * 0.2, cy + t * 0.2, 2.02)], 0.03, BRASS, sides=4, caps=False)
    m.disc((0, cy, 2.2), SOUTH, 0.07, 0.03, BRASS, sides=10)
    m.box((0.38, 0.5, 1.7), (0.56, 0.72, 1.92), MOTOR, bevel=0.012)
    for x, y, r in ((0, 0.3, 0.05), (0.4, 0.3, 0.065)):
        flange(m, (x, y, 2.195), SOUTH, r + 0.035, STEEL, bolts=0, thick=0.03, sides=10)
    return m


def coupling(name):
    """What stays still where the turbine drives the generator."""
    m = Model(name)
    for s in (-1, 1):
        m.box((min(s * 0.3, s * 0.36), 0.0, 0.03), (max(s * 0.3, s * 0.36), 0.03, 0.47), STEEL)
        # A sign at each side of the gap, on a leg from the plate under the shaft.
        m.tube([(s * 0.34, 0.02, 0.25), (s * 0.73, 0.02, 0.25), (s * 0.73, 0.28, 0.25)], 0.016, STEEL, sides=6)
        PLATES.plate(m, (s * 0.75, 0.38, 0.25), EAST if s > 0 else WEST, 0.22, 'Pinch point')
    return m


def coupling_turning(name):
    """The bare shaft from the turbine to the generator, and the two flanges that join it. It takes the place of a guard."""
    m = Model(name)
    cy = 0.8
    m.tube([(0, cy, 0.015), (0, cy, 0.485)], 0.13, BRIGHT, sides=10, caps=False)
    for z in (0.17, 0.26):
        m.tube([(0, cy, z), (0, cy, z + 0.075)], 0.27, IRON, sides=12)
    # A pale key on one side and a dark one opposite, for the eye to follow.
    m.box((-0.045, cy + 0.255, 0.165), (0.045, cy + 0.3, 0.34), GRIP)
    m.box((-0.035, cy - 0.29, 0.17), (0.035, cy - 0.25, 0.335), DARK)
    for x in (-0.19, 0.19):
        m.stud((x, cy, 0.335), SOUTH, 0.035, DARK)
    return m


def breaker(name, w, h, d, bottom):
    """The switch that joins the generator to the station, with the dial to time it by. It faces west."""
    m = Model(name)
    front = -0.33
    m.box((front + 0.03, 0, -d / 2 + 0.03), (w / 2 - 0.02, 0.08, d / 2 - 0.03), DARK, skip='bottom')
    m.box((front, 0.08, -d / 2 + 0.01), (w / 2 - 0.01, h - 0.07, d / 2 - 0.01), CABINET, step=0.6, skip='bottom')
    m.box((front - 0.02, h - 0.075, -d / 2), (w / 2, h - 0.04, d / 2), CABINET)
    m.box((-0.12, h - 0.04, -0.34), (0.28, h, 0.34), CABINET, skip='bottom')
    wide = d - 0.1

    def slab(y0, y1, tint=DOOR):
        m.panel((front, (y0 + y1) / 2, 0), WEST, wide, y1 - y0, 0.026, tint, edge=0.01)

    face = front - 0.026

    def upright(kind, y0, y1):
        """The door from y0 to y1, as seen from in front: its left edge is to the north."""
        return Door(m, f'generator breaker {kind}', (face, y0, -wide / 2), WEST, (wide, y1 - y0))

    def hinges(door):
        for item in ('hingeLow', 'hingeHigh'):
            x, y, z = door.at(item, -0.014)
            with door.item(item):
                m.tube([(x, y - 0.04, z), (x, y + 0.04, z)], 0.013, DARK, sides=6)

    def lamps(door, item, paints):
        wide_of = door.size(item)[0]
        with door.item(item) as at:
            for i, paint in enumerate(paints):
                along = 0 if len(paints) == 1 else -wide_of / 2 + 0.022 + i * (wide_of - 0.044) / (len(paints) - 1)
                pilot(m, (at[0], at[1], at[2] + along), WEST, 0.02, paint)

    slab(0.11, 0.5)
    door = upright('vent', 0.11, 0.5)
    with door.item('vent'):
        slats(m, door.at('vent'), WEST, *door.size('vent'), 6, DOOR)
    door.close()
    slab(0.53, 1.2)
    slab(1.23, 1.7)

    # How fast it turns against the town's power, with the strength of each beside it.
    door = upright('meters', 1.23, 1.7)
    for item, unit in (('meterLeft', 'V'), ('match', 'Match'), ('meterRight', 'V')):
        with door.item(item):
            PLATES.dial(m, door.at(item, 0.03), WEST, door.size(item)[0] / 2 / 1.12, unit)
    lamps(door, 'lampLeft', (PALE,))
    lamps(door, 'lampRight', (PALE,))
    hinges(door)
    door.close()

    # The breaker itself, seen through a window, and the handle that closes it.
    door = upright('handle', 0.53, 1.2)
    x, y, z = door.at('window')
    across, tall = door.size('window')
    with door.item('window'):
        m.box((x - 0.012, y - tall / 2, z - across / 2), (x, y + tall / 2, z + across / 2), DARK, bevel=0.008)
        m.flat((x - 0.013, y, z), WEST, across - 0.05, tall - 0.05, GLASS)
    x, y, z = door.at('handle')
    y, z = y + 0.11, z - 0.015
    with door.item('handle'):
        m.tube([(x, y, z), (x - 0.022, y, z)], 0.095, DARK, sides=16)
        m.tube([(x - 0.03, y, z), (x - 0.03, y - 0.22, z + 0.09)], 0.013, GRIP, sides=8)
        m.tube([(x - 0.024, y - 0.18, z + 0.074), (x - 0.024, y - 0.29, z + 0.119)], 0.02, GRIP, sides=8)
    lamps(door, 'lamps', (GREEN, PALE))
    with door.item('name'):
        PLATES.word(m, door.at('name', 0.003), WEST, door.size('name')[0], 'Generator breaker 52G|13.8 kV', door.size('name')[1])
    with door.item('sign'):
        PLATES.sign(m, door.at('sign', 0.003), WEST, door.size('sign')[0], 'High voltage 13.8 kV')
    hinges(door)
    door.close()
    return m


def condenser(name, w, h, d, bottom):
    """A steel box full of thin pipes. Cold water goes through them, and spent steam from above turns to water on them."""
    m = Model(name)
    west, east = -1.34, 1.46
    # Stood on concrete, so that it can be drained.
    for z in (-2.1, -0.7, 0.7, 2.1):
        m.box((west + 0.05, 0, z - 0.16), (east - 0.05, 0.16, z + 0.16), KERB, bevel=0.015)
    # The hot well below, where the water collects, then the box round the pipes.
    m.box((west + 0.12, 0.16, -2.36), (east - 0.12, 0.56, 2.36), SHELL, step=1.2, skip='top')
    m.box((west, 0.54, -2.42), (east, 1.94, 2.42), SHELL, step=0.8, skip='top')
    m.box((west - 0.02, 0.52, -2.45), (east + 0.02, 0.57, 2.45), SHELL)
    m.box((west - 0.02, 1.9, -2.45), (east + 0.02, 1.95, 2.45), SHELL)
    for s, way in ((-1, NORTH), (1, SOUTH)):
        lo, hi = sorted((s * 2.42, s * 2.475))
        for x in (-0.86, -0.4, 0.06, 0.52, 0.98):
            m.box((x - 0.012, 0.57, lo), (x + 0.012, 1.9, hi), SHELL, skip='top bottom')
        m.box((west, 1.22, lo), (east, 1.245, hi), SHELL)
        bays(m, way, s * 2.423, (west, -0.86, -0.4, 0.06, 0.52, 0.98, east), (0.57, 1.23, 1.9), SHELL)

    # The roof slopes up to the neck that the turbine's exhaust comes down.
    top, bot = [(-0.88, 2.12, -0.88), (0.88, 2.12, -0.88), (0.88, 2.12, 0.88), (-0.88, 2.12, 0.88)], [(west, 1.95, -2.42), (east, 1.95, -2.42), (east, 1.95, 2.42), (west, 1.95, 2.42)]
    for i in range(4):
        j = (i + 1) % 4
        m.face([bot[j], bot[i], top[i], top[j]], SHELL)
    m.disc((0, 2.09, 0), UP, 0.95, 0.045, STEEL, sides=26)
    m.disc((0, 2.135, 0), UP, 0.95, 0.045, STEEL, sides=26)
    m.bolts((0, 2.18, 0), UP, 0.885, 16, DARK, size=0.018)
    for x, z, r in ((1.4, 2.0, 0.12), (1.5, -0.8, 0.08), (1.3, -2.0, 0.09)):
        if x > east - r:
            m.box((east - 0.02, 1.86, z - r - 0.05), (x + r + 0.05, 1.95, z + r + 0.05), SHELL)
        m.tube([(x, 1.9, z), (x, 2.14 if r < 0.12 else 2.17, z)], r, PIPE, sides=10, caps=False)
        flange(m, (x, 2.12 if r < 0.12 else 2.165, z), UP, r + 0.05, STEEL, bolts=0, thick=0.03, sides=12)

    # The water boxes. Cooling water comes in at one half of the west end, turns at the east end, and leaves by the other half.
    m.box((west - 0.06, 0.58, -2.38), (west, 1.92, 2.38), STEEL, bevel=0.008)
    for z0, z1 in ((-2.3, -0.03), (0.03, 2.3)):
        m.box((-1.79, 0.66, z0), (west - 0.05, 1.84, z1), WATERBOX, bevel=0.06)
        m.box((-1.85, 0.62, z0 - 0.02), (-1.79, 1.88, z1 + 0.02), WATERBOX, bevel=0.01)
        mid = (z0 + z1) / 2
        for k in range(8):
            z = z0 + 0.1 + k * (z1 - z0 - 0.2) / 7
            for y in (0.675, 1.825):
                m.stud((-1.85, y, z), WEST, 0.02, DARK)
        for y in (0.96, 1.25, 1.54):
            for z in (z0 + 0.04, z1 - 0.04):
                m.stud((-1.85, y, z), WEST, 0.02, DARK)
        s = -1 if mid < 0 else 1
        flange(m, (-1.85, 1.3, s * 1.3), WEST, 0.31, STEEL, bolts=10, thick=0.045, sides=18)
        # The lid to clean the pipes through, hung on a hinge.
        m.disc((-1.85, 1.24, s * 0.55), WEST, 0.24, 0.04, WATERBOX, sides=14)
        m.bolts((-1.89, 1.24, s * 0.55), WEST, 0.2, 8, DARK, size=0.016)
        m.box((-1.93, 1.46, s * 0.55 - 0.03), (-1.85, 1.52, s * 0.55 + 0.03), DARK)
    m.box((east, 0.58, -2.38), (east + 0.06, 1.92, 2.38), STEEL, bevel=0.008)
    m.box((east + 0.05, 0.66, -2.3), (1.85, 1.84, 2.3), WATERBOX, bevel=0.07)
    for z in (-2.05, -1.35, -0.65, 0.05, 0.75, 1.45, 2.05):
        for y in (0.63, 1.87):
            m.stud((east + 0.06, y, z), EAST, 0.018, DARK)
    for z in (-1.55, 0.0, 1.55):
        m.disc((1.85, 1.25, z), EAST, 0.27, 0.045, WATERBOX, sides=16)
        m.bolts((1.895, 1.25, z), EAST, 0.225, 8, DARK, size=0.018)
        m.tube([(1.9, 1.25, z - 0.09), (1.945, 1.25, z - 0.09), (1.945, 1.25, z + 0.09), (1.9, 1.25, z + 0.09)], 0.012, WORN, sides=5, caps=False)
    for z in (-0.78, 0.78):
        m.box((1.84, 0.7, z - 0.015), (1.89, 1.8, z + 0.015), WATERBOX, skip='top bottom')
    PLATES.word(m, (1.9, 1.63, 0.0), EAST, 0.42, 'Condenser|E-1', 0.14)
    # Between two of the stiffeners.
    PLATES.plate(m, (-0.17, 1.62, -2.49), NORTH, 0.39, 'Condenser|E-1', back=0.066)

    # Where the pumps draw the water off, and a glass to see how much is there.
    for x in (-1.35, 0.65):
        m.tube([(x, 0.35, -2.4), (x, 0.35, -2.34)] if x > 0 else [(x, 0.35, -2.4), (x, 0.35, -2.25), (x + 0.2, 0.35, -2.2)], 0.09, PIPE, sides=12, caps=False)
        flange(m, (x, 0.35, -2.4), NORTH, 0.145, STEEL, bolts=6, thick=0.03, sides=14)
    m.tube([(-0.2, 0.26, -2.36), (-0.2, 0.26, -2.44), (-0.2, 1.05, -2.44), (-0.2, 1.05, -2.4)], 0.014, STEEL, sides=6, caps=False)
    m.box((-0.23, 0.36, -2.475), (-0.17, 0.95, -2.44), DARK, bevel=0.006)
    m.flat((-0.2, 0.5, -2.477), NORTH, 0.03, 0.24, (0.42, 0.55, 0.56))
    m.flat((-0.2, 0.77, -2.477), NORTH, 0.03, 0.29, (0.75, 0.78, 0.76))
    PLATES.dial(m, (0.3, 0.9, -2.475), NORTH, 0.09, 'inHg')
    # What drains back into it from the steam pipe and the pumps.
    for y, z in ((1.0, -2.2), (0.5, -1.85)):
        m.tube([(-1.9, y, z), (-1.86, y, z)] if y > 0.6 else [(-1.9, y, z), (-1.2, y, z)], 0.05, PIPE, sides=8, caps=False)
        flange(m, (-1.895, y, z), WEST, 0.085, STEEL, bolts=0, thick=0.025, sides=10)
    return m


def motor(m, x0, x1, cy, r, tint=MOTOR, fins=12):
    """An electric motor on a shaft that runs east to west, with a cowl over the fan at its west end."""
    cowl = min(0.09, (x1 - x0) * 0.22)
    m.tube([(x1 + 0.02, cy, 0), (x1, cy, 0), (x0 + cowl, cy, 0)], [r * 0.6, r * 0.93, r * 0.93], tint, sides=14, caps=False)
    m.tube([(x0 + cowl + 0.01, cy, 0), (x0 + 0.012, cy, 0), (x0, cy, 0)], [r, r, r * 0.86], tint, sides=14)
    light(m, (x0 - 0.001, cy, 0), WEST, r * 0.6, DARK)
    for i in range(fins):
        a = 2 * math.pi * (i + 0.5) / fins
        c, s = math.cos(a), math.sin(a)
        at = lambda x, out, k: (x, cy + c * out - s * k, s * out + c * k)
        m.face([at(x0 + cowl, r * 1.0, -0.005), at(x0 + cowl, r * 1.0, 0.005), at(x1, r * 1.0, 0.005), at(x1, r * 1.0, -0.005)][::-1], tint)
        for k in (-0.005, 0.005):
            fin = [at(x0 + cowl, r * 0.9, k), at(x1, r * 0.9, k), at(x1, r * 1.0, k), at(x0 + cowl, r * 1.0, k)]
            m.face(fin if k > 0 else fin[::-1], tint)
    mid = (x0 + cowl + x1) / 2
    m.box((mid - 0.06, cy + r * 0.72, -0.055), (mid + 0.06, cy + r * 0.95 + 0.055, 0.055), tint, bevel=0.01)


def end_pump(m, sx, mx, cy, top, r, wide, bore=0.07, up=0.06, tint=PIPE, drive=MOTOR):
    """
    A pump on the end of its motor. Water comes in along the shaft from the east
    and is flung out of the top of the round casing, which is at x 0.
    """
    m.box((-mx, 0, -wide), (sx * 0.62, 0.09, wide), KERB, bevel=0.018)
    low = cy - r
    m.box((-mx + 0.05, 0.09, -wide * 0.72), (sx * 0.5, min(0.13, low), wide * 0.72), STEEL, bevel=0.008)
    # Near the ends, to leave the sides of the skid to the name.
    for x in (-mx + 0.065, sx * 0.5 - 0.02):
        for z in (-wide * 0.84, wide * 0.84):
            m.stud((x, 0.09, z), UP, 0.014, DARK)
    # The casing, on its foot, then the way in and the way out.
    m.box((-0.05, 0.1, -r * 0.6), (0.05, cy - r * 0.5, r * 0.6), tint)
    m.tube([(-0.075, cy, 0), (-0.065, cy, 0), (0.05, cy, 0), (0.085, cy, 0)], [r * 0.9, r, r, r * 0.6], tint, sides=18)
    ring_at = [(-0.075, cy + math.cos(a) * r * 0.86, math.sin(a) * r * 0.86) for a in (2 * math.pi * (i + 0.5) / 6 for i in range(6))]
    for spot in ring_at:
        m.stud(spot, WEST, 0.013, DARK)
    m.tube([(0.08, cy, 0), ((0.08 + sx) / 2, cy, 0), (sx - 0.02, cy, 0)], bore, tint, sides=12, caps=False)
    flange(m, (sx - 0.03, cy, 0), EAST, bore + 0.045, STEEL, bolts=0, thick=0.03, sides=14)
    m.tube([(0, y, 0) for y in (cy + r * 0.7, (cy + r + top) / 2 - 0.03, (cy + r + top) / 2 + 0.03, top - 0.02)], up, tint, sides=12, caps=False)
    flange(m, (0, top - 0.03, 0), UP, up + 0.045, STEEL, bolts=0, thick=0.03, sides=14)
    # The bearing between, with its shaft under a guard.
    m.tube([(-0.075, cy, 0), (-0.11, cy, 0), (-0.13, cy, 0)], [r * 0.6, r * 0.55, r * 0.4], tint, sides=12, caps=False)
    end = -0.15
    m.tube([(-0.13, cy, 0), (end - 0.02, cy, 0)], r * 0.42, WORN, sides=10, caps=False)
    motor(m, -mx + 0.03, end, cy, min(r * 0.92, cy - 0.12), drive)
    m.box((-mx + 0.1, 0.12, -r * 0.6), (end - 0.03, cy - r * 0.55, r * 0.6), drive)


def condensate_pump(name, w, h, d, bottom):
    m = Model(name)
    end_pump(m, 0.4, 0.44, 0.35, 1.03, 0.2, 0.27, bore=0.09, up=0.075)
    m.turned(-90)
    unit = name.split()[2]
    for s, way in ((-1, WEST), (1, EAST)):
        PLATES.leaning(m, (s * 0.208, 0.152, -0.1), way, 0.42, f'Condensate pump {unit}|P-2{unit}|Fed from MCC1', 0.09)
    # Pressure at the way out.
    m.tube([(0.07, 0.8, 0), (0.17, 0.8, 0), (0.17, 0.87, 0)], 0.01, WORN, sides=5, caps=False)
    PLATES.dial(m, (0.17, 0.93, -0.025), NORTH, 0.06, 'psi')
    return m


def makeup_pump(name, w, h, d, bottom):
    m = Model(name)
    end_pump(m, 0.72, 0.38, 0.4, 0.66, 0.17, 0.27)
    m.turned(0, (-0.2, 0, 0))
    m.tube([(0.2, 0, 0), (0.2, 0.33, 0)], 0.03, STEEL, sides=8, caps=False)
    PLATES.leaning(m, (-0.18, 0.152, 0.208), SOUTH, 0.42, 'Makeup water pump|P-4|Fed from MCC1', 0.09)
    return m


def oil_pump(label, drive):
    def make(name, w, h, d, bottom):
        m = Model(name)
        end_pump(m, 0.34, 0.385, 0.4, 0.83, 0.16, 0.25, bore=0.05, up=0.05, tint=OIL, drive=drive)
        m.turned(180)
        m.box((-0.36, 0.0, -0.33), (0.36, 0.03, 0.33), IRON)
        for z, way in ((0.188, SOUTH), (-0.188, NORTH)):
            PLATES.leaning(m, (0.085, 0.152, z), way, 0.4, label, 0.09)
        m.tube([(0.05, 0.62, 0), (0.12, 0.62, 0), (0.12, 0.7, 0)], 0.009, WORN, sides=5, caps=False)
        PLATES.dial(m, (0.145, 0.75, 0.0), EAST, 0.055, 'psi')
        return m

    return make


def air_pump(name, w, h, d, bottom):
    """Pulls the air out of the condenser. Water flung round inside it does the work, so it has two ways in on top."""
    m = Model(name)
    cy = 0.38
    m.box((-0.42, 0, -0.68), (0.42, 0.1, 0.68), KERB, bevel=0.02)
    m.box((-0.3, 0.1, -0.64), (0.3, 0.15, 0.64), STEEL, bevel=0.008)
    turned = Model('')
    motor(turned, -0.64, -0.27, cy, 0.2)
    turned.box((-0.56, 0.14, -0.14), (-0.33, cy - 0.1, 0.14), MOTOR)
    m.add(turned.turned(-90))
    m.tube([(0, cy, -0.28), (0, cy, -0.12)], 0.115, WORN, sides=14)
    for z in (-0.25, -0.2, -0.15):
        m.tube([(0, cy, z), (0, cy, z + 0.015)], 0.119, DARK, sides=14, caps=False)
    m.box((-0.17, 0.14, -0.08), (0.17, cy - 0.08, 0.52), DEEP)
    m.tube([(0, cy, z) for z in (-0.12, -0.1, 0.06, 0.07, 0.37, 0.38, 0.54, 0.56)], [0.16, 0.2, 0.2, 0.25, 0.25, 0.2, 0.2, 0.15], DEEP, sides=20)
    for z in (0.06, 0.37):
        m.tube([(0, cy, z - 0.012), (0, cy, z + 0.012)], 0.272, STEEL, sides=20)
    for i in range(8):
        a = 2 * math.pi * (i + 0.5) / 8
        m.stud((math.cos(a) * 0.252, cy + math.sin(a) * 0.252, 0.382), SOUTH, 0.013, DARK)
    for z in (0.0, 0.4):
        m.tube([(0, y, z) for y in (cy + 0.17, 0.66, 0.7, 0.8)], 0.06, DEEP, sides=12, caps=False)
        flange(m, (0, 0.77, z), UP, 0.105, STEEL, bolts=6, thick=0.03, sides=14)
    # A small tank keeps it full of water.
    m.tube([(0.3, 0.15, 0.3), (0.3, 0.17, 0.3), (0.3, 0.6, 0.3), (0.3, 0.64, 0.3)], [0.1, 0.11, 0.11, 0.05], TANK, sides=12)
    m.tube([(0.3, 0.25, 0.3), (0.18, 0.25, 0.3)], 0.018, PIPE, sides=6, caps=False)
    for s, way in ((-1, WEST), (1, EAST)):
        PLATES.leaning(m, (s * 0.358, 0.162, -0.1), way, 0.42, 'Vacuum pump|P-5|Fed from MCC1', 0.1)
    m.tube([(-0.06, 0.66, 0), (-0.16, 0.66, 0), (-0.16, 0.72, 0)], 0.009, WORN, sides=5, caps=False)
    PLATES.dial(m, (-0.185, 0.77, 0.0), WEST, 0.06, 'inHg')
    return m


def makeup_tank(name, w, h, d, bottom):
    """Clean water to make up for what leaks away: rings of plate, with a float that moves a pointer outside."""
    m = Model(name)
    r = 1.12
    m.tube([(0, 0, 0), (0, 0.08, 0)], r + 0.05, KERB, sides=30, caps=False)
    m.tube([(0, 0.079, 0), (0, 0.08, 0)], [r + 0.05, r], KERB, sides=30, caps=False)
    levels = (0.08, 0.78, 1.48, 2.18, 2.84)
    m.tube([(0, y, 0) for y in levels], r, TANK, sides=30, caps=False)
    for y in levels[1:-1]:
        m.tube([(0, y - 0.03, 0), (0, y + 0.03, 0)], r + 0.006, TANK, sides=30, caps=False)
    m.tube([(0, 0.08, 0), (0, 0.13, 0)], r + 0.045, STEEL, sides=30)
    m.tube([(0, 2.79, 0), (0, 2.84, 0)], r + 0.045, STEEL, sides=30)
    m.tube([(0, 2.84, 0), (0, 2.93, 0)], [r, 0.12], TANK, sides=30, caps=False)
    m.tube([(0, 2.92, 0), (0, 2.96, 0), (0, 2.99, 0)], [0.13, 0.13, 0.05], STEEL, sides=12)
    # The way in, low on the south side.
    m.tube([(0, 0.62, r - 0.06), (0, 0.62, r + 0.035)], 0.26, TANK, sides=18, caps=False)
    m.disc((0, 0.62, r + 0.03), SOUTH, 0.31, 0.03, STEEL, sides=18)
    m.bolts((0, 0.62, r + 0.055), SOUTH, 0.27, 10, DARK, size=0.016)
    PLATES.plate(m, (0.0, 1.75, r + 0.07), SOUTH, 0.6, 'Makeup water tank|TK-1', back=0.008, pins=0.07)
    # The board that the float's pointer runs down, with a mark each step.
    x, z = -0.78, 0.9
    m.box((x - 0.07, 1.0, z - 0.05), (x + 0.07, 2.62, z - 0.02), PALE, skip='north')
    for i in range(9):
        m.box((x - 0.06, 1.1 + i * 0.18, z - 0.02), (x - 0.06 + (0.09 if i % 2 == 0 else 0.055), 1.112 + i * 0.18, z - 0.016), DARK, skip='north')
    m.tube([(x + 0.045, 0.98, z - 0.005), (x + 0.045, 2.66, z - 0.005)], 0.006, WORN, sides=4, caps=False)
    m.box((x - 0.02, 1.78, z - 0.018), (x + 0.07, 1.83, z + 0.008), DARK)
    m.tube([(x + 0.045, 2.66, z - 0.005), (x + 0.045, 2.9, z - 0.03), (x + 0.2, 2.9, z - 0.3)], 0.012, WORN, sides=5, caps=False)
    # Too much water runs out here, over the drain.
    x, z = 0.86, 0.86
    m.tube([(0.7, 2.6, 0.7), (x, 2.6, z), (x, 0.2, z)], 0.055, PIPE, sides=10, caps=False)
    for y in (0.9, 1.9):
        m.tube([(0.77, y, 0.77), (x, y, z)], 0.02, STEEL, sides=5, caps=False)
    flange(m, (-r - 0.03, 0.4, 0), WEST, 0.12, STEEL, bolts=6, thick=0.035, sides=14)
    m.tube([(-r + 0.05, 0.4, 0), (-r - 0.03, 0.4, 0)], 0.07, PIPE, sides=12, caps=False)
    return m


def oil_tank(name, w, h, d, bottom):
    """Holds the oil for every bearing. It drains back in at the top and is pumped out near the bottom."""
    m = Model(name)
    x, z = w / 2 - 0.05, d / 2 - 0.05
    for s in (-1, 1):
        m.box((s * (x - 0.2) - 0.06, 0, -z + 0.05), (s * (x - 0.2) + 0.06, 0.12, z - 0.05), IRON)
    m.box((-x, 0.12, -z), (x, 1.1, z), OIL, step=0.8, skip='bottom')
    m.box((-x - 0.04, 1.06, -z - 0.04), (x + 0.04, 1.14, z + 0.04), OIL, bevel=0.01)
    for s, way in ((-1, WEST), (1, EAST)):
        lo, hi = sorted((s * x, s * (x + 0.04)))
        for dz in (-1.0, -0.35, 0.3, 0.95):
            m.box((lo, 0.14, dz - 0.012), (hi, 1.06, dz + 0.012), OIL, skip='top bottom')
        bays(m, way, s * (x + 0.003), (-z, -1.0, -0.35, 0.3, 0.95, z), (0.12, 1.06), OIL)
        for i in range(8):
            m.stud((s * (x - 0.02), 1.14, -z + 0.1 + i * (2 * z - 0.2) / 7), UP, 0.014, DARK)
    # Strainers and a way in, under bolted lids.
    for at in (-1.0, 0.75):
        m.disc((-0.4, 1.14, at), UP, 0.27, 0.04, STEEL, sides=16)
        m.bolts((-0.4, 1.18, at), UP, 0.225, 8, DARK, size=0.014)
        m.tube([(-0.48, 1.18, at), (-0.48, 1.215, at), (-0.32, 1.215, at), (-0.32, 1.18, at)], 0.01, WORN, sides=5, caps=False)
    m.tube([(0.5, 1.12, -0.1), (0.5, 1.3, -0.1)], 0.085, OIL, sides=12, caps=False)
    flange(m, (0.5, 1.26, -0.1), UP, 0.13, STEEL, bolts=0, thick=0.03, sides=14)
    # A little fan draws the oil mist off.
    m.tube([(0.5, 1.13, 0.95), (0.5, 1.2, 0.95), (0.5, 1.21, 0.95), (0.5, 1.3, 0.95)], [0.11, 0.11, 0.17, 0.17], OIL, sides=14)
    m.tube([(0.5, 1.3, 0.95), (0.5, 1.38, 0.95), (0.5, 1.395, 0.95)], [0.09, 0.09, 0.05], MOTOR, sides=12)
    m.box((0.62, 1.2, 0.88), (0.82, 1.31, 1.02), OIL)
    # The level, in a glass on the side facing the pumps, and a drain.
    m.tube([(x, 0.3, 0.0), (x + 0.03, 0.3, 0.0), (x + 0.03, 0.98, 0.0), (x, 0.98, 0.0)], 0.014, STEEL, sides=6, caps=False)
    m.box((x + 0.012, 0.38, -0.03), (x + 0.046, 0.9, 0.03), DARK)
    m.flat((x + 0.0475, 0.52, 0.0), EAST, 0.03, 0.26, (0.36, 0.27, 0.12))
    m.flat((x + 0.0475, 0.77, 0.0), EAST, 0.03, 0.22, (0.75, 0.78, 0.76))
    for s, way in ((-1, WEST), (1, EAST)):
        PLATES.word(m, (s * (x + 0.043), 0.87, 0.62), way, 0.42, 'Lube oil tank|TK-2', 0.12)
        PLATES.plate(m, (s * (x + 0.045), 0.62, -0.67), way, 0.26, 'No open flame', back=0.04)
    for dz in (-1.1, 0.9):
        flange(m, (x - 0.005, 0.4, dz), EAST, 0.09, STEEL, bolts=0, thick=0.03, sides=12)
    return m


def oil_cooler(name, w, h, d, bottom):
    """Warm oil goes round a nest of pipes with cold water in them."""
    m = Model(name)
    cy = 0.56
    for x in (-0.45, 0.5):
        m.box((x - 0.1, 0, -0.33), (x + 0.1, 0.12, 0.33), KERB, bevel=0.012)
        m.box((x - 0.03, 0.12, -0.27), (x + 0.03, cy - 0.12, 0.27), IRON)
    m.tube([(-0.68, cy, 0), (0.1, cy, 0), (0.76, cy, 0)], 0.27, OIL, sides=20, caps=False)
    for x in (-0.68, 0.72):
        m.tube([(x - 0.035, cy, 0), (x, cy, 0)], 0.335, STEEL, sides=20)
        m.tube([(x + 0.005, cy, 0), (x + 0.04, cy, 0)], 0.335, STEEL, sides=20)
    m.bolts((0.76, cy, 0), EAST, 0.302, 10, DARK, size=0.015)
    m.bolts((-0.715, cy, 0), WEST, 0.302, 10, DARK, size=0.015)
    m.tube([(0.76, cy, 0), (0.84, cy, 0), (0.9, cy, 0), (0.93, cy, 0)], [0.27, 0.26, 0.19, 0.06], WATERBOX, sides=20)
    m.tube([(-0.71, cy, 0), (-0.86, cy, 0), (-0.87, cy, 0)], [0.275, 0.275, 0.24], WATERBOX, sides=20)
    for y, z in ((0.4, 0.2), (0.8, -0.15)):
        m.tube([(-0.93, y, z), (-0.8, y, z)], 0.08, WATERBOX, sides=12, caps=False)
        flange(m, (-0.9, y, z), WEST, 0.125, STEEL, bolts=0, thick=0.03, sides=14)
    for x in (-0.6, 0.6):
        m.tube([(x, cy + 0.22, 0), (x, 0.9, 0)], 0.055, OIL, sides=10, caps=False)
        flange(m, (x, 0.87, 0), UP, 0.095, STEEL, bolts=0, thick=0.03, sides=12)
    for x, unit in ((-0.25, '°F'), (0.25, '°F')):
        m.tube([(x, cy + 0.25, 0.05), (x, cy + 0.33, 0.05)], 0.012, BRASS, sides=5, caps=False)
        PLATES.dial(m, (x, cy + 0.365, 0.075), SOUTH, 0.06, unit)
    PLATES.plate(m, (0.05, cy, 0.3), SOUTH, 0.33, 'Oil cooler|E-2', back=0.008, pins=0.03)
    return m


def isolation_valve(name, w, h, d, bottom):
    """The big stop valve before the turbine, on the pipe that comes down from the roof. Its wheel faces south."""
    m = Model(name)
    cy, z = 1.3, -0.25
    m.tube([(0, y, z) for y in (0.98, 1.06, 1.18, 1.42, 1.54, 1.62)], [0.23, 0.25, 0.305, 0.305, 0.25, 0.23], IRON, sides=20, caps=False)
    for y, way in ((1.62, UP), (0.98, DOWN)):
        m.disc((0, y, z), way, 0.335, 0.05, STEEL, sides=20)
        m.disc((0, y + way[1] * 0.055, z), way, 0.335, 0.05, STEEL, sides=20)
        m.bolts((0, y + way[1] * 0.105, z), way, 0.285, 10, DARK, size=0.018)
    # The bonnet, and the yoke that the screw works against.
    m.tube([(0, cy, z + 0.2), (0, cy, z + 0.36), (0, cy, z + 0.38)], [0.21, 0.19, 0.19], IRON, sides=18, caps=False)
    for a, b in ((0.1, 0.135), (0.14, 0.175)):
        m.disc((0, cy, a), SOUTH, 0.25, b - a, STEEL, sides=18)
    m.bolts((0, cy, 0.175), SOUTH, 0.215, 8, DARK, size=0.018)
    m.tube([(0, cy, 0.17), (0, cy, 0.25), (0, cy, 0.27)], [0.08, 0.075, 0.05], BRASS, sides=12)
    for s in (-1, 1):
        m.box((s * 0.12 - 0.022, cy - 0.035, 0.17), (s * 0.12 + 0.022, cy + 0.035, 0.46), IRON)
    m.box((-0.145, cy - 0.045, 0.44), (0.145, cy + 0.045, 0.49), IRON, bevel=0.01)
    m.tube([(0, cy, 0.24), (0, cy, 0.645)], 0.024, BRIGHT, sides=8)
    # What the bend below it rests on.
    m.box((-0.2, 0, z - 0.2), (0.2, 0.03, z + 0.2), STEEL)
    m.tube([(0, 0.03, z), (0, 0.33, z)], 0.075, IRON, sides=12, caps=False)
    m.tube([(0, 0.3, z), (0, 0.385, z)], [0.11, 0.2], IRON, sides=12)
    for x in (-0.15, 0.15):
        for dz in (-0.15, 0.15):
            m.stud((x, 0.03, z + dz), UP, 0.016, DARK)
    m.box((-0.012, 0.78, 0.0), (0.012, cy - 0.18, 0.12), STEEL)
    PLATES.plate(m, (0, 0.78, 0.127), SOUTH, 0.4, 'Steam isolation valve|MS-1', back=0.022)
    # The body is round and lagged against nothing, so its sign hangs under the name.
    m.box((-0.012, 0.52, -0.25), (0.012, 0.56, 0.115), STEEL)
    PLATES.plate(m, (0, 0.535, 0.127), SOUTH, 0.22, 'Hot surface')
    return m


def crane(name, w, h, d, bottom):
    """Lifts the top off the turbine. The long part runs the length of the hall and the short part along it."""
    m = Model(name)
    if w > 5:
        for s in (-1, 1):
            z = s * 0.27
            m.box((-6.9, 0.2, z - 0.035), (6.9, 0.52, z + 0.035), CRANE, step=2.3, skip='east west')
            for y in (0.17, 0.52):
                m.box((-6.9, y, z - 0.09), (6.9, y + 0.03, z + 0.09), CRANE, step=2.3, skip='east west')
            m.box((-6.7, 0.55, z - 0.02), (6.7, 0.59, z + 0.02), BRIGHT, step=3.4, skip='bottom')
            for i in range(9):
                m.box((-6.4 + i * 1.6 - 0.01, 0.2, z - 0.085 if s < 0 else z + 0.035), (-6.4 + i * 1.6 + 0.01, 0.52, z - 0.035 if s < 0 else z + 0.085), CRANE, skip='top bottom')
            # The carriages at each end, with a wheel fore and aft.
            m.box((s * 6.73 - 0.13, 0.1, -0.39), (s * 6.73 + 0.13, 0.4, 0.39), CRANE, bevel=0.015)
            for dz in (-0.24, 0.24):
                m.tube([(s * 6.73 - 0.05, 0.11, dz), (s * 6.73 + 0.05, 0.11, dz)], 0.11, DARK, sides=14)
        # The motor that drives it along, and the cable that feeds the hoist.
        m.tube([(-6.1, 0.42, -0.17), (-5.7, 0.42, -0.17)], 0.1, MOTOR, sides=12)
        m.tube([(-6.55, 0.42, -0.17), (6.55, 0.42, -0.17)], 0.018, WORN, sides=5, caps=False)
        for i in range(8):
            x = -6.2 + i * 0.85
            m.tube([(x, 0.15, 0.39), (x + 0.21, 0.04, 0.39), (x + 0.64, 0.04, 0.39), (x + 0.85, 0.15, 0.39)], 0.009, DARK, sides=4, caps=False)
        # Each in a bay between two stiffeners.
        for s, way in ((-1, NORTH), (1, SOUTH)):
            # Out past the flanges: the rating is read from the floor.
            PLATES.plate(m, (2.8, 0.36, s * 0.376), way, 1.8, 'RATED LOAD 10 t', back=0.01, pins=0.06)
            PLATES.plate(m, (-2.4, 0.36, s * 0.376), way, 0.8, 'Bridge crane|CR-1|Fed from MCC1', back=0.01, pins=0.06)
        return m
    m.box((-0.5, 0.5, -0.42), (0.5, 0.6, 0.42), CRANE, bevel=0.01)
    for x in (-0.36, 0.36):
        m.box((x - 0.03, 0.2, -0.3), (x + 0.03, 0.5, 0.3), CRANE)
    m.tube([(-0.33, 0.36, 0), (0.33, 0.36, 0)], 0.14, IRON, sides=16, caps=False)
    for i in range(7):
        x = -0.27 + i * 0.075
        m.tube([(x, 0.36, 0), (x + 0.03, 0.36, 0)], 0.15, DARK, sides=16, caps=False)
    m.tube([(0.39, 0.36, 0), (0.56, 0.36, 0)], 0.12, MOTOR, sides=12)
    m.box((-0.56, 0.24, -0.12), (-0.39, 0.48, 0.12), IRON, bevel=0.012)
    # The hook, drawn up as far as it goes.
    for x in (-0.05, 0.05):
        for z in (-0.1, 0.1):
            m.tube([(x, 0.34, z), (x, 0.2, z * 0.7)], 0.008, DARK, sides=4, caps=False)
    m.box((-0.075, 0.13, -0.1), (0.075, 0.23, 0.1), CRANE, bevel=0.015)
    m.tube([(0, 0.13, 0), (0, 0.105, 0), (0.035, 0.09, 0), (0.05, 0.055, 0), (0.03, 0.025, 0), (-0.005, 0.02, 0), (-0.035, 0.04, 0)], [0.02, 0.02, 0.022, 0.022, 0.02, 0.016, 0.008], IRON, sides=6)
    return m


# The steel of the hall. The trusses hold the roof up, and the crane runs on the rails.

def truss(name):
    m = Model(name)
    half, deep = 8, 0.88
    for y, tall in ((0.05, 0.1), (deep - 0.05, 0.1)):
        m.box((-half, y - tall / 2, -0.07), (half, y + tall / 2, 0.07), IRON, step=2.7, skip='east west')
    for i in range(9):
        x = -half + 0.12 + i * (2 * half - 0.24) / 8
        strut(m, (x, 0.1, 0), (x, deep - 0.1, 0), 0.06, IRON)
        if i == 8:
            break
        on = x + (2 * half - 0.24) / 8
        strut(m, (x, 0.08, 0), (on, deep - 0.08, 0), 0.055, IRON) if i < 4 else strut(m, (x, deep - 0.08, 0), (on, 0.08, 0), 0.055, IRON)
        if i > 0:
            m.box((x - 0.14, 0.02, -0.075), (x + 0.14, 0.2, 0.075), IRON, skip='bottom')
    return m


def purlin(name):
    m = Model(name)
    m.box((-7.5, 0, 0), (7.5, 0.15, 0.06), IRON, step=3, skip='top east west')
    return m


def crane_rail(name):
    """Half the length of the beam that the crane runs on, with the rail on top."""
    m = Model(name)
    for y in (0, 0.52):
        m.box((-7.5, y, 0), (7.5, y + 0.03, 0.2), IRON, step=3, skip='east west')
    m.box((-7.5, 0.03, 0.09), (7.5, 0.52, 0.11), IRON, step=3, skip='east west top bottom')
    m.box((-7.5, 0.55, 0.075), (7.5, 0.6, 0.125), BRIGHT, step=5, skip='east west bottom')
    for i in range(11):
        x = -6.82 + i * 1.364
        for z0, z1 in ((0.02, 0.09), (0.11, 0.18)):
            m.box((x - 0.008, 0.03, z0), (x + 0.008, 0.52, z1), IRON, skip='top bottom')
    return m


def long_bracket(name):
    """Carries the crane's rail out from the west wall, clear of the gallery's pipes."""
    m = Model(name)
    m.box((-0.17, 0, 0), (0.17, 1.6, 0.035), IRON, skip='north')
    for y in (0.1, 0.8, 1.5):
        for x in (-0.13, 0.13):
            m.stud((x, y, 0.035), SOUTH, 0.024, DARK)
    for y in (1.36, 1.57):
        m.box((-0.09, y, 0.035), (0.09, y + 0.03, 1.92), IRON, step=1, skip='north')
    m.box((-0.012, 1.39, 0.035), (0.012, 1.57, 1.9), IRON, skip='north top bottom')
    for x in (-0.05, 0.05):
        strut(m, (x, 0.14, 0.03), (x, 1.37, 1.6), 0.05, IRON)
    m.box((-0.012, 1.2, 1.32), (0.012, 1.37, 1.72), IRON)
    return m


def column(name):
    """Stands against the east wall from the floor to the roof."""
    m = Model(name)
    for z in (0.0, 0.225):
        m.box((-0.13, 0.03, z), (0.13, 9.88, z + 0.025), IRON, step=2.5, skip='top bottom' if z else 'top bottom north')
    m.box((-0.012, 0.03, 0.025), (0.012, 9.88, 0.225), IRON, step=2.5, skip='top bottom north south')
    m.box((-0.2, 0, 0), (0.2, 0.03, 0.262), STEEL, skip='bottom north')
    for s in (-1, 1):
        for z in (0.06, 0.2):
            m.stud((s * 0.165, 0.03, z), UP, 0.02, DARK)
    return m


def short_bracket(name):
    """The arm on such a column that carries the crane's rail."""
    m = Model(name)
    for y in (0.47, 0.72):
        m.box((-0.1, y, 0.25), (0.1, y + 0.03, 0.96), IRON, skip='north')
    m.box((-0.012, 0.5, 0.25), (0.012, 0.72, 0.94), IRON, skip='north top bottom')
    m.face([(0.006, 0, 0.25), (0.006, 0.47, 0.25), (0.006, 0.47, 0.8)], IRON)
    m.face([(-0.006, 0.47, 0.8), (-0.006, 0.47, 0.25), (-0.006, 0, 0.25)], IRON)
    return m


def tall_window(name):
    """Small panes in a steel frame, with the night behind them."""
    m = Model(name)
    wide, tall, across, up = 3.4, 3.8, 6, 7
    w, h = wide / across, tall / up
    for i in range(across):
        for j in range(up):
            # Old glass is never all of one kind, and some of it has been painted over or put back.
            k = math.sin(i * 12.9 + j * 78.2) * 43758.5
            k -= math.floor(k)
            tone = 0.75 + 0.6 * k
            tint = tuple(c * tone for c in PANE) if k < 0.93 else (0.05, 0.058, 0.06)
            m.flat((-wide / 2 + (i + 0.5) * w, (j + 0.5) * h, 0.09), SOUTH, w, h, tint)
    for i in range(1, across):
        x = -wide / 2 + i * w
        if i == 3:
            m.box((x - 0.03, 0, 0.09), (x + 0.03, tall, 0.125), IRON, step=1.9, skip='north top bottom')
        else:
            m.flat((x, tall / 2, 0.105), SOUTH, 0.034, tall, IRON)
    for j in range(1, up):
        if j == 4:
            m.box((-wide / 2, j * h - 0.03, 0.09), (wide / 2, j * h + 0.03, 0.12), IRON, step=1.7, skip='north east west')
        else:
            m.flat((0, j * h, 0.102), SOUTH, wide, 0.034, IRON)
    for s in (-1, 1):
        m.box((s * wide / 2 - 0.05, -0.05, 0), (s * wide / 2 + 0.05, tall + 0.05, 0.15), IRON, step=1.9, skip='north')
    m.box((-wide / 2, tall - 0.05, 0), (wide / 2, tall + 0.05, 0.15), IRON, step=1.7, skip='north east west')
    m.box((-wide / 2 - 0.12, -0.13, 0), (wide / 2 + 0.12, -0.04, 0.2), KERB, step=1.8, skip='north')
    return m


def isolation_wheel(name):
    """The wheel of the steam isolation valve, pale like the one in the pump room. It turns about its own z, so it is made about its middle."""
    m = Model(name)
    r = 0.3
    m.tube([(math.cos(a) * r, math.sin(a) * r, 0) for a in (2 * math.pi * i / 18 for i in range(19))], 0.021, GRIP, sides=7, caps=False)
    m.tube([(0, 0, -0.045), (0, 0, 0.025)], 0.05, GRIP, sides=12)
    for i in range(5):
        a = math.pi / 2 + 2 * math.pi * i / 5
        c, s = math.cos(a), math.sin(a)
        m.tube([(c * 0.04, s * 0.04, -0.012), (c * r, s * r, 0)], [0.019, 0.013], GRIP, sides=6, caps=False)
    return m


def lamp(name):
    """A bell-shaped lamp for a high roof."""
    m = Model(name)
    m.tube([(0, -0.02, 0), (0, 0.06, 0), (0, 0.15, 0), (0, 0.2, 0)], [0.29, 0.25, 0.14, 0.07], MOTOR, sides=12, caps=False)
    m.tube([(0, -0.035, 0), (0, -0.012, 0)], 0.295, STEEL, sides=12, caps=False)
    m.tube([(0, -0.03, 0), (0, 0.02, 0)], [0.17, 0.27], (1, 1, 1), 'glow', sides=12)
    m.tube([(0, 0.18, 0), (0, 0.21, 0), (0, 0.35, 0)], [0.06, 0.08, 0.07], STEEL, sides=8)
    m.tube([(0, 0.36, 0), (0, 0.45, 0)], 0.014, WORN, sides=5, caps=False)
    return m


def relief_valve(name, w, h, d, bottom):
    """The valve on the condenser, with its tag on a short post where it shows from the floor."""
    m = safety_valve(name, w, h, d, bottom)
    m.tube([(0.0, 0.0, 0.27), (0.0, 0.06, 0.27)], 0.012, STEEL, sides=5, caps=False)
    PLATES.plate(m, (0.0, 0.1, 0.292), SOUTH, 0.27, 'Relief valve|PSV-1')
    return m


MAKERS = {
    'Turbine': turbine,
    'Generator': generator,
    'Generator breaker': breaker,
    'Condenser': condenser,
    'Condensate pump A': condensate_pump,
    'Condensate pump B': condensate_pump,
    'Relief valve': relief_valve,
    'Makeup water tank': makeup_tank,
    'Makeup water pump': makeup_pump,
    'Vacuum pump': air_pump,
    'Lube oil tank': oil_tank,
    'Main oil pump': oil_pump('Main oil pump|P-6|Fed from MCC1', MOTOR),
    'Emergency oil pump': oil_pump('Emergency oil pump|P-7|125 V DC · Fed from DP-1', (0.17, 0.165, 0.15)),
    'Oil cooler': oil_cooler,
    'Bridge crane': crane,
    'Steam isolation valve': isolation_valve,
}
LOOSE = {
    'Hanging lamp': lamp,
    'Coupling': coupling,
    'Coupling turning': coupling_turning,
    'Isolation wheel': isolation_wheel,
    'Roof truss': truss,
    'Purlin': purlin,
    'Crane rail': crane_rail,
    'Long bracket': long_bracket,
    'Column': column,
    'Short bracket': short_bracket,
    'Tall window': tall_window,
}

if __name__ == '__main__':
    make_room('Turbine hall', MAKERS, 'turbine-hall.glb', LOOSE)
