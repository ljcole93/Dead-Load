"""Step 2: a work shirt and trousers, cut to the body and let hang on it."""

import json

import bmesh
import bpy
import numpy as np
from mathutils import Vector

from places import WORK
from shape import finer, normals_of, points_of, put, smooth, thing

FRAMES = 34


def hang(what):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    d = np.load(f'{WORK}/tights.npz')
    co = d['co']
    fs = d['fs'].tolist()
    J = {k: np.array(v) for k, v in json.load(open(f'{WORK}/joints.json')).items()}
    shirt = what == 'shirt'
    under = thing('under', co, fs)
    finer(under, 1)
    if shirt:
        q = points_of(under)
        put(under, q + normals_of(under) * (0.013 * smooth(0.25, 0.19, q[:, 2]))[:, None])  # room for the trousers
    b = np.load(f'{WORK}/boots0.npz')
    boots = thing('boots', b['co'], b['fs'].tolist())
    for o in (under, boots):
        o.modifiers.new('c', 'COLLISION')
        o.collision.thickness_outer = 0.004
        o.collision.cloth_friction = 10
        o.collision.damping = 0.6
    suit = thing('suit', co, fs)
    finer(suit, 2)
    bm = bmesh.new()
    bm.from_mesh(suit.data)

    def cut(at, way, where):
        geom = [f for f in bm.faces if where(f.calc_center_median())]
        e = {x for f in geom for x in f.edges}
        v = {x for f in geom for x in f.verts}
        way = Vector(way).normalized()
        bmesh.ops.bisect_plane(bm, geom=list(geom) + list(e) + list(v), plane_co=Vector(at), plane_no=way, dist=0.0015)
        bmesh.ops.delete(
            bm, geom=[f for f in bm.faces if where(f.calc_center_median()) and (f.calc_center_median() - Vector(at)).dot(way) > 0], context='FACES'
        )

    floor = co[:, 2].min()
    HEM = 0.035
    if shirt:
        for s, k in (('L', 1), ('R', -1)):
            h, e = J['hand' + s], J['forearm' + s]
            way = (h - e) / np.linalg.norm(h - e)
            short = 0.012 if s == 'L' else 0.135  # one sleeve is torn off short
            cut(h - way * short, way, lambda c, k=k: c.x * k > 0.3)
        cut((0, 0, HEM), (0, 0.10, -1), lambda c: abs(c.x) < 0.3)
        cut((0, -0.02, 0.662), (0, -0.4, 1), lambda c: abs(c.x) < 0.2 and c.z > 0.5)
        # two buttons undone: a V between two slanting planes
        V = 0.485
        slope = 0.42
        geom = lambda: [
            f for f in bm.faces if f.calc_center_median().y < -0.02 and f.calc_center_median().z > 0.4 and abs(f.calc_center_median().x) < 0.15
        ]
        for k in (1, -1):
            g = geom()
            e = {x for f in g for x in f.edges}
            v = {x for f in g for x in f.verts}
            bmesh.ops.bisect_plane(
                bm, geom=list(g) + list(e) + list(v), plane_co=Vector((0, 0, V)), plane_no=Vector((k, 0, -slope)).normalized(), dist=0.0015
            )
        bmesh.ops.delete(bm, geom=[f for f in geom() if (f.calc_center_median().z - V) * slope > abs(f.calc_center_median().x)], context='FACES')
    else:
        cut((0, 0, 0.21), (0, 0, 1), lambda c: True)
        cut((0, 0, floor + 0.072), (0, 0, -1), lambda c: c.z < -0.5)
    bmesh.ops.triangulate(bm, faces=bm.faces, quad_method='SHORT_EDGE')
    bm.normal_update()
    bm.to_mesh(suit.data)
    edges = [(v.index, tuple(v.co)) for v in bm.verts if v.is_boundary]
    bm.free()
    me = suit.data
    rest = points_of(suit)
    n = normals_of(suit)
    arm = smooth(0.19, 0.27, abs(rest[:, 0])) * (rest[:, 2] > 0.2)
    leg = smooth(0.02, -0.15, rest[:, 2]) * (1 - arm)
    trunk = (1 - arm) * (1 - leg)
    if shirt:
        off = 0.012 + arm * 0.010 + trunk * (0.010 + 0.012 * smooth(0.40, 0.05, rest[:, 2]))
    else:
        off = 0.009 + leg * 0.016
    start = rest + n * off[:, None]
    put(suit, start)
    # The cloth laid out is bigger than the body, so it gathers and sags.
    big = start.copy()
    for s, k in (('L', 1), ('R', -1)):
        way = J['hand' + s] - J['arm' + s]
        way /= np.linalg.norm(way)
        at = J['arm' + s]
        along = (start - at) @ way
        big += way * (arm * (start[:, 0] * k > 0) * np.clip(along, 0, 1) * 0.22)[:, None]
    ring = np.stack([start[:, 0], start[:, 1], np.zeros(len(start))], 1)
    if shirt:
        big += ring * (trunk * 0.075)[:, None]
        big[:, 2] += trunk * (start[:, 2] - HEM) * 0.07
    else:
        big[:, 2] += leg * (start[:, 2] - 0.02) * 0.15
        big += ring * (trunk * 0.02)[:, None]
    suit.shape_key_add(name='Basis')
    key = suit.shape_key_add(name='laid')
    key.data.foreach_set('co', big.ravel())
    key.value = 0
    pin = suit.vertex_groups.new(name='pin')
    for i, p in edges:
        if p[2] > 0.4 or (not shirt and p[2] > 0.15):
            pin.add([i], 1.0, 'REPLACE')
        elif abs(p[0]) > 0.3:
            pin.add([i], 0.4, 'REPLACE')
    c = suit.modifiers.new('cl', 'CLOTH')
    s = c.settings
    s.quality = 6
    s.mass = 0.3
    s.tension_stiffness = 30
    s.compression_stiffness = 16
    s.shear_stiffness = 12
    s.bending_stiffness = 0.45
    s.tension_damping = 10
    s.compression_damping = 10
    s.shear_damping = 10
    s.bending_damping = 1
    s.air_damping = 3
    s.rest_shape_key = key
    s.vertex_group_mass = 'pin'
    s.pin_stiffness = 1
    q = c.collision_settings
    q.distance_min = 0.004
    q.collision_quality = 3
    q.friction = 9
    c.point_cache.frame_end = FRAMES
    sc = bpy.context.scene
    sc.frame_end = FRAMES
    for f in range(1, FRAMES + 1):
        sc.frame_set(f)
    ev = suit.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    out = np.array([x.co for x in ev.vertices])
    np.savez(f'{WORK}/{what}.npz', co=out, rest=rest, fs=np.array([list(p.vertices) for p in me.polygons]))


def main():
    for what in ('shirt', 'trousers'):
        hang(what)
