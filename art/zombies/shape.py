"""Step 1: the body, the hands, the boots and the bones, in full detail."""

import json
import math

import bpy
import numpy as np

from places import DATA, WORK

# --- Body ------------------------------------------------------------------
SHAPE = {}
for people, share in (('caucasian', 0.6), ('african', 0.2), ('asian', 0.2)):
    SHAPE[f'macrodetails/{people}-male-young'] = 0.55 * share
    SHAPE[f'macrodetails/{people}-male-old'] = 0.45 * share
for age, share in (('young', 0.55), ('old', 0.45)):
    SHAPE[f'macrodetails/universal-male-{age}-averagemuscle-minweight'] = 0.6 * share
    SHAPE[f'macrodetails/universal-male-{age}-averagemuscle-averageweight'] = 0.4 * share
SHAPE.update(
    {
        'cheek/l-cheek-inner-decr': 0.9,
        'cheek/r-cheek-inner-decr': 1,
        'cheek/l-cheek-volume-decr': 1,
        'cheek/r-cheek-volume-decr': 0.8,
        'cheek/l-cheek-bones-incr': 0.6,
        'cheek/r-cheek-bones-incr': 0.6,
        'eyes/l-eye-push1-in': 0.5,
        'eyes/r-eye-push1-in': 0.6,
        'eyes/l-eye-bag-incr': 0.7,
        'eyes/r-eye-bag-incr': 0.7,
        'head/head-fat-decr': 0.9,
        'head/head-age-incr': 0.7,
        'forehead/forehead-temple-decr': 0.7,
        'mouth/mouth-laugh-lines-in': 0.6,
        'nose/nose-hump-incr': 0.35,
        'nose/nose-width2-decr': 0.4,
        'neck/neck-scale-horiz-decr': 0.4,
        'neck/neck-scale-depth-decr': 0.3,
        'expression/units/caucasian/mouth-open': 0.42,
        'expression/units/caucasian/mouth-depression': 0.35,
        'expression/units/caucasian/eyebrows-left-down': 0.5,
        'expression/units/caucasian/eyebrows-right-down': 0.8,
        'expression/units/caucasian/eye-right-closure': 0.12,
        'expression/units/caucasian/eye-left-opened-up': 0.25,
        'expression/units/caucasian/neck-platysma': 0.7,
        'expression/units/caucasian/nose-left-elevation': 0.3,
    }
)


def base_mesh():
    points, faces, groups, group = [], [], [], None
    for line in open(f'{DATA}/3dobjs/base.obj'):
        word = line.split()
        if not word:
            continue
        if word[0] == 'v':
            points.append([float(x) for x in word[1:4]])
        elif word[0] == 'g':
            group = word[1]
        elif word[0] == 'f':
            faces.append([int(q.split('/')[0]) - 1 for q in word[1:]])
            groups.append(group)
    points = np.array(points)
    for name, share in SHAPE.items():
        for line in open(f'{DATA}/targets/{name}.target'):
            word = line.split()
            if len(word) == 4 and line[0] != '#':
                points[int(word[0])] += share * np.array([float(x) for x in word[1:]])
    # MakeHuman works in decimeters with Y up.
    return np.stack([points[:, 0], -points[:, 2], points[:, 1]], 1) * 0.1, faces, groups


BONES = {  # name: parent, joint it turns about, the MakeHuman bones it stands in for
    'hips': (None, 'root____head', ['root', 'pelvis.L', 'pelvis.R']),
    'belly': ('hips', 'spine05____tail', ['spine05', 'spine04']),
    'chest': ('belly', 'spine03____tail', ['spine03', 'spine02', 'spine01', 'breast.L', 'breast.R']),
    'neck': ('chest', 'neck01____head', ['neck01', 'neck02']),
    'head': ('neck', 'head____head', ['neck03', 'head', 'HEAD']),
    'jaw': ('head', 'jaw____head', ['JAW']),
}
for s in 'LR':
    BONES.update(
        {
            f'collar{s}': ('chest', f'clavicle.{s}____head', [f'clavicle.{s}', f'shoulder01.{s}']),
            f'arm{s}': (f'collar{s}', f'upperarm01.{s}____head', [f'upperarm01.{s}', f'upperarm02.{s}']),
            f'forearm{s}': (f'arm{s}', f'lowerarm01.{s}____head', [f'lowerarm01.{s}', f'lowerarm02.{s}']),
            f'hand{s}': (f'forearm{s}', f'wrist.{s}____head', [f'wrist.{s}', 'FINGERS' + s]),
            f'thigh{s}': ('hips', f'upperleg01.{s}____head', [f'upperleg01.{s}', f'upperleg02.{s}']),
            f'shin{s}': (f'thigh{s}', f'lowerleg01.{s}____head', [f'lowerleg01.{s}', f'lowerleg02.{s}']),
            f'foot{s}': (f'shin{s}', f'foot.{s}____head', [f'foot.{s}', 'TOES' + s]),
        }
    )
NAMES = list(BONES)


def skeleton(points):
    rig = json.load(open(f'{DATA}/rigs/default.mhskel'))
    rows = json.load(open(f'{DATA}/rigs/default_weights.mhw'))['weights']
    joint = lambda n: points[rig['joints'][n]].mean(0)
    stands = {b: n for n, (_, _, bs) in BONES.items() for b in bs}

    def ours(b):
        if b in stands:
            return stands[b]
        s = b[-1]
        if b.startswith(('finger', 'metacarpal')):
            return f'hand{s}'
        if b.startswith('toe'):
            return f'foot{s}'
        up = b
        while up:
            if up == 'jaw':
                return 'jaw'
            if up == 'head':
                return 'head'
            up = rig['bones'][up]['parent']
        raise ValueError(b)

    weight = np.zeros((len(points), len(NAMES)))
    for b, pairs in rows.items():
        k = NAMES.index(ours(b))
        for i, w in pairs:
            weight[i, k] += w
    fingers = {}
    for b, q in rig['bones'].items():
        if b.startswith('finger'):
            fingers[b] = (joint(q['head']), joint(q['tail']), q['parent'])
    return {n: joint(j) for n, (_, j, _) in BONES.items()}, weight, rows, fingers


