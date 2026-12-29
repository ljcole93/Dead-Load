# Builds what the player holds: an invented pump shotgun, the gloved hands on it
# and the cuffs of a work jacket, with the one picture that paints all of it.
#
#   python art/weapon.py <MakeHuman's data folder>
#
# Needs Blender's own Python package (pip install bpy==5.3.1), numpy and pillow.
# It takes about a minute. The game never runs this. The design is invented: no
# real maker's shape, name or marks. The hands are MakeHuman's (art/hands.py);
# docs/ASSETS.md says where they come from.
#
# Everything is in the game's own directions, in metres, as the player sees it:
# x to the right, y up, -z out past the muzzle. Nought is just above the trigger.
# Each part hangs on one bone, which the game moves (src/world/weapon-motion.ts).
import json
import math
import os
import random
import struct
import sys

import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hands import FINGERS, Body, hand  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODEL = os.path.join(ROOT, 'src/assets/models/weapon.glb')
PICTURES = os.path.join(ROOT, 'src/assets/textures')
SIZE = 1024
HAND_TRIANGLES = 659

# Each bone: its parent and the point it turns about. Those without a parent are
# put where they belong by the game, each picture, from where the eyes are.
BORE, TUBE = 0.020, -0.012
GRIP = (0.0, TUBE, -0.395)  # the middle of the forend, where the left hand is
with open(os.path.join(ROOT, 'src/data/weapon.json')) as f:
    ARMS = json.load(f)['arms']
FORE, UPPER = ARMS['fore'], ARMS['upper']
WRIST_L, WRIST_R = tuple(ARMS['wristLeft']), tuple(ARMS['wristRight'])


# The left hand lies on the forend's own surface. Angles are round its middle
# line, seen from behind: 0 degrees to its right, 90 above, 270 below.
AXIS = (0.0, TUBE - 0.001)
RIDGE = 0.0262
GLOVE = 0.0014  # how far art/hands.py stands a glove off the skin


def wood(degrees):
    """How far the forend's ridges are from its middle line, this way."""
    a = math.radians(degrees)
    return (abs(math.cos(a) / (RIDGE * 1.02)) ** 2.3 + abs(math.sin(a) / (RIDGE * 0.98)) ** 2.3) ** (-1 / 2.3)


def about(degrees, out, z):
    a = math.radians(degrees)
    return (AXIS[0] + math.cos(a) * out, AXIS[1] + math.sin(a) * out, z)


def lain(last, over, lengths, radii, z, slant=0.008):
    """
    A finger's four joints: three round the wood, walked back from where the
    last of them lies, and the tip from there up beside the barrel, towards over.
    """
    angle, angles = last, [last]
    for long, r in reversed(list(zip(lengths[:2], radii[:2]))):
        out = wood(angle) + r + GLOVE
        angle -= math.degrees(2 * math.asin(long / (2 * out)))
        angles.insert(0, angle)
    joints = [about(a, wood(a) + r + GLOVE - 0.0006, z + slant * (1 - i / 3)) for i, (a, r) in enumerate(zip(angles, radii))]
    at = Vector(joints[-1])
    way = Vector((over[0], over[1], z)) - at
    return joints + [tuple(at + way.normalized() * lengths[2])]


# Fingers from the forefinger (2) to the little one (5): how far round the third
# joint lies and where the tip goes from it, the length of each part, how thick
# at each joint, and where along the wood.
LEFT = {
    2: (384, (0.017, 0.034), (0.0275, 0.0245, 0.0262), (0.0103, 0.0093, 0.0086, 0.0078), -0.437),
    3: (388, (0.016, 0.040), (0.0335, 0.0265, 0.0285), (0.0106, 0.0096, 0.0088, 0.0079), -0.416),
    4: (384, (0.017, 0.038), (0.0300, 0.0255, 0.0278), (0.0100, 0.0092, 0.0085, 0.0077), -0.395),
    5: (372, (0.022, 0.028), (0.0250, 0.0190, 0.0220), (0.0088, 0.0080, 0.0074, 0.0068), -0.375),
}
# The thumb, from its root by the wrist up the near side.
THUMB = tuple(ARMS['thumb'])
PATHS_L = {k: lain(*v) for k, v in LEFT.items()}
PATHS_L[1] = [THUMB, about(198, wood(198) + 0.0168, -0.362), about(167, wood(167) + 0.0112, -0.389), about(143, wood(143) + 0.0090, -0.408)]
RADII_L = {k: list(v[3]) for k, v in LEFT.items()}
RADII_L[1] = [0.0155, 0.0128, 0.0106, 0.0090]
KNUCKLES = [PATHS_L[k][0] for k in (2, 3, 4, 5)]


def meaned(points):
    return tuple(sum(p[i] for p in points) / len(points) for i in range(3))


# Where the fingers turn to open: about lines along the wood, at the knuckles and the joint past them.
CURL = meaned(KNUCKLES)
TIPS = meaned([PATHS_L[k][1] for k in (2, 3, 4, 5)])

# Round the wrist of the stock and on the trigger.
STOCK = (0.0, -0.022)
PATHS_R = {}
RADII_R = {}
AXES_R = {1: STOCK, 2: STOCK}


def _right():
    for k, z, y, thick in ((3, 0.022, -0.000, 0.0100), (4, 0.042, -0.008, 0.0098), (5, 0.062, -0.017, 0.0088)):
        low = (STOCK[0], y - 0.020)
        PATHS_R[k] = [(0.027, y - 0.014, z + 0.006), around(low, 305, 0.0300, z), around(low, 250, 0.0278, z - 0.004), around(low, 188, 0.0274, z - 0.007)]
        RADII_R[k] = [thick * 1.14, thick * 1.05, thick * 0.96, thick * 0.86]
        AXES_R[k] = low
    # The forefinger, along the side of the guard and in at the front of it.
    PATHS_R[2] = [(0.026, -0.012, 0.030), (0.0245, -0.029, -0.010), (0.018, -0.044, -0.046), (0.005, -0.049, -0.061)]
    RADII_R[2] = [0.0112, 0.0098, 0.0088, 0.0080]
    # The thumb, over the top and down the near side.
    PATHS_R[1] = [(0.034, -0.022, 0.082), (0.015, 0.005, 0.058), (-0.008, 0.011, 0.033), (-0.021, 0.001, 0.008)]
    RADII_R[1] = [0.0155, 0.0130, 0.0108, 0.0092]


def around(axis, degrees, out, z):
    """A point beside a bar that runs along z: 0 degrees to its right, 90 above."""
    a = math.radians(degrees)
    return (axis[0] + math.cos(a) * out, axis[1] + math.sin(a) * out, z)


