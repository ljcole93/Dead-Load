// The dead as they are seen. src/combat says where each is and what it is doing,
// and nothing here decides that.
//
// All of them are one mesh, drawn in one go: every body's points are there, each
// hung on its own copy of the bones, and only the triangles of those in view are
// listed. Each is drawn with the full body, the light one or a distant one of a
// few boxes, the nearest the best.
import {
  AnimationMixer,
  Bone,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DataTexture,
  DynamicDrawUsage,
  FloatType,
  type Frustum,
  Group,
  LoopOnce,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NearestFilter,
  type Object3D,
  RGBAFormat,
  ShaderChunk,
  Skeleton,
  SkinnedMesh,
  Sphere,
  SRGBColorSpace,
  type Texture,
  Vector3,
  type AnimationAction,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import figure from '../assets/models/zombie.glb?url';
import farFigure from '../assets/models/zombie-far.glb?url';
import combat from '../data/combat.json' with { type: 'json' };
import night from '../data/night.json' with { type: 'json' };
import data from '../data/zombies.json' with { type: 'json' };
import look from '../data/look.json' with { type: 'json' };
import type { Doing } from '../combat/dead.ts';
import { FULL, LIGHT, NONE, type Tier, pick } from './detail.ts';
import { type Lamps, skipUnlit } from './lamps.ts';
import type { Point } from './light.ts';
import { STATION } from './layout.ts';
import { type Place, placesAt } from './sight.ts';
import { SHADOWS } from './shadows.ts';

const PICTURES = import.meta.glob<string>('../assets/textures/zombie-*.webp', { eager: true, query: '?url', import: 'default' });

/** One of the dead, as it is to be shown. */
export interface Shown {
  x: number;
  y: number;
  z: number;
  yaw: number;
  doing: Doing;
  /** How long it has been doing that, in ticks, which can fall between two. */
  ticks: number;
}

export interface Zombies {
  group: Group;
  /** Where those casting shadows stand, for the lamps whose shadows they fall in. */
  spots: Point[];
  /** Takes where they all are now. */
  show(dead: readonly Shown[]): void;
  /** Moves them on and lists those in view. True if a different set now casts shadows. */
  draw(seconds: number, eye: Point, view: Frustum, seen: ReadonlySet<Place>): boolean;
}

const SLOTS = combat.horde.most;
/** The height of the model, which its sizes are given against. */
const MODEL_TALL = 1.79;
const TICK = 1 / night.ticksPerSecond;
// The blows of one of them that beats on something: it swings each arm once a loop.
const BEAT_SECONDS = 2 * combat.dead.blowSeconds;
const ONCE_SECONDS: Partial<Record<Doing, number>> = { hit: combat.dead.hitSeconds, fall: combat.dead.fallSeconds };
const SHADOW_DARK = 0.6;
const SHADOW_RADIUS = 0.55;
const SHADOW_SIDES = 10;
/** How quickly one turns to face a new way. */
const TURNING = 10;
/** Six colors of the light about each one, and how far the lamps reach it. */
const LIGHT_TEXELS = 7;

async function picture(name: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = PICTURES[`../assets/textures/zombie-${name}.webp`]!;
  await image.decode();
  return image;
}

const LOOKS = [...new Set(data.bodies.map((b) => b.look))];
/** The looks' pictures stand in a square of this many each way. */
const ACROSS = Math.ceil(Math.sqrt(LOOKS.length));

/** The pictures of all the looks side by side in one, so that all can be drawn together. */
async function atlas(suffix: string): Promise<Texture> {
  const images = await Promise.all(LOOKS.map((name) => picture(`${name}${suffix}`)));
  const canvas = document.createElement('canvas');
  const size = images[0]!.width;
  canvas.width = canvas.height = size * ACROSS;
  const paint = canvas.getContext('2d')!;
  images.forEach((image, i) => paint.drawImage(image, (i % ACROSS) * size, Math.floor(i / ACROSS) * size, size, size));
  const map = new CanvasTexture(canvas);
  map.flipY = false;
  map.anisotropy = look.anisotropy;
  return map;
}

function skinned(model: Object3D): SkinnedMesh {
  const found = model.getObjectsByProperty('isSkinnedMesh', true)[0];
  if (!(found instanceof SkinnedMesh)) throw new Error('A zombie has no body');
  return found;
}

/** One body's points, whatever they came as. */
interface Shape {
  position: number[];
  normal: number[];
  uv: number[];
  color: number[];
  bone: number[];
  weight: number[];
  index: number[];
}

function shapeOf(geometry: BufferGeometry): Shape {
  const read = (name: string, size: number, or = 0): number[] => {
    const from = geometry.getAttribute(name);
    const out: number[] = [];
    for (let i = 0; i < from.count; i++) for (let k = 0; k < size; k++) out.push(k < from.itemSize ? from.getComponent(i, k) : or);
    return out;
  };
  return {
    position: read('position', 3),
    normal: read('normal', 3),
    uv: read('uv', 2),
    color: read('color', 4, 1),
    bone: read('skinIndex', 4),
    weight: read('skinWeight', 4),
    index: Array.from(geometry.index!.array),
  };
}

// The boxes of the distant body: from one bone to another, or so far past one, and
// how wide and deep. All in metres of the model.
const BOXES: [from: string, to: string | number, wide: number, deep: number][] = [
  ['hips', 'neck', 0.34, 0.2],
  ['head', 0.24, 0.17, 0.19],
  ['armL', 'forearmL', 0.11, 0.11],
  ['forearmL', 'handL', 0.08, 0.08],
  ['thighL', 'shinL', 0.15, 0.15],
  ['shinL', 'footL', 0.11, 0.12],
  ['armR', 'forearmR', 0.11, 0.11],
  ['forearmR', 'handR', 0.08, 0.08],
  ['thighR', 'shinR', 0.15, 0.15],
  ['shinR', 'footR', 0.11, 0.12],
];

/**
 * A body of a few boxes on the model's own bones, each painted as the full body
 * is nearest its middle. For those too far off to tell the difference.
 */
function boxes(full: Shape, skeleton: Skeleton, bind: Matrix4): Shape {
  const unbind = bind.clone().invert();
  const bone = (name: string) => {
    const i = skeleton.bones.findIndex((b) => b.name === name);
    if (i < 0) throw new Error(`The zombies have no ${name}`);
    // Where the bone stands in the pose the body was bound in, and back in the body's own space.
    return { i, at: new Vector3().setFromMatrixPosition(skeleton.boneInverses[i]!.clone().invert()) };
  };
  const out: Shape = { position: [], normal: [], uv: [], color: [], bone: [], weight: [], index: [] };
  const up = new Vector3(0, 1, 0);
  for (const [from, to, wide, deep] of BOXES) {
    const start = bone(from);
    const end = typeof to === 'string' ? bone(to).at : start.at.clone().addScaledVector(up, to);
    const along = end.clone().sub(start.at);
    const middle = start.at.clone().addScaledVector(along, 0.5);
    const place = new Matrix4().lookAt(along, new Vector3(), new Vector3(0, 0, 1)).setPosition(middle);
    // lookAt makes z the box's length.
    const box = new BoxGeometry(wide, deep, along.length()).applyMatrix4(place).applyMatrix4(unbind);
    const inside = middle.clone().applyMatrix4(unbind);
    let nearest = 0;
    let least = Infinity;
    for (let i = 0; i < full.position.length / 3; i++) {
      const away = Math.hypot(full.position[i * 3]! - inside.x, full.position[i * 3 + 1]! - inside.y, full.position[i * 3 + 2]! - inside.z);
      if (away < least) [least, nearest] = [away, i];
    }
    const first = out.position.length / 3;
    const at = box.getAttribute('position');
    const normal = box.getAttribute('normal');
    for (let i = 0; i < at.count; i++) {
      out.position.push(at.getX(i), at.getY(i), at.getZ(i));
      out.normal.push(normal.getX(i), normal.getY(i), normal.getZ(i));
      out.uv.push(full.uv[nearest * 2]!, full.uv[nearest * 2 + 1]!);
      out.color.push(...full.color.slice(nearest * 4, nearest * 4 + 4));
      out.bone.push(start.i, 0, 0, 0);
      out.weight.push(1, 0, 0, 0);
    }
    out.index.push(...Array.from(box.index!.array, (i) => i + first));
  }
  return out;
}

interface Many {
  geometry: BufferGeometry;
  /** For each one and each tier, the triangles to list, as points of the whole. */
  lists: Uint32Array[][];
}

/** Every body for every one of them, in one set of points. */
function many(shapes: readonly Shape[], bones: number): Many {
  const each = shapes.reduce((sum, s) => sum + s.position.length / 3, 0);
  const points = each * SLOTS;
  const position = new Float32Array(points * 3);
  const normal = new Float32Array(points * 3);
  const uv = new Float32Array(points * 2);
  const color = new Float32Array(points * 4);
  const skinIndex = new Uint16Array(points * 4);
  const skinWeight = new Float32Array(points * 4);
  const who = new Float32Array(points);
  const lists: Uint32Array[][] = [];
  let first = 0;
  for (let slot = 0; slot < SLOTS; slot++) {
    const wears = LOOKS.indexOf(data.bodies[slot]!.look);
    const [column, row] = [wears % ACROSS, Math.floor(wears / ACROSS)];
    lists.push(
      shapes.map((shape) => {
        const count = shape.position.length / 3;
        position.set(shape.position, first * 3);
        normal.set(shape.normal, first * 3);
        color.set(shape.color, first * 4);
        skinWeight.set(shape.weight, first * 4);
        for (let i = 0; i < count; i++) {
          uv[(first + i) * 2] = (shape.uv[i * 2]! + column) / ACROSS;
          uv[(first + i) * 2 + 1] = (shape.uv[i * 2 + 1]! + row) / ACROSS;
          for (let k = 0; k < 4; k++) skinIndex[(first + i) * 4 + k] = shape.bone[i * 4 + k]! + slot * bones;
          who[first + i] = slot;
        }
        const list = Uint32Array.from(shape.index, (i) => i + first);
        first += count;
        return list;
      }),
    );
  }
  const geometry = new BufferGeometry();
  for (const [name, array, size] of [
    ['position', position, 3],
    ['normal', normal, 3],
    ['uv', uv, 2],
    ['color', color, 4],
    ['skinIndex', skinIndex, 4],
    ['skinWeight', skinWeight, 4],
    ['who', who, 1],
  ] as const) {
    geometry.setAttribute(name, new BufferAttribute(array, size));
  }
  return { geometry, lists };
}

/** The same points, with a list of triangles of its own that is written over as they come and go. */
function listed(geometry: BufferGeometry, room: number): BufferGeometry {
  const own = new BufferGeometry().setIndex(new BufferAttribute(new Uint32Array(room), 1).setUsage(DynamicDrawUsage));
  for (const name of Object.keys(geometry.attributes)) own.setAttribute(name, geometry.getAttribute(name));
  return own;
}

function list(geometry: BufferGeometry, parts: readonly Uint32Array[]): void {
  const index = geometry.index!;
  let at = 0;
  for (const part of parts) {
    (index.array as Uint32Array).set(part, at);
    at += part.length;
  }
  index.needsUpdate = true;
  geometry.setDrawRange(0, at);
}

/**
 * Paints them all. Each is lit as the place it stands in: by the room's lamps as
 * far as they reach it, and by light from six sides taken from what is stored
 * there, which `around` holds for each.
 */
function paint(lamps: Lamps, around: DataTexture, surroundings: Texture | undefined, map: Texture, normalMap: Texture): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ map, normalMap, roughness: 0.85, vertexColors: true, color: new Color().setScalar(data.tint) });
  if (surroundings) {
    material.envMap = surroundings;
    material.envMapIntensity = look.reflections;
  }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { around: { value: around }, lampPower: lamps.power });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float who;\nuniform highp sampler2D around;\nvarying vec4 vFill;')
      .replace(
        '#include <skinnormal_vertex>',
        `#include <skinnormal_vertex>
        {
          // The mesh stands at the middle of the world, so these are the world's sides.
          vec3 facing = normalize(objectNormal);
          vec3 weigh = facing * facing;
          int row = int(who + 0.5);
          vFill.rgb = weigh.x * texelFetch(around, ivec2(facing.x > 0.0 ? 0 : 1, row), 0).rgb
            + weigh.y * texelFetch(around, ivec2(facing.y > 0.0 ? 2 : 3, row), 0).rgb
            + weigh.z * texelFetch(around, ivec2(facing.z > 0.0 ? 4 : 5, row), 0).rgb;
          vFill.a = texelFetch(around, ivec2(6, row), 0).r;
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vFill;\nuniform float lampPower;\n#define liveA vFill.a\n#define liveB 0.0')
      // A shot's light is added at the end, as in the rooms.
      .replace('#include <lights_fragment_begin>', skipUnlit(ShaderChunk.lights_fragment_begin).replace('( NUM_POINT_LIGHTS > 0 )', '( NUM_POINT_LIGHTS < 0 )'))
      .replace(
        '#include <lights_fragment_maps>',
        `#if defined( USE_ENVMAP ) && defined( STANDARD )
          vec3 roomFill = irradiance;
        #endif
        #include <lights_fragment_maps>
        #if defined( USE_ENVMAP ) && defined( STANDARD )
          irradiance = roomFill;
          radiance *= lampPower;
        #endif`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          #ifdef USE_COLOR_ALPHA
            float shut = vColor.a;
          #else
            float shut = 1.0;
          #endif
          float real = vFill.a * mix(1.0, shut, ${look.contactOnDirect.toFixed(2)});
          reflectedLight.directDiffuse *= real;
          reflectedLight.directSpecular *= real;
          #if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )
            IncidentLight other;
            for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
              getPointLightInfo(pointLights[i], geometryPosition, other);
              RE_Direct(other, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
            }
          #endif
          reflectedLight.indirectDiffuse += diffuseColor.rgb * shut * vFill.rgb;
        }`,
      );
  };
  material.customProgramCacheKey = () => 'the dead';
  return material;
}

/** What one of them is doing with its body. */
interface Acting {
  body: Object3D;
  mixer: AnimationMixer;
  actions: Map<string, AnimationAction>;
  doing: Doing | undefined;
  /** How fast it is going over the ground, in metres a second. */
  speed: number;
  was: Point;
  /** Which way it is seen to face, which comes round to the way it does face. */
  yaw: number;
}

/** To show a movement, ?pose=Fall stands one of each look side by side, as `posing` says. */
function posing(query: URLSearchParams) {
  const asked = query.get('pose');
  if (asked === null) return undefined;
  const [moves = '', moment] = asked.split(':');
  return { moves, moment: moment === undefined ? undefined : Number(moment), far: query.has('far') };
}

export async function buildZombies(lamps: Lamps, surroundings: Texture | undefined, query: URLSearchParams): Promise<Zombies> {
  const pose = posing(query);
  const loader = new GLTFLoader();
  const [model, light, map, normalMap] = await Promise.all([loader.loadAsync(figure), loader.loadAsync(farFigure), atlas(''), atlas('-bumps')]);
  map.colorSpace = SRGBColorSpace;
  model.scene.updateMatrixWorld(true);
  const whole = skinned(model.scene);
  whole.computeBoundingBox();
  const top = whole.boundingBox!.max.y;
  const full = shapeOf(whole.geometry);
  const lighter = shapeOf(skinned(light.scene).geometry);
  const distant = boxes(full, whole.skeleton, whole.bindMatrix);
  // In the order of the tiers.
  const shapes = [distant, lighter, full];
  const cost = [0, ...shapes.map((s) => s.index.length / 3)] as [number, number, number, number];
  const boneCount = whole.skeleton.bones.length;
  const { geometry, lists } = many(shapes, boneCount);

  // Every one has its own bones and moves them by itself.
  const acting: Acting[] = [];
  const bones: Bone[] = [];
  const inverses: Matrix4[] = [];
  for (let slot = 0; slot < SLOTS; slot++) {
    const { tall, wide } = data.bodies[slot]!;
    const body = clone(model.scene);
    body.scale.set(wide, 1, wide).multiplyScalar(tall / top);
    const own = skinned(body);
    bones.push(...own.skeleton.bones);
    inverses.push(...own.skeleton.boneInverses);
    // Its bones are all that is wanted of it: it is never in the scene.
    own.removeFromParent();
    const mixer = new AnimationMixer(body);
    const actions = new Map(model.animations.map((clip) => [clip.name, mixer.clipAction(clip)]));
    acting.push({ body, mixer, actions, doing: undefined, speed: 0, was: { x: 0, y: 0, z: 0 }, yaw: 0 });
  }
  const skeleton = new Skeleton(bones, inverses);

  const lit = new Float32Array(LIGHT_TEXELS * SLOTS * 4);
  const around = new DataTexture(lit, LIGHT_TEXELS, SLOTS, RGBAFormat, FloatType);
  around.minFilter = around.magFilter = NearestFilter;
  around.needsUpdate = true;
  const worn = paint(lamps, around, surroundings, map, normalMap);

  const group = new Group();
  const mesh = (shape: BufferGeometry): SkinnedMesh => {
    const made = new SkinnedMesh(shape, worn);
    made.bind(skeleton, whole.bindMatrix);
    // They are all over the station, and those out of view aren't listed anyway.
    made.frustumCulled = false;
    made.boundingSphere = new Sphere(new Vector3(), Infinity);
    group.add(made);
    return made;
  };
  const room = (tiers: readonly Tier[]) => tiers.reduce<number>((sum, t) => sum + cost[t] * 3, 0);
  const most = Math.max(data.detail.roomy.full, data.detail.tight.full);
  const bodies = mesh(listed(geometry, room([...Array<Tier>(most).fill(FULL), ...Array<Tier>(SLOTS - most).fill(LIGHT)])));
  bodies.renderOrder = -1;
  bodies.receiveShadow = true;
  // Their shadows are cast by the light body, by stand-ins that are never drawn.
  const casters = mesh(listed(geometry, room(Array<Tier>(data.detail.roomy.shadows).fill(LIGHT))));
  casters.layers.set(SHADOWS);
  casters.castShadow = true;
  // Until they are first drawn, so that the rehearsal while loading puts it all on the graphics chip.
  list(bodies.geometry, lists.map((l) => l[LIGHT - 1]!));
  list(casters.geometry, [lists[0]![LIGHT - 1]!]);

  // The dark patch under each, all in one.
  const patch = SHADOW_SIDES + 1;
  const soot = new BufferGeometry()
    .setAttribute('position', new BufferAttribute(new Float32Array(SLOTS * patch * 3), 3).setUsage(DynamicDrawUsage))
    .setAttribute('color', new BufferAttribute(new Float32Array(SLOTS * patch * 4).map((_, i) => (i % 4 === 3 && Math.floor(i / 4) % patch === 0 ? SHADOW_DARK : 0)), 4))
    .setIndex(
      Array.from({ length: SLOTS }, (_, s) =>
        Array.from({ length: SHADOW_SIDES }, (_, i) => [s * patch, s * patch + 1 + i, s * patch + 1 + ((i + 1) % SHADOW_SIDES)]).flat(),
      ).flat(),
    );
  const under = new Mesh(soot, new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false }));
  under.renderOrder = 1;
  under.frustumCulled = false;
  group.add(under);
  function darken(places: readonly Point[]): void {
    const at = soot.getAttribute('position');
    places.forEach(({ x, y, z }, s) => {
      at.setXYZ(s * patch, x, y + 0.014, z);
      for (let i = 0; i < SHADOW_SIDES; i++) {
        const turn = (-i / SHADOW_SIDES) * Math.PI * 2;
        at.setXYZ(s * patch + 1 + i, x + Math.cos(turn) * SHADOW_RADIUS, y + 0.014, z + Math.sin(turn) * SHADOW_RADIUS);
      }
    });
    at.needsUpdate = true;
    soot.setDrawRange(0, places.length * SHADOW_SIDES * 3);
  }

  /** The movement for what it is doing, blended into from the one before. */
  function change(one: Acting, doing: Doing, slot: number): void {
    const state = data.states[doing];
    const before = one.doing && one.actions.get(data.states[one.doing].movement)!;
    const after = one.actions.get(state.movement)!;
    // Walk and Chase start on the same foot, so one goes on from where the other was.
    const stride = before && (one.doing === 'walk' || one.doing === 'chase') && (doing === 'walk' || doing === 'chase') ? before.time / before.getClip().duration : undefined;
    one.doing = doing;
    if (after === before) return;
    after.reset();
    if (data.states.once.includes(state.movement)) after.setLoop(LoopOnce, 1).clampWhenFinished = true;
    if (stride !== undefined) after.time = stride * after.getClip().duration;
    // Out of step with each other.
    if (doing === 'idle') after.time = (slot * 0.7) % after.getClip().duration;
    after.play();
    if (!before) return;
    if (state.into > 0) after.crossFadeFrom(before, state.into);
    else before.stop();
  }

  /** Sets the pace of the movement it is in. */
  function pace(one: Acting, shown: Shown, slot: number): void {
    const { movement } = data.states[shown.doing];
    const action = one.actions.get(movement)!;
    const { duration } = action.getClip();
    const seconds = shown.ticks * TICK;
    const once = ONCE_SECONDS[shown.doing];
    action.timeScale = 1;
    if (once !== undefined) {
      action.time = Math.min(duration, (seconds / once) * duration);
      action.timeScale = 0;
    } else if (shown.doing === 'beat') {
      action.time = (seconds / BEAT_SECONDS % 1) * duration;
      action.timeScale = 0;
    } else if (shown.doing === 'walk' || shown.doing === 'chase') {
      // As fast as it is going, so that the feet don't slide.
      const { tall, wide } = data.bodies[slot]!;
      const ground = data.groundSpeed[movement as 'Walk' | 'Chase'] * wide * (tall / MODEL_TALL);
      const usual = (shown.doing === 'walk' ? combat.dead.walkSpeed : combat.dead.chaseSpeed) / ground;
      action.timeScale = Math.min(usual * 1.4, one.speed / ground);
    }
  }

  let dead: readonly Shown[] = [];
  let tiers: Tier[] = Array<Tier>(SLOTS).fill(NONE);
  let casting: boolean[] = [];
  let listedBodies = '';
  let listedCasters = '';
  const colors = Array.from({ length: 6 }, () => new Color());
  const spots: Point[] = [];
  const sphere = new Sphere(new Vector3(), 1.2);

  const { row } = data;
  if (pose) {
    // Held at one moment, which is later for each one along.
    dead = LOOKS.map((_, i) => {
      const at = { x: row.x * STATION.CELL, y: 0, z: (row.z - (i - (LOOKS.length - 1) / 2) * row.apart) * STATION.CELL };
      const one = acting[i]!;
      const action = one.actions.get(pose.moves);
      if (!action) throw new Error(`The zombies have no ${pose.moves}`);
      const share = pose.moment ?? i / (LOOKS.length - (data.states.once.includes(pose.moves) ? 1 : 0));
      action.setLoop(LoopOnce, 1).clampWhenFinished = true;
      action.play();
      one.mixer.setTime(share * action.getClip().duration);
      return { ...at, yaw: (row.facingDegrees * Math.PI) / 180, doing: 'idle', ticks: 0 };
    });
  }

  return {
    group,
    spots,
    show(now) {
      if (!pose) dead = now;
    },
    draw(seconds, eye, view, seen) {
      const away = acting.map((one, slot) => {
        const shown = dead[slot];
        if (!shown) {
          one.doing = undefined;
          one.mixer.stopAllAction();
          return Infinity;
        }
        const fresh = one.doing === undefined;
        const went = fresh || seconds <= 0 ? 0 : Math.hypot(shown.x - one.was.x, shown.z - one.was.z) / seconds;
        // A tick's step comes all at once, so it is evened out.
        one.speed = fresh ? 0 : one.speed + (went - one.speed) * Math.min(1, seconds * 8);
        one.was = { x: shown.x, y: shown.y, z: shown.z };
        const off = Math.atan2(Math.sin(shown.yaw - one.yaw), Math.cos(shown.yaw - one.yaw));
        one.yaw = fresh ? shown.yaw : one.yaw + off * Math.min(1, seconds * TURNING);
        if (!pose) {
          if (shown.doing !== one.doing) change(one, shown.doing, slot);
          pace(one, shown, slot);
          one.mixer.update(seconds);
        }
        sphere.center.set(shown.x, shown.y + 0.9, shown.z);
        if (!view.intersectsSphere(sphere) || (!pose && !placesAt(shown.x, shown.y + 0.1, shown.z).some((place) => seen.has(place)))) return Infinity;
        return Math.hypot(shown.x - eye.x, shown.y + 1 - eye.y, shown.z - eye.z);
      });
      const allowed = seen.has('turbine') ? data.detail.tight : data.detail.roomy;
      // Their shadows and the patches under them come out of the same allowance.
      const inView = away.filter((far) => far !== Infinity).length;
      const others = allowed.shadows * cost[LIGHT] + inView * SHADOW_SIDES;
      tiers = pose
        ? away.map((far) => (far === Infinity ? NONE : pose.far ? LIGHT : FULL))
        : pick(away, tiers, { triangles: allowed.triangles - others, full: allowed.full }, { cost, ...data.detail });

      // The nearest few in view cast shadows.
      const cast = away
        .map((far, i) => ({ far: far - (casting[i] ? data.detail.slack : 0), i }))
        .filter(({ far }) => far <= data.detail.shadowsWithin)
        .sort((a, b) => a.far - b.far)
        .slice(0, allowed.shadows)
        .map(({ i }) => i);
      const changed = cast.length !== casting.filter(Boolean).length || cast.some((i) => !casting[i]);
      casting = away.map((_, i) => cast.includes(i));

      const drawn = tiers.map((tier, slot) => ({ tier, slot })).filter((d) => d.tier !== NONE);
      bodies.visible = drawn.length > 0;
      const which = drawn.map((d) => `${d.slot}:${d.tier}`).join();
      if (which !== listedBodies && drawn.length > 0) {
        listedBodies = which;
        list(bodies.geometry, drawn.map((d) => lists[d.slot]![d.tier - 1]!));
      }
      casters.visible = cast.length > 0;
      const shading = cast.join();
      if (shading !== listedCasters && cast.length > 0) {
        listedCasters = shading;
        list(casters.geometry, cast.map((i) => lists[i]![LIGHT - 1]!));
      }

      spots.length = 0;
      for (const i of cast) spots.push({ x: dead[i]!.x, y: dead[i]!.y + 1, z: dead[i]!.z });
      darken(drawn.map((d) => dead[d.slot]!));
      under.visible = drawn.length > 0;

      // Only the bones and the light of those that are seen, or cast a shadow, are worked out.
      for (let slot = 0; slot < SLOTS; slot++) {
        const shown = dead[slot];
        if (!shown || (tiers[slot] === NONE && !casting[slot])) continue;
        const { body, yaw } = acting[slot]!;
        body.position.set(shown.x, shown.y, shown.z);
        body.rotation.y = yaw;
        body.updateMatrixWorld(true);
        const live = lamps.probe({ x: shown.x, y: shown.y + 1, z: shown.z }, colors);
        colors.forEach((color, i) => lit.set([color.r, color.g, color.b, 1], (slot * LIGHT_TEXELS + i) * 4));
        lit[(slot * LIGHT_TEXELS + 6) * 4] = live;
      }
      around.needsUpdate = true;
      return changed;
    },
  };
}
