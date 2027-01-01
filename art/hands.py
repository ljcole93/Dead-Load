# The hands on the gun: MakeHuman's own, with its own hand and finger bones
# (CC0, and not kept here, as for the dead). The hand is left as it was made,
# shaped as the man the dead are built from, stood off a little for a glove and
# made light. It is never bent here: the game turns it at its joints, and
# art/hand_fit.py finds the angles that close it round the gun.
import json

import bmesh
import bpy
import numpy as np

import hand_rig
from hand_rig import FINGERS

# How far a glove stands off the skin, and how far short of the wrist's joint it
# is cut off.
GLOVE = 0.0016
WRIST_CUT = -0.02
SHAPE_SHARES = (('caucasian', 0.6), ('african', 0.2), ('asian', 0.2))


def shape():
    """The dead's own man, without what only a face wants."""
    out = {}
    for people, share in SHAPE_SHARES:
        out[f'macrodetails/{people}-male-young'] = 0.55 * share
        out[f'macrodetails/{people}-male-old'] = 0.45 * share
    for age, share in (('young', 0.55), ('old', 0.45)):
        out[f'macrodetails/universal-male-{age}-averagemuscle-minweight'] = 0.6 * share
        out[f'macrodetails/universal-male-{age}-averagemuscle-averageweight'] = 0.4 * share
    return out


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
        points = np.array(points)
        for name, share in shape().items():
            for line in open(f'{data}/targets/{name}.target'):
                word = line.split()
                if len(word) == 4 and line[0] != '#':
                    points[int(word[0])] += share * np.array([float(x) for x in word[1:]])
        # Decimetres with y up, turned into metres.
        self.points = points * 0.1
        self.faces = faces
        rig = json.load(open(f'{data}/rigs/default.mhskel'))
        self.bones = rig['bones']
        self.joint = lambda name: self.points[rig['joints'][name]].mean(0)
        self.weights = json.load(open(f'{data}/rigs/default_weights.mhw'))['weights']

    def segment(self, bone):
        return self.joint(self.bones[bone]['head']), self.joint(self.bones[bone]['tail'])


def unit(v):
    return v / np.linalg.norm(v)


def across(v, out_of):
    """The part of v at right angles to a unit line."""
    return v - out_of * np.dot(v, out_of)


def angle(a, b, axis):
    """How far round the axis it is from a to b, in degrees."""
    a, b = unit(across(a, axis)), unit(across(b, axis))
    return float(np.degrees(np.arctan2(np.dot(np.cross(a, b), axis), np.dot(a, b))))


class Hand:
    """One hand in its own directions, from the wrist: see art/hand_rig.py."""

    def __init__(self, body, side):
        s = side
        wrist = body.segment(f'wrist.{s}')[0]
        knuckle = {k: body.segment(f'finger{k}-1.{s}')[0] for k in range(1, 6)}
        along = unit(np.mean([knuckle[k] for k in (2, 3, 4, 5)], 0) - wrist)
        # Out of the back of the hand: the thumb's end is on the other side.
        back = unit(np.cross(knuckle[2] - wrist, knuckle[5] - wrist))
        if np.dot(back, body.segment(f'finger1-3.{s}')[1] - wrist) > 0:
            back = -back
        back = unit(across(back, along))
        to_hand = np.stack([np.cross(back, -along), back, -along])
        self.points = (body.points - wrist) @ to_hand.T
        self.side = s

        def segment(bone):
            a, b = body.segment(bone)
            return to_hand @ (a - wrist), to_hand @ (b - wrist)

        palm = np.array((0.0, -1.0, 0.0))
        little = segment(f'finger5-1.{s}')[0]
        fingers = {}
        for k, name in enumerate(FINGERS, 1):
            parts = [segment(f'finger{k}-{j}.{s}') for j in (1, 2, 3)]
            joints = [parts[0][0], parts[1][0], parts[2][0]]
            # The last joint to the very end of the finger, along the last bone.
            last = unit(parts[2][1] - parts[2][0])
            on = [i for i, w in body.weights[f'finger{k}-3.{s}'] if w > 0.5]
            joints.append(joints[2] + last * float(((self.points[on] - joints[2]) @ last).max()))
            d = [unit(joints[i + 1] - joints[i]) for i in range(3)]
            if name == 'thumb':
                towards = unit(across(little - joints[0], d[0]))
                lift = unit(across(palm, d[0]))
                bend = [unit(np.cross(d[i], across(little - joints[i + 1], d[i]))) for i in (1, 2)]
                fingers[name] = {
                    'joints': joints,
                    # Across the palm towards the little finger, and out from it.
                    'swing': unit(np.cross(d[0], towards)),
                    'lift': unit(np.cross(d[0], lift)),
                    'own': d[0],
                    # It rolls as it crosses, so that its pad comes to face the fingers'.
                    'twist': 0.5 if s == 'L' else -0.5,
                    'bend': bend,
                    'rest': [angle(d[0], d[1], bend[0]), angle(d[1], d[2], bend[1])],
                }
            else:
                meta = unit(joints[0] - segment(f'metacarpal{k - 1}.{s}')[0])
                bend = unit(np.cross(meta, unit(across(palm, meta))))
                towards = unit(across(little - joints[0], d[0])) if k < 5 else -unit(across(segment(f'finger4-1.{s}')[0] - joints[0], d[0]))
                side_line = unit(across(np.cross(d[0], towards), meta))
                fingers[name] = {
                    'joints': joints,
                    'bend': bend,
                    'side': side_line,
                    'rest': [angle(meta, d[0], bend), angle(d[0], d[1], bend), angle(d[1], d[2], bend)],
                }
        elbow = to_hand @ (body.joint(body.bones[f'lowerarm02.{s}']['head']) - wrist)
        self.rig = {'forearm': unit(elbow), 'fingers': fingers}

    def weighted(self, body):
        """Faces of the glove, and every point's share of each of the hand's bones."""
        s = self.side
        names = ['hand'] + [f'{name}{j}' for name in FINGERS for j in (1, 2, 3)]
        theirs = {f'wrist.{s}': 'hand', f'lowerarm01.{s}': 'hand', f'lowerarm02.{s}': 'hand'}
        theirs.update({f'metacarpal{k}.{s}': 'hand' for k in (1, 2, 3, 4)})
        theirs.update({f'finger{k}-{j}.{s}': f'{name}{j}' for k, name in enumerate(FINGERS, 1) for j in (1, 2, 3)})
        weight = np.zeros((len(self.points), len(names)))
        mine = np.zeros(len(self.points))
        for bone, ws in body.weights.items():
            if bone not in theirs:
                continue
            for i, w in ws:
                weight[i, names.index(theirs[bone])] += w
                if not bone.startswith('lowerarm'):
                    mine[i] += w
        faces = [f for f in body.faces if all(mine[i] > 0.35 for i in f)]
        return names, faces, weight


