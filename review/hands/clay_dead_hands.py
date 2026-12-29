# The dead's hands: which side of the hand do the fingertips fold to, against the thumb's side?
import bpy, numpy as np, sys
from mathutils import Vector
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=sys.argv[1])
o=bpy.data.objects['zombie']; rig=bpy.data.objects['rig']
if rig.animation_data: rig.animation_data.action=None
rig.data.pose_position='REST'
bpy.data.objects['Icosphere'].hide_render=True
sc=bpy.context.scene; sc.render.engine='CYCLES'; sc.cycles.samples=16; sc.render.resolution_x=sc.render.resolution_y=560
sc.world=bpy.data.worlds.new('w'); sc.world.use_nodes=True; sc.world.node_tree.nodes['Background'].inputs[1].default_value=0.8
m=bpy.data.materials.new('clay'); m.use_nodes=True; m.node_tree.nodes['Principled BSDF'].inputs[0].default_value=(.6,.6,.62,1)
o.data.materials.clear(); o.data.materials.append(m)
sun=bpy.data.objects.new('s',bpy.data.lights.new('s','SUN')); sun.data.energy=2.5; sc.collection.objects.link(sun)
cam=bpy.data.objects.new('c',bpy.data.cameras.new('c')); cam.data.type='ORTHO'; cam.data.ortho_scale=0.26; sc.collection.objects.link(cam); sc.camera=cam
P=np.array([o.matrix_world@v.co for v in o.data.vertices])
for s in 'LR':
    gi=o.vertex_groups['hand'+s].index
    c=Vector(P[[v.index for v in o.data.vertices if any(g.group==gi and g.weight>0.9 for g in v.groups)]].mean(0))
    x=1 if s=='L' else -1
    for n,d in (('outer',(x,0.15,0.1)),('inner',(-x,-0.3,0.0)),('ahead',(0,-1,0.1))):
        d=Vector(d).normalized(); cam.location=c+d; cam.rotation_euler=(-d).to_track_quat('-Z','Y').to_euler(); cam.data.clip_start=0.8; cam.data.clip_end=1.25
        sun.rotation_euler=cam.rotation_euler; sun.rotation_euler[0]-=0.6
        sc.render.filepath=f'{sys.argv[2]}/c-{s}-{n}.png'; bpy.ops.render.render(write_still=True)
