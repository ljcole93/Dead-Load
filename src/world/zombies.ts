// The dead, standing about to show how they look and move. They keep to the spot:
// they don't see, walk about, bump into anything or fight. There are a few, or a
// crowd of them, where only the nearest are drawn in full and cast shadows.
import { AnimationMixer, BufferGeometry, Color, Group, LoopOnce, Mesh, MeshBasicMaterial, MeshStandardMaterial, SRGBColorSpace, SkinnedMesh, TextureLoader, type AnimationAction, type Material, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import figure from '../assets/models/zombie.glb?url';
import farFigure from '../assets/models/zombie-far.glb?url';
import dead from '../data/zombies.json' with { type: 'json' };
import look from '../data/look.json' with { type: 'json' };
import { blob } from './hall.ts';
import type { Lamps, Room } from './lamps.ts';
import type { Point } from './light.ts';
import { STATION } from './layout.ts';
import { nearest } from './nearest.ts';
import { SHADOWS } from './shadows.ts';

const PICTURES = import.meta.glob<string>('../assets/textures/zombie-*.webp', { eager: true, query: '?url', import: 'default' });

export interface Zombies {
  group: Group;
  /** Where those casting shadows stand, for the lamps whose shadows they fall in. */
  spots: Point[];
  /** Moves them on, seen from where the player stands. True if a different set now casts shadows. */
  move(seconds: number, from: Point): boolean;
  /** Whether they cast shadows. */
  shade(on: boolean): void;
  /** Brings in the rest of the crowd, or sends it away. */
  crowd(on: boolean): void;
}

/** What one of them does, turn by turn. */
interface Habits {
  mixer: AnimationMixer;
  turns: { action: AnimationAction; seconds: number }[];
  now: number;
  left: number;
}

interface One extends Habits {
  body: Object3D;
  at: Point;
  /** One of the rest of the crowd, not of the few. */
  extra: boolean;
  seen: SkinnedMesh;
  /** A stand-in that is never drawn, to cast its shadow with the light body. */
  caster: SkinnedMesh;
  near: BufferGeometry;
  far: BufferGeometry;
}

async function picture(name: string) {
  const map = await new TextureLoader().loadAsync(PICTURES[`../assets/textures/zombie-${name}.webp`]!);
  map.flipY = false;
  map.anisotropy = look.anisotropy;
  return map;
}

/** One skin for each look, however many wear it. */
async function skins(lamps: Lamps, room: Room): Promise<Map<string, Material>> {
  const looks = [...new Set([...dead.few, ...dead.crowd].map((z) => z.look))];
  const color = new Color().setScalar(dead.tint);
  return new Map(
    await Promise.all(
      looks.map(async (name) => {
        const [map, normalMap] = await Promise.all([picture(name), picture(`${name}-bumps`)]);
        map.colorSpace = SRGBColorSpace;
        return [name, lamps.paint(new MeshStandardMaterial({ map, normalMap, roughness: 0.85, vertexColors: true, color }), room)] as const;
      }),
    ),
  );
}

function skinned(model: Object3D): SkinnedMesh {
  const found = model.getObjectsByProperty('isSkinnedMesh', true)[0];
  if (!(found instanceof SkinnedMesh)) throw new Error('A zombie has no body');
  return found;
}

/**
 * A body's shape, with its light worked out where it stands, as it stood before
 * moving. All else about it is shared, so that a crowd costs little more than one.
 */
function standing(shape: BufferGeometry, part: SkinnedMesh, room: Room): BufferGeometry {
  const stood = shape.clone().applyMatrix4(part.matrixWorld);
  room.store(stood);
  const own = new BufferGeometry().setIndex(shape.index);
  for (const name of Object.keys(shape.attributes)) own.setAttribute(name, shape.getAttribute(name));
  return own.setAttribute('stored', stood.getAttribute('stored')).setAttribute('toward', stood.getAttribute('toward'));
}

/**
 * To show a movement, ?pose=Fall stands one of each look side by side, each a
 * moment further into it. ?pose=Fall:0.5 holds them all at that moment, and &far
 * gives them the light body.
 */
function posing(query: URLSearchParams) {
  const asked = query.get('pose');
  if (asked === null) return undefined;
  const [moves = '', moment] = asked.split(':');
  return { moves, moment: moment === undefined ? undefined : Number(moment), far: query.has('far') };
}

export async function buildZombies(lamps: Lamps, room: Room, query: URLSearchParams): Promise<Zombies> {
  const pose = posing(query);
  const loader = new GLTFLoader();
  const [model, light, worn] = await Promise.all([loader.loadAsync(figure), loader.loadAsync(farFigure), skins(lamps, room)]);
  model.scene.updateMatrixWorld(true);
  const whole = skinned(model.scene);
  whole.computeBoundingBox();
  const top = whole.boundingBox!.max.y;
  const lightShape = skinned(light.scene).geometry;
  const group = new Group();
  const ones: One[] = [];
  const spots: Point[] = [];
  const under: BufferGeometry[] = [];
  const { row } = dead;
  const standing_ = pose
    ? dead.few.map((z, i) => ({ ...z, x: row.x, z: row.z - (i - (dead.few.length - 1) / 2) * row.apart, height: 0, facingDegrees: row.facingDegrees, pace: 1, habits: [{ moves: pose.moves, times: 1 }] }))
    : [...dead.few, ...dead.crowd];
  standing_.forEach(({ look: wears, x, z, height, facingDegrees, tall, wide, pace, habits }, i) => {
    const at = { x: x * STATION.CELL, y: height, z: z * STATION.CELL };
    const body = clone(model.scene);
    group.add(body);
    body.scale.set(wide, 1, wide).multiplyScalar(tall / top);
    body.position.set(at.x, at.y, at.z);
    body.rotation.y = (facingDegrees * Math.PI) / 180;
    body.updateMatrixWorld(true);
    const seen = skinned(body);
    const near = standing(seen.geometry, seen, room);
    const far = standing(lightShape, seen, room);
    seen.geometry = near;
    seen.material = worn.get(wears)!;
    seen.renderOrder = -1;
    seen.receiveShadow = true;
    // An arm can swing outside the space the model was measured in.
    seen.computeBoundingSphere();
    seen.boundingSphere!.radius *= 1.4;
    const caster = new SkinnedMesh(far, seen.material);
    caster.position.copy(seen.position);
    caster.quaternion.copy(seen.quaternion);
    caster.scale.copy(seen.scale);
    caster.bind(seen.skeleton, seen.bindMatrix);
    caster.boundingSphere = seen.boundingSphere!.clone();
    caster.layers.set(SHADOWS);
    // Until they first move, so that the rehearsal while loading draws the light
    // body and it is on the graphics chip before anyone looks.
    caster.castShadow = true;
    seen.parent!.add(caster);
    const mixer = new AnimationMixer(body);
    const turns = habits.map(({ moves, times }) => {
      const clip = model.animations.find((a) => a.name === moves);
      if (!clip) throw new Error(`The zombies have no ${moves}`);
      const action = mixer.clipAction(clip);
      action.timeScale = pace;
      return { action, seconds: (clip.duration * times) / pace };
    });
    turns[0]!.action.play();
    if (pose) {
      // Held at one moment, which is later for each one along.
      const { action } = turns[0]!;
      const clip = action.getClip();
      const share = pose.moment ?? i / (dead.few.length - (dead.states.once.includes(pose.moves) ? 1 : 0));
      action.setLoop(LoopOnce, 1).clampWhenFinished = true;
      mixer.setTime(share * clip.duration);
    } else {
      // Out of step with each other.
      mixer.update(i * 0.7);
    }
    ones.push({ mixer, turns, now: 0, left: turns[0]!.seconds - i * 0.7, body, at, extra: i >= dead.few.length, seen, caster, near, far });
    under.push(blob(0.55, 0.6).translate(at.x, at.y + 0.014, at.z));
  });
  // The dark patch under each, in one piece for the few and one for the rest.
  const paint = new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false });
  const [, rest] = [under.slice(0, dead.few.length), under.slice(dead.few.length)].map((patches) => {
    if (patches.length === 0) return undefined;
    const soot = new Mesh(mergeGeometries(patches), paint);
    soot.renderOrder = 1;
    group.add(soot);
    return soot;
  });
  let shading = false;
  let full = ones.map(() => false);
  let casting = ones.map(() => false);
  const crowd = (on: boolean) => {
    if (rest) rest.visible = on;
    for (const one of ones) if (one.extra) one.body.visible = on;
  };
  crowd(false);
  return {
    group,
    spots,
    move(seconds, from) {
      for (const one of ones) {
        if (!one.body.visible || pose) continue;
        one.left -= seconds;
        if (one.left <= 0 && one.turns.length > 1) {
          const before = one.turns[one.now]!.action;
          one.now = (one.now + 1) % one.turns.length;
          const { action, seconds: lasts } = one.turns[one.now]!;
          one.left += lasts;
          action.reset().play().crossFadeFrom(before, dead.blendSeconds);
        }
        one.mixer.update(seconds);
      }
      const away = ones.map(({ body, at }) => (body.visible ? Math.hypot(at.x - from.x, at.y - from.y, at.z - from.z) : Infinity));
      full = pose ? away.map(() => !pose.far) : nearest(away, full, dead.full.count, dead.full.within, dead.full.slack);
      const cast = nearest(away, casting, dead.shadows.count, dead.shadows.within, dead.shadows.slack);
      const changed = cast.some((on, i) => on !== casting[i]);
      casting = cast;
      ones.forEach(({ seen, caster, near, far }, i) => {
        seen.geometry = full[i] ? near : far;
        caster.castShadow = shading && casting[i]!;
      });
      spots.length = 0;
      ones.forEach(({ at }, i) => casting[i] && spots.push({ ...at, y: at.y + 1 }));
      return changed;
    },
    shade(on) {
      shading = on;
    },
    crowd,
  };
}
