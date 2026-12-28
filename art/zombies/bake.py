"""Step 6: paints the detailed shape, and keeps each look as two pictures for the light one."""

import numpy as np
from mathutils import Vector
from PIL import Image

from places import WORK
from detail import tri, vertex_normals
from light import bary, tree
from looks import LOOKS
from paint import paint_boots, paint_cloth, paint_skin

SIZE = 1024
OVER = 2
R = SIZE * OVER


def cavity(co, fs):
    """Above 0 on ridges and below 0 in folds, at two sizes."""
    n = vertex_normals(co, fs)
    e = np.concatenate([fs[:, [0, 1]], fs[:, [1, 2]], fs[:, [2, 0]]])
    e = np.concatenate([e, e[:, ::-1]])
    k = np.bincount(e[:, 0], minlength=len(co)).clip(1)[:, None]

    def soften(a, times):
        for _ in range(times):
            b = np.zeros_like(a)
            np.add.at(b, e[:, 0], a[e[:, 1]])
            a = 0.4 * a + 0.6 * b / k
        return a

    return [((co - soften(co, t)) * n).sum(1) for t in (6, 40)]


def raster(uv):
    face = np.full((R, R), -1, np.int32)
    w = np.zeros((R, R, 3), np.float32)
    for i, t in enumerate(uv * R - 0.5):
        x0, y0 = np.floor(t.min(0)).astype(int) - 1
        x1, y1 = np.ceil(t.max(0)).astype(int) + 2
        x0, y0 = max(x0, 0), max(y0, 0)
        x1, y1 = min(x1, R), min(y1, R)
        X, Y = np.meshgrid(np.arange(x0, x1), np.arange(y0, y1))
        a, b, c = t
        d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(d) < 1e-9:
            continue
        v = ((X - a[0]) * (c[1] - a[1]) - (Y - a[1]) * (c[0] - a[0])) / d
        z = ((b[0] - a[0]) * (Y - a[1]) - (b[1] - a[1]) * (X - a[0])) / d
        u = 1 - v - z
        # A little over the edge, so that no gap shows along a seam.
        low = np.minimum(np.minimum(u, v), z)
        edge = 0.75 * np.max([np.linalg.norm(b - c), np.linalg.norm(a - c), np.linalg.norm(a - b)]) / abs(d)
        old = face[y0:y1, x0:x1]
        inside = (low >= 0) | ((low >= -edge) & (old < 0))
        old[inside] = i
        w[y0:y1, x0:x1][inside] = np.stack([u, v, z], -1)[inside]
    return face, w


