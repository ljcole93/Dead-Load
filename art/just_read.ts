// Reads JUST's movements (art/just/just-motion.glb: "Animated Shotgun" by JUST,
// CC BY 4.0, see docs/ASSETS.md) into our own directions: metres from the eyes,
// x to the right, y up, -z ahead. Nothing but the skeleton is in the file.
import { readFileSync } from 'node:fs';
import { AnimationMixer, Quaternion, Vector3, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/** One of the file's units, in metres: close to an inch. */
export const UNIT = 0.0254;
const EYES = 34;

const bytes = readFileSync(new URL('./just/just-motion.glb', import.meta.url));
const file = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
const mixer = new AnimationMixer(file.scene);

export const CLIPS = Object.fromEntries(file.animations.map((clip) => [clip.name, clip.duration])) as Record<string, number>;

const all: Object3D[] = [];
file.scene.traverse((node) => void all.push(node));
/** A bone by its name in the file, without what the loader takes out of names. */
const named = (start: string) => {
  const found = all.find((n) => n.name.startsWith(start));
  if (!found) throw new Error(`No bone ${start}`);
  return found;
};

const ours = (node: Object3D): Vector3 => {
  const p = node.getWorldPosition(new Vector3());
  return new Vector3(-p.x, p.y - EYES, -p.z).multiplyScalar(UNIT);
};
const HALF = new Quaternion(0, 1, 0, 0);
const turnOf = (node: Object3D): Quaternion => HALF.clone().multiply(node.getWorldQuaternion(new Quaternion()));

export interface Side {
  shoulder: Vector3;
  elbow: Vector3;
  wrist: Vector3;
  /** Four points of each finger, from the thumb: three joints and the end. */
  fingers: Vector3[][];
}
export interface Pose {
  left: Side;
  right: Side;
  base: { at: Vector3; turn: Quaternion };
  pump: Vector3;
  shell: { at: Vector3; turn: Quaternion; size: number };
}

const chainOf = (hand: Object3D): Vector3[][] =>
  // A hand's first five children are its fingers' palm bones, from the thumb.
  hand.children.slice(0, 5).map((palm, i) => {
    const chain = [palm];
    while (chain.at(-1)!.children[0]) chain.push(chain.at(-1)!.children[0]!);
    // The thumb's palm bone is its own first joint.
    return chain.slice(i === 0 ? 0 : 1, i === 0 ? 4 : 5).map(ours);
  });

function side(end: 'L' | 'R'): Side {
  const bone = (name: string) => named(`${name}_L${end}`);
  return { shoulder: ours(bone('upperarm')), elbow: ours(bone('lowerarm')), wrist: ours(bone('hand')), fingers: chainOf(bone('hand')) };
}

let playing = '';
export function sample(name: string, time: number): Pose {
  const clip = file.animations.find((c) => c.name === name)!;
  if (playing !== name) {
    mixer.stopAllAction();
    mixer.clipAction(clip).play();
    playing = name;
  }
  mixer.setTime(Math.min(time, clip.duration - 1e-5));
  file.scene.updateMatrixWorld(true);
  const shell = named('Shell_0');
  return {
    left: side('L'),
    right: side('R'),
    base: { at: ours(named('Base_0')), turn: turnOf(named('Base_0')) },
    pump: ours(named('Pump_0')),
    shell: { at: ours(shell), turn: turnOf(shell), size: shell.getWorldScale(new Vector3()).x },
  };
}

export const names = () => all.map((n) => n.name);
