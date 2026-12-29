// The shotgun and the hands that hold it, drawn in front of the player's eyes.
// For now it only shows its movements, when the address asks with ?weapon.
//
// It goes round with the player but is never inside anything: its depth is
// squeezed up close to the eyes, so that a wall or a door never covers it. It is
// lit as the place the player stands in is lit.
import {
  AdditiveBlending,
  Bone,
  CanvasTexture,
  Color,
  Euler,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  SkinnedMesh,
  type Texture,
  TextureLoader,
  Vector3,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import colorPicture from '../assets/textures/weapon.webp?url';
import bumpPicture from '../assets/textures/weapon-bumps.webp?url';
import surfacePicture from '../assets/textures/weapon-surface.webp?url';
import model from '../assets/models/weapon.glb?url';
import look from '../data/look.json' with { type: 'json' };
import data from '../data/weapon.json' with { type: 'json' };
import player from '../data/player.json' with { type: 'json' };
import type { Lamps } from './lamps.ts';
import type { Walker } from './walker.ts';
import { held, playing } from './weapon-pose.ts';

export interface Weapon {
  meshes: Mesh[];
  update(walker: Walker, seconds: number): void;
}

const RADIANS = Math.PI / 180;
// How much of the depth the eyes can see it is squeezed into.
const DEPTH = 0.06;
const MUZZLE = new Matrix4().makeTranslation(0, 0.02, -0.77);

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

function flashPicture(): CanvasTexture {
  const board = document.createElement('canvas');
  board.width = board.height = 128;
  const pen = board.getContext('2d')!;
  const fade = pen.createRadialGradient(64, 64, 2, 64, 64, 62);
  fade.addColorStop(0, 'rgba(255,248,225,1)');
  fade.addColorStop(0.3, 'rgba(255,196,110,0.85)');
  fade.addColorStop(1, 'rgba(200,90,30,0)');
  pen.fillStyle = fade;
  pen.beginPath();
  // A ragged star.
  for (let i = 0; i < 14; i++) {
    const [a, r] = [(i / 14) * Math.PI * 2, i % 2 ? 20 : 40 + ((i * 37) % 23)];
    pen.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
  }
  pen.fill();
  const texture = new CanvasTexture(board);
  texture.colorSpace = SRGBColorSpace;
  return texture;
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
  paint.onBeforeCompile = (shader) => {
    upClose(shader);
    Object.assign(shader.uniforms, { around: { value: around }, live });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 around[6];\nuniform float live;')
      .replace('#include <lights_fragment_maps>', 'vec3 noFill = irradiance;\n#include <lights_fragment_maps>\nirradiance = noFill;')
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        reflectedLight.directDiffuse *= live;
        reflectedLight.directSpecular *= live;
        vec3 facing = inverseTransformDirection(normal, viewMatrix);
        vec3 weigh = facing * facing;
        vec3 fill = weigh.x * around[facing.x > 0.0 ? 0 : 1] + weigh.y * around[facing.y > 0.0 ? 2 : 3] + weigh.z * around[facing.z > 0.0 ? 4 : 5];
        reflectedLight.indirectDiffuse += diffuseColor.rgb * fill;`,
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
  const bones = { gun: bone('gun'), pump: bone('pump'), hand: bone('hand'), shell: bone('shell'), spent: bone('spent') };
  const rest = new Map<Bone, Vector3>(Object.values(bones).map((b) => [b, b.position.clone()]));

  // The flash at the muzzle: two crossed sheets and one facing the player.
  const sheet = new PlaneGeometry(0.19, 0.19);
  const flashShape = mergeGeometries([sheet.clone(), sheet.clone().rotateY(Math.PI / 2), sheet.clone().rotateX(Math.PI / 2)]);
  const flashPaint = new MeshBasicMaterial({ map: flashPicture(), blending: AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false, side: 2 });
  flashPaint.onBeforeCompile = upClose;
  flashPaint.customProgramCacheKey = () => 'weapon flash';
  const flash = new Mesh(flashShape, flashPaint);
  flash.frustumCulled = false;
  flash.matrixAutoUpdate = false;
  flash.matrixWorldAutoUpdate = false;
  flash.renderOrder = 2;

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

  return {
    meshes: [mesh, flash],
    update(walker, seconds) {
      time += seconds;
      const { move, share } = show(time);
      const now = held(move, share);
      set(bones.gun, now.gun.map((v, i) => v + data.place[i]!));
      set(bones.pump, [0, 0, now.pump]);
      set(bones.hand, now.hand);
      set(bones.shell, now.shell, now.show.shell);
      set(bones.spent, now.spent, now.show.spent);
      eyes.position.set(walker.x, walker.y + player.eyeHeight, walker.z);
      eyes.rotation.set(walker.pitch, walker.yaw, 0);
      eyes.updateMatrix();
      mesh.matrixWorld.copy(eyes.matrix);
      // The bones hang from the file's own root, so that is moved with the eyes.
      bones.gun.parent!.matrixAutoUpdate = false;
      bones.gun.parent!.matrix.copy(eyes.matrix);
      bones.gun.parent!.updateMatrixWorld(true);
      mesh.bindMatrixInverse.copy(mesh.matrixWorld).invert();
      // At the muzzle, turned as the gun is.
      flash.visible = now.show.flash;
      flash.matrixWorld.copy(bones.gun.matrixWorld).multiply(MUZZLE);
      live.value = lamps.probe(eyes.position, around);
      // Its shine comes from the place too, so there is none in the dark.
      const bright = around.reduce((sum, c) => sum + c.r + c.g + c.b, 0) / 18 + live.value * lamps.power.value;
      paint.envMapIntensity = look.reflections * Math.min(1.5, bright * 1.4);
    },
  };
}
