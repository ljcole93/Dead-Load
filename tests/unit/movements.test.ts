import { readFileSync } from 'node:fs';
import { AnimationClip, AnimationMixer, Euler, LoopOnce, type Object3D, Quaternion, SkinnedMesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, expect, test } from 'vitest';
import limits from '../../art/zombies/limits.json' with { type: 'json' };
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
type State = { movement?: string | { movement: string }[]; holds?: string; into: number; once?: boolean; then?: string };
const states = Object.entries(dead.states).filter(([name]) => name !== 'about' && name !== 'once') as [string, State][];
const named = (state: State) => (typeof state.movement === 'string' ? [state.movement] : (state.movement ?? []).map((m) => m.movement));
const HITS = ['Hit', 'HitLeft', 'HitRight'];
const FALLS = ['FallLegs', 'FallChest', 'FallLeft', 'FallRight', 'FallHead', 'FallBack'];
const once = (name: string) => HITS.includes(name) || FALLS.includes(name);

test('every state has a movement that is there', () => {
  expect(states.map(([name]) => name)).toEqual(['idle', 'walk', 'chase', 'beat', 'reach', 'hit', 'fall', 'down']);
  for (const [name, state] of states) {
    if (state.holds) expect(states.map(([n]) => n), name).toContain(state.holds);
    else expect(named(state).length, name).toBeGreaterThan(0);
    for (const movement of named(state)) expect(clips.map((c) => c.name), name).toContain(movement);
  }
  expect([...dead.states.once].sort()).toEqual([...HITS, ...FALLS].sort());
  for (const name of Object.keys(dead.groundSpeed)) if (name !== 'about') expect(clips.map((c) => c.name)).toContain(name);
});

test('the near and far bodies hang on the same bones', () => {
  const [near, far] = bodies;
  expect(far!.skeleton).toBe(near!.skeleton);
  const bones = new Set(near!.skeleton.bones.map((b) => b.name));
  for (const clip of clips) for (const track of clip.tracks) expect(bones, clip.name).toContain(track.name.split('.')[0]);
});

test('a movement that goes round comes back to where it began', () => {
  for (const clip of clips) if (!once(clip.name)) expect(apart(posed(clip.name, 0), posed(clip.name, clip.duration)), clip.name).toBeLessThan(0.001);
});

test('a blow and a fall start without a jump, and a blow ends without one', () => {
  const walking = posed('Walk', 0);
  for (const name of HITS) {
    expect(apart(posed(name, 0), walking), name).toBeLessThan(0.001);
    expect(apart(posed(name, length(name)), walking), name).toBeLessThan(0.001);
  }
  for (const name of FALLS) expect(apart(posed(name, 0), posed(name === 'FallChest' ? 'Chase' : 'Walk', 0)), name).toBeLessThan(0.03);
});

test('nothing in a movement jumps from one thirtieth of a second to the next', () => {
  for (const clip of clips) {
    const step = 1 / 30;
    let before = posed(clip.name, 0);
    for (let t = step; t <= clip.duration; t += step) {
      const now = posed(clip.name, t);
      // A blow and a fall are fast. A blow is seen on its first frame, with the struck arm flung.
      expect(apart(before, now) / step, `${clip.name} at ${t.toFixed(2)}`).toBeLessThan(HITS.includes(clip.name) ? 25 : FALLS.includes(clip.name) ? 20 : 8);
      before = now;
    }
  }
});

test('a fall ends still', () => {
  for (const name of FALLS) expect(apart(posed(name, length(name) - 0.1), posed(name, length(name))), name).toBeLessThan(0.002);
});

test('a blend into any movement it can follow is gentle', () => {
  // Lying down only ever follows a fall; a hit and a fall can come in the middle of anything.
  for (const [name, state] of states) {
    if (state.holds) continue;
    const sudden = name === 'hit' || name === 'fall';
    for (const movement of named(state)) {
      for (const [other, from] of states) {
        // Nothing goes on from lying down, or from the middle of a fall.
        if (other === name || other === 'fall' || other === 'down') continue;
        for (const before of named(from)) {
          const ends = from.once ? [length(before)] : moments(before, 6);
          // A blow wrenches it: that is what is meant to be seen.
          for (const t of ends) expect(apart(posed(before, t), posed(movement, 0)) / state.into, `${before} to ${movement}`).toBeLessThan(sudden ? 30 : 5);
        }
      }
    }
  }
});

