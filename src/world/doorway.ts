// A room seen from outside it shows only through its doorways and windows, which
// are small. Its surfaces are sorted into cells, and only the cells that could be
// seen through one of those openings are drawn.
import { BufferAttribute, type BufferGeometry, DynamicDrawUsage, type Mesh } from 'three';
import type { Door } from './doors.ts';
import { STATION } from './layout.ts';
import { BUILDING, CONTROL_ROOM, HALLS, type HallName, type Box, within } from './rooms.ts';
import { doorSeen, type Place, SIDES, WINDOWS } from './sight.ts';
import { TURNING_FROM } from './signs.ts';

const { CELL, DOORS } = STATION;

interface Spot {
  x: number;
  y: number;
  z: number;
}

/** A hole through a wall: which way the wall is thick, where its two faces are, and the hole's own size. */
export interface Opening {
  across: 'x' | 'z';
  from: number;
  to: number;
  hole: Box;
}

const area = (place: Place): Box | undefined => (place === 'control' ? CONTROL_ROOM : place === 'open' ? undefined : HALLS[place as HallName]);

/** A wall is a cell thick, and a door's leaf stands in the middle of it. */
function through(across: 'x' | 'z', middle: number, hole: Box): Opening {
  return { across, from: middle - CELL / 2, to: middle + CELL / 2, hole };
}

const DOORWAYS: readonly Opening[] = DOORS.map((d) => {
  const across = d.maxX - d.minX < d.maxZ - d.minZ ? 'x' : 'z';
  return through(across, across === 'x' ? (d.minX + d.maxX) / 2 : (d.minZ + d.maxZ) / 2, d);
});

/** The control room's windows, which look into the turbine hall and back. */
const GLASS: readonly Opening[] = WINDOWS.map((w) => through('x', (w.minX + w.maxX) / 2, w));

/** The ways into a room that are open now. */
export function openings(room: Place, doors: readonly Door[]): Opening[] {
  const inside = area(room);
  if (!inside) return [];
  // A door belongs to a room if the room comes right up to its wall beside it.
  const leads = ({ across, from, to, hole }: Opening) =>
    [from - 0.05, to + 0.05].some((at) =>
      within(inside, across === 'x' ? at : (hole.minX + hole.maxX) / 2, hole.bottom + 0.1, across === 'z' ? at : (hole.minZ + hole.maxZ) / 2),
    );
  const windows = room === 'control' || room === 'turbine' ? GLASS : [];
  return [...DOORWAYS.filter((o, i) => (doors[i]?.amount ?? 0) > 0 && leads(o)), ...windows.filter(leads)];
}

/** A flat limit: points with a positive answer are on the side that can be seen. */
type Plane = readonly [number, number, number, number];