_right()
CONTACT = {
    'left': {'thumb': PATHS_L[1][1:], 'forefinger': PATHS_L[2], 'middle': PATHS_L[3], 'ring': PATHS_L[4], 'little': PATHS_L[5], 'palm': [WRIST_L, CURL]},
    'right': {'thumb': PATHS_R[1][1:], 'trigger': PATHS_R[2][2:], 'middle': PATHS_R[3], 'ring': PATHS_R[4], 'little': PATHS_R[5], 'palm': [WRIST_R, meaned([PATHS_R[k][0] for k in (2, 3, 4, 5)])]},
}


def moved(point, x=0.0, y=0.0, z=0.0):
    return (point[0] + x, point[1] + y, point[2] + z)


# What the game places whole is built well away from the rest, so that it casts no
# painted shadow on it. Each arm is built straight, and the game bends it.
AWAY_L, AWAY_R = moved(WRIST_L, y=-0.3), moved(WRIST_R, y=-0.3)
BONES = {
    'gun': (None, (0.0, 0.0, 0.0)),
    'pump': ('gun', GRIP),
    'hand': (None, WRIST_L),
    'thumb': ('hand', THUMB),
    'curl': ('hand', CURL),
    'tips': ('curl', TIPS),
    'shell': (None, (0.0, -0.9, 0.0)),
    'spent': (None, (0.0, -0.9, -0.2)),
    'foreL': (None, AWAY_L),
    'upperL': (None, moved(AWAY_L, z=FORE)),
    'foreR': (None, AWAY_R),
    'upperR': (None, moved(AWAY_R, z=FORE)),
    # The end of each glove's knit cuff, up inside the sleeve: it turns about
    # the wrist with the forearm, but never twists against the glove.
    'cuffL': (None, WRIST_L),
    'cuffR': (None, WRIST_R),
}
NAMES = list(BONES)

# What each surface is made of.
STEEL, DARK, WOOD, TAPE, LEATHER, CUFF, JACKET, BAND, BRASS, HULL = range(10)


class Part:
    def __init__(self):
        # (bmesh, material, bone, how much of the picture it is worth). A corner
        # can also say how near it is to a glove's seam or to a crease.
        self.pieces = []

    def add(self, bm, material, bone='gun', worth=1.0):
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        self.pieces.append((bm, material, bone, worth, None))


def loft(rings, caps=True):
    """A skin over rings of points, all with as many as each other."""
    bm = bmesh.new()
    made = [[bm.verts.new(p) for p in ring] for ring in rings]
    for a, b in zip(made, made[1:]):
        for i in range(len(a)):
            j = (i + 1) % len(a)
            bm.faces.new((a[i], a[j], b[j], b[i]))
    if caps:
        bm.faces.new(made[0][::-1])
        bm.faces.new(made[-1])
    return bm


def oval(at, wide, tall, n, along='z', square=2.0, turn=0.0):
    """A ring about a point, square 2 for an ellipse and more for a rounded box."""
    out = []
    for i in range(n):
        a = 2 * math.pi * i / n + turn
        c, s = math.cos(a), math.sin(a)
        u = math.copysign(abs(c) ** (2 / square), c) * wide
        v = math.copysign(abs(s) ** (2 / square), s) * tall
        out.append(Vector(at) + (Vector((u, v, 0)) if along == 'z' else Vector((u, 0, v))))
    return out


def tube(z_from, z_to, radius, y, n=12, x=0.0):
    return loft([oval((x, y, z), radius, radius, n) for z in (z_from, z_to)])


def turned(profile, y, n=12):
    """A round thing along the bore: (z, radius) pairs."""
    return loft([oval((0, y, z), r, r, n) for z, r in profile])


def slab(outline, half, chamfer=0.004):
    """A side view, as (z, y) points, given a width, with its long edges taken off."""
    middle = Vector((0, sum(y for _, y in outline) / len(outline), sum(z for z, _ in outline) / len(outline)))
    rings = []
    for x, inset in ((-half, chamfer), (-half + chamfer, 0), (half - chamfer, 0), (half, chamfer)):
        ring = []
        for z, y in outline:
            p = Vector((x, y, z))
            to = Vector((0, middle.y - y, middle.z - z))
            ring.append(p + to.normalized() * inset * 1.2)
        rings.append(ring)
    return loft(rings)


