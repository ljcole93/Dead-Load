// What the player can put a hand to: close, faced and not behind a wall.
import player from '../data/player.json' with { type: 'json' };
import { type Rect, topAt } from './collision.ts';

export interface Body {
  x: number;
  y: number;
  z: number;
  yaw: number;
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

/** How far off something on this level is, if Use would reach it. */
export function reachTo(body: Body, target: Rect, solids: readonly Rect[]): number | undefined {
  if (Math.abs((target.bottom ?? 0) - body.y) > player.stepHeight) return undefined;
  const distance = distanceTo(body, target, player.useMargin);
  if (distance === undefined || distance > player.useReach) return undefined;
  const hidden = solids.some((s) => {
    const wall = distanceTo(body, s, 0);
    if (wall === undefined || wall >= distance) return false;
    const x = body.x - Math.sin(body.yaw) * wall;
    const z = body.z - Math.cos(body.yaw) * wall;
    const eye = body.y + player.eyeHeight;
    return topAt(s, x, z) > eye && (s.bottom ?? -Infinity) < eye;
  });
  return hidden ? undefined : distance;
}

/** How far the player is from a rectangle, whichever way they face. */
export function gapTo(body: Body, r: Rect): number {
  const dx = body.x - Math.min(r.maxX, Math.max(r.minX, body.x));
  const dz = body.z - Math.min(r.maxZ, Math.max(r.minZ, body.z));
  return Math.hypot(dx, dz);
}
