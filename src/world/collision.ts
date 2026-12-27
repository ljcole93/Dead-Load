// The player is a circle on the floor plan. Walls and boxes are rectangles.

export interface Point {
  x: number;
  z: number;
}

export interface Rect {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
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
 * split into short steps so nothing can be skipped over.
 */
export function slide(
  from: Point,
  dx: number,
  dz: number,
  radius: number,
  solids: readonly Rect[],
): Point {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (radius / 2)));
  let p = from;
  for (let i = 0; i < steps; i++) {
    p = { x: p.x + dx / steps, z: p.z + dz / steps };
    // Twice, so that leaving one side of a corner can't end inside the other.
    for (let pass = 0; pass < 2; pass++) {
      for (const solid of solids) p = pushOut(p, radius, solid);
    }
  }
  return p;
}
