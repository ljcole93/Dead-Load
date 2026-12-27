# Gets the zombies ready for a phone: fewer triangles, muted colors, one
# draw call each, and only the animations the game shows.
#
#   python art/zombies.py <folder holding the kit's Characters/glTF files>
#
# The originals are the Zombie Apocalypse Kit by Quaternius (CC0). They are not
# kept here. docs/ASSETS.md says where they come from.
import colorsys
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'src/assets/models')
KEEP = {'Idle', 'Walk'}
TRIANGLES = 3000


def linear(v):
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def muted(r, g, b):
    """Washes the kit's bright palette out to something seen at night."""
    h, s, v = colorsys.rgb_to_hsv(r, g, b)
    r, g, b = colorsys.hsv_to_rgb(h, s * 0.42, 0.1 + v * 0.62)
    # A little cold gray in everything, so they share the room's light.
    return tuple(linear(c * 0.88 + m * 0.12) for c, m in zip((r, g, b), (0.36, 0.38, 0.37)))


def closed_in(mesh):
    """Contact shading: how much of each point is hemmed in by the body itself."""
    points = [v.co.copy() for v in mesh.vertices]
    tree = BVHTree.FromPolygons(points, [tuple(p.vertices) for p in mesh.polygons])
    rays = 32
    out = []
    for v in mesh.vertices:
        n = v.normal
        side = n.orthogonal().normalized()
        other = n.cross(side)
        closed = 0
        for i in range(rays):
            up = (1 - (i + 0.5) / rays) ** 0.5
            flat = (1 - up * up) ** 0.5
            a = 2.399963 * i
            way = side * (flat * math.cos(a)) + other * (flat * math.sin(a)) + n * up
            hit = tree.ray_cast(v.co + n * 0.01, way, 0.45)
            if hit[0] is not None:
                closed += 1 - hit[3] / 0.45
        out.append(1 - closed / rays)
    return out


def prepare(source, name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=source)
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.find_armature()]
    for o in [o for o in bpy.context.scene.objects if o.type == 'MESH' and o not in meshes]:
        bpy.data.objects.remove(o)
    rig = meshes[0].find_armature()

    image = next(i for i in bpy.data.images if i.size[0] > 0)
    wide, tall = image.size
    pixels = list(image.pixels)
    for o in meshes:
        mesh = o.data
        while mesh.color_attributes:
            mesh.color_attributes.remove(mesh.color_attributes[0])
        uv = mesh.uv_layers.active.data
        color = mesh.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
        for poly in mesh.polygons:
            middle = sum((uv[i].uv for i in poly.loop_indices), Vector((0, 0))) / poly.loop_total
            x, y = min(wide - 1, int(middle.x % 1 * wide)), min(tall - 1, int(middle.y % 1 * tall))
            tint = muted(*pixels[(y * wide + x) * 4 : (y * wide + x) * 4 + 3])
            for i in poly.loop_indices:
                color.data[i].color = (*tint, 1)
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:
        o.select_set(True)
    body = max(meshes, key=lambda o: len(o.data.polygons))
    bpy.context.view_layer.objects.active = body
    if len(meshes) > 1:
        bpy.ops.object.join()
    mesh = body.data
    before = sum(p.loop_total - 2 for p in mesh.polygons)

    # Seams split the skin into pieces, which would come apart when thinned.
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=0.0001)
    bpy.ops.object.mode_set(mode='OBJECT')
    thin = body.modifiers.new('Thin', 'DECIMATE')
    thin.ratio = min(1, TRIANGLES / before)
    bpy.ops.object.modifier_move_to_index(modifier='Thin', index=0)
    bpy.ops.object.modifier_apply(modifier='Thin')
    mesh = body.data
    after = sum(p.loop_total - 2 for p in mesh.polygons)
    for poly in mesh.polygons:
        poly.use_smooth = True

    random.seed(name)
    shade = closed_in(mesh)
    grime = [random.uniform(0.82, 1.08) for _ in mesh.vertices]
    color = mesh.color_attributes[0]
    for loop in mesh.loops:
        r, g, b, _ = color.data[loop.index].color
        k = grime[loop.vertex_index]
        color.data[loop.index].color = (r * k, g * k, b * k, shade[loop.vertex_index])
    mesh.color_attributes.active_color = color
    mesh.color_attributes.render_color_index = 0
    while mesh.uv_layers:
        mesh.uv_layers.remove(mesh.uv_layers[0])
    mesh.materials.clear()
    mesh.materials.append(bpy.data.materials.new('skin'))
    for poly in mesh.polygons:
        poly.material_index = 0
    body.name = mesh.name = rig.name = name

    if rig.animation_data:
        rig.animation_data.action = None
        for track in list(rig.animation_data.nla_tracks):
            if track.name.split('|')[-1].split('.')[0] not in KEEP:
                rig.animation_data.nla_tracks.remove(track)
    for action in list(bpy.data.actions):
        if action.name.split('|')[-1].split('.')[0] not in KEEP:
            bpy.data.actions.remove(action)

    path = os.path.join(OUT, f'{name}.glb')
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', export_vertex_color='ACTIVE', export_all_vertex_colors=False,
        export_animations=True, export_animation_mode='NLA_TRACKS', export_optimize_animation_size=True, export_yup=True,
    )
    print(f'{name:16} {before} to {after} triangles, {os.path.getsize(path) / 1e6:.2f} MB, height {max(v.co.z for v in mesh.vertices):.2f}')


def main():
    folder = sys.argv[1]
    for file, name in (('Zombie_Basic', 'zombie-basic'), ('Zombie_Arm', 'zombie-arm'), ('Zombie_Chubby', 'zombie-chubby'), ('Zombie_Ribcage', 'zombie-ribcage')):
        prepare(os.path.join(folder, f'{file}.gltf'), name)


if __name__ == '__main__':
    main()
