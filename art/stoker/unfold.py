"""Step 5: cuts the light mesh along seams and lays it flat for its pictures."""

import json

import bpy
import numpy as np

from places import WORK
from detail import vertex_normals
from light import bary, nearest, tree
from shape import thing

# How finely each piece is drawn. The face matters most.
SCALE = {
    'face': 2.1,
    'crown': 1.0,
    'neck': 1.25,
    'eye': 2.6,
    'teeth': 1.5,
    'palm': 1.1,
    'back': 1.45,
    'collar': 1.1,
    'shirt': 1.1,
    'trousers': 0.92,
    'boot': 0.85,
    'mouth': 0.8,
    'sole': 0.35,
}


def main():
    J = {k: np.array(v) for k, v in json.load(open(f'{WORK}/joints.json')).items()}
    bpy.ops.wm.read_factory_settings(use_empty=True)
    d = np.load(f'{WORK}/low.npz')
    co, fs, who = d['co'], d['fs'], d['who']
    names = list(d['names'])
    h = np.load(f'{WORK}/high.npz')
    mid = co[fs].mean(1)
    fn = np.cross(co[fs[:, 1]] - co[fs[:, 0]], co[fs[:, 2]] - co[fs[:, 0]])
    fn /= np.maximum(np.linalg.norm(fn, axis=1), 1e-12)[:, None]
    label = np.array([''] * len(fs), dtype='U24')
    is_ = lambda n: who == names.index(n)
    # clothes, by where the cloth lay before it hung
    m = np.where(is_('shirt') | is_('trousers'))[0]
    idx, at = nearest(tree(h['gco'], h['gfs']), mid[m])
    b = bary(h['gco'], h['gfs'], idx, at)
    rest = (h['grest'][h['gfs'][idx]] * b[:, :, None]).sum(1)
    for i, r in zip(m, rest):
        s, k = ('L', 1) if r[0] > 0 else ('R', -1)
        if is_('shirt')[i]:
            a, e, w = J['arm' + s], J['forearm' + s], J['hand' + s]
            long_ = np.linalg.norm(e - a)
            along = (r - a) @ ((e - a) / long_)
            if along > 0.015 and abs(r[0]) > 0.17:
                y = a[1] + (e[1] - a[1]) * along / long_ if along < long_ else e[1] + (w[1] - e[1]) * min(1, (along - long_) / np.linalg.norm(w - e))
                label[i] = ('shirt sleeve front ' if r[1] < y else 'shirt sleeve back ') + s
            else:
                label[i] = 'shirt front' if r[1] < np.interp(r[2], [0, 0.3, 0.5, 0.6], [-0.005, -0.015, -0.01, -0.02]) else 'shirt back'
        else:
            t, k2, f = J['thigh' + s], J['shin' + s], J['foot' + s]
            label[i] = (
                'trousers front ' if r[1] < np.interp(r[2], [f[2], k2[2], t[2]], [f[1] + 0.005, k2[1] + 0.02, t[1] - 0.005]) else 'trousers back '
            ) + s
    m = is_('collar')
    label[m] = np.where(mid[m][:, 0] > 0, 'collar L', 'collar R')
    m = is_('head')
    q = mid[m]
    label[m] = np.where((q[:, 1] < -0.05) & (q[:, 2] > 0.672), 'face', np.where((q[:, 1] > 0.012) | (q[:, 2] > 0.80), 'crown', 'neck'))
    bend = d['bend']
    label[m] = np.where(
        (q[:, 1] > np.polyval(bend, q[:, 0] ** 2) + 0.0095)
        & (abs(q[:, 0]) < 0.042)
        & (q[:, 2] > 0.692)
        & (q[:, 2] < 0.751)
        & (q[:, 1] < -0.08)
        & ~((q[:, 2] < 0.708) & (fn[m][:, 1] < -0.3)),
        'mouth',
        label[m],
    )
    m = is_('eyes')
    label[m] = np.where(mid[m][:, 0] > 0, 'eye L', 'eye R')
    label[is_('teeth')] = 'teeth'
    st = tree(h['sco'], h['sfs'])
    flat = vertex_normals(h['straight'], h['sfs'])
    for s, k in (('L', 1), ('R', -1)):
        m = np.where(is_('hand' + s))[0]
        idx, _ = nearest(st, mid[m])
        q = h['straight'][h['sfs'][idx]].mean(1)
        n = flat[h['sfs'][idx]].mean(1)
        hand = q[abs(q[:, 0]) > abs(J['hand' + s][0]) + 0.02]
        _, _, axes = np.linalg.svd(hand - hand.mean(0))
        up = axes[2] * np.sign(axes[2][2])
        label[m] = np.where(n @ up > 0, 'back ' + s, 'palm ' + s)
        m = np.where(is_('boots') & (mid[:, 0] * k > 0))[0]
        x = J['foot' + s][0] + k * 0.012
        label[m] = np.where(fn[m][:, 2] < -0.75, 'sole ' + s, np.where((mid[m][:, 0] - x) * k > 0, 'boot out ' + s, 'boot in ' + s))
    # neighbours
    edge = {}
    for i, f in enumerate(fs):
        for a, b in ((f[0], f[1]), (f[1], f[2]), (f[2], f[0])):
            edge.setdefault((min(a, b), max(a, b)), []).append(i)
    near = [[] for _ in fs]
    for e in edge.values():
        for i in e:
            near[i] += [j for j in e if j != i]
    for _ in range(6):
        new = label.copy()
        for i, ns in enumerate(near):
            ls = [label[j] for j in ns]
            for l in set(ls):
                if l != label[i] and ls.count(l) >= 2:
                    new[i] = l
        label = new

    def groups_():
        seen = np.full(len(fs), -1)
        n = 0
        for i in range(len(fs)):
            if seen[i] >= 0:
                continue
            todo = [i]
            seen[i] = n
            while todo:
                j = todo.pop()
                for k in near[j]:
                    if seen[k] < 0 and label[k] == label[i]:
                        seen[k] = n
                        todo.append(k)
            n += 1
        return seen, n

    for _ in range(3):
        g, n = groups_()
        for k in range(n):
            m = np.where(g == k)[0]
            if len(m) < 10:
                ls = [label[j] for i in m for j in near[i] if g[j] != k]
                if ls:
                    label[m] = max(set(ls), key=ls.count)
    g, n = groups_()
    o = thing('low', co, fs.tolist())
    me = o.data
    ek = {tuple(sorted(e.vertices)): e for e in me.edges}
    for e, ff in edge.items():
        if len(ff) == 2 and g[ff[0]] != g[ff[1]]:
            ek[tuple(int(x) for x in e)].use_seam = True
    me.uv_layers.new(name='uv')
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.unwrap(method='MINIMUM_STRETCH', iterations=60, fill_holes=True, margin=0.01)
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.object.mode_set(mode='OBJECT')
    uv = np.empty(len(me.loops) * 2)
    me.uv_layers[0].data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 3, 2)
    # every piece at its own importance
    area3 = np.linalg.norm(np.cross(co[fs[:, 1]] - co[fs[:, 0]], co[fs[:, 2]] - co[fs[:, 0]]), axis=1)
    x = uv[:, 1] - uv[:, 0]
    y = uv[:, 2] - uv[:, 0]
    area2 = abs(x[:, 0] * y[:, 1] - x[:, 1] * y[:, 0])
    for k in range(n):
        m = g == k
        if (area2[m] < area3[m] * np.median(area2[m] / area3[m]) * 0.02 + 1e-12).mean() > 0.2:
            # Too crumpled to unfold, so seen from straight ahead instead.
            ahead = (fn[m] * area3[m][:, None]).sum(0)
            across = np.cross((0, 0, 1), ahead)
            up = np.cross(ahead, across)
            uv[m] = np.stack([co[fs[m]] @ (across / np.linalg.norm(across)), co[fs[m]] @ (up / np.linalg.norm(up))], -1)
            x[m], y[m] = uv[m][:, 1] - uv[m][:, 0], uv[m][:, 2] - uv[m][:, 0]
            area2[m] = abs(x[m][:, 0] * y[m][:, 1] - x[m][:, 1] * y[m][:, 0])
        name = label[np.where(m)[0][0]].split()[0]
        name = 'collar' if name.startswith('collar') else name
        uv[m] *= SCALE[name] * (area3[m].sum() / area2[m].sum()) ** 0.5 * 0.2
    me.uv_layers[0].data.foreach_set('uv', uv.ravel())
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=True, rotate_method='ANY', scale=True, margin_method='FRACTION', margin=0.0045, shape_method='CONCAVE')
    bpy.ops.object.mode_set(mode='OBJECT')
    me.uv_layers[0].data.foreach_get('uv', u := np.empty(len(me.loops) * 2))
    uv = u.reshape(-1, 3, 2)
    uv[..., 1] = 1 - uv[..., 1]  # pictures count from the top
    np.savez(f'{WORK}/flat.npz', uv=uv, label=label, piece=g)
