"""Step 3: finishes the clothes with a collar, hems and a lining, and joins everything in full detail."""

import bmesh
import bpy
import numpy as np

from places import WORK
from shape import finer, points_of, smooth, thing

rng = np.random.default_rng(7)
# What a point of the clothes belongs to.
SHIRT, COLLAR, CUFF, TROUSERS, TURNUP, LINING = 0, 1, 2, 3, 5, 6


def tri(fs):
    out = []
    for f in fs:
        for i in range(1, len(f) - 1):
            out.append((f[0], f[i], f[i + 1]))
    return np.array(out)


def vertex_normals(co, fs):
    n = np.cross(co[fs[:, 1]] - co[fs[:, 0]], co[fs[:, 2]] - co[fs[:, 0]])
    out = np.zeros_like(co)
    for k in range(3):
        np.add.at(out, fs[:, k], n)
    return out / np.maximum(np.linalg.norm(out, axis=1), 1e-12)[:, None]


def loops(fs):
    """The open edges of a mesh, in order."""
    count = {}
    for f in fs:
        for a, b in ((f[0], f[1]), (f[1], f[2]), (f[2], f[0])):
            count[(a, b)] = 1
    nxt = {b: a for a, b in count if (b, a) not in count}
    out = []
    while nxt:
        a = next(iter(nxt))
        line = [a]
        while a in nxt:
            a = nxt.pop(a)
            if a == line[0]:
                break
            line.append(a)
        out.append(line)
    return out


