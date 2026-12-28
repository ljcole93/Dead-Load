// A few of the dead, standing about to show how they look. They only play an
// animation where they stand: they don't see, walk, bump into anything or fight.
import { AnimationMixer, Color, Group, type Material, Mesh, MeshBasicMaterial, MeshStandardMaterial, SkinnedMesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import arm from '../assets/models/zombie-arm.glb?url';
import chubby from '../assets/models/zombie-chubby.glb?url';
import ribcage from '../assets/models/zombie-ribcage.glb?url';
import stoker from '../assets/models/zombie-stoker.glb?url';
import house from '../data/boiler-house.json' with { type: 'json' };
import look from '../data/look.json' with { type: 'json' };
import { blob } from './hall.ts';
import type { Lamps, Room } from './lamps.ts';
import type { Point } from './light.ts';
import { STATION } from './layout.ts';
import { casts } from './shadows.ts';

const FILES: Record<string, string> = { arm, chubby, ribcage, stoker };

export interface Zombies {
  group: Group;
  /** Where they stand, for the lamps whose shadows they fall in. */
  spots: Point[];
  move(seconds: number): void;
  /** Whether they cast shadows. */
  shade(on: boolean): void;
}

export async function buildZombies(lamps: Lamps, room: Room): Promise<Zombies> {
  const painted = lamps.paint(new MeshStandardMaterial({ roughness: 0.82, vertexColors: true, color: new Color().setScalar(house.zombieTint) }), room);
  // Most are painted corner by corner and share that. One with pictures of its own needs its own.
  const skinFor = (own: Material | Material[]): Material => {
    if (!(own instanceof MeshStandardMaterial) || !own.map) return painted;
    const { map, normalMap, normalScale, roughness } = own;
    map.anisotropy = look.anisotropy;
    return lamps.paint(
      new MeshStandardMaterial({ map, normalMap, normalScale, roughness, vertexColors: true, color: new Color().setScalar(house.zombiePictureTint) }),
      room,
    );
  };
  const loader = new GLTFLoader();
  const group = new Group();
  const mixers: AnimationMixer[] = [];
  const bodies: SkinnedMesh[] = [];
  const spots: Point[] = [];
  const models = await Promise.all(house.zombies.map((z) => loader.loadAsync(FILES[z.model]!)));
  const under = models.map((model, i) => {
    const { x, z, height, facingDegrees, tall, moves } = house.zombies[i]!;
    const at = { x: x * STATION.CELL, y: height, z: z * STATION.CELL };
    const body = model.scene;
    group.add(body);
    body.updateMatrixWorld(true);
    let top = 0;
    body.traverse((part) => {
      if (!(part instanceof SkinnedMesh)) return;
      part.computeBoundingBox();
      top = Math.max(top, part.boundingBox!.max.y);
    });
    body.scale.setScalar(tall / top);
    body.position.set(at.x, at.y, at.z);
    body.rotation.y = (facingDegrees * Math.PI) / 180;
    body.updateMatrixWorld(true);
    body.traverse((part) => {
      if (!(part instanceof SkinnedMesh)) return;
      // Its light is worked out where it stands, as it stood before moving.
      const stood = part.geometry.clone().applyMatrix4(part.matrixWorld);
      room.store(stood);
      part.geometry.setAttribute('stored', stood.getAttribute('stored')).setAttribute('toward', stood.getAttribute('toward'));
      part.material = skinFor(part.material);
      part.renderOrder = -1;
      // An arm can swing outside the space the model was measured in.
      part.computeBoundingSphere();
      part.boundingSphere!.radius *= 1.4;
      casts(part);
      bodies.push(part);
    });
    const clip = model.animations.find((a) => a.name === moves);
    if (!clip) throw new Error(`The ${house.zombies[i]!.model} zombie has no ${moves}`);
    const mixer = new AnimationMixer(body);
    const action = mixer.clipAction(clip);
    // Slow, and out of step with each other.
    action.timeScale = 0.55 + 0.08 * i;
    action.play();
    mixer.update(i * 0.7);
    mixers.push(mixer);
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
      for (const mixer of mixers) mixer.update(seconds);
    },
    shade(on) {
      for (const body of bodies) body.castShadow = on;
    },
  };
}