def gun(part):
    # The receiver: flat sides, a long chamfered back and a rounded top.
    part.add(rounded(slab([(-0.005, -0.024), (-0.012, 0.018), (-0.028, 0.032), (-0.060, 0.038), (-0.205, 0.039), (-0.222, 0.030), (-0.222, -0.028), (-0.200, -0.036), (-0.030, -0.036)], 0.0195, 0.0045), 0.0042), STEEL, worth=1.25)
    # A raised plate low on each side, held by pins.
    part.add(slab([(-0.040, -0.022), (-0.052, 0.002), (-0.195, 0.002), (-0.205, -0.022)], 0.0215, 0.0015), STEEL)
    for z, y, r in ((-0.052, -0.012, 0.0052), (-0.180, -0.012, 0.0052), (-0.044, 0.014, 0.0034)):
        part.add(across(z, y, r, -0.0235, 0.0235), DARK)
        part.add(across(z, y, r * 0.45, -0.0243, 0.0243), STEEL)
    # On the right, the port the spent shells leave by, with the bolt behind it.
    part.add(box((0.0185, 0.004, -0.182), (0.0203, 0.031, -0.082)), DARK)
    part.add(tube(-0.168, -0.096, 0.0085, 0.017, 8, x=0.0150), STEEL, worth=1.4)
    part.add(box((0.0222, 0.014, -0.112), (0.0238, 0.020, -0.100)), STEEL)
    # On the left, the catch that lets the pump go, and the step the top is milled to.
    part.add(box((-0.0238, -0.018, -0.096), (-0.0205, -0.008, -0.070)), STEEL)
    part.add(box((-0.0207, 0.016, -0.200), (-0.0190, 0.022, -0.060)), DARK)
    # The loading port's lips, underneath.
    for x in (-0.011, 0.011):
        part.add(box((x - 0.003, -0.040, -0.195), (x + 0.003, -0.035, -0.095)), DARK)
    # Between them the dark mouth of the action, and the plate that lifts a shell.
    part.add(box((-0.0085, -0.0368, -0.192), (0.0085, -0.0355, -0.098)), DARK)
    part.add(box((-0.0060, -0.0378, -0.180), (0.0060, -0.0366, -0.128)), STEEL)
    # Barrel, with a crown at the muzzle and a flat rib along the top to sight by.
    part.add(turned([(-0.215, 0.0165), (-0.255, 0.0165), (-0.262, 0.0128), (-0.690, 0.0118), (-0.692, 0.0138), (-0.712, 0.0138), (-0.715, 0.0100), (-0.690, 0.0095)], BORE), STEEL)
    part.add(box((-0.0045, BORE + 0.0115, -0.700), (0.0045, BORE + 0.0165, -0.222)), DARK)
    for i in range(7):
        z = -0.28 - i * 0.064
        part.add(box((-0.0052, BORE + 0.0150, z - 0.006), (0.0052, BORE + 0.0178, z)), DARK)
    # The bead: a pale stud on a little block.
    part.add(box((-0.004, BORE + 0.012, -0.704), (0.004, BORE + 0.022, -0.688)), DARK)
    part.add(turned([(-0.700, 0.001), (-0.698, 0.0042), (-0.693, 0.0042), (-0.691, 0.001)], BORE + 0.0245, 8), BRASS)
    # The tube the shells wait in, its knurled cap, and the band that ties it to the barrel.
    part.add(turned([(-0.215, 0.0128), (-0.610, 0.0128)], TUBE), STEEL)
    part.add(turned([(-0.608, 0.0150), (-0.616, 0.0162), (-0.632, 0.0162), (-0.640, 0.0120), (-0.644, 0.006)], TUBE, 16), DARK)
    for y in (BORE, TUBE):
        part.add(loft([oval((0, y, z), 0.0158, 0.0158, 12) for z in (-0.566, -0.590)]), DARK)
    part.add(box((-0.007, TUBE + 0.006, -0.590), (0.007, BORE - 0.006, -0.566)), DARK)
    # A sling loop under the band.
    part.add(loop((0, TUBE - 0.022, -0.578), 0.010, 0.0022), STEEL)
    # Trigger guard, one round bow, and the trigger.
    bow = [(-0.034, -0.032), (-0.038, -0.052), (-0.050, -0.067), (-0.070, -0.072), (-0.092, -0.068), (-0.106, -0.055), (-0.114, -0.032)]
    fine = []
    for i in range(len(bow) - 1):
        a, b, c, d = (Vector(bow[max(0, min(len(bow) - 1, k))]) for k in (i - 1, i, i + 1, i + 2))
        fine += [0.5 * (b * 2 + (c - a) * t + (a * 2 - b * 5 + c * 4 - d) * t * t + (b * 3 - a - c * 3 + d) * t ** 3) for t in (0, 0.5)]
    fine.append(Vector(bow[-1]))
    rings = []
    for i, p in enumerate(fine):
        way = (fine[min(i + 1, len(fine) - 1)] - fine[max(i - 1, 0)]).normalized()
        side = Vector((-way.y, way.x))
        rings.append([Vector((math.cos(a) * 0.0055, p.y + side.y * math.sin(a) * 0.0024, p.x + side.x * math.sin(a) * 0.0024)) for a in (j * math.pi / 3 for j in range(6))])
    part.add(loft(rings), DARK)
    part.add(loft([[Vector((x, y, z + dz)) for x, dz in ((-0.0028, -0.003), (0.0028, -0.003), (0.0028, 0.003), (-0.0028, 0.003))] for z, y in ((-0.072, -0.036), (-0.068, -0.048), (-0.072, -0.058))]), STEEL)
    # The stock: narrow at the wrist, where the hand is, then deeper to the butt.
    stock = [(-0.012, -0.004, 0.0185, 0.0290, 2.6), (0.020, -0.012, 0.0170, 0.0235, 2.2), (0.060, -0.025, 0.0160, 0.0215, 2.0), (0.100, -0.040, 0.0172, 0.0240, 2.1), (0.160, -0.055, 0.0190, 0.0360, 2.4), (0.240, -0.068, 0.0205, 0.0480, 2.8), (0.330, -0.078, 0.0210, 0.0560, 2.8)]
    part.add(loft([oval((0, y, z), w, h, 16, square=q) for z, y, w, h, q in stock]), WOOD, worth=0.8)
    part.add(loft([oval((0, -0.078 - (z - 0.33) * 0.1, z), 0.0222, 0.0575, 16, square=2.8) for z in (0.328, 0.346)]), DARK, worth=0.4)
    # Cloth tape wound round the wrist, by somebody who meant to keep hold of it.
    part.add(loft([oval((0, -0.028 - (z - 0.07) * 0.4, z), 0.0176 + d, 0.0232 + d, 16) for z, d in ((0.062, 0.0), (0.066, 0.001), (0.094, 0.001), (0.098, 0.0))], caps=False), TAPE)


def forend(part):
    # A deep wooden grip with grooves turned in it, on two thin bars that work the action.
    profile = [(-0.322, 0.0185), (-0.326, 0.0238), (-0.334, 0.0252)]
    for i in range(5):
        z = -0.350 - i * 0.022
        profile += [(z + 0.006, 0.0262), (z, 0.0228), (z - 0.006, 0.0262)]
    profile += [(-0.458, 0.0256), (-0.468, 0.0238), (-0.472, 0.0180)]
    part.add(loft([oval((0, TUBE - 0.001, z), r * 1.02, r * 0.98, 14, square=2.3) for z, r in profile]), WOOD, 'pump')
    part.add(loft([oval((0, TUBE, z), 0.0182, 0.0182, 10) for z in (-0.470, -0.482)]), DARK, 'pump')
    for x in (-0.0135, 0.0135):
        part.add(box((x - 0.0022, TUBE - 0.004, -0.330), (x + 0.0022, TUBE + 0.008, -0.205)), DARK, 'pump')


def across(z, y, radius, x_from, x_to):
    """A pin through the gun from side to side."""
    return loft([[Vector((x, y + math.cos(a) * radius, z + math.sin(a) * radius)) for a in (i * math.pi / 4 for i in range(8))] for x in (x_from, x_to)])


def box(low, high):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    size = Vector(high) - Vector(low)
    bmesh.ops.transform(bm, matrix=Matrix.Translation((Vector(high) + Vector(low)) / 2) @ Matrix.Diagonal((*size, 1)), verts=bm.verts)
    return bm


def loop(at, radius, thick):
    rings = []
    for i in range(10):
        a = 2 * math.pi * i / 10
        middle = Vector(at) + Vector((0, math.sin(a), math.cos(a))) * radius
        out = Vector((0, math.sin(a), math.cos(a)))
        rings.append([middle + (out * math.cos(b) + Vector((1, 0, 0)) * math.sin(b)) * thick for b in (j * math.pi / 2 for j in range(4))])
    rings.append(rings[0])
    return loft(rings, caps=False)


def rounded(bm, by):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=by, segments=2, profile=0.6, affect='EDGES', clamp_overlap=True)
    return bm


def marked(bm, seams=(), creases=()):
    seam = bm.verts.layers.float.new('seam')
    crease = bm.verts.layers.float.new('crease')
    # By number, as adding a layer moves every corner.
    bm.verts.ensure_lookup_table()
    for i in seams:
        bm.verts[i][seam] = 1
    for i in creases:
        bm.verts[i][crease] = 1
    return bm


