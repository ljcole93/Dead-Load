# How deep any glove or sleeve goes into the gun, at every picture of every
# movement, and whether fingers and palm lie on what they hold.
#
#   node art/grip_frames.ts > frames.json
#   python art/grip_check.py frames.json
#
# The gun's parts are art/weapon.py's own, each a closed shape. The gloves and
# sleeves are read from the model the game loads, with its bones, and bent as the
# game bends them. Points are taken all over their triangles, not only at corners.
import json
import os
import struct
import sys
from collections import defaultdict

import numpy as np
import bpy  # noqa: F401  (bmesh and mathutils come with it)
import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import weapon  # noqa: E402

APART = 0.004  # how far apart the points are taken on a glove
SLEEVES = ('foreL', 'upperL', 'foreR', 'upperR')


def pieces():
    """Every part of the gun as (bone, tree, low, high, name)."""
    part = weapon.Part()
    weapon.gun(part)
    weapon.forend(part)
    made = []
    for n, (bm, material, bone, _, _) in enumerate(part.pieces):
        holes = [e for e in bm.edges if e.is_boundary]
        if holes:
            bmesh.ops.holes_fill(bm, edges=holes)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        bm.verts.index_update()
        points = [v.co.copy() for v in bm.verts]
        tree = BVHTree.FromPolygons(points, [[v.index for v in f.verts] for f in bm.faces])
        low = np.min(points, 0)
        high = np.max(points, 0)
        made.append((bone, tree, low, high, f'{n}:{kind(material, bone, low, high)}', points))
    return made


def kind(material, bone, low, high):
    if bone == 'pump':
        return 'fore-end' if material == weapon.WOOD else 'fore-end bars'
    if material in (weapon.WOOD, weapon.TAPE):
        return 'stock'
    z = (low[2] + high[2]) / 2
    if z < -0.25:
        return 'barrel and tube'
    if low[1] < -0.03 and high[2] <= -0.02:
        return 'guard and trigger'
    return 'receiver'


def model(path=weapon.MODEL):
    with open(path, 'rb') as f:
        data = f.read()
    long = struct.unpack_from('<I', data, 12)[0]
    doc = json.loads(data[20:20 + long])
    blob = data[28 + long:]

    def read(i):
        a = doc['accessors'][i]
        view = doc['bufferViews'][a['bufferView']]
        kind = {5126: np.float32, 5121: np.uint8, 5120: np.int8, 5123: np.uint16}[a['componentType']]
        wide = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
        step = view.get('byteStride', wide * np.dtype(kind).itemsize) // np.dtype(kind).itemsize
        flat = np.frombuffer(blob, kind, a['count'] * step, view['byteOffset'])
        return flat.reshape(a['count'], step)[:, :wide]

    prim = doc['meshes'][0]['primitives'][0]
    at = {k: read(v) for k, v in prim['attributes'].items()}
    index = read(prim['indices']).reshape(-1, 3)
    skin = doc['skins'][0]
    names = [doc['nodes'][j]['name'] for j in skin['joints']]
    bind = read(skin['inverseBindMatrices']).reshape(-1, 4, 4)
    pivot = {n: -bind[i][3, :3] for i, n in enumerate(names)}
    parent = {}
    for node in doc['nodes']:
        for child in node.get('children', []):
            parent[doc['nodes'][child]['name']] = node['name']
    return at, index, names, pivot, parent


def surface(gun):
    """Corners of the gun, to tell the right glove from the gun it hangs on."""
    points = [p for bone, *_, made in gun for p in made]
    tree = KDTree(len(points))
    for i, p in enumerate(points):
        tree.insert(p, i)
    tree.balance()
    return tree


def sampled(at, index, names, gun):
    """Points over the gloves and sleeves: each with its group, corners and shares."""
    position = at['POSITION'].astype(float)
    tree = surface(gun)
    main = at['JOINTS_0'][np.arange(len(position)), at['WEIGHTS_0'].argmax(1)]
    bones = [names[j] for j in main]
    groups = []
    for i, bone in enumerate(bones):
        if bone in SLEEVES:
            groups.append('left sleeve' if bone.endswith('L') else 'right sleeve')
        elif bone in ('hand', 'thumb', 'curl', 'tips', 'cuffL'):
            groups.append('left glove')
        elif bone == 'cuffR' or bone == 'gun' and tree.find(Vector(position[i]))[2] > 2e-5:
            groups.append('right glove')
        else:
            groups.append(None)
    out = []
    for face in index:
        group = groups[face[0]]
        if group is None or any(groups[i] != group for i in face):
            continue
        a, b, c = position[face]
        steps = max(1, int(np.ceil(max(np.linalg.norm(a - b), np.linalg.norm(b - c), np.linalg.norm(c - a)) / APART)))
        for i in range(steps + 1):
            for j in range(steps + 1 - i):
                out.append((group, tuple(face), (i / steps, j / steps, 1 - (i + j) / steps)))
    return out


def turn(q):
    x, y, z, w = q
    return np.array(((1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)),
                     (2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)),
                     (2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y))))


