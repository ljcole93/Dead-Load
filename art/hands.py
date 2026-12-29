# The hands on the gun: MakeHuman's own (CC0, and not kept here, as for the
# dead), bent round it finger by finger, made a little fatter for a glove and
# then made light. art/weapon.py says where each finger goes.
import json

import bmesh
import bpy
import numpy as np
from mathutils import Vector

# MakeHuman's fingers 1 to 5 are the thumb to the little one.
FINGERS = range(1, 6)


class Body:
    def __init__(self, data):
        points, faces, group = [], [], None
        for line in open(f'{data}/3dobjs/base.obj'):
            word = line.split()
            if not word:
                continue
            if word[0] == 'v':
                points.append([float(x) for x in word[1:4]])
            elif word[0] == 'g':
                group = word[1]
            elif word[0] == 'f' and group == 'body':
                faces.append([int(q.split('/')[0]) - 1 for q in word[1:]])
        # Decimetres with y up, turned into metres.
        self.points = np.array(points) * 0.1
        self.faces = faces
        rig = json.load(open(f'{data}/rigs/default.mhskel'))
        self.bones = rig['bones']
        self.joint = lambda name: self.points[rig['joints'][name]].mean(0)
        self.weights = json.load(open(f'{data}/rigs/default_weights.mhw'))['weights']

    def segment(self, bone):
        return self.joint(self.bones[bone]['head']), self.joint(self.bones[bone]['tail'])


def unit(v):
    return v / np.linalg.norm(v)


def frame(along, back):
    """Three directions at right angles: along a bone, out of its back, and across."""
    d = unit(along)
    u = unit(back - d * np.dot(back, d))
    return np.stack([d, u, np.cross(d, u)])


