import { readFileSync } from 'node:fs';
import { AnimationClip, AnimationMixer, LoopOnce, type Object3D, SkinnedMesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, expect, test } from 'vitest';
import dead from '../../src/data/zombies.json' with { type: 'json' };

const load = async (file: string) => {
  const bytes = readFileSync(new URL(`../../src/assets/models/${file}`, import.meta.url));
  return new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
};

let scene: Object3D;
let clips: AnimationClip[];
let bodies: SkinnedMesh[];

beforeAll(async () => {
  const [near, far] = await Promise.all([load('zombie.glb'), load('zombie-far.glb')]);
  [scene, clips] = [near.scene, near.animations];
  const skinned = (model: Object3D) => model.getObjectsByProperty('isSkinnedMesh', true)[0] as SkinnedMesh;
  const lighter = new SkinnedMesh(skinned(far.scene).geometry);
  const body = skinned(scene);
  lighter.bind(body.skeleton, body.bindMatrix);
  body.parent!.add(lighter);
  bodies = [body, lighter];
});

const length = (name: string) => clips.find((c) => c.name === name)!.duration;

/** Every point of both bodies, a moment into a movement. */
function posed(name: string, seconds: number): Vector3[][] {
  const mixer = new AnimationMixer(scene);
  const action = mixer.clipAction(clips.find((c) => c.name === name)!);
  action.setLoop(LoopOnce, 1).clampWhenFinished = true;
  action.play();
  mixer.setTime(seconds);
  scene.updateMatrixWorld(true);
  const out = bodies.map((body) => {
    body.skeleton.update();
    const at = body.geometry.getAttribute('position');
    return Array.from({ length: at.count }, (_, i) => body.applyBoneTransform(i, new Vector3().fromBufferAttribute(at, i)));
  });
  mixer.stopAllAction();
  mixer.uncacheRoot(scene);
  return out;
}

const apart = (a: Vector3[][], b: Vector3[][]) => Math.max(...a.flatMap((points, i) => points.map((p, j) => p.distanceTo(b[i]![j]!))));
const moments = (name: string, count = 20) => Array.from({ length: count + 1 }, (_, i) => (length(name) * i) / count);
type State = { movement: string; into: number; once?: boolean; then?: string };
const states = Object.entries(dead.states).filter(([name]) => name !== 'about' && name !== 'once') as [string, State][];

test('every state has a movement that is there', () => {
  expect(states.map(([name]) => name)).toEqual(['idle', 'walk', 'chase', 'beat', 'reach', 'hit', 'fall', 'down']);
  for (const [name, { movement }] of states) expect(clips.map((c) => c.name), name).toContain(movement);
  for (const name of Object.keys(dead.groundSpeed)) if (name !== 'about') expect(clips.map((c) => c.name)).toContain(name);
});

test('the near and far bodies hang on the same bones', () => {
  const [near, far] = bodies;
  expect(far!.skeleton).toBe(near!.skeleton);
  const bones = new Set(near!.skeleton.bones.map((b) => b.name));
  for (const clip of clips) for (const track of clip.tracks) expect(bones, clip.name).toContain(track.name.split('.')[0]);
});

test('a movement that goes round comes back to where it began', () => {
  for (const clip of clips) if (!['Hit', 'Fall', 'Down'].includes(clip.name)) expect(apart(posed(clip.name, 0), posed(clip.name, clip.duration)), clip.name).toBeLessThan(0.001);
});

test('a blow and a fall start and end without a jump', () => {
  const walking = posed('Walk', 0);
  // Out of walking and back into it.
  expect(apart(posed('Hit', 0), walking)).toBeLessThan(0.001);
  expect(apart(posed('Hit', length('Hit')), walking)).toBeLessThan(0.001);
  expect(apart(posed('Fall', 0), walking)).toBeLessThan(0.001);
  // A fall ends exactly where lying still begins, which stays still.
  const lying = posed('Down', 0);
  expect(apart(posed('Fall', length('Fall')), lying)).toBeLessThan(0.001);
  expect(apart(posed('Down', length('Down')), lying)).toBeLessThan(0.001);
});

test('nothing in a movement jumps from one thirtieth of a second to the next', () => {
  for (const clip of clips) {
    const step = 1 / 30;
    let before = posed(clip.name, 0);
    for (let t = step; t <= clip.duration; t += step) {
      const now = posed(clip.name, t);
      expect(apart(before, now) / step, `${clip.name} at ${t.toFixed(2)}`).toBeLessThan(clip.name === 'Fall' ? 12 : 8);
      before = now;
    }
  }
});

test('a blend into any movement it can follow is gentle', () => {
  // Down only ever follows a fall, hit and fall can come in the middle of anything.
  for (const [name, { movement, into }] of states) {
    if (name === 'down') continue;
    for (const [other, from] of states) {
      // Nothing goes on from lying down, or from the middle of a fall.
      if (other === name || other === 'fall' || other === 'down') continue;
      const ends = from.once ? [length(from.movement)] : moments(from.movement, 6);
      for (const t of ends) expect(apart(posed(from.movement, t), posed(movement, 0)) / into, `${other} to ${name}`).toBeLessThan(name === 'hit' || name === 'fall' ? 12 : 5);
    }
  }
});

test('no body sinks into the floor, and one that is down lies flat on it', () => {
  for (const clip of clips) {
    for (const t of moments(clip.name)) {
      const low = Math.min(...posed(clip.name, t)[0]!.map((p) => p.y));
      expect(low, `${clip.name} at ${t.toFixed(2)}`).toBeGreaterThan(-0.04);
    }
  }
  const lying = posed('Down', 0)[0]!;
  expect(Math.min(...lying.map((p) => p.y))).toBeLessThan(0.02);
  expect(Math.max(...lying.map((p) => p.y))).toBeLessThan(0.55);
});

test('a foot on the ground goes back at the pace the body goes on, so it does not slide', () => {
  // The share of each movement that each foot is flat on the ground, from the middle of it.
  const planted: Record<string, [string, number, number][]> = {
    Walk: [['footL', 0.05, 0.5], ['footR', 0.57, 1.14]],
    Chase: [['footL', 0.05, 0.38], ['footR', 0.55, 0.91]],
    Drag: [['footL', 0.4, 0.98]],
  };
  for (const [name, feet] of Object.entries(planted)) {
    const speed = dead.groundSpeed[name as 'Walk'];
    const mixer = new AnimationMixer(scene);
    mixer.clipAction(clips.find((c) => c.name === name)!).play();
    for (const [foot, from, to] of feet) {
      const bone = scene.getObjectByName(foot)!;
      const at = (share: number) => {
        mixer.setTime((share % 1) * length(name));
        scene.updateMatrixWorld(true);
        return bone.getWorldPosition(new Vector3());
      };
      const first = at(from);
      for (let share = from; share <= to; share += 0.04) {
        const now = at(share);
        // It faces +z, so the ground goes by towards -z.
        const gone = first.z - now.z;
        expect(Math.abs(gone - speed * (share - from) * length(name)), `${name} ${foot} at ${share.toFixed(2)}`).toBeLessThan(0.03);
        expect(Math.abs(now.x - first.x), `${name} ${foot} sideways`).toBeLessThan(0.02);
      }
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(scene);
  }
});