def solids(part, *wanted):
    """The closed shapes of the gun that a hand can lie on, as trees."""
    trees = []
    for bm, material, bone, _, _ in part.pieces:
        if (material, bone) not in wanted:
            continue
        shape = bm.copy()
        holes = [e for e in shape.edges if e.is_boundary]
        if holes:
            bmesh.ops.holes_fill(shape, edges=holes)
        bmesh.ops.recalc_face_normals(shape, faces=shape.faces)
        bmesh.ops.triangulate(shape, faces=shape.faces)
        trees.append(BVHTree.FromBMesh(shape))
        shape.free()
    return trees


RAY = Vector((0.5377, 0.6013, 0.5908)).normalized()


def within(tree, point):
    """Whether a point is in a closed shape, by how often a line out of it crosses."""
    crossed, at = 0, Vector(point)
    while True:
        hit = tree.ray_cast(at, RAY, 2.0)
        if hit[0] is None:
            return crossed % 2 == 1
        crossed += 1
        at = hit[0] + RAY * 1e-6


def buried(trees, point):
    """How deep a point is, and the way out, or nothing if it is in none of them."""
    worst = None
    for tree in trees:
        hit, normal, _, far = tree.find_nearest(point)
        if (worst is None or far > worst[0]) and far < 0.04 and within(tree, point):
            worst = (far, hit, normal)
    return worst


def settle(bm, trees, clear=0.0004, reach=0.0035):
    """
    Lays a glove on what it holds: corners just off it are drawn on to it, any
    inside are put back out, and so is a face that sags into a rounded part.
    """
    bm.normal_update()
    for v in bm.verts:
        for tree in trees:
            hit, normal, _, far = tree.find_nearest(v.co)
            # Only what faces the part it is near.
            if far < reach and v.normal.dot(normal) < -0.55 and not within(tree, v.co):
                v.co = hit + normal * clear
                break
    for _ in range(8):
        for v in bm.verts:
            found = buried(trees, v.co)
            if found:
                v.co = found[1] + found[2] * clear
        for f in bm.faces:
            corners_ = [v.co for v in f.verts]
            a, b, c = corners_[:3]
            for u, v_, w in ((1 / 3, 1 / 3, 1 / 3), (0.5, 0.5, 0), (0, 0.5, 0.5), (0.5, 0, 0.5)):
                found = buried(trees, a * u + b * v_ + c * w)
                if found and found[0] > 0.0012:
                    for v in f.verts:
                        v.co += found[2] * (found[0] - 0.001)
                    break
    return bm


def left_hand(part, body):
    """Under the forend: the palm cupping it, four fingers up the far side, the thumb up the near one."""
    made = hand(body, 'L', WRIST_L, PATHS_L, RADII_L, {k: AXIS for k in FINGERS}, HAND_TRIANGLES)
    settle(made, solids(part, (WOOD, 'pump'), (STEEL, 'gun'), (DARK, 'gun')))
    part.add(made, LEATHER, 'hand', worth=1.5)
    cuff(part, made, 'L', 'hand')
    arm(part, 'L')


def right_hand(part, body):
    """Round the wrist of the stock: the palm on its right, three fingers under it, one on the trigger."""
    made = hand(body, 'R', WRIST_R, PATHS_R, RADII_R, AXES_R, HAND_TRIANGLES)
    settle(made, solids(part, (WOOD, 'gun'), (TAPE, 'gun'), (STEEL, 'gun'), (DARK, 'gun')))
    part.add(made, LEATHER, 'gun', worth=1.5)
    cuff(part, made, 'R', 'gun')
    arm(part, 'R')


# The end of the knit cuff: how far up the forearm from the wrist, how wide, and of
# how many corners. It lies inside the sleeve's band at any bend of the wrist.
CUFF_END, CUFF_RADIUS, CUFF_CORNERS = 0.046, 0.029, 10


def rim(bm):
    """A glove's one open edge, its corners in the order that goes with its faces."""
    after = {}
    for f in bm.faces:
        for loop in f.loops:
            if loop.edge.is_boundary:
                after[loop.vert] = loop.link_loop_next.vert
    start = min(after, key=lambda v: (v.co.x, v.co.y, v.co.z))
    out = [start]
    while after[out[-1]] is not start:
        out.append(after[out[-1]])
    assert len(out) == len(after), 'a glove has one opening'
    return out


def cuff(part, glove, side, bone):
    """
    The knit cuff: one surface from the glove's open edge, corner for corner, to a
    ring up the forearm, so that no bend of the wrist can part the two.
    """
    wrist = Vector(WRIST_L if side == 'L' else WRIST_R)
    along = Vector(ARMS['wrist']['left' if side == 'L' else 'right']['along']).normalized()
    u = along.orthogonal().normalized()
    v = along.cross(u)
    edge = rim(glove)

    def angle(p):
        return math.atan2((p - wrist).dot(v), (p - wrist).dot(u))

    # How far round each corner of the edge is from the first, going one way.
    turns = [angle(p.co) for p in edge]
    steps = [(b - a + math.pi) % (2 * math.pi) - math.pi for a, b in zip(turns, turns[1:] + turns[:1])]
    way = 1 if sum(steps) > 0 else -1
    gone = [0.0]
    for step in steps:
        gone.append(gone[-1] + step * way)

    bm = bmesh.new()
    loose = {name: bm.verts.layers.float.new(name) for name in ('curl', 'tips', 'thumb')}
    far = bm.verts.layers.float.new('far')
    made = []
    for p in edge:
        q = bm.verts.new(p.co)
        for name, layer in loose.items():
            theirs = glove.verts.layers.float.get(name)
            if theirs is not None:
                q[layer] = p[theirs]
        made.append(q)
    end = []
    for i in range(CUFF_CORNERS):
        a = turns[0] + way * 2 * math.pi * i / CUFF_CORNERS
        q = bm.verts.new(wrist + along * CUFF_END + (u * math.cos(a) + v * math.sin(a)) * CUFF_RADIUS)
        q[far] = NAMES.index('cuff' + side)
        end.append(q)
    # Zip the two round, taking whichever side is behind. The glove's own faces run
    # along its edge one way, so these run along it the other.
    n, m = len(edge), CUFF_CORNERS
    i, j = 0, 0
    while i < n or j < m:
        if i < n and (j >= m or gone[i + 1] <= 2 * math.pi * (j + 1) / m):
            bm.faces.new((made[(i + 1) % n], made[i % n], end[j % m]))
            i += 1
        else:
            bm.faces.new((made[i % n], end[j % m], end[(j + 1) % m]))
            j += 1
    # Not by part.add: these must face as the glove does, not as a guess has it.
    bm.normal_update()
    part.pieces.append((bm, CUFF, bone, 1.3, None))