def garment(what, first):
    d = np.load(f'{WORK}/{what}.npz')
    co, fs, rest = d['co'], d['fs'], d['rest']
    # The cloth is cut in fine strips down the middle, which crease more than they should.
    e = np.concatenate([fs[:, [0, 1]], fs[:, [1, 2]], fs[:, [2, 0]]])
    e = np.concatenate([e, e[:, ::-1]])
    k = np.bincount(e[:, 0], minlength=len(co))[:, None]
    calm = (smooth(0.045, 0.015, abs(rest[:, 0])) * smooth(0.08, 0.12, rest[:, 2]))[:, None]
    for _ in range(14):
        b = np.zeros_like(co)
        np.add.at(b, e[:, 0], co[e[:, 1]])
        co = co + calm * 0.6 * (b / k - co)
    n = vertex_normals(co, fs)
    zone = np.full(len(co), first)
    C, F, R, Z = [co], [fs], [rest], [zone]
    at = len(co)

    def strip(line, rows, z):
        nonlocal at
        k = len(line)
        base = [np.array(line)]
        for r in rows:
            C.append(r)
            R.append(rest[line])
            Z.append(np.full(k, z))
            base.append(np.arange(at, at + k))
            at += k
        for a, b in zip(base[:-1], base[1:]):
            a1, b1 = np.roll(a, -1), np.roll(b, -1)
            F.append(np.stack([a, a1, b], 1))
            F.append(np.stack([a1, b1, b], 1))

    for line in loops(fs):
        line = np.array(line)
        if len(line) < 20:
            continue
        if what == 'trousers' and co[line][:, 2].mean() > -0.2:
            continue
        p = co[line].copy()
        for _ in range(3):
            p = (np.roll(p, 1, 0) + 2 * p + np.roll(p, -1, 0)) / 4
        t = np.roll(p, -1, 0) - np.roll(p, 1, 0)
        t /= np.linalg.norm(t, axis=1)[:, None]
        m = n[line]
        for _ in range(12):
            m = (np.roll(m, 1, 0) + m + np.roll(m, -1, 0)) / 3
        m /= np.linalg.norm(m, axis=1)[:, None]
        out = np.cross(m, t)
        # Away from the cloth: away from the faces beside the edge.
        near = np.array([co[fs[(fs == i).any(1)]].reshape(-1, 3).mean(0) for i in line])
        out *= np.sign(((p - near) * out).sum(1).mean())
        co[line] = p
        if p[:, 2].mean() > 0.4:
            # A collar that stands, then folds back over.
            # Round the neck it is a leaf with two points; down the open front only a turned edge.
            leaf = smooth(0.572, 0.590, p[:, 2])[:, None]
            wide = 0.007 + leaf * (0.034 + 0.016 * smooth(0.625, 0.590, p[:, 2])[:, None] * (p[:, 1] < -0.02)[:, None])
            strip(
                line,
                [
                    p + out * wide * 0.16 - m * 0.001,
                    p + out * wide * 0.30 + m * 0.0015,
                    p + out * wide * 0.26 + m * 0.0050,
                    p - out * wide * 0.25 + m * (0.0065 + 0.003 * leaf),
                    p - out * wide * 0.86 + m * (0.0055 + 0.004 * leaf),
                    p - out * wide * 0.88 + m * 0.003,
                ],
                1,
            )
            # The inside of the shirt, which shows beside the neck.
            deep = 0.004 + 0.055 * leaf
            k = len(line)
            C += [p - m * 0.0015, p - out * deep * 0.5 - m * 0.005, p - out * deep - m * 0.006]
            R += [rest[line]] * 3
            Z += [np.full(k, 6)] * 3
            for j in range(2):
                a = np.arange(at + j * k, at + j * k + k)
                b = a + k
                a1, b1 = np.roll(a, -1), np.roll(b, -1)
                F += [np.stack([a, a1, b], 1), np.stack([a1, b1, b], 1)]
            at += 3 * k
        else:
            torn = p[:, 0].mean() < -0.25 and p[:, 2].mean() > 0
            if torn:
                rag = np.convolve(np.tile(rng.normal(0, 1, len(line)), 3), [0.2, 0.6, 0.2], 'same')[len(line) : 2 * len(line)]
                co[line] = p + out * (rag * 0.011)[:, None]
                p = co[line]
            strip(line, [p + out * 0.002 - m * 0.004, p - out * 0.006 - m * 0.007, p - out * 0.03 - m * 0.008], first + 2)
    co = np.concatenate(C)
    fs = np.concatenate(F)
    # All faces wind the same way as the cloth they are joined to.
    me = bpy.data.meshes.new('g')
    me.from_pydata(co.tolist(), [], fs.tolist())
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    fs = np.array([list(p.vertices) for p in me.polygons]).copy()
    n = vertex_normals(co, fs)
    chest = (rest[:, 1] < -0.04) & (abs(rest[:, 0]) < 0.1) & (rest[:, 2] > 0.08) & (rest[:, 2] < 0.4)
    if n[: len(rest)][chest][:, 1].mean() > 0:
        fs = fs[:, ::-1].copy()
    Z = np.concatenate(Z)
    c = Z[fs].max(1) == 1
    fs[c] = fs[c][:, ::-1]  # a collar shows the inside of its cloth
    n = np.cross(co[fs[:, 1]] - co[fs[:, 0]], co[fs[:, 2]] - co[fs[:, 0]])
    q = co[fs].mean(1) - np.array([0, -0.02, 0])
    c = (Z[fs].max(1) == 6) & ((n[:, :2] * q[:, :2]).sum(1) > 0)
    fs[c] = fs[c][:, ::-1]
    return co, fs, np.concatenate(R), Z


def skin(which):
    d = np.load(f'{WORK}/skin0.npz')
    co, fs, kind = d[which], d['fs'], d['kind']
    o = thing('s', co, fs.tolist())
    k = o.data.attributes.new('kind', 'INT', 'FACE')
    k.data.foreach_set('value', kind)
    finer(o, 1)
    co = points_of(o)
    f = [list(p.vertices) for p in o.data.polygons]
    k = np.zeros(len(f), int)
    o.data.attributes['kind'].data.foreach_get('value', k)
    bpy.data.objects.remove(o)
    T = tri(f)
    K = np.repeat(k, 2)
    return co, T, K


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    a, b = garment('shirt', 0), garment('trousers', 3)
    k = len(a[0])
    gco, gfs, grest, gzone = (
        np.concatenate([a[0], b[0]]),
        np.concatenate([a[1], b[1] + k]),
        np.concatenate([a[2], b[2]]),
        np.concatenate([a[3], b[3]]),
    )
    sco, sfs, skind = skin('co')
    straight = skin('straight')[0]
    np.savez(f'{WORK}/high.npz', gco=gco, gfs=gfs, grest=grest, gzone=gzone, sco=sco, straight=straight, sfs=sfs, skind=skind)
