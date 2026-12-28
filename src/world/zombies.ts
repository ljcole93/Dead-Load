// A few of the dead, standing about to show how they look and move. They keep to
// the spot: they don't see, walk about, bump into anything or fight.
import { AnimationMixer, BufferGeometry, Color, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, SRGBColorSpace, SkinnedMesh, TextureLoader, type AnimationAction, type Material } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import figure from '../assets/models/zombie.glb?url';
import house from '../data/boiler-house.json' with { type: 'json' };
import look from '../data/look.json' with { type: 'json' };
import { blob } from './hall.ts';
import type { Lamps, Room } from './lamps.ts';
import type { Point } from './light.ts';
import { STATION } from './layout.ts';
import { casts } from './shadows.ts';

const PICTURES = import.meta.glob<string>('../assets/textures/zombie-*.webp', { eager: true, query: '?url', import: 'default' });

export interface Zombies {
  group: Group;
  /** Where they stand, for the lamps whose shadows they fall in. */
  spots: Point[];
  move(seconds: number): void;
  /** Whether they cast shadows. */
  shade(on: boolean): void;
}

/** What one of them does, turn by turn. */
interface Habits {
  mixer: AnimationMixer;
  turns: { action: AnimationAction; seconds: number }[];
  now: number;
  left: number;
}

async function picture(name: string) {
  const map = await new TextureLoader().loadAsync(PICTURES[`../assets/textures/zombie-${name}.webp`]!);
  map.flipY = false;
  map.anisotropy = look.anisotropy;
  return map;
}

/** One skin for each look, however many wear it. */
async function skins(lamps: Lamps, room: Room): Promise<Map<string, Material>> {
  const looks = [...new Set(house.zombies.map((z) => z.look))];
  const color = new Color().setScalar(house.zombieTint);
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

export async function buildZombies(lamps: Lamps, room: Room): Promise<Zombies> {
  const [model, worn] = await Promise.all([new GLTFLoader().loadAsync(figure), skins(lamps, room)]);
  model.scene.updateMatrixWorld(true);
  let top = 0;
  model.scene.traverse((part) => {
    if (!(part instanceof SkinnedMesh)) return;
    part.computeBoundingBox();
    top = Math.max(top, part.boundingBox!.max.y);
  });
  const group = new Group();
  const dead: Habits[] = [];
  const bodies: SkinnedMesh[] = [];
  const spots: Point[] = [];
  const under = house.zombies.map(({ look: wears, x, z, height, facingDegrees, tall, wide, pace, habits }, i) => {
    const at = { x: x * STATION.CELL, y: height, z: z * STATION.CELL };
    const body = clone(model.scene);
    group.add(body);
    body.scale.set(wide, 1, wide).multiplyScalar(tall / top);
    body.position.set(at.x, at.y, at.z);
    body.rotation.y = (facingDegrees * Math.PI) / 180;
    body.updateMatrixWorld(true);
    body.traverse((part) => {
      if (!(part instanceof SkinnedMesh)) return;
      // Its light is worked out where it stands, as it stood before moving. All
      // else about its shape is shared, so that a crowd costs little more than one.
      const stood = part.geometry.clone().applyMatrix4(part.matrixWorld);
      room.store(stood);
      const own = new BufferGeometry().setIndex(part.geometry.index);
      for (const name of Object.keys(part.geometry.attributes)) own.setAttribute(name, part.geometry.getAttribute(name));
      part.geometry = own.setAttribute('stored', stood.getAttribute('stored')).setAttribute('toward', stood.getAttribute('toward'));
      part.material = worn.get(wears)!;
      part.renderOrder = -1;
      // An arm can swing outside the space the model was measured in.
      part.computeBoundingSphere();
      part.boundingSphere!.radius *= 1.4;
      casts(part);
      bodies.push(part);
    });
    const mixer = new AnimationMixer(body);
    const turns = habits.map(({ moves, times }) => {
      const clip = model.animations.find((a) => a.name === moves);
      if (!clip) throw new Error(`The zombies have no ${moves}`);
      const action = mixer.clipAction(clip);
      action.timeScale = pace;
      return { action, seconds: (clip.duration * times) / pace };
    });
    turns[0]!.action.play();
    // Out of step with each other.
    mixer.update(i * 0.7);
    dead.push({ mixer, turns, now: 0, left: turns[0]!.seconds - i * 0.7 });
    spots.push({ ...at, y: at.y + 1 });
    return blob(0.55, 0.6).translate(at.x, at.y + 0.014, at.z);
  });
  const soot = new Mesh(mergeGeometries(under), new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false }));
  soot.renderOrder = 1;
  group.add(soot);
  return {
    group,
    spots,
    move(seconds) {
      for (const one of dead) {
        one.left -= seconds;
        if (one.left <= 0 && one.turns.length > 1) {
          const before = one.turns[one.now]!.action;
          one.now = (one.now + 1) % one.turns.length;
          const { action, seconds: lasts } = one.turns[one.now]!;
          one.left += lasts;
          action.reset().play().crossFadeFrom(before, house.zombieBlendSeconds);
        }
        one.mixer.update(seconds);
      }
    },
    shade(on) {
      for (const body of bodies) body.castShadow = on;
    },
  };
}
