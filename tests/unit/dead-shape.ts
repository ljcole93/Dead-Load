// Where the dead's bodies really are, read from the finished model in every
// movement, so that a test can tell whether any part of one is through a face.
import { readFileSync } from 'node:fs';
import { AnimationMixer, LoopOnce, type SkinnedMesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import looks from '../../src/data/zombies.json' with { type: 'json' };
import type { Walker } from '../../src/combat/dead.ts';
import type { Face } from '../../src/combat/faces.ts';
import { movementOf } from '../../src/world/movements.ts';

const bytes = readFileSync(new URL('../../src/assets/models/zombie.glb', import.meta.url));
const model = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
const mesh = model.scene.getObjectsByProperty('isSkinnedMesh', true)[0] as SkinnedMesh;
mesh.computeBoundingBox();
/** The model's height at rest, which the bodies' sizes are given against. */
export const TOP = mesh.boundingBox!.max.y;

/** Every place, seen from above, that a point of the body passes through in a movement, to the nearest centimetre. */
function outline(name: string): [number, number][] {
  const mixer = new AnimationMixer(model.scene);
  const clip = model.animations.find((c) => c.name === name)!;
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  const points = mesh.geometry.getAttribute('position');
  const at = new Vector3();
  const found = new Map<string, [number, number]>();
  for (let s = 0; s <= 48; s++) {
    mixer.setTime(Math.min(clip.duration * 0.9999, (clip.duration * s) / 48));
    model.scene.updateMatrixWorld(true);
    for (let i = 0; i < points.count; i++) {
      at.fromBufferAttribute(points, i);
      mesh.applyBoneTransform(i, at).applyMatrix4(mesh.matrixWorld);
      found.set(`${Math.round(at.x * 100)},${Math.round(at.z * 100)}`, [at.x, at.z]);
    }
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(model.scene);
  return [...found.values()];
}

const outlines = new Map<string, [number, number][]>();

/**
 * How far the furthest part of one of them is past the near side of a shut door
 * or a section that it stands on one side of, in metres. Nought or less and nothing is through.
 */
export function past(walker: Walker, face: Face): number {
  const movement = movementOf(walker.doing, walker.struck, undefined, walker.near, walker.cramped);
  let shape = outlines.get(movement);
  if (!shape) outlines.set(movement, (shape = outline(movement)));
  const { tall, wide } = looks.bodies[walker.id]!;
  const size = (wide * tall) / TOP;
  const [sin, cos] = [Math.sin(walker.yaw), Math.cos(walker.yaw)];
  const side = Math.sign(walker[face.axis] - face.middle);
  const surface = face.middle + side * face.half;
  let most = -Infinity;
  for (const [x, z] of shape) {
    const px = walker.x + (x * cos + z * sin) * size;
    const pz = walker.z + (z * cos - x * sin) * size;
    const along = face.axis === 'x' ? pz : px;
    if (along < face.low || along > face.high) continue;
    most = Math.max(most, (surface - (face.axis === 'x' ? px : pz)) * side);
  }
  return most;
}
