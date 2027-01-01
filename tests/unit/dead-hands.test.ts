import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// The dead's fingers curl towards the palm, read from the finished models as
// they stand at rest.

interface Gltf {
  nodes: { name: string }[];
  skins: { joints: number[]; inverseBindMatrices: number }[];
  meshes: { primitives: { attributes: { POSITION: number; JOINTS_0: number; WEIGHTS_0: number } }[] }[];
  accessors: { bufferView: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean }[];
  bufferViews: { byteOffset?: number; byteStride?: number }[];
}

type V = [number, number, number];
const minus = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const length = (a: V) => Math.sqrt(dot(a, a));

const KINDS: Record<number, [number, (d: DataView, at: number) => number, number]> = {
  5121: [1, (d, at) => d.getUint8(at), 255],
  5123: [2, (d, at) => d.getUint16(at, true), 65535],
  5126: [4, (d, at) => d.getFloat32(at, true), 1],
};
const WIDTHS: Record<string, number> = { VEC3: 3, VEC4: 4, MAT4: 16 };

function open(file: string) {
  const bytes = readFileSync(new URL(`../../src/assets/models/${file}`, import.meta.url));
  const size = bytes.readUInt32LE(12);
  const doc = JSON.parse(bytes.toString('utf8', 20, 20 + size)) as Gltf;
  const data = new DataView(bytes.buffer, bytes.byteOffset + 28 + size);
  const rows = (index: number): number[][] => {
    const a = doc.accessors[index]!;
    const view = doc.bufferViews[a.bufferView]!;
    const [bytesEach, get, most] = KINDS[a.componentType]!;
    const width = WIDTHS[a.type]!;
    const step = view.byteStride ?? width * bytesEach;
    const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return Array.from({ length: a.count }, (_, i) => Array.from({ length: width }, (_, k) => get(data, start + i * step + k * bytesEach) / (a.normalized ? most : 1)));
  };
  return { doc, rows };
}

/** Where the joint stands: its bind matrix undone. The bones only move, so its last column turned about is enough. */
function place(m: number[]): V {
  const column = (i: number): V => [m[i * 4]!, m[i * 4 + 1]!, m[i * 4 + 2]!];
  const moved = column(3);
  return [-dot(column(0), moved), -dot(column(1), moved), -dot(column(2), moved)];
}

// Which way the palm faces at rest, the thumb's side of the hand: at right
// angles to MakeHuman's wrist and knuckles.
const PALM = { L: [-0.762, -0.648, 0] as V, R: [0.762, -0.648, 0] as V };
// Further than this from the wrist there is nothing but the four fingers' ends.
const ENDS = 0.12;

test.each(['zombie.glb', 'zombie-far.glb'])("the fingers of %s curl to the thumb's side of the palm", (file) => {
  const { doc, rows } = open(file);
  const skin = doc.skins[0]!;
  const binds = rows(skin.inverseBindMatrices);
  const at = doc.meshes[0]!.primitives[0]!.attributes;
  const points = rows(at.POSITION) as V[];
  const joints = rows(at.JOINTS_0);
  const weights = rows(at.WEIGHTS_0);
  for (const side of ['L', 'R'] as const) {
    const bone = skin.joints.findIndex((n) => doc.nodes[n]!.name === `hand${side}`);
    const wrist = place(binds[bone]!);
    const hand = points.flatMap((p, i) => (joints[i]!.reduce((sum, j, k) => sum + (j === bone ? weights[i]![k]! : 0), 0) > 0.95 ? [minus(p, wrist)] : []));
    const ends = hand.filter((p) => length(p) > ENDS);
    expect(ends.length, `${side} fingers' ends`).toBeGreaterThan(2);
    for (const end of ends) expect(dot(end, PALM[side]), `${side} ${end.map((v) => v.toFixed(3)).join(' ')}`).toBeGreaterThan(0.005);
  }
});
