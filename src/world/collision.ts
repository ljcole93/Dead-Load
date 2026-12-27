// The player is a circle on the floor plan with a height off the ground. Walls,
// boxes, floors and stairs are rectangles with a height of their own.
import player from '../data/player.json' with { type: 'json' };

export interface Point {
  x: number;
  z: number;
}

/** A top that slopes from one end of a rectangle to the other. */
export interface Ramp {
  along: 'x' | 'z';
  /** Height at the low-coordinate end. */
  from: number;
  /** Height at the high-coordinate end. */
  to: number;
}

export interface Rect {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  /** Left out, it goes all the way down. */
  bottom?: number;
  /** Left out, it goes all the way up. */
  top?: number;
  /** A sloping top, used in place of `top`. */
  ramp?: Ramp;
}

const TINY = 1e-9;

export function topAt(r: Rect, x: number, z: number): number {
  if (!r.ramp) return r.top ?? Infinity;
  const { along, from, to } = r.ramp;
  const [at, min, max] = along === 'x' ? [x, r.minX, r.maxX] : [z, r.minZ, r.maxZ];
  return from + (to - from) * Math.min(1, Math.max(0, (at - min) / (max - min)));
}

/** Whether a solid is in the way of a body whose feet are at this height. */
export function inTheWay(r: Rect, x: number, z: number, feet: number): boolean {
  const nearX = Math.min(r.maxX, Math.max(r.minX, x));
  const nearZ = Math.min(r.maxZ, Math.max(r.minZ, z));
  return (
    topAt(r, nearX, nearZ) > feet + player.stepHeight && (r.bottom ?? -Infinity) < feet + player.bodyHeight
  );
}

/** The floor at this spot that is within a step of the feet, if there is one. */
export function floorUnder(floors: readonly Rect[], x: number, z: number, feet: number): number | undefined {
  let best: number | undefined;
  for (const f of floors) {
    if (x < f.minX - TINY || x > f.maxX + TINY || z < f.minZ - TINY || z > f.maxZ + TINY) continue;
    const height = topAt(f, x, z);
    if (Math.abs(height - feet) > player.stepHeight) continue;
    if (best === undefined || height > best) best = height;
  }
  return best;
}

/** Moves a circle out of one rectangle by the shortest way. */
function pushOut(p: Point, radius: number, r: Rect): Point {
  const nearX = Math.min(r.maxX, Math.max(r.minX, p.x));
  const nearZ = Math.min(r.maxZ, Math.max(r.minZ, p.z));
  const dx = p.x - nearX;
  const dz = p.z - nearZ;
  const distance = Math.hypot(dx, dz);
  if (distance >= radius) return p;
  if (distance > 0) {
    const push = radius / distance;
    return { x: nearX + dx * push, z: nearZ + dz * push };
  }
  // The center is inside the rectangle: leave through the closest face.
  const exits = [
    { depth: p.x - r.minX, x: r.minX - radius, z: p.z },
    { depth: r.maxX - p.x, x: r.maxX + radius, z: p.z },
    { depth: p.z - r.minZ, x: p.x, z: r.minZ - radius },
    { depth: r.maxZ - p.z, x: p.x, z: r.maxZ + radius },
  ];
  const best = exits.reduce((a, b) => (b.depth < a.depth ? b : a));
  return { x: best.x, z: best.z };
}

/**
 * Moves a circle by (dx, dz), sliding along anything it meets. Long moves are
 * split into short steps so nothing can be skipped over. Given floors, the feet
 * follow them up and down, and no step is taken that has no floor to land on.
 */
export function slide(
  from: Point & { y?: number },
  dx: number,
  dz: number,
  radius: number,
  solids: readonly Rect[],
  floors: readonly Rect[] = [],
): Point & { y: number } {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (radius / 2)));
  let p: Point = { x: from.x, z: from.z };
  let y = from.y ?? 0;
  for (let i = 0; i < steps; i++) {
    // If the whole step would leave the floor, try each direction by itself.
    for (const [tx, tz] of [[dx, dz], [dx, 0], [0, dz]] as const) {
      let next: Point = { x: p.x + tx / steps, z: p.z + tz / steps };
      // Twice, so that leaving one side of a corner can't end inside the other.
      for (let pass = 0; pass < 2; pass++) {
        for (const solid of solids) {
          if (inTheWay(solid, next.x, next.z, y)) next = pushOut(next, radius, solid);
        }
      }
      const height = floors.length === 0 ? y : floorUnder(floors, next.x, next.z, y);
      if (height === undefined) continue;
      p = next;
      y = height;
      break;
    }
  }
  return { x: p.x, z: p.z, y };
}