def arm(part, side):
    """The jacket's cuff and forearm, and past the elbow the upper arm, creased."""
    random.seed(7 if side == 'R' else 11)
    away = BONES['fore' + side][1]
    elbow = BONES['upper' + side][1]

    def ring(start, long, t, radius, n=12, crease=0.0):
        at = Vector(moved(start, z=long * t))
        out = []
        for i in range(n):
            a = 2 * math.pi * i / n
            r = radius * (1 + crease * (noise.noise(Vector((math.cos(a) * 1.7, math.sin(a) * 1.7, t * 9 + long * 40 + ord(side)))) * 1.6 + 0.5 * math.sin(t * 34 + a * 2)))
            out.append(at + Vector((math.cos(a), math.sin(a) * 0.9, 0)) * r)
        return out

    def sleeve(start, long, shape, n=12):
        return loft([ring(start, long, t, r, n, c) for t, r, c in shape])

    # The cuff: a band that is stitched and buttoned, stood off the glove.
    part.add(sleeve(away, FORE, ((0.060, 0.0300, 0), (0.080, 0.0345, 0), (0.230, 0.0375, 0), (0.250, 0.0360, 0))), BAND, 'fore' + side, worth=1.1)
    # The forearm, round at the elbow so that the two halves stay shut however they bend.
    part.add(sleeve(away, FORE, ((0.23, 0.0380, 0), (0.33, 0.0455, 0.03), (0.55, 0.0455, 0.04), (0.72, 0.0525, 0.045), (0.92, 0.0550, 0.035), (1.04, 0.0520, 0.02), (1.14, 0.0330, 0))), JACKET, 'fore' + side, worth=0.7)
    part.add(sleeve(elbow, UPPER, ((-0.12, 0.0330, 0), (-0.04, 0.0535, 0.02), (0.12, 0.0580, 0.04), (0.40, 0.0600, 0.045), (0.72, 0.0660, 0.035), (1.0, 0.0700, 0.02)), 10), JACKET, 'upper' + side, worth=0.45)


def shell(part, bone, at):
    """One shell: a brass head and a dull green case."""
    x, y, z = at

    def along(profile):
        return loft([oval((x, y, z + dz), r, r, 8) for dz, r in profile])

    part.add(along([(0.034, 0.0106), (0.031, 0.0106), (0.031, 0.0098), (0.012, 0.0098)]), BRASS, bone, worth=1.4)
    part.add(along([(0.012, 0.0095), (-0.028, 0.0095), (-0.034, 0.0062)]), HULL, bone, worth=1.4)


def joined(part):
    """All the pieces as one mesh, with what each corner is and hangs on."""
    bm = bmesh.new()
    material = bm.faces.layers.int.new('material')
    bone = bm.faces.layers.int.new('bone')
    worth = bm.faces.layers.float.new('worth')
    loose = [bm.verts.layers.float.new(name) for name in ('curl', 'tips', 'thumb')]
    seam = bm.verts.layers.float.new('seam')
    crease = bm.verts.layers.float.new('crease')
    # The bone a corner goes with instead of its face's, if any.
    far = bm.verts.layers.float.new('far')
    for piece, what, on, value, _ in part.pieces:
        to = {}
        marks = [piece.verts.layers.float.get(name) for name in ('seam', 'crease')]
        for v in piece.verts:
            to[v] = bm.verts.new(v.co)
            other = piece.verts.layers.float.get('far')
            if other is not None:
                to[v][far] = v[other]
            # Only the left hand has fingers that move.
            if on in ('hand', 'gun'):
                for name, mine in zip(('curl', 'tips', 'thumb'), loose):
                    theirs = piece.verts.layers.float.get(name)
                    if theirs is not None:
                        to[v][mine] = v[theirs]
            for mine, theirs in zip((seam, crease), marks):
                if theirs is not None:
                    to[v][mine] = v[theirs]
        for f in piece.faces:
            made = bm.faces.new([to[v] for v in f.verts])
            made[material], made[bone], made[worth] = what, NAMES.index(on), value
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.normal_update()
    mesh = bpy.data.meshes.new('weapon')
    bm.to_mesh(mesh)
    bm.free()
    thing = bpy.data.objects.new('weapon', mesh)
    bpy.context.collection.objects.link(thing)
    return thing


def unwrap(thing):
    """Lays the surface out flat in one square, giving each part as much of it as it is worth."""
    mesh = thing.data
    worth = [d.value for d in mesh.attributes['worth'].data]
    true = [v.co.copy() for v in mesh.vertices]
    middle = {}
    # Shrunk or grown about their own middles for the unwrapping, then put back.
    for p in mesh.polygons:
        for i in p.vertices:
            middle[i] = worth[p.index]
    for i, v in enumerate(mesh.vertices):
        v.co = v.co * middle[i]
    bpy.context.view_layer.objects.active = thing
    thing.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.004, area_weight=0.0)
    bpy.ops.object.mode_set(mode='OBJECT')
    for v, co in zip(mesh.vertices, true):
        v.co = co
    mesh.update()


def corners(thing):
    mesh = thing.data
    points = np.array([v.co for v in mesh.vertices])
    faces = np.array([p.vertices for p in mesh.polygons])
    uv = np.array([d.uv for d in mesh.uv_layers[0].data]).reshape(-1, 3, 2)
    flat = np.array([p.normal for p in mesh.polygons])
    what = np.array([d.value for d in mesh.attributes['material'].data])
    bone = np.array([d.value for d in mesh.attributes['bone'].data])
    # Which bones each corner of each face hangs on, and how much on each: its
    # face's own, but for what of a hand goes with its fingers.
    loose = np.array([[d.value for d in mesh.attributes[name].data] for name in ('curl', 'tips', 'thumb')]).T.clip(0, 1)
    loose /= np.maximum(1, loose.sum(1))[:, None]
    shares = np.zeros((len(points), 4))
    shares[:, 1:] = loose
    shares[:, 0] = 1 - loose.sum(1)
    shares = np.round(shares * 255).astype(int)
    shares[:, 0] = 255 - shares[:, 1:].sum(1)
    fingers = [NAMES.index(name) for name in ('curl', 'tips', 'thumb')]
    far = np.array([d.value for d in mesh.attributes['far'].data]).astype(int)
    joints = np.zeros((len(faces), 3, 4), int)
    weights = np.zeros((len(faces), 3, 4), int)
    for f, face in enumerate(faces):
        for c, i in enumerate(face):
            joints[f, c] = [bone[f], *fingers]
            weights[f, c] = shares[i] if bone[f] == NAMES.index('hand') else (255, 0, 0, 0)
            if far[i]:
                joints[f, c], weights[f, c] = (far[i], 0, 0, 0), (255, 0, 0, 0)
    joints[weights == 0] = 0
    bones = np.concatenate([joints, weights], 2)
    # Round where the surface bends gently, sharp where it turns a corner.
    touching = [[] for _ in points]
    for f, face in enumerate(faces):
        for i in face:
            touching[i].append(f)
    normals = np.zeros((len(faces), 3, 3))
    for f, face in enumerate(faces):
        for c, i in enumerate(face):
            soft = what[f] in (LEATHER, CUFF, JACKET, BAND)
            near = [g for g in touching[i] if flat[g] @ flat[f] > math.cos(math.radians(80 if soft else 48))]
            n = flat[near].sum(0)
            normals[f, c] = n / np.linalg.norm(n)
    return points, faces, uv, flat, normals, what, bones