def bent(picture, at, names, pivot, parent):
    """Every corner of the model where the game has it at one picture, from the eyes."""
    world = {}

    def place(name):
        if name in world:
            return world[name]
        given = picture.get(name)
        up = parent.get(name)
        if up is None:
            p, q = (given[:3], given[3:]) if given else ((0, -9, 0), (0, 0, 0, 1))
            world[name] = turn(q), np.array(p, float)
        else:
            r, p = place(up)
            own = pivot[name] - pivot[up]
            if name == 'pump':
                own = own + (0, 0, given)
                q = (0, 0, 0, 1)
            else:
                q = given or (0, 0, 0, 1)
            world[name] = r @ turn(q), p + r @ own
        return world[name]

    position = at['POSITION'].astype(float)
    out = np.zeros_like(position)
    weights = at['WEIGHTS_0'].astype(float) / 255
    for slot in range(4):
        for j, name in enumerate(names):
            on = (at['JOINTS_0'][:, slot] == j) & (weights[:, slot] > 0)
            if not on.any():
                continue
            r, p = place(name)
            out[on] += weights[on, slot, None] * ((position[on] - pivot[name]) @ r.T + p)
    place('gun')
    return out, world['gun']


def depths(points, gun, pump):
    """For each point, how deep it is in the gun and in which part."""
    deep = np.zeros(len(points))
    where = np.full(len(points), '', dtype=object)
    for bone, tree, low, high, name, _ in gun:
        moved = points - (0, 0, pump) if bone == 'pump' else points
        for i in np.nonzero(((moved > low) & (moved < high)).all(1))[0]:
            _, _, _, far = tree.find_nearest(Vector(moved[i]))
            if far > deep[i] and weapon.within(tree, moved[i]):
                deep[i], where[i] = far, name.split(':')[1]
    return deep, where


def near(point, path):
    """How far a point is from a line through others."""
    least = 1.0
    for a, b in zip(path, path[1:]):
        a, b = Vector(a), Vector(b)
        t = max(0.0, min(1.0, (point - a).dot(b - a) / (b - a).length_squared))
        least = min(least, (point - a - (b - a) * t).length)
    return least


def touching(rest, at, index, names, pivot, parent, gun):
    """With the hands at rest: how near each finger and the palm come to what they hold."""
    out, (r, p) = bent(rest, at, names, pivot, parent)
    local = (out - p) @ r  # into the gun's own directions
    wood = {'left': [g for g in gun if g[4].endswith(':fore-end')], 'right': [g for g in gun if g[4].split(':')[1] in ('stock', 'guard and trigger', 'receiver')]}
    result = {}
    for side, fingers in weapon.CONTACT.items():
        group = f'{side} glove'
        points = sampled(at, index, names, gun)
        mine = np.array([sum(w * local[i] for i, w in zip(face, share)) for g, face, share in points if g == group])
        for finger, path in fingers.items():
            by = [q for q in mine if near(Vector(q), path) < 0.016]
            gap = 1.0
            for q in by:
                for bone, tree, *_ in wood[side]:
                    moved = Vector(q) - Vector((0, 0, rest['pump'])) if bone == 'pump' else Vector(q)
                    gap = min(gap, tree.find_nearest(moved)[3])
            result[f'{side} {finger}'] = gap
    return result



def main():
    gun = pieces()
    at, index, names, pivot, parent = model(*sys.argv[2:])
    with open(sys.argv[1]) as f:
        moves = json.load(f)
    points = sampled(at, index, names, gun)
    groups = np.array([p[0] for p in points])
    faces = np.array([p[1] for p in points])
    shares = np.array([p[2] for p in points])
    worst = defaultdict(lambda: (0.0, '', 0.0))
    for move, pictures in moves.items():
        for n, picture in enumerate(pictures):
            out, (r, p) = bent(picture, at, names, pivot, parent)
            where = (np.einsum('nk,nkj->nj', shares, out[faces]) - p) @ r
            deep, what = depths(where, gun, picture['pump'])
            for group in ('left glove', 'right glove', 'left sleeve', 'right sleeve'):
                on = np.nonzero(groups == group)[0]
                i = on[deep[on].argmax()]
                if deep[i] > worst[move, group][0]:
                    worst[move, group] = (deep[i], what[i], n / 60)
    print(f'Deepest into the gun, mm (part, seconds in), at {len(points)} points:')
    for move in moves:
        parts = []
        for group in ('left glove', 'right glove', 'left sleeve', 'right sleeve'):
            deep, what, when = worst[move, group]
            parts.append(f'{group} {deep * 1000:.1f}' + (f' ({what}, {when:.2f})' if deep else ''))
        print(f'  {move:10} ' + '; '.join(parts))
    print('Nearest to what it holds at rest, mm:')
    gaps = touching(moves['hold'][-1], at, index, names, pivot, parent, gun)
    print('  ' + ', '.join(f'{k} {v * 1000:.1f}' for k, v in gaps.items()))


if __name__ == '__main__':
    main()