def rotation(axis, angle):
    a = axis / np.linalg.norm(axis)
    c, s = math.cos(angle), math.sin(angle)
    x, y, z = a
    return np.array(
        [
            [c + x * x * (1 - c), x * y * (1 - c) - z * s, x * z * (1 - c) + y * s],
            [y * x * (1 - c) + z * s, c + y * y * (1 - c), y * z * (1 - c) - x * s],
            [z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c)],
        ]
    )


# How far each finger is bent, from the thumb on. They stay that way.
CURL = {'L': {1: 0.22, 2: 0.40, 3: 0.50, 4: 0.56, 5: 0.40}, 'R': {1: 0.30, 2: 0.52, 3: 0.38, 4: 0.60, 5: 0.68}}


def curl(points, rows, fingers):
    total = np.zeros(len(points))
    moved = np.zeros_like(points)
    for s in 'LR':
        side = 1 if s == 'L' else -1
        # The palm's sideways line, about which fingers close.
        across = fingers[f'finger2-1.{s}'][0] - fingers[f'finger5-1.{s}'][0]
        for finger in range(1, 6):
            turn = np.eye(3)
            at = np.zeros(3)
            for part in range(1, 4):
                b = f'finger{finger}-{part}.{s}'
                if b not in fingers:
                    continue
                head, tail, _ = fingers[b]
                axis = across if finger > 1 else np.cross(tail - head, across)
                angle = side * CURL[s][finger] * (1 if finger > 1 else 0.6) * (0.7 if part == 1 else 1)
                # On from where the part before it ended up.
                pivot = turn @ head + at
                turn = rotation(turn @ axis, angle) @ turn
                at = pivot - turn @ head
                for i, w in rows.get(b, []):
                    moved[i] += w * (turn @ points[i] + at)
                    total[i] += w
    return points * (1 - total[:, None]) + moved


def pick(points, faces, keep):
    used = np.unique(np.concatenate([faces[i] for i in keep]))
    to = {a: b for b, a in enumerate(used)}
    return used, points[used], [[to[a] for a in faces[i]] for i in keep]


def thing(name, co, fs):
    me = bpy.data.meshes.new(name)
    me.from_pydata(np.asarray(co, float).tolist(), [], [list(map(int, f)) for f in fs])
    me.update()
    for p in me.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    return o


def finer(o, levels, kind='CATMULL_CLARK'):
    bpy.context.view_layer.objects.active = o
    m = o.modifiers.new('s', 'SUBSURF')
    m.levels = levels
    m.subdivision_type = kind
    bpy.ops.object.modifier_apply(modifier='s')


def points_of(o):
    a = np.empty(len(o.data.vertices) * 3)
    o.data.vertices.foreach_get('co', a)
    return a.reshape(-1, 3)


def normals_of(o):
    a = np.empty(len(o.data.vertices) * 3)
    o.data.vertices.foreach_get('normal', a)
    return a.reshape(-1, 3)


def put(o, co):
    o.data.vertices.foreach_set('co', np.asarray(co).ravel())
    o.data.update()


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    points, faces, groups = base_mesh()
    joints, weight, rows, fingers = skeleton(points)
    straight = points
    points = curl(points, rows, fingers)
    G = lambda *names: [i for i, g in enumerate(groups) if g in names]
    used, co, fs = pick(points, faces, G('body', 'helper-l-eye', 'helper-r-eye', 'helper-upper-teeth', 'helper-lower-teeth', 'helper-tongue'))
    kind = {'body': 0, 'helper-l-eye': 1, 'helper-r-eye': 1, 'helper-upper-teeth': 2, 'helper-lower-teeth': 2, 'helper-tongue': 3}
    np.savez(f'{WORK}/skin0.npz', co=co, fs=np.array(fs), straight=straight[used], w=weight[used], kind=np.array([kind[groups[i]] for i in G(*kind)]))
    # MakeHuman's own clothes helper: a smooth body for cloth to lie on.
    used, co, fs = pick(points, faces, G('helper-tights'))
    tw = weight[used]
    np.savez(f'{WORK}/tights.npz', co=co, fs=np.array(fs), w=tw)
    json.dump({n: list(p) for n, p in joints.items()}, open(f'{WORK}/joints.json', 'w'))
    floor = co[:, 2].min()
    body = thing('body', co, fs)
    finer(body, 1)
    co1 = points_of(body)
    n1 = normals_of(body)
    lower = [tuple(p.vertices) for p in body.data.polygons if co1[list(p.vertices)][:, 2].mean() < floor + 0.24]
    u = np.unique(np.concatenate(lower))
    to = {a: b for b, a in enumerate(u)}
    boots = thing('boots', co1[u] + n1[u] * 0.007, [[to[a] for a in f] for f in lower])
    finer(boots, 1)
    b = points_of(boots)
    n = normals_of(boots)
    # A round toe cap and a flat sole.
    sole = floor - 0.022
    h = b[:, 2] - floor
    b += n * (0.004 * smooth(0.05, 0.0, h))[:, None]
    b[:, 2] = np.where(h < 0.012, sole + np.clip(h + 0.012, 0, 0.024) * 0.2, b[:, 2])
    put(boots, b)
    np.savez(f'{WORK}/boots0.npz', co=b, fs=np.array([list(p.vertices) for p in boots.data.polygons]))