def main(only=None):
    d = np.load(f'{WORK}/low.npz')
    co, fs, who = d['co'], d['fs'], d['who']
    names = list(d['names'])
    f = np.load(f'{WORK}/flat.npz')
    uv, label, piece = f['uv'], f['label'], f['piece']
    h = np.load(f'{WORK}/high.npz')
    bend = d['bend']
    face, w = raster(uv)
    m = face >= 0
    F = face[m]
    B = w[m]
    ln = vertex_normals(co, fs)
    P = (co[fs[F]] * B[:, :, None]).sum(1)
    N = (ln[fs[F]] * B[:, :, None]).sum(1)
    N /= np.linalg.norm(N, axis=1)[:, None]
    b = np.load(f'{WORK}/boots0.npz')
    bf = tri(b['fs'])
    sk = h['skind']
    gz = h['gzone'][h['gfs']].max(1)
    high = {
        'cloth': (h['gco'], h['gfs']),
        'shirt': (h['gco'], h['gfs'][np.isin(gz, (0, 2))]),
        'collar': (h['gco'], h['gfs'][np.isin(gz, (1, 6))]),
        'trousers': (h['gco'], h['gfs'][np.isin(gz, (3, 5))]),
        'boots': (b['co'], bf),
        'body': (h['sco'], h['sfs'][sk == 0]),
        'eyes': (h['sco'], h['sfs'][sk == 1]),
        'teeth': (h['sco'], h['sfs'][sk == 2]),
    }
    src = {
        'head': 'body',
        'handL': 'body',
        'handR': 'body',
        'eyes': 'eyes',
        'teeth': 'teeth',
        'shirt': 'shirt',
        'collar': 'collar',
        'trousers': 'trousers',
        'boots': 'boots',
    }
    reach = {
        'shirt': 0.022,
        'trousers': 0.022,
        'collar': 0.008,
        'head': 0.010,
        'handL': 0.009,
        'handR': 0.009,
        'eyes': 0.004,
        'teeth': 0.006,
        'boots': 0.018,
    }
    bare = np.zeros((len(P), 3))
    W_ = who[F]
    parts = []
    cavs = {k: cavity(*high[k]) for k in ('cloth', 'body', 'boots')}
    norms = {k: vertex_normals(*v) for k, v in high.items()}
    for i, name in enumerate(names):
        k = np.where(W_ == i)[0]
        hc, hf = high[src[name]]
        t = tree(hc, hf)
        r = reach[name]
        idx = np.empty(len(k), int)
        hit = np.empty((len(k), 3))
        p, n = P[k], N[k]
        o = (p + n * r).tolist()
        dn = (-n).tolist()
        mouth = np.char.startswith(label[F[k]], 'mouth')
        for j in range(len(k)):
            q, qn, g, _ = t.ray_cast(Vector(o[j]), Vector(dn[j]), 2 * r)
            if g is None:
                q, qn, g, _ = t.find_nearest(Vector(p[j]))
            idx[j] = g
            hit[j] = q
        b3 = bary(hc, hf, idx, hit)
        tri_ = hf[idx]
        lerp = lambda a: (a[tri_] * (b3[:, :, None] if a.ndim > 1 else b3)).sum(1)
        nn = lerp(norms[src[name]])
        nn /= np.maximum(np.linalg.norm(nn, axis=1), 1e-9)[:, None]
        bare[k] = nn
        if name in ('shirt', 'collar', 'trousers'):
            zone = h['gzone'][tri_[np.arange(len(k)), b3.argmax(1)]]
            parts.append((k, paint_cloth, (hit, lerp(h['grest']), nn, zone, [lerp(x) for x in cavs['cloth']])))
        elif name == 'boots':
            parts.append((k, paint_boots, (hit, nn, None)))
        else:
            kind = np.full(len(k), {'eyes': 1, 'teeth': 2}.get(name, 0))
            parts.append((k, paint_skin, (hit, lerp(h['straight']), nn, kind, [lerp(x) for x in cavs['body']], mouth, bend)))
            bare[k[mouth]] = n[mouth]
    L = np.full((R, R), -1)
    L[m] = piece[F]
    e1, e2 = co[fs[:, 1]] - co[fs[:, 0]], co[fs[:, 2]] - co[fs[:, 0]]
    s1, s2 = uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0]
    # T and B as three.js works them out from the texture coordinates
    e1, e2, s1, s2 = e1[F], e2[F], s1[F], s2[F]
    q1 = np.cross(e2, N)
    q0 = np.cross(N, e1)
    T = q1 * s1[:, :1] + q0 * s2[:, :1]
    Bt = q1 * s1[:, 1:] + q0 * s2[:, 1:]
    det = (np.cross(e1, e2) * N).sum(1)
    gu, gv = T / det[:, None], Bt / det[:, None]  # how u and v change per meter over the surface

    scale = 1 / np.sqrt(np.maximum((T * T).sum(1), (Bt * Bt).sum(1)))
    M = np.stack([T * scale[:, None], Bt * scale[:, None], N], 2)
    bad = abs(np.linalg.det(M)) < 1e-3
    M[bad] = np.eye(3)

    def picture(v, size, fill, unit=False):
        im = np.zeros((R, R, 3))
        im[m] = v
        a = m.astype(float)
        k = R // size
        im = im.reshape(size, k, size, k, 3).sum((1, 3))
        a = a.reshape(size, k, size, k).sum((1, 3))
        ok = a > 0
        im[ok] /= a[ok][:, None]
        for _ in range(7):  # spread past the edges
            s = np.zeros_like(im)
            c = np.zeros(ok.shape)
            for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)):
                s += np.roll(im * ok[..., None], (dy, dx), (0, 1))
                c += np.roll(ok, (dy, dx), (0, 1))
            new = ~ok & (c > 0)
            im[new] = s[new] / c[new][:, None]
            ok = ok | new
        im[~ok] = fill
        if unit:
            im /= np.maximum(np.linalg.norm(im, axis=2), 1e-6)[..., None]
            im = im * 0.5 + 0.5
        return Image.fromarray((np.clip(im, 0, 1) * 255 + 0.5).astype(np.uint8))

    def draw(name):
        color = np.zeros((len(P), 3))
        H = np.zeros((R, R))
        height = np.zeros(len(P))
        for k, paint, seen in parts:
            color[k], height[k] = paint(LOOKS[name], *seen)
        H[m] = height

        # Fine bumps, from how the height changes across the picture.
        def slope(axis):
            a, b = np.roll(H, -1, axis), np.roll(H, 1, axis)
            la, lb = np.roll(L, -1, axis) == L, np.roll(L, 1, axis) == L
            return ((np.where(la, a, H) - np.where(lb, b, H)) / np.maximum(la.astype(int) + lb, 1))[m] * R

        grad = gu * slope(1)[:, None] + gv * slope(0)[:, None]
        long_ = np.linalg.norm(grad, axis=1)
        grad *= np.minimum(1, 1.1 / np.maximum(long_, 1e-9))[:, None]
        normal = bare - grad
        normal /= np.linalg.norm(normal, axis=1)[:, None]
        t = np.linalg.solve(M, normal[:, :, None])[:, :, 0]
        t[bad] = (0, 0, 1)
        t[:, 1] *= -1
        t[:, 2] = np.maximum(t[:, 2], 0.12)
        t /= np.linalg.norm(t, axis=1)[:, None]

        picture(color, SIZE, (0.25, 0.26, 0.27)).save(f'{WORK}/{name}.png')
        picture(t, SIZE // 2, (0, 0, 1), True).save(f'{WORK}/{name}-bumps.png')

    for name in only or LOOKS:
        draw(name)