def rasterize(size, uv, faces):
    """For each texel: which triangle it shows, and where in it. Edges are spread a little past themselves."""
    which = np.full((size, size), -1)
    share = np.zeros((size, size, 3))
    best = np.full((size, size), -np.inf)
    for f in range(len(faces)):
        t = uv[f] * size - 0.5
        low = np.floor(t.min(0) - 3).astype(int).clip(0, size - 1)
        high = np.ceil(t.max(0) + 3).astype(int).clip(0, size - 1)
        xs, ys = np.meshgrid(np.arange(low[0], high[0] + 1), np.arange(low[1], high[1] + 1))
        a, b, c = t
        d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(d) < 1e-9:
            continue
        u = ((b[1] - c[1]) * (xs - c[0]) + (c[0] - b[0]) * (ys - c[1])) / d
        v = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / d
        w = 1 - u - v
        bary = np.stack([u, v, w], -1)
        # How far inside, in texels. Nought or more is inside, and wins over any spread.
        heights = [abs(d) / max(1e-9, np.linalg.norm(q - r)) for q, r in ((b, c), (c, a), (a, b))]
        inside = np.min(bary * np.array(heights), -1)
        score = np.minimum(inside, 0)
        take = (score > -3) & (score > best[ys, xs])
        yy, xx = ys[take], xs[take]
        best[yy, xx] = score[take]
        which[yy, xx] = f
        kept = bary[take].clip(0, None)
        share[yy, xx] = kept / kept.sum(1)[:, None]
    return which, share


def shade(points, faces, flat, size, uv):
    """How open each place is to the light, worked out coarsely and stretched over the picture."""
    tree = BVHTree.FromPolygons([tuple(p) for p in points], [tuple(f) for f in faces])
    which, share = rasterize(size, uv, faces)
    out = np.ones((size, size))
    random.seed(3)
    rays = []
    for i in range(24):
        up = math.sqrt(1 - (i + 0.5) / 24)
        r = math.sqrt(1 - up * up)
        rays.append((r * math.cos(2.39996 * i), r * math.sin(2.39996 * i), up))
    for y, x in zip(*np.nonzero(which >= 0)):
        f = which[y, x]
        p = Vector(share[y, x] @ points[faces[f]])
        n = Vector(flat[f])
        a = n.orthogonal().normalized()
        b = n.cross(a)
        hit = 0.0
        for u, v, w in rays:
            found = tree.ray_cast(p + n * 0.0012, a * u + b * v + n * w, 0.05)
            if found[0] is not None:
                hit += 1 - found[3] / 0.05
        out[y, x] = 1 - hit / len(rays)
    return out


def edges(points, faces, flat):
    """Points along every corner that sticks out, which is where paint wears off."""
    seen = {}
    for f, face in enumerate(faces):
        for i in range(3):
            key = tuple(sorted((int(face[i]), int(face[(i + 1) % 3]))))
            seen.setdefault(key, []).append((f, int(face[(i + 2) % 3])))
    along = []
    for (a, b), by in seen.items():
        if len(by) != 2:
            continue
        (f, _), (g, other) = by
        if flat[f] @ flat[g] > math.cos(math.radians(28)):
            continue
        if flat[f] @ (points[other] - points[a]) > 0:
            continue  # a corner that goes in
        steps = max(1, int(np.linalg.norm(points[b] - points[a]) / 0.0012))
        along += [points[a] + (points[b] - points[a]) * (i / steps) for i in range(steps + 1)]
    tree = KDTree(len(along))
    for i, p in enumerate(along):
        tree.insert(p, i)
    tree.balance()
    return tree


