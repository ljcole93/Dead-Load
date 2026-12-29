// Which body each of the dead is drawn with, given how far off each is and how
// many triangles they may cost between them, and the body for those furthest off.
import type { BufferGeometry } from 'three';

/** How big a cell of the distant body is, in metres of the model. */
const DISTANT_CELL = 0.15;

/** None, for one that can't be seen, then the distant body, the light one and the full one. */
export const NONE = 0;
export const DISTANT = 1;
export const LIGHT = 2;
export const FULL = 3;
export type Tier = typeof NONE | typeof DISTANT | typeof LIGHT | typeof FULL;

export interface Allowance {
  /** Triangles for all the bodies together. */
  triangles: number;
  /** The most that get the full body. */
  full: number;
}

export interface Rules {
  /** The triangles in each body, in the order of the tiers. */
  cost: readonly [number, number, number, number];
  fullWithin: number;
  lightWithin: number;
  /** Within this, the light body comes before anybody's full one. */
  closeWithin: number;
  slack: number;
}

/**
 * A tier for each, given how far off it is, or Infinity for one out of sight.
 * Every one that can be seen is drawn. The nearest are given better bodies while
 * the allowance lasts, and one that had a better body counts as `slack` nearer,
 * so that two at about the same distance don't take turns.
 */
export function pick(away: readonly number[], before: readonly Tier[], allowed: Allowance, rules: Rules): Tier[] {
  const { cost } = rules;
  const counted = away.map((far, i) => far - ((before[i] ?? NONE) > DISTANT ? rules.slack : 0));
  const order = counted
    .map((_, i) => i)
    .filter((i) => away[i] !== Infinity)
    .sort((a, b) => counted[a]! - counted[b]!);
  const tiers: Tier[] = away.map((far) => (far === Infinity ? NONE : DISTANT));
  let left = allowed.triangles - order.length * cost[DISTANT];
  /** Gives the light body to all within so far that there is room for. */
  const better = (within: number): void => {
    for (const i of order) {
      if (tiers[i] !== DISTANT) continue;
      if (counted[i]! > within || left < cost[LIGHT] - cost[DISTANT]) break;
      tiers[i] = LIGHT;
      left -= cost[LIGHT] - cost[DISTANT];
    }
  };
  // Close by, the distant body shows for what it is, so those come first.
  better(rules.closeWithin);
  let full = 0;
  for (const i of order) {
    if (full >= allowed.full || counted[i]! > rules.fullWithin || left < cost[FULL] - cost[tiers[i]!]) break;
    left -= cost[FULL] - cost[tiers[i]!];
    tiers[i] = FULL;
    full++;
  }
  better(rules.lightWithin);
  return tiers;
}

/** One body's points, whatever they came as. */
export interface Shape {
  position: number[];
  normal: number[];
  uv: number[];
  color: number[];
  bone: number[];
  weight: number[];
  index: number[];
}

export function shapeOf(geometry: BufferGeometry): Shape {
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

/**
 * A body of far fewer triangles, made from a light one: all the points that hang
 * on the same bone within a cell are made one, and what that flattens is left
 * out. It keeps the outline and the colors, for those too far off to tell.
 */
export function fewer(from: Shape, cell = DISTANT_CELL): Shape {
  const out: Shape = { position: [], normal: [], uv: [], color: [], bone: [], weight: [], index: [] };
  const clusters = new Map<string, number[]>();
  const count = from.position.length / 3;
  for (let i = 0; i < count; i++) {
    let most = 0;
    for (let k = 1; k < 4; k++) if (from.weight[i * 4 + k]! > from.weight[i * 4 + most]!) most = k;
    const [x, y, z] = [0, 1, 2].map((k) => Math.floor(from.position[i * 3 + k]! / cell));
    const key = `${from.bone[i * 4 + most]},${x},${y},${z}`;
    const found = clusters.get(key);
    if (found) found.push(i);
    else clusters.set(key, [i]);
  }
  const to = new Array<number>(count);
  for (const points of clusters.values()) {
    const middle = [0, 1, 2].map((k) => points.reduce((sum, i) => sum + from.position[i * 3 + k]!, 0) / points.length);
    const off = (i: number) => Math.hypot(...middle.map((m, k) => from.position[i * 3 + k]! - m));
    // The one furthest from the middle keeps the outline.
    const kept = points.reduce((a, b) => (off(b) > off(a) ? b : a));
    for (const i of points) to[i] = kept;
  }
  // Each triangle that is left keeps its own place in the picture, so that none
  // of the picture is smeared across it: only its corners move.
  const made = new Map<string, number>();
  const corner = (i: number): number => {
    const at = to[i]!;
    const key = `${at},${from.uv[i * 2]},${from.uv[i * 2 + 1]}`;
    let found = made.get(key);
    if (found === undefined) {
      made.set(key, (found = made.size));
      for (const [name, size, of] of [['position', 3, at], ['normal', 3, at], ['uv', 2, i], ['color', 4, i], ['bone', 4, at], ['weight', 4, at]] as const) {
        out[name].push(...from[name].slice(of * size, of * size + size));
      }
    }
    return found;
  };
  const seen = new Set<string>();
  for (let i = 0; i < from.index.length; i += 3) {
    const corners = [from.index[i]!, from.index[i + 1]!, from.index[i + 2]!];
    const moved = corners.map((c) => to[c]!);
    const key = [...moved].sort((a, b) => a - b).join();
    if (new Set(moved).size < 3 || seen.has(key)) continue;
    seen.add(key);
    out.index.push(...corners.map(corner));
  }
  return out;
}
