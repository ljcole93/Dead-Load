"""Step 8: a much lighter copy of the body, for the dead who are not near.

It keeps the bones in the same order and the flattened surface where it was, so
the game can hang it on the same skeleton under the same pictures. It works from
the finished zombie.glb alone, so it can also be run by itself:

    python art/zombies/far.py
"""

import json
import os
import struct

import bpy
import numpy as np

MODELS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../src/assets/models')
NEAR, FAR = os.path.join(MODELS, 'zombie.glb'), os.path.join(MODELS, 'zombie-far.glb')
TRIANGLES = 600

TYPES = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5126: np.float32}
WIDTHS = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def read():
    """The body's description, and a way to get at its numbers."""
    raw = open(NEAR, 'rb').read()
    size = struct.unpack_from('<I', raw, 12)[0]
    doc = json.loads(raw[20 : 20 + size])
    blob = raw[28 + size :]

    def get(index):
        a = doc['accessors'][index]
        view = doc['bufferViews'][a['bufferView']]
        kind, width = TYPES[a['componentType']], WIDTHS[a['type']]
        step = view.get('byteStride', width * np.dtype(kind).itemsize) // np.dtype(kind).itemsize
        flat = np.frombuffer(blob, kind, (a['count'] - 1) * step + width, view.get('byteOffset', 0))
        out = flat[np.arange(a['count'])[:, None] * step + np.arange(width)]
        return out / np.iinfo(kind).max if a.get('normalized') else out.astype(float)

    return doc, get


def thinned(doc, get):
    """The body with as few triangles as asked for: points, surface places, shading, weights and corners."""
    primitive = doc['meshes'][0]['primitives'][0]
    at = {name: get(i) for name, i in primitive['attributes'].items()}
    faces = get(primitive['indices']).astype(int).reshape(-1, 3)
    # Points are split along the seams of the flattened surface. Joined up again,
    # so that thinning doesn't open holes there.
    _, first, weld = np.unique(np.round(at['POSITION'], 5), axis=0, return_index=True, return_inverse=True)
    weld = weld.ravel()

    bpy.ops.wm.read_factory_settings(use_empty=True)
    mesh = bpy.data.meshes.new('far')
    mesh.from_pydata(at['POSITION'][first].tolist(), [], weld[faces].tolist())
    body = bpy.data.objects.new('far', mesh)
    bpy.context.collection.objects.link(body)
    mesh.uv_layers.new(name='uv').data.foreach_set('uv', at['TEXCOORD_0'][faces].astype(np.float32).ravel())
    mesh.attributes.new('dark', 'FLOAT', 'POINT').data.foreach_set('value', at['COLOR_0'][first, 3].astype(np.float32))
    joints = len(doc['skins'][0]['joints'])
    weight = np.zeros((len(first), joints))
    for k in range(4):
        np.add.at(weight, (np.arange(len(first)), at['JOINTS_0'][first, k].astype(int)), at['WEIGHTS_0'][first, k])
    groups = [body.vertex_groups.new(name=str(j)) for j in range(joints)]
    for i, j in zip(*np.nonzero(weight)):
        groups[j].add([int(i)], float(weight[i, j]), 'REPLACE')

    bpy.context.view_layer.objects.active = body
    decimate = body.modifiers.new('d', 'DECIMATE')
    decimate.use_collapse_triangulate = True
    decimate.ratio = TRIANGLES / len(faces)
    bpy.ops.object.modifier_apply(modifier='d')
    mesh = body.data
    mesh.calc_loop_triangles()

    points = np.array([v.co for v in mesh.vertices])
    normals = np.array([v.normal for v in mesh.vertices])
    uv = np.array([d.uv for d in mesh.uv_layers[0].data])
    dark = np.array([d.value for d in mesh.attributes['dark'].data])
    weight = np.zeros((len(points), joints))
    for i, v in enumerate(mesh.vertices):
        for g in v.groups:
            weight[i, g.group] = g.weight
    keys, src, places = {}, [], []
    index = []
    for triangle in mesh.loop_triangles:
        for vertex, loop in zip(triangle.vertices, triangle.loops):
            key = (vertex, *np.round(uv[loop], 5))
            if key not in keys:
                keys[key] = len(keys)
                src.append(vertex)
                places.append(uv[loop])
            index.append(keys[key])
    src = np.array(src)
    top = np.argsort(-weight[src], 1)[:, :4]
    share = np.take_along_axis(weight[src], top, 1)
    share /= np.maximum(share.sum(1), 1e-9)[:, None]
    share = np.floor(share * 255 + 0.5).astype(int)
    share[:, 0] += 255 - share.sum(1)
    top[share == 0] = 0
    return points[src], normals[src], np.array(places), dark[src], top, share, np.array(index)


