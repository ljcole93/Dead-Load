// Sliding doors and what the Use button does with them. Plain logic, so it can
// be tested. A door stays as the player leaves it.
import player from '../data/player.json' with { type: 'json' };
import { type Rect, inTheWay, topAt } from './collision.ts';

/** Where a door stands when shut, and which way it slides out of the way. */
export interface Doorway extends Rect {
  bottom: number;
  top: number;
  slide: { x: number; z: number };
}

export interface Door {
  /** What it was last told to do. */
  open: boolean;
  /** From 0, shut, to 1, clear of the doorway. */
  amount: number;
}

export const SHUT: Door = { open: false, amount: 0 };

export function stepDoor(door: Door, seconds: number, secondsToMove: number): Door {
  const change = seconds / secondsToMove;
  const amount = door.open ? Math.min(1, door.amount + change) : Math.max(0, door.amount - change);
  return { ...door, amount };
}

/** A door is in the way until it is fully open, and again once told to shut. */
export function doorSolids(doorways: readonly Doorway[], doors: readonly Door[]): Doorway[] {
  return doorways.filter((_, i) => !(doors[i]!.open && doors[i]!.amount >= 1));
}

interface Body {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** Whether the player is standing where this door would shut. */
export function inDoorway(body: Body, doorway: Rect): boolean {
  const dx = body.x - Math.min(doorway.maxX, Math.max(doorway.minX, body.x));
  const dz = body.z - Math.min(doorway.maxZ, Math.max(doorway.minZ, body.z));
  return inTheWay(doorway, body.x, body.z, body.y) && Math.hypot(dx, dz) < player.radius - 1e-6;
}

/** How far along the line of sight a rectangle is, if the line meets it. */
function distanceTo(body: Body, r: Rect, margin: number): number | undefined {
  let near = 0;
  let far = Infinity;
  const axes = [
    [body.x, -Math.sin(body.yaw), r.minX - margin, r.maxX + margin],
    [body.z, -Math.cos(body.yaw), r.minZ - margin, r.maxZ + margin],
  ] as const;
  for (const [from, step, min, max] of axes) {
    if (Math.abs(step) < 1e-9) {
      if (from < min || from > max) return undefined;
      continue;
    }
    const a = (min - from) / step;
    const b = (max - from) / step;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return near <= far ? near : undefined;
}

/**
 * The door the Use button would work: close, faced, on the same level and not
 * behind a wall. A door can't be shut while the player is standing in it.
 */
export function doorInReach(
  body: Body,
  doorways: readonly Doorway[],
  doors: readonly Door[],
  solids: readonly Rect[],
): number | undefined {
  let best: number | undefined;
  let bestDistance: number = player.useReach;
  doorways.forEach((doorway, i) => {
    if (Math.abs(doorway.bottom - body.y) > player.stepHeight) return;
    if (doors[i]!.open && inDoorway(body, doorway)) return;
    const distance = distanceTo(body, doorway, player.useMargin);
    if (distance === undefined || distance > bestDistance) return;
    const hidden = solids.some((s) => {
      const wall = distanceTo(body, s, 0);
      if (wall === undefined || wall >= distance) return false;
      const x = body.x - Math.sin(body.yaw) * wall;
      const z = body.z - Math.cos(body.yaw) * wall;
      const eye = body.y + player.eyeHeight;
      return topAt(s, x, z) > eye && (s.bottom ?? -Infinity) < eye;
    });
    if (hidden) return;
    best = i;
    bestDistance = distance;
  });
  return best;
}
