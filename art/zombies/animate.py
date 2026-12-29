"""Writes the movements into the finished body.

export.py runs this as its last part, so that the movements can also be changed
by themselves, without making the body and its pictures again:

    python art/zombies/animate.py

Needs bpy and numpy. It reads where the bones are from zombie.glb, so the body,
its weights and its pictures stay just as they are.
"""

import json
import os
import struct
import sys
import tempfile

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
MODEL = os.path.join(HERE, '../../src/assets/models/zombie.glb')
# From the middle of him down to the ground.
SOLE = 0.847

TYPES = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5126: np.float32}
WIDTHS = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

# glTF has Y up. These take a point there and back.
up = lambda a: np.stack([a[..., 0], a[..., 2], -a[..., 1]], -1)
back = lambda a: np.stack([a[..., 0], -a[..., 2], a[..., 1]], -1)


def read():
    raw = open(MODEL, 'rb').read()
    size = struct.unpack_from('<I', raw, 12)[0]
    return json.loads(raw[20 : 20 + size]), raw[28 + size :]


def numbers(doc, blob, index):
    a = doc['accessors'][index]
    view = doc['bufferViews'][a['bufferView']]
    kind, width = TYPES[a['componentType']], WIDTHS[a['type']]
    step = view.get('byteStride', width * np.dtype(kind).itemsize) // np.dtype(kind).itemsize
    flat = np.frombuffer(blob, kind, (a['count'] - 1) * step + width, view.get('byteOffset', 0))
    out = flat[np.arange(a['count'])[:, None] * step + np.arange(width)]
    return out / np.iinfo(kind).max if a.get('normalized') else out.astype(float)


def joints(doc):
    """Where each bone turns, from the middle of him, as moves.py has it."""
    names = [doc['nodes'][j]['name'] for j in doc['skins'][0]['joints']]
    at = {}

    def place(node, above):
        here = above + back(np.array(doc['nodes'][node]['translation']))
        at[doc['nodes'][node]['name']] = here
        for child in doc['nodes'][node].get('children', []):
            place(child, here)

    place(0, np.array([0, 0, -SOLE]))
    return names, at


def to_q(m):
    q = (
        np.array(
            [1 + m[0, 0] + m[1, 1] + m[2, 2], 1 + m[0, 0] - m[1, 1] - m[2, 2], 1 - m[0, 0] + m[1, 1] - m[2, 2], 1 - m[0, 0] - m[1, 1] + m[2, 2]]
        ).clip(0)
        ** 0.5
        / 2
    )
    k = int(q.argmax())
    q[1:] *= [np.sign(m[2, 1] - m[1, 2]) or 1, np.sign(m[0, 2] - m[2, 0]) or 1, np.sign(m[1, 0] - m[0, 1]) or 1]
    if k:  # the biggest part is sure, so take the rest from it
        i = k - 1
        j, l = (i + 1) % 3, (i + 2) % 3
        s = 2 * q[k]
        v = np.zeros(4)
        v[k] = abs(q[k])
        v[0] = (m[l, j] - m[j, l]) / (2 * s)
        v[1 + j] = (m[j, i] + m[i, j]) / (2 * s)
        v[1 + l] = (m[l, i] + m[i, l]) / (2 * s)
        q = v
    return q / np.linalg.norm(q)


