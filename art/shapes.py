# Simple solid pieces that the machine scripts build with. Everything here is in
# the game's own directions, in metres: x east, y up, z south.
import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree


class Model:
    """One machine, gathered as loose faces with a paint color and a material."""

    def __init__(self, name):
        self.name = name
        # Each face: points, a normal for each point, a uv for each, tint, material.
        self.faces = []

    def face(self, points, tint, material='paint', normals=None, uvs=None):
        points = [Vector(p) for p in points]
        if normals is None:
            flat = (points[1] - points[0]).cross(points[-1] - points[0]).normalized()
            normals = [flat] * len(points)
        if uvs is None:
            uvs = [flat_uv(p, normals[0]) for p in points]
        self.faces.append((points, [Vector(n) for n in normals], uvs, tint, material))

    def quad(self, corner, across, up, tint, material='paint', step=None):
        """A flat rectangle, cut up so that shading can vary over it."""
        corner, across, up = Vector(corner), Vector(across), Vector(up)
        step = step or 100
        n = max(1, round(across.length / step))
        m = max(1, round(up.length / step))
        for i in range(n):
            for j in range(m):
                # Neighbors work out a shared corner the same way, so no crack opens.
                at = lambda a, b: corner + across * (a / n) + up * (b / m)
                self.face([at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)], tint, material)

    def box(self, low, high, tint, material='paint', bevel=0, step=None, skip=''):
        """A box by two corners. skip leaves out hidden sides, as in 'top bottom'."""
        x0, y0, z0 = low
        x1, y1, z1 = high
        if bevel:
            return self.soft_box(low, high, tint, material, bevel)
        w, h, d = x1 - x0, y1 - y0, z1 - z0
        sides = {
            'east': ((x1, y0, z1), (0, 0, -d), (0, h, 0)),
            'west': ((x0, y0, z0), (0, 0, d), (0, h, 0)),
            'south': ((x0, y0, z1), (w, 0, 0), (0, h, 0)),
            'north': ((x1, y0, z0), (-w, 0, 0), (0, h, 0)),
            'top': ((x0, y1, z1), (w, 0, 0), (0, 0, -d)),
            'bottom': ((x0, y0, z0), (w, 0, 0), (0, 0, d)),
        }
        for side, (corner, across, up) in sides.items():
            if side not in skip.split():
                self.quad(corner, across, up, tint, material, step)

    def soft_box(self, low, high, tint, material, bevel):
        """A box with its edges taken off, which is what catches the light."""
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        size = Vector(high) - Vector(low)
        middle = (Vector(high) + Vector(low)) / 2
        bmesh.ops.transform(bm, matrix=Matrix.Translation(middle) @ Matrix.Diagonal((*size, 1)), verts=bm.verts)
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel, min(size) * 0.45), segments=1, affect='EDGES')
        bm.normal_update()
        for f in bm.faces:
            self.face([v.co.copy() for v in f.verts], tint, material)
        bm.free()

    def flat(self, at, way, wide, tall, tint, material='paint', uvs=None):
        """One upright rectangle seen from the front, about its middle."""
        at, way = Vector(at), Vector(way)
        across, up = Vector((way.z, 0, -way.x)) * (wide / 2), Vector((0, tall / 2, 0))
        self.face([at - across - up, at + across - up, at + across + up, at - across + up], tint, material, uvs=uvs)

    def panel(self, at, way, wide, tall, thick, tint, edge=0.006):
        """A door or a cover on something upright, its edges sloped to catch the light. at is the middle of its back."""
        at, way = Vector(at), Vector(way)
        right = Vector((way.z, 0, -way.x))
        ring = lambda w, h, out: [at + way * out + right * (sx * w / 2) + Vector((0, sy * h / 2, 0)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        back, front = ring(wide, tall, 0), ring(wide - 2 * edge, tall - 2 * edge, thick)
        self.face(front, tint)
        for i in range(4):
            j = (i + 1) % 4
            self.face([back[i], back[j], front[j], front[i]], tint)

    def tube(self, points, radius, tint, material='paint', sides=8, caps=True):
        """A round pipe through a list of points, mitred at the bends."""
        points = [Vector(p) for p in points]
        rings, along, travel = [], 0.0, []
        for i, p in enumerate(points):
            before = (p - points[i - 1]).normalized() if i else None
            after = (points[i + 1] - p).normalized() if i < len(points) - 1 else None
            way = ((before or after) + (after or before)).normalized()
            if i == 0:
                side = way.cross(Vector((0, 1, 0)))
                side = (side if side.length > 0.01 else way.cross(Vector((1, 0, 0)))).normalized()
            else:
                along += (p - points[i - 1]).length
                side = (side - way * side.dot(way)).normalized()
            other = way.cross(side).normalized()
            r = radius[i] if isinstance(radius, (list, tuple)) else radius
            # A mitre is longer across the bend than the pipe is wide.
            stretch = 1 / max(0.4, way.dot(after or before))
            bend = (after - before) if before and after else Vector((0, 0, 0))
            bend = bend.normalized() if bend.length > 0.01 else None
            ring = []
            for s in range(sides + 1):
                a = 2 * math.pi * s / sides
                out = side * math.cos(a) + other * math.sin(a)
                at = out * r
                if bend:
                    at += bend * at.dot(bend) * (stretch - 1)
                ring.append((p + at, out))
            rings.append(ring)
            travel.append(along)
        wide = 2 * math.pi * (radius[0] if isinstance(radius, (list, tuple)) else radius)
        for i in range(len(rings) - 1):
            for s in range(sides):
                a, b, c, d = rings[i][s], rings[i][s + 1], rings[i + 1][s + 1], rings[i + 1][s]
                uv = [(wide * s / sides, travel[i]), (wide * (s + 1) / sides, travel[i]), (wide * (s + 1) / sides, travel[i + 1]), (wide * s / sides, travel[i + 1])]
                self.face([a[0], b[0], c[0], d[0]], tint, material, [a[1], b[1], c[1], d[1]], uv)
        if caps:
            self.face([p for p, _ in reversed(rings[0][:-1])], tint, material)
            self.face([p for p, _ in rings[-1][:-1]], tint, material)

    def disc(self, middle, way, radius, thick, tint, material='paint', sides=12):
        """A short round slab facing a direction: a flange, a cover, a dial."""
        middle, way = Vector(middle), Vector(way).normalized()
        self.tube([middle, middle + way * thick], radius, tint, material, sides)

    def bolts(self, middle, way, radius, count, tint, size=0.018):
        """A ring of bolt heads standing on a flange."""
        middle, way = Vector(middle), Vector(way).normalized()
        side = way.cross(Vector((0, 1, 0)))
        side = (side if side.length > 0.01 else way.cross(Vector((1, 0, 0)))).normalized()
        other = way.cross(side)
        for i in range(count):
            a = 2 * math.pi * (i + 0.5) / count
            at = middle + (side * math.cos(a) + other * math.sin(a)) * radius
            self.stud(at, way, size, tint)

    def stud(self, at, way, size, tint):
        """One bolt head: a square cap, the fewest faces that still read as one."""
        at, way = Vector(at), Vector(way).normalized()
        side = way.orthogonal().normalized() * size
        other = way.cross(side)
        base = [at + side, at + other, at - side, at - other]
        top = [p + way * size for p in base]
        self.face(top, tint, 'trim')
        for i in range(4):
            self.face([base[i], base[(i + 1) % 4], top[(i + 1) % 4], top[i]], tint, 'trim')

    def beam(self, start, end, out, wide, deep, tint):
        """An I-beam seen from outside: a flange standing on a web."""
        start, end, out = Vector(start), Vector(end), Vector(out).normalized()
        way = (end - start).normalized()
        across = way.cross(out).normalized()
        thick = 0.025
        for middle, half, depth in ((deep - thick / 2, wide / 2, thick / 2), ((deep - thick) / 2, 0.015, (deep - thick) / 2)):
            c = out * middle
            s, o = across * half, out * depth
            ring = [c - s - o, c + s - o, c + s + o, c - s + o]
            for i in range(4):
                a, b = ring[i], ring[(i + 1) % 4]
                if half == 0.015 and i in (0, 2):
                    continue
                self.face([start + b, start + a, end + a, end + b], tint)
            if half != 0.015:
                self.face([start + p for p in ring], tint)
                self.face([end + p for p in reversed(ring)], tint)

    def turned(self, degrees, offset=(0, 0, 0)):
        """Turns everything made so far about the upright axis, then shifts it."""
        spin = Matrix.Rotation(math.radians(degrees), 3, 'Y')
        shift = Vector(offset)
        self.faces = [([spin @ p + shift for p in ps], [spin @ n for n in ns], uv, t, m) for ps, ns, uv, t, m in self.faces]
        return self

    def add(self, other, offset=(0, 0, 0)):
        shift = Vector(offset)
        self.faces += [([p + shift for p in ps], ns, uv, t, m) for ps, ns, uv, t, m in other.faces]


def flat_uv(p, n):
    """Lays a texture straight on from whichever way the surface faces most."""
    if abs(n.y) > max(abs(n.x), abs(n.z)):
        return (p.x, p.z)
    return (p.z, p.y) if abs(n.x) > abs(n.z) else (p.x, p.y)


def contact_shade(models, rays=48, reach=1.1, floor=True):
    """
    Works out how closed in each point is, by looking for something near it in
    many directions. This is the contact shading, kept in the color's fourth part.
    """
    random.seed(5)
    spread = []
    for i in range(rays):
        # Even over the half sphere, and leaning toward straight out.
        up = math.sqrt(1 - (i + 0.5) / rays)
        around = math.pi * (1 + 5**0.5) * i
        spread.append((math.cos(around) * math.sqrt(1 - up * up), math.sin(around) * math.sqrt(1 - up * up), up))
    shades = {}
    for model in models:
        points, faces = [], []
        for ps, *_ in model.faces:
            faces.append(tuple(range(len(points), len(points) + len(ps))))
            points += ps
        if floor:
            faces.append(tuple(range(len(points), len(points) + 4)))
            points += [Vector(p) for p in ((-30, 0, -30), (-30, 0, 30), (30, 0, 30), (30, 0, -30))]
        tree = BVHTree.FromPolygons(points, faces)
        known = {}
        rows = []
        for ps, ns, *_ in model.faces:
            middle = sum(ps, Vector()) / len(ps)
            row = []
            for p, n in zip(ps, ns):
                key = tuple(round(v, 3) for v in (*p, *n))
                if key not in known:
                    side = n.orthogonal().normalized()
                    other = n.cross(side)
                    # Off the surface and a touch in from its edge, so that two
                    # pieces pushed together don't black each other out.
                    start = p + n * 0.012 + (middle - p).normalized() * 0.01
                    closed = 0
                    for a, b, c in spread:
                        hit = tree.ray_cast(start, side * a + other * b + n * c, reach)
                        if hit[0] is not None:
                            closed += (1 - hit[3] / reach) ** 0.7
                    known[key] = 1 - closed / rays
                row.append(known[key])
            rows.append(row)
        shades[model.name] = rows
    return shades


def to_blender(v):
    return (v.x, -v.z, v.y)


def materials(names):
    made = {}
    for name in names:
        made[name] = bpy.data.materials.new(name)
    return made


def build(models, shades):
    """Turns the gathered faces into Blender objects, one for each machine."""
    names = sorted({f[4] for m in models for f in m.faces})
    paints = materials(names)
    for model in models:
        points, faces = [], []
        for ps, *_ in model.faces:
            faces.append(tuple(range(len(points), len(points) + len(ps))))
            points += [to_blender(p) for p in ps]
        mesh = bpy.data.meshes.new(model.name)
        mesh.from_pydata(points, [], faces)
        used = [n for n in names if any(f[4] == n for f in model.faces)]
        for name in used:
            mesh.materials.append(paints[name])
        uv = mesh.uv_layers.new(name='UVMap')
        color = mesh.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
        normals = []
        at = 0
        for poly, (ps, ns, uvs, tint, material), shade in zip(mesh.polygons, model.faces, shades[model.name]):
            poly.material_index = used.index(material)
            for i in range(len(ps)):
                # The exporter turns v over, so turn it over first.
                uv.data[at].uv = (uvs[i][0], 1 - uvs[i][1])
                color.data[at].color = (*tint, shade[i])
                normals.append(to_blender(ns[i]))
                at += 1
        mesh.normals_split_custom_set(normals)
        mesh.color_attributes.active_color = color
        mesh.color_attributes.render_color_index = 0
        thing = bpy.data.objects.new(model.name, mesh)
        bpy.context.collection.objects.link(thing)


def export(path):
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format='GLB',
        export_vertex_color='ACTIVE',
        export_all_vertex_colors=False,
        export_animations=False,
        export_yup=True,
    )


def triangles(model):
    return sum(len(f[0]) - 2 for f in model.faces)
