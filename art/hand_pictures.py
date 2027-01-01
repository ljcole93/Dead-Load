# Clay and painted pictures of the hands in each pose, to judge by eye: the model
# the game loads, its bones turned as the game turns them.
#
#   node art/grip_frames.ts poses > poses.json
#   python art/hand_pictures.py poses.json <folder> [pose ...]
#
# Each pose gives a sheet: clay above and painted below, seen from the palm, the
# back, the thumb's side and the player's eyes.
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector
from PIL import Image, ImageDraw

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hand_rig  # noqa: E402
import weapon  # noqa: E402
from grip_check import bent, model  # noqa: E402

SIZE = 620
EYES = (1240, 620)


def materials(at):
    clay = bpy.data.materials.new('clay')
    clay.use_nodes = True
    clay.node_tree.nodes['Principled BSDF'].inputs[0].default_value = (0.55, 0.55, 0.57, 1)
    clay.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.6
    painted = bpy.data.materials.new('painted')
    painted.use_nodes = True
    tree = painted.node_tree
    shade = tree.nodes['Principled BSDF']

    def picture(name, plain):
        node = tree.nodes.new('ShaderNodeTexImage')
        node.image = bpy.data.images.load(os.path.join(weapon.PICTURES, name))
        if plain:
            node.image.colorspace_settings.name = 'Non-Color'
        return node

    tree.links.new(picture('weapon.webp', False).outputs[0], shade.inputs['Base Color'])
    bumps = tree.nodes.new('ShaderNodeNormalMap')
    tree.links.new(picture('weapon-bumps.webp', True).outputs[0], bumps.inputs['Color'])
    tree.links.new(bumps.outputs[0], shade.inputs['Normal'])
    split = tree.nodes.new('ShaderNodeSeparateColor')
    tree.links.new(picture('weapon-surface.webp', True).outputs[0], split.inputs[0])
    tree.links.new(split.outputs[1], shade.inputs['Roughness'])
    tree.links.new(split.outputs[2], shade.inputs['Metallic'])
    return {'clay': clay, 'painted': painted}


def mesh(name, points, faces, uv, material):
    made = bpy.data.meshes.new(name)
    made.from_pydata(points.tolist(), [], faces.tolist())
    layer = made.uv_layers.new(name='uv')
    # The pictures' first row is at the top.
    flat = uv[faces].reshape(-1, 2).astype(np.float32)
    flat[:, 1] = 1 - flat[:, 1]
    layer.data.foreach_set('uv', flat.ravel())
    for polygon in made.polygons:
        polygon.use_smooth = True
    made.materials.append(material)
    thing = bpy.data.objects.new(name, made)
    bpy.context.collection.objects.link(thing)
    return thing


def look(camera, sun, at, towards, up):
    """Puts the camera so that it looks along towards, with up at the top."""
    z = -towards.normalized()
    x = up.cross(z).normalized()
    y = z.cross(x)
    turn = Matrix((x, y, z)).transposed()
    camera.location = at - towards.normalized() * 0.8
    camera.rotation_euler = turn.to_euler()
    lit = (turn @ Matrix.Rotation(-0.6, 3, 'X') @ Matrix.Rotation(-0.4, 3, 'Y')).to_euler()
    sun.rotation_euler = lit


def main():
    file, folder, *wanted = sys.argv[1:]
    with open(file) as f:
        poses = json.load(f)
    os.makedirs(folder, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    at, index, names, pivot, parent = model()
    uv = at['TEXCOORD_0'].astype(float) / 65535
    mats = materials(at)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 10
    scene.world = bpy.data.worlds.new('w')
    scene.world.use_nodes = True
    back = scene.world.node_tree.nodes['Background']
    back.inputs[0].default_value = (0.16, 0.18, 0.2, 1)
    back.inputs[1].default_value = 2.2
    scene.view_settings.view_transform = 'Standard'
    sun = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN'))
    sun.data.energy = 3
    scene.collection.objects.link(sun)
    camera = bpy.data.objects.new('c', bpy.data.cameras.new('c'))
    scene.collection.objects.link(camera)
    scene.camera = camera

    main_bone = np.array(names)[at['JOINTS_0'][np.arange(len(uv)), at['WEIGHTS_0'].argmax(1)]]
    left = np.array(['L' in n[-2:] for n in main_bone])
    arm = np.array([n in ('foreL', 'upperL') for n in main_bone])
    shell = main_bone == 'shell'
    of_face = lambda on: index[on[index].all(1)]
    for name, pose in poses.items():
        if wanted and name not in wanted:
            continue
        points, _ = bent(pose, at, names, pivot, parent)
        # The hand's own directions, to look at it from.
        turn = hand_rig.matrix(pose['handL'][3:])
        wrist = Vector(pose['handL'][:3])
        x, y, z = (Vector(turn[:, i]) for i in range(3))
        middle = wrist - z * 0.085 - y * 0.012
        views = (('palm', y, -z), ('back', -y, -z), ('thumb side', -x, y))
        with_shell = name in ('shell', 'push')
        rows = []
        for material in ('clay', 'painted'):
            row = []
            alone = [mesh('hand', points, of_face(left | (shell & with_shell)), uv, mats[material])]
            for label, towards, up in views:
                camera.data.type = 'ORTHO'
                camera.data.ortho_scale = 0.27
                camera.data.clip_start, camera.data.clip_end = 0.1, 3
                look(camera, sun, middle, towards, up)
                scene.render.resolution_x = scene.render.resolution_y = SIZE
                row.append((label, shot(scene, folder)))
            for thing in alone:
                bpy.data.objects.remove(thing)
            whole = mesh('all', points, of_face(~shell | with_shell), uv, mats[material])
            camera.data.type = 'PERSP'
            camera.data.sensor_fit = 'VERTICAL'
            camera.data.angle_y = math.radians(json.load(open(os.path.join(weapon.ROOT, 'src/data/weapon.json')))['fieldOfView'])
            camera.data.clip_start = 0.02
            look(camera, sun, Vector((0, 0, -0.8)), Vector((0, 0, -1)), Vector((0, 1, 0)))
            scene.render.resolution_x, scene.render.resolution_y = EYES
            row.append(("the player's eyes", shot(scene, folder)))
            bpy.data.objects.remove(whole)
            rows.append(row)
        sheet = Image.new('RGB', (SIZE * 3 + EYES[0], SIZE * 2))
        draw = ImageDraw.Draw(sheet)
        for j, row in enumerate(rows):
            for i, (label, image) in enumerate(row):
                sheet.paste(image, (i * SIZE, j * SIZE))
                draw.text((i * SIZE + 12, j * SIZE + 10), f'{name}: {label}', fill=(255, 255, 255), font_size=22)
        sheet.save(os.path.join(folder, f'{name}.jpg'), quality=88)
    os.remove(os.path.join(folder, 'view.png'))


def shot(scene, folder):
    scene.render.filepath = os.path.join(folder, 'view.png')
    bpy.ops.render.render(write_still=True)
    return Image.open(scene.render.filepath).convert('RGB')


if __name__ == '__main__':
    main()