def hand(body, side, wrist, paths, radii, axes, triangles):
    """One hand, posed. paths has, for each finger from the thumb, its four joints
    round the gun, radii how thick its glove is at each, and axes the point of the
    bar it wraps. Gives a mesh with each corner's place round its finger."""
    wrist = np.array(wrist, float)
    paths = {k: [np.array(p, float) for p in path] for k, path in paths.items()}
    head = body.segment(f'wrist.{side}')[0]
    knuckle = {k: body.segment(f'finger{k}-1.{side}')[0] for k in FINGERS}
    tip = body.segment(f'finger1-3.{side}')[1]
    # Out of the back of the hand, as MakeHuman holds it: the thumb is on the other side.
    back = unit(np.cross(knuckle[2] - head, knuckle[5] - head))
    if np.dot(back, tip - head) > 0:
        back = -back
    # The thumb's nail faces away from the forefinger.
    thumb_back = unit(unit((knuckle[1] + tip) / 2 - knuckle[2]) + back * 0.6)

    def away(point, axis):
        out = np.array((point[0] - axis[0], point[1] - axis[1], 0.0))
        return out if np.linalg.norm(out) > 1e-6 else np.array((0.0, 1.0, 0.0))

    # For each bone that moves skin: where it was, where it goes, and how much it
    # is stretched along and swollen across.
    moves = {}

    def move(bone, a, b, was_back, to_a, to_b, to_back, swell, stretch=None):
        long = np.linalg.norm(b - a)
        moves[bone] = (a, frame(b - a, was_back), to_a, frame(to_b - to_a, to_back), stretch or np.linalg.norm(to_b - to_a) / long, swell, long)

    middle = np.mean([paths[k][0] for k in (2, 3, 4, 5)], 0)
    palm_back = away((wrist + middle) / 2, axes[3])
    move(f'wrist.{side}', head, knuckle[3], back, wrist, middle, palm_back, 1.08)
    for bone in (f'lowerarm02.{side}', f'lowerarm01.{side}'):
        moves[bone] = moves[f'wrist.{side}']
    for k in (2, 3, 4, 5):
        move(f'metacarpal{k - 1}.{side}', head, knuckle[k], back, wrist, paths[k][0], away((wrist + paths[k][0]) / 2, axes[k]), 1.08)
    for k in FINGERS:
        for j in (1, 2, 3):
            bone = f'finger{k}-{j}.{side}'
            a, b = body.segment(bone)
            to_a, to_b = paths[k][j - 1], paths[k][j]
            was = thumb_back if k == 1 else back
            # How thick the bare finger is here, to make the gloved one as thick as asked.
            on = np.array([i for i, w in body.weights[bone] if w > 0.5])
            rel = body.points[on] - a
            d = unit(b - a)
            thick = np.median(np.linalg.norm(rel - np.outer(rel @ d, d), axis=1))
            want = (radii[k][j - 1] + radii[k][j]) / 2
            move(bone, a, b, was, to_a, to_b, away((to_a + to_b) / 2, axes[k]), want / thick)

    mine = [n for n in moves if not n.startswith('lowerarm')]
    share = np.zeros(len(body.points))
    for bone in mine:
        for i, w in body.weights.get(bone, []):
            share[i] += w
    faces = [f for f in body.faces if all(share[i] > 0.35 for i in f)]
    used = sorted({i for f in faces for i in f})
    total = np.zeros(len(body.points))
    posed = np.zeros((len(body.points), 3))
    # Where each corner is across its hand: 1 on the back, -1 on the palm.
    round_ = np.zeros(len(body.points))
    crease = np.zeros(len(body.points))
    wanted = set(used)
    # How far each corner goes with a finger's knuckle, its outer joints and the thumb.
    loose = {name: np.zeros(len(body.points)) for name in ('curl', 'tips', 'thumb')}
    for bone, ws in body.weights.items():
        if not bone.endswith(f'.{side}') or not bone.startswith('finger'):
            continue
        finger, joint = bone[6], bone[8]
        name = 'thumb' if finger == '1' else 'curl' if joint == '1' else 'tips'
        for i, w in ws:
            loose[name][i] += w * (0.5 if finger == '1' and joint == '1' else 1)
    for bone, (a, was, to_a, to, stretch, swell, long) in moves.items():
        for i, w in body.weights.get(bone, []):
            if i not in wanted:
                continue
            local = was @ (body.points[i] - a)
            posed[i] += w * (to_a + (local * (stretch, swell, swell)) @ to)
            total[i] += w
            round_[i] += w * local[1] / max(1e-6, np.hypot(local[1], local[2]))
            if bone.startswith('finger') and not bone.startswith(('finger1-1', f'finger2-1', 'finger3-1', 'finger4-1', 'finger5-1')):
                crease[i] += w * max(0.0, 1 - abs(local[0]) / 0.007)
    posed[used] /= total[used, None]
    round_[used] /= total[used]
    crease[used] /= total[used]

    mesh = bpy.data.meshes.new('hand')
    at = {i: n for n, i in enumerate(used)}
    mesh.from_pydata([tuple(posed[i]) for i in used], [], [[at[i] for i in f] for f in faces])
    for name, values in (('seam', round_), ('crease', crease), *loose.items()):
        mesh.attributes.new(name, 'FLOAT', 'POINT').data.foreach_set('value', np.array(values[used], 'f4'))
    thing = bpy.data.objects.new('hand', mesh)
    bpy.context.collection.objects.link(thing)
    # A glove's thickness, then as few triangles as still read as fingers.
    mesh.update()
    normals = [v.normal.copy() for v in mesh.vertices]
    for v, n in zip(mesh.vertices, normals):
        v.co += n * 0.0014
    less = thing.modifiers.new('less', 'DECIMATE')
    less.ratio = triangles / sum(len(f.vertices) - 2 for f in mesh.polygons)
    less.use_collapse_triangulate = True
    bpy.context.view_layer.update()
    made = bpy.data.meshes.new_from_object(thing.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bm = bmesh.new()
    bm.from_mesh(made)
    bpy.data.objects.remove(thing)
    return bm
