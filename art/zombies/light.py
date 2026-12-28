"""Step 4: thins everything out to what the phone draws."""

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from places import WORK
from detail import tri, vertex_normals
from shape import points_of, smooth, thing


def tree(co, fs):
    return BVHTree.FromPolygons(co.tolist(), fs.tolist())


def nearest(t, ps):
    idx = np.empty(len(ps), int)
    at = np.empty((len(ps), 3))
    for i, p in enumerate(ps):
        q, _, k, _ = t.find_nearest(Vector(p))
        idx[i] = k
        at[i] = q
    return idx, at


def bary(co, fs, idx, at):
    a, b, c = (co[fs[idx, k]] for k in range(3))
    u, v, w = b - a, c - a, at - a
    d00, d01, d11, d20, d21 = ((x * y).sum(1) for x, y in ((u, u), (u, v), (v, v), (w, u), (w, v)))
    d = np.maximum(d00 * d11 - d01**2, 1e-18)
    y = (d11 * d20 - d01 * d21) / d
    z = (d00 * d21 - d01 * d20) / d
    r = np.clip(np.stack([1 - y - z, y, z], 1), 0, 1)
    return r / r.sum(1)[:, None]


def thin(co, fs, count, care=None, strength=1.0, weld=0):
    o = thing('t', co, fs.tolist())
    bpy.context.view_layer.objects.active = o
    if weld:
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=weld)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        bm.to_mesh(o.data)
        bm.free()
    m = o.modifiers.new('d', 'DECIMATE')
    m.use_collapse_triangulate = True
    if care is not None:
        g = o.vertex_groups.new(name='care')
        c = 1 - 0.85 * care(points_of(o))  # nothing may be 0, which would freeze it
        for i, w in enumerate(c):
            g.add([i], float(w), 'REPLACE')
        m.vertex_group = 'care'
        m.vertex_group_factor = strength
    lo, hi = 0, 1
    for _ in range(12):
        m.ratio = (lo + hi) / 2
        e = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
        k = sum(len(p.vertices) - 2 for p in e.data.polygons)
        if k > count:
            hi = m.ratio
        else:
            lo = m.ratio
    m.ratio = lo
    bpy.ops.object.modifier_apply(modifier='d')
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.delete(bm, geom=[x for x in bm.verts if not x.link_faces], context='VERTS')
    bm.to_mesh(o.data)
    bm.free()
    out = points_of(o), np.array([list(p.vertices) for p in o.data.polygons])
    bpy.data.objects.remove(o)
    return out


def part(co, fs, keep):
    f = fs[keep(co[fs].mean(1))]
    u, i = np.unique(f, return_inverse=True)
    return co[u], i.reshape(-1, 3)