def paint(thing):
    """The picture, its bumps, and how rough and how metallic each place is."""
    points, faces, uv, flat, normals, what, _ = corners(thing)
    which, share = rasterize(SIZE, uv, faces)
    open_ = shade(points, faces, flat, 256, uv)
    open_ = np.asarray(Image.fromarray((open_ * 255).astype(np.uint8)).resize((SIZE, SIZE), Image.BICUBIC)) / 255
    worn = edges(points, faces, flat)
    seams = np.array([d.value for d in thing.data.attributes['seam'].data])
    creases = np.array([d.value for d in thing.data.attributes['crease'].data])
    color = np.zeros((SIZE, SIZE, 3))
    height = np.zeros((SIZE, SIZE))
    rough = np.ones((SIZE, SIZE))
    metal = np.zeros((SIZE, SIZE))

    def n(p, scale, seed=0.0):
        return noise.noise(Vector((p[0] * scale[0] + seed, p[1] * scale[1] - seed, p[2] * scale[2] + 2 * seed)))

    def cloud(p, scale, seed=0.0):
        return n(p, (scale,) * 3, seed) * 0.6 + n(p, (scale * 2.7,) * 3, seed + 5) * 0.3 + n(p, (scale * 7,) * 3, seed + 9) * 0.2

    def edge_free(p):
        return p[0] * 0.3 + p[1] * 0.5 + p[2] + n(p, (90, 90, 90), 7) * 0.004

    def mix(a, b, t):
        t = min(1, max(0, t))
        return [x + (y - x) * t for x, y in zip(a, b)]

    for y, x in zip(*np.nonzero(which >= 0)):
        f = which[y, x]
        p = share[y, x] @ points[faces[f]]
        m = what[f]
        _, _, edge = worn.find(p)
        rub = max(0.0, 1 - edge / 0.0028)
        speck = n(p, (900, 900, 900))
        if m in (STEEL, DARK):
            base = (58, 62, 70) if m == STEEL else (34, 36, 41)
            # Old bluing: one even dark steel, thinned to bare metal on edges and
            # corners only, with fine scratches along the length.
            c = mix(base, (74, 78, 86), cloud(p, 12, 11) * 0.35)
            streak = max(0.0, n(p, (420, 420, 16), 12) - 0.2)
            fine = max(0.0, n(p, (800, 800, 45), 2) - 0.46) * 2.2
            bare = rub * (0.95 + cloud(p, 80, 1) * 0.9)
            c = mix(c, (92, 96, 102), streak * 0.7)
            c = mix(c, (150, 152, 156), fine * 0.6 + bare)
            c = [v * (1 + speck * 0.04) for v in c]
            h = -fine * 0.00006
            r = 0.42 + cloud(p, 30, 2) * 0.05 - min(1.0, bare) * 0.1
            me = 0.85
        elif m == WOOD:
            # Dark walnut: long grain in bands that wander, open pores, dents, and
            # the finish rubbed off the edges.
            warp = n(p, (20, 20, 6), 4) * 0.011
            band = math.sin((p[0] * 0.6 + p[1] + warp) * 620 + n(p, (45, 45, 9), 1) * 4)
            line = max(0.0, 1 - abs(math.sin((p[0] * 0.6 + p[1] + warp * 1.4) * 1500)) * 2.6)
            streak = n(p, (420, 420, 18), 6)
            c = mix((52, 27, 17), (108, 62, 35), 0.45 + band * 0.30 + streak * 0.65)
            c = mix(c, (30, 17, 12), line * (0.45 + cloud(p, 25, 9)) + (cloud(p, 28, 7) - 0.14) * 1.7)
            c = mix(c, (156, 116, 78), rub * (0.45 + cloud(p, 70, 2)) + max(0.0, cloud(p, 55, 14) - 0.3))
            dent = max(0.0, n(p, (210, 210, 120), 23) - 0.45) * 2.4
            pore = max(0.0, n(p, (1100, 1100, 150), 3) - 0.28)
            c = [v * (1 - pore * 0.5 - dent * 0.35) for v in c]
            h = -pore * 0.00028 - line * 0.00007 - dent * 0.0006 + band * 0.00002
            r = 0.46 + cloud(p, 45, 5) * 0.22 + pore * 0.35 + rub * 0.2
            me = 0.0
        elif m == TAPE:
            wind = (p[2] * 150 + math.atan2(p[1] + 0.028, p[0]) * 0.32) % 1
            weave = math.sin(p[0] * 3800) * math.sin(p[2] * 3800)
            c = mix((70, 70, 64), (44, 43, 39), cloud(p, 55, 1) * 1.5 + 0.4)
            c = [v * (1 + weave * 0.07 - (0.3 if wind < 0.09 else 0)) for v in c]
            h = weave * 0.00006 + (0.00035 if wind > 0.09 else -0.0001) + wind * 0.0002
            r, me = 0.9, 0.0
        elif m in (LEATHER, CUFF):
            # Work gloves: hide where they grip, with darker cloth and stitched seams.
            grain = n(p, (650, 650, 650), 2)
            crease = max(0.0, 1 - abs(n(p, (120, 120, 200), 5)) * 7)
            if m == LEATHER:
                c = mix((118, 96, 68), (84, 66, 47), cloud(p, 34, 2) * 1.4 + 0.45)
                c = mix(c, (52, 41, 31), (cloud(p, 17, 9) - 0.05) * 1.8)
                c = [v * (1 + grain * 0.13 - crease * 0.20) for v in c]
                h = grain * 0.00010 - crease * 0.00035
                r = 0.72 + grain * 0.1
            else:
                # The glove's own cuff: the same hide, ribbed round, a shade paler.
                rib = math.sin(p[2] * 1100 + p[1] * 700)
                c = mix((128, 108, 80), (98, 80, 58), cloud(p, 34, 2) * 1.4 + 0.45)
                c = [v * (1 + grain * 0.10 + rib * 0.10) for v in c]
                h = rib * 0.0001
                r = 0.85
            me = 0.0
        elif m in (JACKET, BAND):
            weave = math.sin((p[0] + p[2]) * 2300) * math.sin((p[1] - p[2]) * 2300)
            c = mix((58, 68, 66), (40, 47, 47), cloud(p, 16, 3) * 1.6 + 0.45)
            c = mix(c, (96, 98, 88), (cloud(p, 45, 12) - 0.22) * 1.6 + rub * 0.5)
            c = mix(c, (38, 32, 24), (cloud(p, 22, 21) - 0.2) * 1.8)
            c = [v * (1 + weave * 0.09 + speck * 0.05) for v in c]
            if m == BAND:
                c = [v * 0.86 for v in c]
            h = weave * 0.00012 + cloud(p, 55, 4) * 0.0006
            r, me = 1.0, 0.0
        elif m == BRASS:
            c = mix((150, 122, 70), (98, 80, 50), cloud(p, 120, 1) * 1.5 + 0.4)
            h, r, me = speck * 0.00002, 0.38, 0.9
        else:
            rib = math.sin(math.atan2(p[1], p[0]) * 40)
            c = mix((62, 74, 52), (44, 52, 38), cloud(p, 90, 4) + 0.4)
            h, r, me = rib * 0.00004, 0.55, 0.0
        if m == LEATHER:
            stitched = float(share[y, x] @ seams[faces[f]])
            folded = float(share[y, x] @ creases[faces[f]])
            if folded > 0.35:
                wrinkle = math.sin(edge_free(p) * 1500) * min(1.0, (folded - 0.35) * 2)
                c = [v * (1 - 0.22 * max(0.0, wrinkle) - 0.10 * folded) for v in c]
                h -= 0.0004 * max(0.0, wrinkle)
            if stitched < -0.05:
                pass  # the palm, plain hide
            elif stitched > 0.12:
                c = [v * 0.86 for v in c]  # the back, a darker piece
            else:
                # A raised welt between them, with thread along it.
                h += 0.0005
                c = (136, 124, 98) if 0.0 < stitched < 0.07 and math.sin((p[0] + p[1] + p[2]) * 1400) > -0.2 else [v * 0.62 for v in c]
        color[y, x] = c
        height[y, x] = h
        rough[y, x] = r
        metal[y, x] = me

    # Stitching: a row of short pale threads round each cuff and down each glove's fingers.
    stitch(points, faces, uv, what, which, share, color, height)
    steel = (which >= 0) & np.isin(what[which], (STEEL, DARK))
    soft = np.where(steel, 0.70 + 0.30 * open_.clip(0, 1), 0.30 + 0.70 * open_.clip(0, 1) ** 1.4)[:, :, None]
    color = (color * soft).clip(0, 255).astype(np.uint8)

    # The bumps, from how the height changes across the picture, measured in metres.
    where = np.zeros((SIZE, SIZE, 3))
    filled = which >= 0
    where[filled] = np.einsum('ij,ijk->ik', share[filled], points[faces[which[filled]]])
    bumps = np.zeros((SIZE, SIZE, 3))
    bumps[:, :, 2] = 1
    for axis, k in ((1, 0), (0, 1)):
        rise = np.roll(height, -1, axis) - np.roll(height, 1, axis)
        run = np.linalg.norm(np.roll(where, -1, axis) - np.roll(where, 1, axis), axis=2)
        same = (np.roll(which, -1, axis) >= 0) & (np.roll(which, 1, axis) >= 0) & (run < 0.01) & (run > 1e-5)
        bumps[:, :, k] = -np.where(same, rise / np.maximum(run, 1e-5), 0).clip(-1, 1)
    bumps /= np.linalg.norm(bumps, axis=2)[:, :, None]
    bumps[~filled] = (0, 0, 1)
    pack = np.stack([open_, rough.clip(0.05, 1), metal.clip(0, 1)], -1)
    return color, ((bumps * 0.5 + 0.5) * 255).astype(np.uint8), (pack * 255).astype(np.uint8)