/** The sides of what can be seen from a spot through a flat hole, and the hole's own plane. */
function wedge(eye: Spot, across: 'x' | 'z', at: number, hole: Box): Plane[] {
  const corner = (y: number, side: number): [number, number, number] => (across === 'x' ? [at, y, side] : [side, y, at]);
  const [low, high] = across === 'x' ? [hole.minZ, hole.maxZ] : [hole.minX, hole.maxX];
  const corners = [corner(hole.bottom, low), corner(hole.bottom, high), corner(hole.top, high), corner(hole.top, low)];
  const middle = corner((hole.bottom + hole.top) / 2, (low + high) / 2);
  const planes = corners.map((a, i): Plane => {
    const b = corners[(i + 1) % 4]!;
    const [ux, uy, uz] = [a[0] - eye.x, a[1] - eye.y, a[2] - eye.z];
    const [vx, vy, vz] = [b[0] - eye.x, b[1] - eye.y, b[2] - eye.z];
    let [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    let off = -(x * eye.x + y * eye.y + z * eye.z);
    // Turned so that the middle of the hole is on the seen side.
    if (x * middle[0] + y * middle[1] + z * middle[2] + off < 0) [x, y, z, off] = [-x, -y, -z, -off];
    return [x, y, z, off];
  });
  const way = Math.sign(at - (across === 'x' ? eye.x : eye.z));
  planes.push(across === 'x' ? [way, 0, 0, -way * at] : [0, 0, way, -way * at]);
  return planes;
}

/** True unless the whole box is on the unseen side of one of the limits. */
const meets = (box: Box, planes: readonly Plane[]) =>
  planes.every(([x, y, z, off]) => x * (x > 0 ? box.maxX : box.minX) + y * (y > 0 ? box.top : box.bottom) + z * (z > 0 ? box.maxZ : box.minZ) + off >= 0);

/**
 * Returns a test of whether anything in a box, within a room that the eye is
 * outside of, could be seen through one of its openings. It may say yes to what
 * is hidden, but never no to what can be seen. A line of sight into the room goes
 * through both faces of the wall, so the box must be seen through both.
 */
export function seenThrough(eye: Spot, room: Place, holes: readonly Opening[]): (box: Box) => boolean {
  const inside = area(room)!;
  const views: ((box: Box) => boolean)[] = [];
  for (const { across, from, to, hole } of holes) {
    // Which way the room lies from the hole, and so which face is the further.
    const middle = across === 'x' ? (inside.minX + inside.maxX) / 2 : (inside.minZ + inside.maxZ) / 2;
    const way = middle > (from + to) / 2 ? 1 : -1;
    const [near, far] = way > 0 ? [from, to] : [to, from];
    const stands = across === 'x' ? eye.x : eye.z;
    // Nothing shows through a hole from the room's own side of it.
    if ((stands - far) * way >= 0) continue;
    const beyond = wedge(eye, across, far, hole);
    const before = (near - stands) * way > 0 ? wedge(eye, across, near, hole) : undefined;
    const reaches = (box: Box) => {
      const [low, high] = across === 'x' ? [box.minX, box.maxX] : [box.minZ, box.maxZ];
      return way > 0 ? low < far : high > far;
    };
    // What stands within the wall's own thickness is seen through the near face alone.
    views.push((box) => (!before || meets(box, before)) && (reaches(box) || meets(box, beyond)));
  }
  return (box) => views.some((view) => view(box));
}

/** An eye this close outside a room is within its walls or a doorway, and is shown the whole room. */
export const IN_WALL = CELL / 2;

/** A door's leaf, over everywhere it slides. */
const LEAVES: readonly Box[] = DOORS.map(({ minX, maxX, minZ, maxZ, bottom, top, slide }) => ({
  minX: Math.min(minX, minX + slide.x),
  maxX: Math.max(maxX, maxX + slide.x),
  minZ: Math.min(minZ, minZ + slide.z),
  maxZ: Math.max(maxZ, maxZ + slide.z),
  bottom,
  top,
}));

/**
 * True unless a door's leaf can't be seen from either side: from a room in sight,
 * by being in it or looking in through an opening, or from out of doors.
 */
export function leafSeen(seen: ReadonlySet<Place>, eye: Spot, door: number, doors: readonly Door[]): boolean {
  if (!doorSeen(seen, door)) return false;
  const leaf = LEAVES[door]!;
  return SIDES[door]!.some((side, way) => {
    if (side === 'open') {
      // Its outer face shows only from that side of the wall.
      const { minX, maxX, minZ, maxZ } = DOORS[door]!;
      const [from, middle] = maxX - minX < maxZ - minZ ? [eye.x, (minX + maxX) / 2] : [eye.z, (minZ + maxZ) / 2];
      return (from - middle) * (way === 0 ? -1 : 1) > 0;
    }
    return seen.has(side) && (within(area(side)!, eye.x, eye.y, eye.z, IN_WALL) || seenThrough(eye, side, openings(side, doors))(leaf));
  });
}

/** How near the building, and how far in from its corners, an eye is when it can see nothing past it. */
const CLOSE = 4;
const IN_FROM_CORNERS = 3;

/**
 * The yard that the building hides altogether, below the tops of its walls,
 * from an eye close against the other side of it.
 */
export function screened(eye: Spot): 'west' | 'east' | undefined {
  if (eye.z < BUILDING.minZ + IN_FROM_CORNERS || eye.z > BUILDING.maxZ - IN_FROM_CORNERS || eye.y > STATION.WALL_HEIGHT) return undefined;
  if (eye.x > BUILDING.maxX && eye.x <= BUILDING.maxX + CLOSE) return 'west';
  if (eye.x < BUILDING.minX && eye.x >= BUILDING.minX - CLOSE) return 'east';
  return undefined;
}

// How many triangles out of view a mesh may go on drawing.
const STALE = 500;

// Metres across and up.
const WIDE = 2.5;
const TALL = 2.5;

export interface Cells {
  /** Draws only the cells that pass, or all of them given no test. */
  show(seen: ((box: Box) => boolean) | undefined): void;
}

/**
 * Sorts a room's mesh into cells, so that any of them can be left out without
 * drawing it in more goes. What reaches further than half a wall out of the room
 * can be seen from next door, and is always drawn. So is what turns, which
 * would leave the box it was sorted by.
 */
export function cellsOf(mesh: Mesh<BufferGeometry>, room: Place): Cells {
  const inside = area(room)!;
  const half = CELL / 2 + 0.01;
  const reach: Box = { minX: inside.minX - half, maxX: inside.maxX + half, minZ: inside.minZ - half, maxZ: inside.maxZ + half, bottom: inside.bottom - half, top: inside.top + half };
  const shape = mesh.geometry;
  const at = shape.getAttribute('position');
  const moves = shape.getAttribute('motion');
  const count = shape.index?.count ?? at.count;
  const corner = (i: number) => shape.index?.getX(i) ?? i;
  const cells = new Map<string, { box: Box; index: number[] }>();
  const always: number[] = [];
  for (let i = 0; i < count; i += 3) {
    const three = [corner(i), corner(i + 1), corner(i + 2)];
    const xs = three.map((c) => at.getX(c));
    const ys = three.map((c) => at.getY(c));
    const zs = three.map((c) => at.getZ(c));
    const box = { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), bottom: Math.min(...ys), top: Math.max(...ys) };
    const turns = moves && three.some((c) => moves.getX(c) >= TURNING_FROM);
    if (turns || box.minX < reach.minX || box.maxX > reach.maxX || box.minZ < reach.minZ || box.maxZ > reach.maxZ || box.bottom < reach.bottom || box.top > reach.top) {
      always.push(...three);
      continue;
    }
    const key = `${Math.floor((box.minX + box.maxX) / 2 / WIDE)},${Math.floor((box.bottom + box.top) / 2 / TALL)},${Math.floor((box.minZ + box.maxZ) / 2 / WIDE)}`;
    const cell = cells.get(key);
    if (!cell) cells.set(key, { box, index: three });
    else {
      cell.index.push(...three);
      const b = cell.box;
      cell.box = { minX: Math.min(b.minX, box.minX), maxX: Math.max(b.maxX, box.maxX), minZ: Math.min(b.minZ, box.minZ), maxZ: Math.max(b.maxZ, box.maxZ), bottom: Math.min(b.bottom, box.bottom), top: Math.max(b.top, box.top) };
    }
  }
  const list = [...cells.values()];
  const index = new BufferAttribute(new Uint32Array(count), 1).setUsage(DynamicDrawUsage);
  shape.setIndex(index);
  const array = index.array as Uint32Array;
  array.set(always);
  /** The cells in the index, in the order they lie in it. */
  let order: number[] = [];
  const held = list.map(() => false);
  let end = always.length;
  // Only what is written is sent to the graphics chip.
  const sent = (from: number) => {
    if (end === from) return;
    index.addUpdateRange(from, end - from);
    index.needsUpdate = true;
  };
  const put = (which: number) => {
    array.set(list[which]!.index, end);
    end += list[which]!.index.length;
  };
  function show(seen: ((box: Box) => boolean) | undefined): void {
    const wanted = list.map((cell) => !seen || seen(cell.box));
    // A cell that has gone out of view is drawn on until there are enough of
    // them to be worth closing up: moving the rest along means sending it again.
    const stale = order.reduce((sum, i) => sum + (wanted[i] ? 0 : list[i]!.index.length), 0);
    let from = end;
    if (stale > STALE * 3) {
      const gone = order.findIndex((i) => !wanted[i]);
      from = order.slice(0, gone).reduce((sum, i) => sum + list[i]!.index.length, always.length);
      const after = order.slice(gone).filter((i) => (held[i] = wanted[i]!));
      order = [...order.slice(0, gone), ...after];
      end = from;
      after.forEach(put);
    }
    wanted.forEach((want, i) => {
      if (!want || held[i]) return;
      held[i] = true;
      order.push(i);
      put(i);
    });
    sent(from);
    shape.setDrawRange(0, end);
  }
  show(undefined);
  return { show };
}
