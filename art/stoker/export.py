"""Step 7: bones, two animations and two pictures, in one small file."""

import io
import json
import math
import os
import struct

import numpy as np
from mathutils import Vector
from PIL import Image

from places import OUT, WORK
from detail import tri, vertex_normals
from light import bary, nearest, tree
from moves import CLIPS, J
from shape import BONES, NAMES, smooth

# From the middle of him down to the ground.
SOLE = 0.847
COLOR_QUALITY, NORMAL_QUALITY = 74, 78
PARENT = [-1 if BONES[n][0] is None else NAMES.index(BONES[n][0]) for n in NAMES]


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


def weights():
    d = np.load(f'{WORK}/low.npz')
    co, fs, who = d['co'], d['fs'], d['who']
    names = list(d['names'])
    h = np.load(f'{WORK}/high.npz')

    def carry(points, mesh):
        q = np.load(f'{WORK}/{mesh}.npz')
        f4 = q['fs']
        f = tri(f4.tolist())
        i, at = nearest(tree(q['co'], f), points)
        return (q['w'][f[i]] * bary(q['co'], f, i, at)[:, :, None]).sum(1)

    w = np.zeros((len(co), len(NAMES)))
    part_ = np.zeros(len(co), int)
    part_[fs.ravel()] = np.repeat(who, 3)
    is_ = lambda *n: np.isin(part_, [names.index(x) for x in n])
    m = is_('head', 'eyes', 'teeth', 'handL', 'handR')
    w[m] = carry(co[m], 'skin0')
    m = is_('shirt', 'collar', 'trousers')
    i, at = nearest(tree(h['gco'], h['gfs']), co[m])
    w[m] = carry((h['grest'][h['gfs'][i]] * bary(h['gco'], h['gfs'], i, at)[:, :, None]).sum(1), 'tights')
    m = is_('boots')
    w[m] = 0
    for s, k in (('L', 1), ('R', -1)):
        q = m & (co[:, 0] * k > 0)
        shin = smooth(J['foot' + s][2] + 0.015, J['foot' + s][2] + 0.10, co[q][:, 2])
        w[np.ix_(q, [NAMES.index('foot' + s), NAMES.index('shin' + s)])] = np.stack([1 - shin, shin], 1)
    m = is_('eyes')
    w[m] = 0
    w[m, NAMES.index('head')] = 1
    e = np.concatenate([fs[:, [0, 1]], fs[:, [1, 2]], fs[:, [2, 0]]])
    e = np.concatenate([e, e[:, ::-1]])
    k = np.bincount(e[:, 0], minlength=len(co)).clip(1)[:, None]
    m = is_('shirt', 'trousers')
    for _ in range(2):  # loose cloth gives a little everywhere
        b = np.zeros_like(w)
        np.add.at(b, e[:, 0], w[e[:, 1]])
        w[m] = (0.6 * w + 0.4 * b / k)[m]
    top = np.argsort(-w, 1)[:, :4]
    v = np.take_along_axis(w, top, 1)
    v /= v.sum(1)[:, None]
    u = np.floor(v * 255 + 0.5).astype(int)
    u[:, 0] += 255 - u.sum(1)
    top[u == 0] = 0
    return top.astype(np.uint8), u.astype(np.uint8)


def shut(co, fs):
    """Contact shading: how much of each point is hemmed in by the body itself."""
    t = tree(co, fs)
    n = vertex_normals(co, fs)
    out = []
    K = 48
    for p, q in zip(co, n):
        q = Vector(q)
        a = q.orthogonal().normalized()
        b = q.cross(a)
        s = 0
        for i in range(K):
            up = (1 - (i + 0.5) / K) ** 0.5
            r = (1 - up * up) ** 0.5
            g = 2.399963 * i
            hit = t.ray_cast(Vector(p) + q * 0.006, a * (r * math.cos(g)) + b * (r * math.sin(g)) + q * up, 0.4)
            if hit[0] is not None:
                s += 1 - hit[3] / 0.4
        out.append(1 - s / K)
    return np.array(out)