# Triangles for each part. The zombie this one replaced had 2,999.
COUNT = {'head': 888, 'handL': 185, 'handR': 215, 'shirt': 548, 'collar': 138, 'trousers': 286, 'boots': 176}


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    h = np.load(f'{WORK}/high.npz')
    sco, sfs, skind = h['sco'], h['sfs'], h['skind']
    gco, gfs = h['gco'], h['gfs']
    parts = {}
    # --- head: from the crown to under the collar
    top = lambda c: (c[:, 2] > 0.40) & (abs(c[:, 0]) < 0.115) & ((c[:, 2] > 0.6) | (c[:, 1] < -0.0))
    c, f = part(sco, sfs[skind == 0], lambda c: top(c) | ((c[:, 2] > 0.6) & (abs(c[:, 0]) < 0.115)))
    # The back of the mouth is brought forward, close behind the lips.
    lips = c[(abs(c[:, 0]) < 0.01) & (c[:, 2] > 0.70) & (c[:, 2] < 0.75)][:, 1].min()
    front = BVHTree.FromPolygons(c.tolist(), f.tolist())
    n = vertex_normals(c, f)
    pocket = np.zeros(len(c), bool)
    ways = [np.array(w) / np.linalg.norm(w) for w in np.random.default_rng(1).normal(0, 1, (60, 3))]
    for i in np.where((abs(c[:, 0]) < 0.06) & (c[:, 2] > 0.69) & (c[:, 2] < 0.75) & (c[:, 1] > lips + 0.010) & (c[:, 1] < 0.02))[0]:
        # inside: nearly every way out from it is shut
        look = [w for w in ways if w @ n[i] > 0.15]
        p = Vector(c[i]) + Vector(n[i]) * 0.0006
        pocket[i] = np.mean([front.ray_cast(p, Vector(w), 0.12)[0] is not None for w in look]) > 0.8
    ahead = [front.ray_cast(Vector((p[0], -1, p[2])), Vector((0, 1, 0)))[0] for p in c[pocket]]
    seen = np.array([a is not None and a[1] < lips + 0.05 for a in ahead])
    inner = c[pocket]
    bend = np.polyfit(inner[seen, 0] ** 2, [a[1] for a, k in zip(ahead, seen) if k], 1)
    c[pocket, 1] = np.maximum(np.polyval(bend, inner[:, 0] ** 2), lips) + 0.013 + 0.12 * np.maximum(inner[:, 1] - lips - 0.013, 0)
    face = lambda p: np.clip(
        0.25
        + 0.35 * smooth(0.75, 0.80, p[:, 2])
        + 0.75 * smooth(0.02, -0.06, p[:, 1]) * smooth(0.68, 0.72, p[:, 2]) * (1 - 0.45 * smooth(0.815, 0.835, p[:, 2])),
        0,
        1,
    )
    parts['head'] = thin(c, f, COUNT['head'] - 56, face, 1.0, weld=0.0002)
    e, g = part(sco, sfs[skind == 1], lambda c: c[:, 1] < -0.124)
    parts['eyes'] = thin(e, g, 28)
    e, g = part(sco, sfs[skind == 2], lambda c: (c[:, 1] < -0.112) & (abs(c[:, 0]) < 0.03))
    parts['teeth'] = thin(e, g, 20)
    for s, k, from_ in (('L', 1, 0.40), ('R', -1, 0.335)):
        c, f = part(sco, sfs, lambda c, k=k: c[:, 0] * k > from_)
        parts['hand' + s] = thin(c, f, COUNT['hand' + s])
    zone = h['gzone'][gfs].max(1)
    own = lambda *z: part(gco, gfs[np.isin(zone, z)], lambda c: c[:, 2] > -9)
    parts['shirt'] = thin(*own(0, 2), COUNT['shirt'], lambda p: np.clip(0.45 + 0.3 * smooth(0.35, 0.5, p[:, 2]), 0, 1), 1.0, weld=0.0003)
    parts['collar'] = thin(*own(1, 6), COUNT['collar'], weld=0.0003)
    c, f = own(3, 5)
    parts['trousers'] = thin(*part(c, f, lambda c: c[:, 2] < 0.105), COUNT['trousers'], weld=0.0003)
    b = np.load(f'{WORK}/boots0.npz')
    bf = tri(b['fs'])
    floor = b['co'][:, 2].min()
    c, f = part(b['co'], bf, lambda c: c[:, 2] < floor + 0.15)
    parts['boots'] = thin(c, f, COUNT['boots'], weld=0.0003)
    # What is tucked under something else keeps well clear of it.
    for n, deep in (
        ('trousers', lambda c: 0.018 * smooth(-0.05, 0.01, c[:, 2])),
        ('boots', lambda c: 0.010 * smooth(floor + 0.085, floor + 0.115, c[:, 2])),
    ):
        c, f = parts[n]
        parts[n] = (c - vertex_normals(c, f) * deep(c)[:, None], f)
    CO, FS, WHO = [], [], []
    at = 0
    for i, (n, (c, f)) in enumerate(parts.items()):
        CO.append(c)
        FS.append(f + at)
        WHO.append(np.full(len(f), i))
        at += len(c)
    co, fs, who = np.concatenate(CO), np.concatenate(FS), np.concatenate(WHO)
    np.savez(f'{WORK}/low.npz', co=co, fs=fs, who=who, names=np.array(list(parts)), bend=bend)
