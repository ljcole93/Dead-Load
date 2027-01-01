// Signs and plates hung by the game rather than by an art script: on walls, on
// the fence's posts and on the gate's. Each is two triangles of the picture that
// the room's machines have theirs in, so it costs no draw call.
import { PlaneGeometry } from 'three';
import { fenceSections } from './fence-sections.ts';
import { STATION } from './layout.ts';
import { TURN } from './models.ts';
import { signCells, signTall } from './signs-paint.ts';
import type { PlateList } from './textures.ts';

const { CELL } = STATION;
/** How far a sign stands off its wall. Any closer, and the wall is drawn over it when seen from the side. */
const OUT = 0.02;

/** A sign by its name in the kit, or a nameplate by its words, and where it hangs in metres. */
export interface Hung {
  name: string;
  x: number;
  z: number;
  height: number;
  wide: number;
  /** As a model's: none looks south. */
  turn: number;
}

/** A sign or plate on a wall, as a room's data gives it, in cells. */
export interface OnWall {
  sign?: string;
  words?: string;
  x: number;
  z: number;
  height: number;
  wide: number;
  faces: string;
}

export function onWalls(list: readonly OnWall[]): Hung[] {
  return list.map((s) => {
    const turn = TURN[s.faces]!;
    return { name: (s.sign ?? s.words)!, x: s.x * CELL + OUT * Math.sin(turn), z: s.z * CELL + OUT * Math.cos(turn), height: s.height, wide: s.wide, turn };
  });
}

/** Where a nameplate's words are in the list, and how many times wider than tall it is. */
function worded(plates: PlateList, name: string): [index: number, shape: number] {
  const i = plates.words.findIndex((w) => (typeof w === 'string' ? w : w[0]) === name);
  if (i < 0) throw new Error(`No plate says ${name}`);
  const word = plates.words[i]!;
  return [i, typeof word === 'string' ? 4 : Number(word[1])];
}

/** The flat shape of each, showing its part of the room's picture. */
export function hungShapes(plates: PlateList, list: readonly Hung[]): PlaneGeometry[] {
  const { cells, end } = signCells(plates.signs, plates.dials.length);
  const tall = end + 64 * Math.ceil(plates.words.length / 4);
  return list.map((s) => {
    let cell = cells.get(s.name);
    let shape: number;
    if (cell) shape = 1 / signTall(s.name);
    else {
      const [i, times] = worded(plates, s.name);
      [cell, shape] = [[(i % 4) * 256, end + Math.floor(i / 4) * 64, 256, 64], times];
    }
    const [x, y, w, h] = cell;
    const plane = new PlaneGeometry(s.wide, s.wide / shape);
    const uv = plane.getAttribute('uv');
    // Just inside its cell, so that its neighbors never show at the edge.
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + w * (0.01 + 0.98 * uv.getX(i))) / 1024, 1 - (y + h * (0.02 + 0.96 * (1 - uv.getY(i)))) / tall);
    plane.rotateY(s.turn);
    return plane.translate(s.x, s.height, s.z);
  });
}

/** How the fence and gate carry their signs. */
export interface FencePlan {
  sign: string;
  height: number;
  wide: number;
  /** From the middle of a post to the sign's face. */
  off: number;
  /** One post in so many has a sign on either side. */
  every: number;
  gate: { wide: number; off: number; plate: string; plateWide: number; plateHeight: number };
}

/**
 * The fence's warning, facing in and out: on both posts of the gate, and on a
 * post every so often along each run, counted from the gate where a run ends at
 * it. The posts stay up when a section is pushed down.
 */
export function fenceSigns(plan: FencePlan, { FENCE } = STATION): Hung[] {
  if (!FENCE) return [];
  const { sections } = fenceSections();
  const list: Hung[] = [];
  const { gate } = FENCE;
  const both = (x: number, z: number, turn: number, wide: number, off: number): void => {
    for (const t of [turn, turn + Math.PI]) list.push({ name: plan.sign, x: x + Math.sin(t) * off, z: z + Math.cos(t) * off, height: plan.height, wide, turn: t });
  };
  const runs = new Map<number, typeof sections>();
  for (const s of sections) runs.set(s.run, [...(runs.get(s.run) ?? []), s]);
  for (const run of runs.values()) {
    // The run that comes up to the gate is counted from that end.
    const back = run.at(-1)!.x === gate.x && run.at(-1)!.z < gate.minZ;
    for (let n = Math.ceil(plan.every / 2); n < run.length; n += plan.every) {
      const [a, b] = back ? [run[run.length - n - 1]!, run[run.length - n]!] : [run[n - 1]!, run[n]!];
      both((a.x + b.x) / 2, (a.z + b.z) / 2, a.yaw, plan.wide, plan.off);
    }
  }
  for (const z of [gate.minZ, gate.maxZ]) both(gate.x, z, -Math.PI / 2, plan.gate.wide, plan.gate.off);
  // The gate's own plate, on the inner face of its north post.
  list.push({ name: plan.gate.plate, x: gate.x - plan.gate.off, z: gate.minZ, height: plan.gate.plateHeight, wide: plan.gate.plateWide, turn: -Math.PI / 2 });
  return list;
}

/** A steel back for each, a little larger, facing the other way and just behind. */
export function hungBacks(plates: PlateList, list: readonly Hung[]): PlaneGeometry[] {
  const behind = list.map((s) => ({ ...s, turn: s.turn + Math.PI, x: s.x - 0.003 * Math.sin(s.turn), z: s.z - 0.003 * Math.cos(s.turn) }));
  return hungShapes(plates, behind).map((plane) => {
    // All of it shows one point of the pale margin, which the tint greys.
    const uv = plane.getAttribute('uv');
    for (let i = 1; i < uv.count; i++) uv.setXY(i, uv.getX(0), uv.getY(0));
    return plane;
  });
}
