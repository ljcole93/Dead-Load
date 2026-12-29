import bpy, numpy as np, sys, math
from mathutils import Vector, Matrix
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=sys.argv[1])
rig=next((o for o in bpy.data.objects if o.type=='ARMATURE'),None)
meshes=[o for o in bpy.data.objects if o.type=='MESH' and o.name!='Icosphere']
print('meshes',[(o.name,len(o.data.vertices),[g.name for g in o.vertex_groups]) for o in meshes]); print('bones',[b.name for b in rig.data.bones] if rig else None)
o=max(meshes,key=lambda o:len(o.data.vertices))
if rig.animation_data: rig.animation_data.action=None
names=('hand','thumb','curl','tips'); gi={o.vertex_groups[n].index for n in names}
keep={v.index for v in o.data.vertices if sum(g.weight for g in v.groups if g.group in gi)>0.5}
# only the hand stays
import bmesh
bm=bmesh.new(); bm.from_mesh(o.data); bmesh.ops.delete(bm,geom=[v for v in bm.verts if v.index not in keep],context='VERTS'); bm.to_mesh(o.data)
if 'Icosphere' in bpy.data.objects: bpy.data.objects['Icosphere'].hide_render=True
sc=bpy.context.scene; sc.render.engine='CYCLES'; sc.cycles.samples=12; sc.render.resolution_x=sc.render.resolution_y=480
sc.world=bpy.data.worlds.new('w'); sc.world.use_nodes=True; sc.world.node_tree.nodes['Background'].inputs[1].default_value=0.8
m=bpy.data.materials.new('clay'); m.use_nodes=True; m.node_tree.nodes['Principled BSDF'].inputs[0].default_value=(.6,.6,.62,1)
o.data.materials.clear(); o.data.materials.append(m)
sun=bpy.data.objects.new('s',bpy.data.lights.new('s','SUN')); sun.data.energy=2.5; sc.collection.objects.link(sun)
cam=bpy.data.objects.new('c',bpy.data.cameras.new('c')); cam.data.type='ORTHO'; cam.data.ortho_scale=0.26; sc.collection.objects.link(cam); sc.camera=cam
# game axes (x right, y up, z back) to Blender's (x, -z, y)
G=lambda v:Vector((v[0],-v[2],v[1]))
def turn(name,deg):
    pb=rig.pose.bones[name]; R=Matrix.Rotation(math.radians(deg),4,G((0,0,1)))
    rest=pb.bone.matrix_local; pb.matrix_basis=rest.inverted()@Matrix.Translation(rest.translation)@R@Matrix.Translation(-rest.translation)@rest
for pose,(c,t,th) in (('grip',(0,0,0)),('open',(-45,-35,30))):
    turn('curl',c); turn('tips',t); turn('thumb',th); bpy.context.view_layer.update()
    e=o.evaluated_get(bpy.context.evaluated_depsgraph_get()); q=np.array([e.matrix_world@v.co for v in e.data.vertices]); c0=Vector((q.max(0)+q.min(0))/2)
    for n,d in (('muzzle',(0.15,0,-1)),('above',(0,1,0.01)),('below',(-0.35,-0.94,0))):
        d=G(d).normalized(); cam.location=c0+d; cam.rotation_euler=(-d).to_track_quat('-Z','Y').to_euler(); sun.rotation_euler=cam.rotation_euler; sun.rotation_euler[0]-=0.6
        sc.render.filepath=f'{sys.argv[2]}/w-{pose}-{n}.png'; bpy.ops.render.render(write_still=True)