def main():
    d = np.load(f'{WORK}/low.npz')
    co, fs = d['co'], d['fs']
    uv = np.load(f'{WORK}/flat.npz')['uv']
    bone, share = weights()
    n = vertex_normals(co, fs)
    dark = shut(co, fs)
    keys = {}
    index = np.empty(fs.shape, int)
    src = []
    U = []
    for i in range(len(fs)):
        for c in range(3):
            k = (int(fs[i, c]), *np.round(uv[i, c], 5))
            if k not in keys:
                keys[k] = len(keys)
                src.append(fs[i, c])
                U.append(uv[i, c])
            index[i, c] = keys[k]
    src = np.array(src)
    up = lambda a: np.stack([a[..., 0], a[..., 2], -a[..., 1]], -1)  # glTF has Y up
    blob = bytearray()
    views = []
    acc = []

    def add(a, kind, target=None, norm=False, ends=False):
        while len(blob) % 4:
            blob.append(0)
        v = {'buffer': 0, 'byteOffset': len(blob), 'byteLength': a.nbytes}
        if target:
            v['target'] = target
        views.append(v)
        blob.extend(a.tobytes())
        q = {
            'bufferView': len(views) - 1,
            'componentType': {'f': 5126, 'B': 5121, 'b': 5120, 'H': 5123, 'h': 5122}[a.dtype.char],
            'count': len(a),
            'type': kind,
        }
        if norm:
            q['normalized'] = True
        if ends:
            q['min'] = np.atleast_1d(a.min(0)).tolist()
            q['max'] = np.atleast_1d(a.max(0)).tolist()
        acc.append(q)
        return len(acc) - 1

    base = np.array([0, 0, SOLE])
    pos = up(co[src] + base).astype('f')
    nn = np.zeros((len(src), 4), np.int8)
    nn[:, :3] = np.round(up(n[src]) * 127)
    at = {'POSITION': add(pos, 'VEC3', 34962, ends=True)}
    q = add(nn, 'VEC3', 34962, True)
    views[-1]['byteStride'] = 4
    at['NORMAL'] = q
    at['TEXCOORD_0'] = add(np.round(np.array(U) * 65535).astype(np.uint16), 'VEC2', 34962, True)
    at['JOINTS_0'] = add(bone[src], 'VEC4', 34962)
    at['WEIGHTS_0'] = add(share[src], 'VEC4', 34962, True)
    col = np.full((len(src), 4), 255, np.uint8)
    col[:, 3] = np.round(dark[src] * 255)
    at['COLOR_0'] = add(col, 'VEC4', 34962, True)
    idx = add(index.astype(np.uint16).ravel(), 'SCALAR', 34963)
    inv = np.tile(np.eye(4, dtype='f'), (len(NAMES), 1, 1))
    for i, b in enumerate(NAMES):
        inv[i, 3, :3] = -up(J[b] + base)
    inv = add(inv.reshape(-1, 16), 'MAT4')
    turnup = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0.0]])
    nodes = [{'name': b, 'translation': up(J[b] + base if PARENT[i] < 0 else J[b] - J[NAMES[PARENT[i]]]).tolist()} for i, b in enumerate(NAMES)]
    for i in range(len(NAMES)):
        kids = [k for k in range(len(NAMES)) if PARENT[k] == i]
        if kids:
            nodes[i]['children'] = kids
    nodes += [{'name': 'zombie-stoker', 'mesh': 0, 'skin': 0}, {'name': 'rig', 'children': [0, len(NAMES)]}]
    clips = []
    for name, (f, long_, count) in CLIPS.items():
        poses = [f(k / count) for k in range(count)]
        poses.append(poses[0])
        time_ = add(np.linspace(0, long_, count + 1).astype('f'), 'SCALAR', ends=True)
        ch, sa = [], []

        def track(node, path, a):
            sa.append({'input': time_, 'output': a, 'interpolation': 'LINEAR'})
            ch.append({'sampler': len(sa) - 1, 'target': {'node': node, 'path': path}})

        for i, b in enumerate(NAMES):
            qs = []
            for p in poses:
                g = to_q(turnup @ p.local[b] @ turnup.T)
                g = np.array([g[1], g[2], g[3], g[0]])
                qs.append(-g if qs and g @ qs[-1] < 0 else g)
            track(i, 'rotation', add(np.round(np.array(qs) * 32767).astype(np.int16), 'VEC4', norm=True))
        track(0, 'translation', add(np.array([up(J['hips'] + base + p.lift) for p in poses]).astype('f'), 'VEC3'))
        clips.append({'name': name, 'channels': ch, 'samplers': sa})
    images = []
    for f, q in (('color.png', COLOR_QUALITY), ('normal.png', NORMAL_QUALITY)):
        o = io.BytesIO()
        Image.open(f'{WORK}/{f}').save(o, 'WEBP', quality=q, method=6)
        while len(blob) % 4:
            blob.append(0)
        views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': o.tell()})
        blob.extend(o.getvalue())
        images.append({'bufferView': len(views) - 1, 'mimeType': 'image/webp', 'name': f[:-4]})
    doc = {
        'asset': {'version': '2.0', 'generator': 'art/stoker'},
        'extensionsUsed': ['EXT_texture_webp', 'KHR_mesh_quantization'],
        'extensionsRequired': ['EXT_texture_webp', 'KHR_mesh_quantization'],
        'scene': 0,
        'scenes': [{'nodes': [len(NAMES) + 1]}],
        'nodes': nodes,
        'meshes': [{'name': 'zombie-stoker', 'primitives': [{'attributes': at, 'indices': idx, 'material': 0}]}],
        'skins': [{'joints': list(range(len(NAMES))), 'inverseBindMatrices': inv, 'skeleton': 0}],
        'materials': [
            {
                'name': 'skin',
                'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0, 'roughnessFactor': 0.85},
                'normalTexture': {'index': 1},
            }
        ],
        'textures': [
            {'sampler': 0, 'extensions': {'EXT_texture_webp': {'source': 0}}},
            {'sampler': 0, 'extensions': {'EXT_texture_webp': {'source': 1}}},
        ],
        'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071}],
        'images': images,
        'animations': clips,
        'accessors': acc,
        'bufferViews': views,
        'buffers': [{'byteLength': 0}],
    }
    while len(blob) % 4:
        blob.append(0)
    doc['buffers'][0]['byteLength'] = len(blob)
    js = json.dumps(doc, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    open(OUT, 'wb').write(
        struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(blob))
        + struct.pack('<II', len(js), 0x4E4F534A)
        + js
        + struct.pack('<II', len(blob), 0x004E4942)
        + blob
    )
    print(f'{len(fs)} triangles, {len(src)} vertices, {len(NAMES)} bones, {os.path.getsize(OUT):,} bytes')