def main():
    doc, blob = read()
    names, J = joints(doc)
    # moves.py reads these from the folder the body was made in.
    work = tempfile.mkdtemp()
    json.dump({n: list(p) for n, p in J.items()}, open(f'{work}/joints.json', 'w'))
    sys.argv = [sys.argv[0], work, work]
    import moves

    at = doc['meshes'][0]['primitives'][0]['attributes']
    points = back(numbers(doc, blob, at['POSITION'])) - np.array([0, 0, SOLE])
    bone = numbers(doc, blob, at['JOINTS_0']).astype(int)
    share = numbers(doc, blob, at['WEIGHTS_0'])

    def lowest(p):
        """How far the lowest point of the body is above the floor."""
        turns = np.array([p.world(n) for n in names])
        to = np.array([p.at(n) for n in names])
        of = np.array([J[n] for n in names])
        moved = np.einsum('vkij,vkj->vki', turns[bone], points[:, None] - of[bone]) + to[bone]
        return (moved[:, :, 2] * share).sum(1).min() + SOLE

    # Keep all but the old movements, and pack that afresh.
    kept = {i for m in doc['meshes'] for q in m['primitives'] for i in [*q['attributes'].values(), q['indices']]}
    kept.add(doc['skins'][0]['inverseBindMatrices'])
    out = bytearray()
    views, accessors, moved = [], [], {}
    for old in sorted(kept):
        a = dict(doc['accessors'][old])
        view = dict(doc['bufferViews'][a['bufferView']])
        start = view.get('byteOffset', 0)
        while len(out) % 4:
            out.append(0)
        view['byteOffset'] = len(out)
        out.extend(blob[start : start + view['byteLength']])
        a['bufferView'] = len(views)
        views.append(view)
        moved[old] = len(accessors)
        accessors.append(a)
    for mesh in doc['meshes']:
        for q in mesh['primitives']:
            q['attributes'] = {k: moved[v] for k, v in q['attributes'].items()}
            q['indices'] = moved[q['indices']]
    doc['skins'][0]['inverseBindMatrices'] = moved[doc['skins'][0]['inverseBindMatrices']]

    def add(a, kind, norm=False, ends=False):
        while len(out) % 4:
            out.append(0)
        views.append({'buffer': 0, 'byteOffset': len(out), 'byteLength': a.nbytes})
        out.extend(a.tobytes())
        q = {'bufferView': len(views) - 1, 'componentType': {'f': 5126, 'h': 5122}[a.dtype.char], 'count': len(a), 'type': kind}
        if norm:
            q['normalized'] = True
        if ends:
            q['min'], q['max'] = np.atleast_1d(a.min(0)).tolist(), np.atleast_1d(a.max(0)).tolist()
        accessors.append(q)
        return len(accessors) - 1

    turnup = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0.0]])
    clips = []
    for name, (f, seconds, count, loop) in moves.CLIPS.items():
        poses = [f(k / count) for k in range(count)]
        poses.append(poses[0] if loop else f(1))
        if name in ('Fall', 'Down'):
            # Nothing sinks into the floor, and once it has landed it lies on it.
            for k, p in enumerate(poses):
                low = lowest(p)
                gone = k / count if name == 'Fall' else 1
                if gone >= moves.LANDS:
                    bounce = 0.05 * max(0, np.sin(np.pi * (gone - moves.LANDS) / 0.2)) if gone < moves.LANDS + 0.2 else 0
                    p.lift = p.lift + np.array([0, 0, bounce - low])
                elif low < 0:
                    p.lift = p.lift - np.array([0, 0, low])
        when = add(np.linspace(0, seconds, count + 1).astype('f'), 'SCALAR', ends=True)
        channels, samplers = [], []

        def track(node, path, values):
            samplers.append({'input': when, 'output': values, 'interpolation': 'LINEAR'})
            channels.append({'sampler': len(samplers) - 1, 'target': {'node': node, 'path': path}})

        for i, b in enumerate(names):
            qs = []
            for p in poses:
                g = to_q(turnup @ p.local[b] @ turnup.T)
                g = np.array([g[1], g[2], g[3], g[0]])
                qs.append(-g if qs and g @ qs[-1] < 0 else g)
            track(i, 'rotation', add(np.round(np.array(qs) * 32767).astype(np.int16), 'VEC4', norm=True))
        hips = J['hips'] + np.array([0, 0, SOLE])
        track(0, 'translation', add(np.array([up(hips + p.lift) for p in poses]).astype('f'), 'VEC3'))
        clips.append({'name': name, 'channels': channels, 'samplers': samplers})

    while len(out) % 4:
        out.append(0)
    doc.update({'animations': clips, 'accessors': accessors, 'bufferViews': views, 'buffers': [{'byteLength': len(out)}]})
    js = json.dumps(doc, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    open(MODEL, 'wb').write(
        struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(out))
        + struct.pack('<II', len(js), 0x4E4F534A)
        + js
        + struct.pack('<II', len(out), 0x004E4942)
        + out
    )
    print(f'{len(clips)} movements, {os.path.getsize(MODEL):,} bytes')


if __name__ == '__main__':
    main()