def stitch(points, faces, uv, what, which, share, color, height):
    """Threads where two kinds of cloth meet and round the edges of the cuffs."""
    filled = which >= 0
    where = np.zeros((SIZE, SIZE, 3))
    where[filled] = np.einsum('ij,ijk->ik', share[filled], points[faces[which[filled]]])
    band = filled & np.isin(which, np.nonzero(what == BAND)[0])
    if not band.any():
        return
    for left in (True, False):
        side = band & ((where[:, :, 0] < 0) == left)
        p = where[side]
        # Along the arm, from the wrist.
        wrist = np.array(AWAY_L if left else AWAY_R)
        far = np.linalg.norm(p - wrist, axis=1)
        low, high = np.percentile(far, 2), np.percentile(far, 98)
        round_ = np.arctan2(p[:, 1] - p[:, 1].mean(), p[:, 0] - p[:, 0].mean())
        for line in (low + (high - low) * 0.18, low + (high - low) * 0.82):
            thread = (np.abs(far - line) < 0.0012) & (np.sin(round_ * 34) > -0.35)
            ys, xs = np.nonzero(side)
            color[ys[thread], xs[thread]] = (128, 122, 100)
            height[ys[thread], xs[thread]] += 0.0002


def write(thing, pictures):
    points, faces, uv, flat, normals, what, bone = corners(thing)
    keys, src = {}, []
    index = []
    for f, face in enumerate(faces):
        for c, i in enumerate(face):
            key = (int(i), *np.round(uv[f, c], 5), *np.round(normals[f, c], 3), *bone[f, c].tolist())
            if key not in keys:
                keys[key] = len(keys)
                src.append((points[i], normals[f, c], uv[f, c], bone[f, c]))
            index.append(keys[key])
    blob, views, accessors = bytearray(), [], []

    def add(a, kind, target=None, norm=False, ends=False, stride=None):
        while len(blob) % 4:
            blob.append(0)
        view = {'buffer': 0, 'byteOffset': len(blob), 'byteLength': a.nbytes}
        if target:
            view['target'] = target
        if stride:
            view['byteStride'] = stride
        views.append(view)
        blob.extend(a.tobytes())
        q = {'bufferView': len(views) - 1, 'componentType': {'f': 5126, 'B': 5121, 'b': 5120, 'H': 5123}[a.dtype.char], 'count': len(a), 'type': kind}
        if norm:
            q['normalized'] = True
        if ends:
            q['min'], q['max'] = a.min(0).tolist(), a.max(0).tolist()
        accessors.append(q)
        return len(accessors) - 1

    n = len(src)
    at = {'POSITION': add(np.array([s[0] for s in src], 'f4'), 'VEC3', 34962, ends=True)}
    normal = np.zeros((n, 4), np.int8)
    normal[:, :3] = np.round(np.array([s[1] for s in src]) * 127)
    at['NORMAL'] = add(normal, 'VEC3', 34962, True, stride=4)
    places = np.array([s[2] for s in src]).clip(0, 1)
    at['TEXCOORD_0'] = add(np.round(places * 65535).astype(np.uint16), 'VEC2', 34962, True)
    joints = np.array([s[3][:4] for s in src], np.uint8)
    weights = np.array([s[3][4:] for s in src], np.uint8)
    at['JOINTS_0'] = add(joints, 'VEC4', 34962)
    at['WEIGHTS_0'] = add(weights, 'VEC4', 34962, True)
    indices = add(np.array(index, np.uint16), 'SCALAR', 34963)
    inverse = np.tile(np.eye(4, dtype='f4'), (len(NAMES), 1, 1))
    for i, name in enumerate(NAMES):
        inverse[i, 3, :3] = [-v for v in BONES[name][1]]
    inverse = add(inverse.reshape(-1, 16), 'MAT4')
    nodes = []
    for name in NAMES:
        parent, pivot = BONES[name]
        base = BONES[parent][1] if parent else (0, 0, 0)
        node = {'name': name, 'translation': [a - b for a, b in zip(pivot, base)]}
        kids = [i for i, other in enumerate(NAMES) if BONES[other][0] == name]
        if kids:
            node['children'] = kids
        nodes.append(node)
    nodes += [{'name': 'weapon', 'mesh': 0, 'skin': 0}]
    while len(blob) % 4:
        blob.append(0)
    doc = {
        'asset': {'version': '2.0', 'generator': 'art/weapon.py'},
        'extensionsUsed': ['KHR_mesh_quantization'],
        'extensionsRequired': ['KHR_mesh_quantization'],
        'scene': 0,
        'scenes': [{'nodes': [*(i for i, name in enumerate(NAMES) if not BONES[name][0]), len(NAMES)]}],
        'nodes': nodes,
        'meshes': [{'name': 'weapon', 'primitives': [{'attributes': at, 'indices': indices, 'material': 0}]}],
        'skins': [{'joints': list(range(len(NAMES))), 'inverseBindMatrices': inverse, 'skeleton': 0}],
        'materials': [{'name': 'weapon'}],
        'accessors': accessors,
        'bufferViews': views,
        'buffers': [{'byteLength': len(blob)}],
    }
    js = json.dumps(doc, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    with open(MODEL, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(blob)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(blob), 0x004E4942) + blob)
    print(f'{len(faces)} triangles, {n} vertices, {os.path.getsize(MODEL):,} bytes')
    # The picture is laid out with its first row at the top, as glTF counts.
    for name, pixels, quality in zip(('weapon', 'weapon-bumps', 'weapon-surface'), pictures, (82, 84, 80)):
        to = os.path.join(PICTURES, f'{name}.webp')
        Image.fromarray(pixels).save(to, 'WEBP', quality=quality, method=6)
        print(f'{name}.webp: {os.path.getsize(to):,} bytes')


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    part = Part()
    gun(part)
    forend(part)
    body = Body(sys.argv[1])
    left_hand(part, body)
    right_hand(part, body)
    shell(part, 'shell', BONES['shell'][1])
    shell(part, 'spent', BONES['spent'][1])
    thing = joined(part)
    unwrap(thing)
    write(thing, paint(thing))


if __name__ == '__main__':
    main()
