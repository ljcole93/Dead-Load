// The shotgun and the hands that hold it, drawn in front of the player's eyes.
// For now it only shows its movements, when the address asks with ?weapon.
//
// It goes round with the player but is never inside anything: its depth is
// squeezed up close to the eyes, so that a wall or a door never covers it. It is
// lit as the place the player stands in is lit.
import {
  Bone,
  Color,
  Euler,
  Matrix4,
  type Mesh,
  type Object3D,
  PointLight,
  ShaderChunk,
  MeshStandardMaterial,
  SRGBColorSpace,
  SkinnedMesh,
  type Texture,
  TextureLoader,
  Vector3,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import colorPicture from '../assets/textures/weapon.webp?url';
import bumpPicture from '../assets/textures/weapon-bumps.webp?url';
import surfacePicture from '../assets/textures/weapon-surface.webp?url';
import model from '../assets/models/weapon.glb?url';
import look from '../data/look.json' with { type: 'json' };
import data from '../data/weapon.json' with { type: 'json' };
import player from '../data/player.json' with { type: 'json' };
import type { Lamps } from './lamps.ts';
import type { Walker } from './walker.ts';
import { held, playing, seconds as lasts } from './weapon-pose.ts';
import { buildShot, lightAt } from './weapon-shot.ts';

export interface Weapon {
  meshes: Mesh[];
  /** The light a shot throws on whatever is near. It is dark between shots. */
  light: Object3D;
  update(walker: Walker, seconds: number): void;
}

const RADIANS = Math.PI / 180;
// How much of the depth the eyes can see it is squeezed into.
const DEPTH = 0.06;
/** The end of the barrel, from where the gun is held. */
const MUZZLE = new Vector3(0, 0.02, -0.72);
const FLASH_COLOR = new Color(1, 0.66, 0.36);

/** Draws a shape as the eyes would with the weapon's own field of view, in front of all else. */
function upClose(shader: WebGLProgramParametersWithUniforms): void {
  const focal = (1 / Math.tan((data.fieldOfView * RADIANS) / 2)).toFixed(4);
  shader.vertexShader = shader.vertexShader.replace(
    '#include <project_vertex>',
    `#include <project_vertex>
    gl_Position.xy *= ${focal} / projectionMatrix[1][1];
    gl_Position.z = mix(-gl_Position.w, gl_Position.z, ${DEPTH});`,
  );
}

export async function buildWeapon(lamps: Lamps, surroundings: Texture, asked: string): Promise<Weapon> {
  const loader = new TextureLoader();
  const [file, map, normalMap, surface] = await Promise.all([
    new GLTFLoader().loadAsync(model),
    loader.loadAsync(colorPicture),
    loader.loadAsync(bumpPicture),
    loader.loadAsync(surfacePicture),
  ]);
  for (const picture of [map, normalMap, surface]) {
    picture.flipY = false;
    picture.anisotropy = look.anisotropy;
  }
  map.colorSpace = SRGBColorSpace;
  const mesh = file.scene.getObjectsByProperty('isSkinnedMesh', true)[0];
  if (!(mesh instanceof SkinnedMesh)) throw new Error('The weapon has no shape');
  // Light from the place, from each of six sides, and how far its lamps are lit in real time.
  const around = Array.from({ length: 6 }, () => new Color());
  const live = { value: 0 };
  const paint = new MeshStandardMaterial({ map, normalMap, roughnessMap: surface, metalnessMap: surface, envMap: surroundings });
  // Where a shot's light comes from, as seen, and how bright it is.
  const shotAt = { value: new Vector3() };
  const shotLight = { value: 0 };
  paint.onBeforeCompile = (shader) => {
    upClose(shader);
    Object.assign(shader.uniforms, { around: { value: around }, live, shotAt, shotLight });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 around[6];\nuniform float live;\nuniform vec3 shotAt;\nuniform float shotLight;')
      // The light that a shot throws round about starts further back than the muzzle, so it is left out here.
      .replace('#include <lights_fragment_begin>', ShaderChunk.lights_fragment_begin.replace('( NUM_POINT_LIGHTS > 0 )', '( NUM_POINT_LIGHTS < 0 )'))
      .replace('#include <lights_fragment_maps>', 'vec3 noFill = irradiance;\n#include <lights_fragment_maps>\nirradiance = noFill;')
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        reflectedLight.directDiffuse *= live;
        reflectedLight.directSpecular *= live;
        vec3 facing = inverseTransformDirection(normal, viewMatrix);
        vec3 weigh = facing * facing;
        vec3 fill = weigh.x * around[facing.x > 0.0 ? 0 : 1] + weigh.y * around[facing.y > 0.0 ? 2 : 3] + weigh.z * around[facing.z > 0.0 ? 4 : 5];
        reflectedLight.indirectDiffuse += diffuseColor.rgb * fill;
        if (shotLight > 0.0) {
          vec3 toShot = shotAt - geometryPosition;
          IncidentLight fired;
          fired.direction = normalize(toShot);
          fired.color = vec3(1.0, 0.66, 0.36) * shotLight / (dot(toShot, toShot) + 0.08);
          fired.visible = true;
          RE_Direct(fired, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
        }`,
      );
  };
  paint.customProgramCacheKey = () => 'weapon';
  mesh.material = paint;
  // Its bones carry it far from where its box was measured.
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.matrixWorldAutoUpdate = false;

  const bone = (name: string) => {
    const found = mesh.skeleton.bones.find((b) => b.name === name);
    if (!found) throw new Error(`The weapon has no ${name}`);
    return found;
  };
  const bones = { gun: bone('gun'), pump: bone('pump'), hand: bone('hand'), shell: bone('shell'), spent: bone('spent'), armL: bone('armL'), armR: bone('armR') };
  const rest = new Map<Bone, Vector3>(Object.values(bones).map((b) => [b, b.position.clone()]));

  const blast = buildShot(upClose);
  const light = new PointLight(FLASH_COLOR, 0, 9, 1);
  const [muzzle, along] = [new Vector3(), new Vector3()];
  const toEyes = new Matrix4();

  const turned = new Euler(0, 0, 0, 'YXZ');
  const set = (which: Bone, moved: number[], shown = true) => {
    which.position.copy(rest.get(which)!).add({ x: moved[0] ?? 0, y: moved[1] ?? 0, z: moved[2] ?? 0 } as Vector3);
    which.rotation.copy(turned.set((moved[3] ?? 0) * RADIANS, (moved[4] ?? 0) * RADIANS, (moved[5] ?? 0) * RADIANS));
    which.scale.setScalar(shown ? 1 : 0);
  };
  const show = playing(asked);
  const eyes = new Bone();
  eyes.rotation.order = 'YXZ';
  let time = 0;
  /** Which shot this is, so that no two look the same, and how long ago the one before was. */
  let shot = 0;
  let before: number | undefined;

  return {
    meshes: [mesh, blast.mesh],
    light,
    update(walker, seconds) {
      time += seconds;
      const { move, share } = show(time);
      const now = held(move, share);
      set(bones.gun, now.gun.map((v, i) => v + data.place[i]!));
      set(bones.pump, [0, 0, now.pump]);
      set(bones.hand, now.hand);
      set(bones.shell, now.shell, now.show.shell);
      set(bones.spent, now.spent, now.show.spent);
      for (const arm of ['armL', 'armR'] as const) bones[arm].rotation.copy(turned.set(now[arm][0]! * RADIANS, now[arm][1]! * RADIANS, now[arm][2]! * RADIANS));
      const age = move === 'fire' ? share * lasts('fire') : undefined;
      if (age !== undefined && (before === undefined || age < before)) shot++;
      before = age;
      eyes.position.set(walker.x, walker.y + player.eyeHeight, walker.z);
      eyes.rotation.set(walker.pitch, walker.yaw, 0);
      eyes.updateMatrix();
      mesh.matrixWorld.copy(eyes.matrix);
      // The bones hang from the file's own root, so that is moved with the eyes.
      bones.gun.parent!.matrixAutoUpdate = false;
      bones.gun.parent!.matrix.copy(eyes.matrix);
      bones.gun.parent!.updateMatrixWorld(true);
      mesh.bindMatrixInverse.copy(mesh.matrixWorld).invert();
      // The muzzle and the barrel's line, from the eyes.
      toEyes.copy(eyes.matrix).invert().multiply(bones.gun.matrixWorld);
      muzzle.copy(MUZZLE).applyMatrix4(toEyes);
      along.set(0, 0, -1).transformDirection(toEyes);
      const bright = age === undefined ? 0 : lightAt(age);
      // Held close behind the muzzle, so that a wall at arm's length is in front of it.
      light.position.set(muzzle.x * 0.5, muzzle.y * 0.5, -0.15).applyMatrix4(eyes.matrix);
      light.intensity = data.shot.light * bright;
      shotLight.value = data.shot.lightOnHands * bright;
      // Seen with the weapon's own field of view, but lit in the eyes' own space.
      shotAt.value.copy(muzzle).addScaledVector(along, 0.05);
      shotAt.value.y += 0.05;
      live.value = lamps.probe(eyes.position, around);
      // Its shine comes from the place too, so there is none in the dark.
      const place = around.reduce((sum, c) => sum + c.r + c.g + c.b, 0) / 18 + live.value * lamps.power.value;
      paint.envMapIntensity = look.reflections * Math.min(1.5, place * 1.4);
      blast.update(age, shot, muzzle, along, place, eyes.matrix);
    },
  };
}
