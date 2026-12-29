// Whether one place can be seen from another. Walls, machines, floors and shut
// doors block the view. Rails, pipes, stairs and the wire of the fence don't.
import data from '../data/combat.json' with { type: 'json' };
import type { Rect } from '../world/collision.ts';
import { STATION } from '../world/layout.ts';
import type { Ground } from './ground.ts';
import type { Spot } from './grid.ts';

const { eyeHeight } = data.dead;

/** Whether the straight line between two points goes through a box. */
function through(rect: Rect, from: Spot, to: Spot): boolean {
  // Most are nowhere near the line, and are told apart without any sums.
  if ((from.x <= rect.minX && to.x <= rect.minX) || (from.x >= rect.maxX && to.x >= rect.maxX)) return false;
  if ((from.z <= rect.minZ && to.z <= rect.minZ) || (from.z >= rect.maxZ && to.z >= rect.maxZ)) return false;
  let near = 0;
  let far = 1;
  for (const [at, end, low, high] of [
    [from.x, to.x, rect.minX, rect.maxX],
    [from.z, to.z, rect.minZ, rect.maxZ],
    [from.y, to.y, rect.bottom ?? -Infinity, rect.top ?? Infinity],
  ] as const) {
    const long = end - at;
    if (long === 0) {
      if (at <= low || at >= high) return false;
      continue;
    }
    const [a, b] = [(low - at) / long, (high - at) / long];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near >= far) return false;
  }
  return true;
}

export function createSight(ground: Ground, station: typeof STATION = STATION) {
  const blocks: Rect[] = [
    ...station.SOLIDS.filter((s) => s.kind === 'wall' || s.kind === 'box' || s.kind === 'pillar' || s.kind === 'equipment'),
    ...station.DECKS.map((d) => ({ ...d, bottom: d.top! - station.DECK_THICKNESS })),
  ];
  /** From one pair of eyes to another, given where each stands. `doors` says which are shut. */
  return (from: Spot, to: Spot, doors: readonly boolean[]): boolean => {
    const a = { x: from.x, y: from.y + eyeHeight, z: from.z };
    const b = { x: to.x, y: to.y + eyeHeight, z: to.z };
    return !blocks.some((r) => through(r, a, b)) && !ground.doors.some((door, i) => doors[i] && through(door, a, b));
  };
}