def plain(value):
    """The rig as it is written down."""
    if isinstance(value, dict):
        return {k: plain(v) for k, v in value.items()}
    if isinstance(value, (list, tuple, np.ndarray)):
        return [plain(v) for v in value]
    if isinstance(value, str):
        return value
    return round(float(value), 6)


def glove(body, side, triangles):
    """One glove at rest: its corners, triangles, shares of the bones, and what
    the paint wants to know (which side of its finger, and where it creases)."""
    hand = Hand(body, side)
    names, faces, weight = hand.weighted(body)
    used = sorted({i for f in faces for i in f})
    at = {i: n for n, i in enumerate(used)}
    points = hand.points[used]
    weight = weight[used]
    weight /= weight.sum(1)[:, None]

    mesh = bpy.data.meshes.new('hand')
    mesh.from_pydata(points.tolist(), [], [[at[i] for i in f] for f in faces])
    thing = bpy.data.objects.new('hand', mesh)
    bpy.context.collection.objects.link(thing)
    groups = [thing.vertex_groups.new(name=name) for name in names]
    for i, row in enumerate(weight):
        for k in np.nonzero(row)[0]:
            groups[k].add([i], float(row[k]), 'REPLACE')
    mesh.update()
    normals = [v.normal.copy() for v in mesh.vertices]
    for v, n in zip(mesh.vertices, normals):
        v.co += n * GLOVE
    less = thing.modifiers.new('less', 'DECIMATE')
    less.ratio = triangles / sum(len(f.vertices) - 2 for f in mesh.polygons)
    less.use_collapse_triangulate = True
    bpy.context.view_layer.update()
    made = bpy.data.meshes.new_from_object(thing.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    # One clean edge at the wrist, which the knit cuff goes on from. It is cut
    # after the glove is made light, so that nothing moves it again.
    cut = bmesh.new()
    cut.from_mesh(made)
    bmesh.ops.bisect_plane(cut, geom=[*cut.verts, *cut.edges, *cut.faces], plane_co=(0, 0, WRIST_CUT), plane_no=(0, 0, 1), clear_outer=True)
    bmesh.ops.triangulate(cut, faces=cut.faces)
    cut.to_mesh(made)
    cut.free()

    points = np.array([v.co for v in made.vertices])
    weight = np.zeros((len(points), len(names)))
    for v in made.vertices:
        for g in v.groups:
            weight[v.index, g.group] = g.weight
    # Four bones a corner at most.
    for row in weight:
        row[np.argsort(row)[:-4]] = 0
    weight /= weight.sum(1)[:, None]
    made_faces = [list(p.vertices) for p in made.polygons]
    bpy.data.objects.remove(thing)

    seam = np.zeros(len(points))
    crease = np.zeros(len(points))
    for i, p in enumerate(points):
        k = int(weight[i].argmax())
        out = np.array((0.0, 1.0, 0.0))
        if k == 0:
            rel, d = p, np.array((0.0, 0.0, -1.0))
        else:
            name, j = names[k][:-1], int(names[k][-1]) - 1
            finger = hand.rig['fingers'][name]
            a, b = finger['joints'][j], finger['joints'][j + 1]
            d = unit(b - a)
            rel = p - a
            if name == 'thumb':
                out = unit(np.array((0.0, 1.0, 0.0)) * 0.6 + unit(across(a, d)) * 0.8)
            if j or name == 'thumb':
                crease[i] = max(0.0, 1 - min(np.linalg.norm(p - finger['joints'][m]) for m in (1, 2)) / 0.014)
        r = across(rel, d)
        seam[i] = float(np.dot(r, out) / max(1e-6, np.linalg.norm(r)))
    return {'hand': hand, 'names': names, 'points': points, 'faces': made_faces, 'weight': weight, 'seam': seam, 'crease': crease}


def write_rig(body):
    out = {'about': 'Made by art/weapon.py from MakeHuman: see art/hand_rig.py. Do not edit.'}
    for side, key in (('L', 'left'), ('R', 'right')):
        out[key] = plain(Hand(body, side).rig)
    with open(hand_rig.RIG, 'w') as f:
        json.dump(out, f, separators=(',', ':'))
        f.write('\n')
