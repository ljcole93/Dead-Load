// Who is out there: how many of the dead the test menu has asked for, where they
// come from, and what a tick of them is told. The night itself will decide all
// this later (milestone 4 task 10).
import data from '../data/combat.json' with { type: 'json' };
import { type Door, type Doorway, inDoorway } from '../world/doors.ts';
import { STATION } from '../world/layout.ts';
import { type Dead, type Siege, type Walker, addWalker, sunk } from './dead.ts';
import { type Barriers, solidsFor } from './ground.ts';
import type { Spot } from './grid.ts';

const { most, gaps, from, apart, toward } = data.horde;

export const MOST = most;
/** The fence sections that are down, so that they can get in. */
export const GAPS: readonly number[] = gaps;

/** Where the one with this number starts. */
function startFor(siege: Siege, id: number): Spot {
  const side = from[id % from.length]!;
  const i = Math.floor(id / from.length);
  const rows = Math.ceil(MOST / from.length / 2);
  const at = { x: side.x + side.out * (i % 2) * apart, y: 0, z: side.z + (Math.floor(i / 2) - (rows - 1) / 2) * apart };
  const spot = siege.grid.spotFor(at);
  return spot === undefined ? at : siege.grid.spots[spot]!;
}

/** Brings more of them, or takes the last ones away, so that there are this many. */
export function withCount(siege: Siege, dead: Dead, count: number): Dead {
  const wanted = Math.max(0, Math.min(MOST, Math.round(count)));
  if (wanted === dead.walkers.length) return dead;
  let next: Dead = { ...dead, walkers: dead.walkers.slice(0, wanted) };
  for (let id = next.walkers.length; id < wanted; id++) {
    const at = startFor(siege, id);
    next = addWalker(next, at, Math.atan2(toward.x - at.x, toward.z - at.z));
  }
  return next;
}

/** What is in their way, given the doors as they are. Every section stands but the ones left down. */
export function barriersFor(siege: Siege, doors: readonly Door[]): Barriers {
  return {
    doors: doors.map((door) => !(door.open && door.amount >= 1)),
    sections: siege.grid.ground.sections.map((_, i) => !GAPS.includes(i)),
  };
}

/** Whether one of them is standing where this door would shut. */
export const inTheDoorway = (walkers: readonly Walker[], doorway: Doorway): boolean =>
  walkers.some((w) => w.doing !== 'down' && w.doing !== 'fall' && inDoorway(w, doorway));

/** How far each of them is into a wall or anything else solid: nought for all, unless something is wrong. */
export function inWalls(siege: Siege, dead: Dead, barriers: Barriers): number[] {
  const solids = solidsFor(siege.grid.ground, barriers);
  return dead.walkers.map((w) => sunk(w, solids));
}

/**
 * Stands them in front of somebody, near and far, as many as can be in one view,
 * to count what drawing them costs. A `turn` is as the player's: 0 looks north.
 */
export function gather(siege: Siege, dead: Dead, eye: Spot, turn: number, barriers: Barriers): Dead {
  const ahead = { x: -Math.sin(turn), z: -Math.cos(turn) };
  const places = siege.grid.spots
    .map((spot) => {
      const [dx, dz] = [spot.x - eye.x, spot.z - eye.z];
      return { spot, far: Math.hypot(dx, dz), along: (dx * ahead.x + dz * ahead.z) / (Math.hypot(dx, dz) || 1) };
    })
    .filter(({ spot, far, along }) => far > 1.5 && far < 25 && along > 0.82 && Math.abs(spot.y - eye.y) <= 4 && siege.sight(eye, spot, barriers.doors))
    // Nor in a doorway, so that the door can still be shut.
    .filter(({ spot }) => !STATION.DOORS.some((door) => inDoorway({ ...spot, yaw: 0 }, door)))
    .sort((a, b) => a.far - b.far);
  const chosen: Spot[] = [];
  const free = (at: Spot) => chosen.every((o) => Math.hypot(o.x - at.x, o.y - at.y, o.z - at.z) >= 2 * data.way.radius);
  // Spread from near to far first, then wherever there is still room.
  for (let i = 0; i < dead.walkers.length; i++) {
    const start = Math.floor((i / dead.walkers.length) * places.length);
    const found = places.slice(start).find((p) => free(p.spot)) ?? places.find((p) => free(p.spot));
    if (found) chosen.push(found.spot);
  }
  return {
    ...dead,
    walkers: dead.walkers.map((w, i) => {
      const at = chosen[i];
      return at ? { ...w, x: at.x, y: at.y, z: at.z, yaw: Math.atan2(eye.x - at.x, eye.z - at.z), doing: 'idle' as const, ticks: 0 } : w;
    }),
  };
}
