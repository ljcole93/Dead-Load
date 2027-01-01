// The shotgun and the hands that hold it, drawn in front of the player's eyes.
// For now it only shows its movements, when the address asks with ?weapon.
//
// It goes round with the player but is never inside anything: its depth is
// squeezed up close to the eyes, so that a wall or a door never covers it. It is
// lit as the place the player stands in is lit.
import {
  Bone,
  Color,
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
import { FINGERS, type Side, turns } from './hands.ts';
import player from '../data/player.json' with { type: 'json' };
import type { Lamps } from './lamps.ts';
import type { Walker } from './walker.ts';
import { type Motion, arm, cuff, playing } from './weapon-motion.ts';
import { buildShot, lightAt } from './weapon-shot.ts';

/** Radians of turn, and metres to the right, up and back. */
export interface Jolt {
  pitch: number;
  yaw: number;
  roll: number;
  x: number;
  y: number;
  z: number;
}

export interface Weapon {
  meshes: Mesh[];
  /** The light a shot throws on whatever is near. It is dark between shots. */
  light: Object3D;
  /**
   * Returns how far the head is jolted from where the player looks and stands.
   * Only the view takes it: the aim and the walker never do.
   */
  update(walker: Walker, seconds: number): Jolt;
  /** Fires, works the pump, keeps still for a moment, and tells of moments: see Motion. */
  fire: Motion['fire'];
  pump: Motion['pump'];
  hold: Motion['hold'];
  listen: Motion['listen'];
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
  // What the room throws back of it, which lights the sides turned to the eyes.
  const shotBack = { value: 0 };
  paint.onBeforeCompile = (shader) => {
    upClose(shader);
    Object.assign(shader.uniforms, { around: { value: around }, live, shotAt, shotLight, shotBack });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 around[6];\nuniform float live;\nuniform vec3 shotAt;\nuniform float shotLight;\nuniform float shotBack;')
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
        reflectedLight.indirectDiffuse += diffuseColor.rgb * (fill + vec3(1.0, 0.76, 0.52) * shotBack);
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
  // The trigger is a piece of the gun's shape with no bone of its own: its corners are moved.
  const corners = mesh.geometry.getAttribute('position');
  const triggers: number[] = [];
  for (let i = 0; i < corners.count; i++) {
    const [x, y, z] = [corners.getX(i), corners.getY(i), corners.getZ(i)];
    if (Math.abs(x) < 0.003 && y > -0.059 && y < -0.035 && z > -0.076 && z < -0.064) triggers.push(i);
  }
  const triggerRest = triggers.map((i) => corners.getZ(i));
  let drawnBack = 0;
  // Its bones carry it far from where its box was measured.
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.matrixWorldAutoUpdate = false;

  const bone = (name: string) => {
    const found = mesh.skeleton.bones.find((b) => b.name === name);
    if (!found) throw new Error(`The weapon has no ${name}`);
    return found;
  };
  const names = ['gun', 'pump', 'handL', 'handR', 'shell', 'spent', 'foreL', 'upperL', 'foreR', 'upperR', 'cuffL', 'cuffR'] as const;
  const bones = Object.fromEntries(names.map((name) => [name, bone(name)])) as Record<(typeof names)[number], Bone>;
  // Those with no parent hang from the file's own root, which is moved with the eyes.
  const root = bones.gun.parent!;
  root.matrixAutoUpdate = false;
  const pumpRest = bones.pump.position.clone();
  // Each hand's joints, three to a finger from its root.
  const jointsOf = (side: Side, end: 'L' | 'R') => FINGERS.map((name) => ({ name, side, bones: [1, 2, 3].map((i) => bone(`${name}${end}${i}`)) }));
  const fingers = [...jointsOf('left', 'L'), ...jointsOf('right', 'R')];

  const blast = buildShot(upClose);
  const light = new PointLight(FLASH_COLOR, 0, data.shot.reach, 1);
  const [muzzle, along, way] = [new Vector3(), new Vector3(), new Vector3()];
  const straight = new Vector3(0, 0, 1);

  const motion = playing(asked);
  const eyes = new Bone();
  const [stood, off] = [new Vector3(), new Vector3()];
  eyes.rotation.order = 'YXZ';
  /** The last shot drawn, how long ago it was when first drawn, and how long it has been drawn for. */
  let drawn = 0;
  let late = 0;

  /** Turns one half of an arm to run from one point to another. */
  const lay = (part: Bone, from: Vector3, to: Vector3) => {
    part.position.copy(from);
    part.quaternion.setFromUnitVectors(straight, way.copy(to).sub(from).normalize());
  };

  return {
    meshes: [mesh, blast.mesh],
    light,
    fire: motion.fire,
    pump: motion.pump,
    hold: motion.hold,
    listen: motion.listen,
    update(walker, seconds) {
      const now = motion.advance(seconds, walker);
      (window as unknown as Record<string, unknown>)['now_'] = { move: now.move, age: now.age, shot: now.shot, camera: now.camera.x };
      bones.gun.position.copy(now.gun);
      bones.gun.quaternion.copy(now.gunTurn);
      bones.pump.position.copy(pumpRest);
      bones.pump.position.z += now.pump;
      if (now.trigger !== drawnBack) {
        drawnBack = now.trigger;
        triggers.forEach((i, n) => corners.setZ(i, triggerRest[n]! + drawnBack));
        corners.needsUpdate = true;
      }
      bones.handL.position.copy(now.hand);
      bones.handL.quaternion.copy(now.handTurn);
      bones.handR.position.copy(now.rightWrist);
      bones.handR.quaternion.copy(now.rightTurn);
      for (const finger of fingers) turns(finger.side, finger.name, now.fingers[finger.side][finger.name]).forEach((turned, i) => finger.bones[i]!.quaternion.copy(turned));
      for (const [part, at, turned, seen] of [
        [bones.shell, now.shell, now.shellTurn, now.shellSeen],
        [bones.spent, now.spent, now.spentTurn, now.spentSeen],
      ] as const) {
        part.position.copy(at);
        part.quaternion.copy(turned);
        part.scale.setScalar(seen ? 1 : 0);
      }
      for (const [side, wrist, turned, fore, upper, knit] of [
        ['left', now.hand, now.handTurn, bones.foreL, bones.upperL, bones.cuffL],
        ['right', now.rightWrist, now.rightTurn, bones.foreR, bones.upperR, bones.cuffR],
      ] as const) {
        const left = side === 'left';
        const { elbow, top } = arm(side, wrist, turned, now.back, left ? now.lead : now.rightLead, left ? now.give : now.rightGive, left ? now.trail : now.rightTrail);
        lay(fore, wrist, elbow);
        lay(upper, elbow, top);
        knit.position.copy(wrist);
        cuff(side, turned, way.copy(elbow).sub(wrist), knit.quaternion);
      }
      stood.set(walker.x, walker.y + player.eyeHeight, walker.z);
      eyes.position.copy(stood);
      eyes.rotation.set(walker.pitch + now.camera.x, walker.yaw + now.camera.y, now.camera.z);
      eyes.position.add(off.copy(now.shake).applyQuaternion(eyes.quaternion));
      eyes.updateMatrix();
      mesh.matrixWorld.copy(eyes.matrix);
      root.matrix.copy(eyes.matrix);
      root.updateMatrixWorld(true);
      mesh.bindMatrixInverse.copy(mesh.matrixWorld).invert();
      // The muzzle and the barrel's line, from the eyes.
      muzzle.copy(MUZZLE).applyQuaternion(now.gunTurn).add(now.gun);
      along.set(0, 0, -1).applyQuaternion(now.gunTurn);
      // The first picture of a shot shows it at its brightest, however late it comes.
      if (now.shot !== drawn) [drawn, late] = [now.shot, asked.includes(':') ? 0 : now.age];
      const age = now.shot > 0 ? now.age - late : undefined;
      const bright = age === undefined ? 0 : lightAt(age);
      // From where the player stands, so that a shake changes no light.
      live.value = lamps.probe(stood, around);
      const place = around.reduce((sum, c) => sum + c.r + c.g + c.b, 0) / 18 + live.value * lamps.power.value;
      /** 0 in a lit room and 1 in the dark, where a flash is far more than the eye has. */
      const dark = Math.min(1, Math.max(0, 1 - place / data.shot.litPlace));
      // Held close behind the muzzle, so that a wall at arm's length is in front of it.
      light.position.set(muzzle.x * 0.5, muzzle.y * 0.5, -0.15).applyMatrix4(eyes.matrix);
      light.intensity = (data.shot.light + data.shot.darkLight * dark) * bright;
      light.distance = data.shot.reach + data.shot.darkReach * dark;
      shotLight.value = (data.shot.lightOnHands + data.shot.darkLightOnHands * dark) * bright;
      shotBack.value = data.shot.darkBounce * dark * bright;
      // Seen with the weapon's own field of view, but lit in the eyes' own space.
      shotAt.value.copy(muzzle).addScaledVector(along, 0.05);
      shotAt.value.y += 0.05;
      // Its shine comes from the place too, so there is none in the dark.
      paint.envMapIntensity = look.reflections * Math.min(1.5, place * 1.4);
      blast.update(age, now.shot, muzzle, along, place, dark, eyes.matrix);
      return { pitch: now.camera.x, yaw: now.camera.y, roll: now.camera.z, x: now.shake.x, y: now.shake.y, z: now.shake.z };
    },
  };
}