test('no body sinks into the floor, and one that is down lies on it', () => {
  for (const clip of clips) {
    for (const t of moments(clip.name)) {
      const low = Math.min(...posed(clip.name, t)[0]!.map((p) => p.y));
      expect(low, `${clip.name} at ${t.toFixed(2)}`).toBeGreaterThan(-0.04);
    }
  }
  for (const name of FALLS) {
    const lying = posed(name, length(name))[0]!;
    expect(Math.min(...lying.map((p) => p.y)), name).toBeLessThan(0.02);
    expect(Math.max(...lying.map((p) => p.y)), name).toBeLessThan(0.55);
  }
});

/** The bones, set as they are a moment into a movement. */
function bones(name: string, seconds: number): (bone: string) => Object3D {
  const mixer = new AnimationMixer(scene);
  const action = mixer.clipAction(clips.find((c) => c.name === name)!);
  action.setLoop(LoopOnce, 1).clampWhenFinished = true;
  action.play();
  mixer.setTime(seconds);
  scene.updateMatrixWorld(true);
  return (bone) => scene.getObjectByName(bone)!;
}
const place = (of: Object3D) => of.getWorldPosition(new Vector3());

test('the one thrown back lies flat on its back', () => {
  const bone = bones('FallBack', length('FallBack'));
  // It faces +z standing, so on its back that way is up.
  const up = (of: string) => new Vector3(0, 0, 1).applyQuaternion(bone(of).getWorldQuaternion(new Quaternion())).y;
  expect(up('hips')).toBeGreaterThan(0.85);
  expect(up('chest')).toBeGreaterThan(0.85);
  // A slack head may roll to one side, but not over onto its face.
  expect(up('head')).toBeGreaterThan(0.3);
});

test('a body lying still has its hands and feet down', () => {
  for (const name of FALLS) {
    const bone = bones(name, length(name));
    for (const end of ['handL', 'handR', 'footL', 'footR']) expect(place(bone(end)).y, `${name} ${end}`).toBeLessThan(0.3);
  }
});

test('a blow or a fall puts no hand up over the head', () => {
  for (const name of [...HITS, ...FALLS]) {
    for (const t of moments(name, 36)) {
      const bone = bones(name, t);
      // Once the head is down, over it means nothing.
      const head = place(bone('head')).y;
      if (head < 0.9) continue;
      for (const hand of ['handL', 'handR']) expect(place(bone(hand)).y, `${name} ${hand} at ${t.toFixed(2)}`).toBeLessThan(head + 0.12);
    }
  }
});

test('a falling body keeps its joints within their limits', () => {
  // A landing may make a joint give a little. Degrees.
  const spare = 15;
  const degrees = (radians: number) => (radians * 180) / Math.PI;
  const within = (x: number, [low, high]: number[], what: string) => {
    expect(x, what).toBeGreaterThan(low! - spare);
    expect(x, what).toBeLessThan(high! + spare);
  };
  const named: [string, keyof typeof limits][] = [['belly', 'spine'], ['chest', 'spine'], ['neck', 'neck'], ['head', 'head'], ['footL', 'ankle'], ['footR', 'ankle'], ['handL', 'wrist'], ['handR', 'wrist']];
  for (const name of FALLS) {
    // The first moments leave the pose it was walking in, which was made by eye.
    for (const t of moments(name, 36).filter((t) => t >= 0.5)) {
      const bone = bones(name, t);
      const at = `${name} at ${t.toFixed(2)}`;
      // The model turns about x, forward and sideways axes in that order; here y is up.
      const turns = (of: string) => {
        const e = new Euler().setFromQuaternion(bone(of).quaternion, 'XZY');
        return { forward: degrees(e.x), side: degrees(-e.z), twist: degrees(e.y) };
      };
      for (const [of, joint] of named) {
        const is = turns(of);
        const may = limits[joint] as { forward: number[]; side: number[]; twist: number[] };
        within(is.forward, may.forward, `${at} ${of} forward`);
        within(is.side, may.side, `${at} ${of} sideways`);
        within(is.twist, may.twist, `${at} ${of} twisted`);
      }
      for (const s of ['L', 'R']) {
        const bend = (from: string, mid: string, to: string) =>
          degrees(place(bone(mid + s)).sub(place(bone(from + s))).angleTo(place(bone(to + s)).sub(place(bone(mid + s)))));
        expect(bend('thigh', 'shin', 'foot'), `${at} knee ${s}`).toBeLessThan(limits.knee.back[1]! + spare);
        expect(bend('arm', 'forearm', 'hand'), `${at} elbow ${s}`).toBeLessThan(limits.elbow.bend[1]! + spare);
        const hip = turns(`thigh${s}`);
        const [back, forward] = limits.hip.forward;
        within(hip.forward, [-forward!, -back!], `${at} hip ${s}`);
      }
    }
  }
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