def main():
    doc, get = read()
    points, normals, places, dark, bones, share, index = thinned(doc, get)
    blob = bytearray()
    views, accessors = [], []

    def add(a, kind, target=None, norm=False, ends=False):
        while len(blob) % 4:
            blob.append(0)
        view = {'buffer': 0, 'byteOffset': len(blob), 'byteLength': a.nbytes}
        if target:
            view['target'] = target
        views.append(view)
        blob.extend(a.tobytes())
        q = {'bufferView': len(views) - 1, 'componentType': next(c for c, t in TYPES.items() if t == a.dtype), 'count': len(a), 'type': kind}
        if norm:
            q['normalized'] = True
        if ends:
            q['min'], q['max'] = a.min(0).tolist(), a.max(0).tolist()
        accessors.append(q)
        return len(accessors) - 1

    padded = np.zeros((len(points), 4), np.int8)
    padded[:, :3] = np.round(normals * 127)
    color = np.full((len(points), 4), 255, np.uint8)
    color[:, 3] = np.round(dark.clip(0, 1) * 255)
    at = {'POSITION': add(points.astype(np.float32), 'VEC3', 34962, ends=True)}
    at['NORMAL'] = add(padded, 'VEC3', 34962, True)
    views[-1]['byteStride'] = 4
    at['TEXCOORD_0'] = add(np.round(places.clip(0, 1) * 65535).astype(np.uint16), 'VEC2', 34962, True)
    at['JOINTS_0'] = add(bones.astype(np.uint8), 'VEC4', 34962)
    at['WEIGHTS_0'] = add(share.astype(np.uint8), 'VEC4', 34962, True)
    at['COLOR_0'] = add(color, 'VEC4', 34962, True)
    corners = add(index.astype(np.uint16), 'SCALAR', 34963)
    # The same bones as the near body's, so that either fits the one skeleton.
    skin = dict(doc['skins'][0])
    skin['inverseBindMatrices'] = add(get(skin['inverseBindMatrices']).astype(np.float32), 'MAT4')
    while len(blob) % 4:
        blob.append(0)
    out = {
        'asset': doc['asset'],
        'extensionsUsed': doc['extensionsUsed'],
        'extensionsRequired': doc['extensionsRequired'],
        'scene': 0,
        'scenes': doc['scenes'],
        'nodes': doc['nodes'],
        'meshes': [{'name': 'zombie', 'primitives': [{'attributes': at, 'indices': corners, 'material': 0}]}],
        'skins': [skin],
        'materials': doc['materials'],
        'accessors': accessors,
        'bufferViews': views,
        'buffers': [{'byteLength': len(blob)}],
    }
    js = json.dumps(out, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    open(FAR, 'wb').write(
        struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(blob))
        + struct.pack('<II', len(js), 0x4E4F534A)
        + js
        + struct.pack('<II', len(blob), 0x004E4942)
        + blob
    )
    print(f'{len(index) // 3} triangles, {len(points)} vertices, {os.path.getsize(FAR):,} bytes')


if __name__ == '__main__':
    main()
