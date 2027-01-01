import { BoxGeometry, BufferAttribute, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import { expect, test } from 'vitest';
import type { Door } from '../../src/world/doors.ts';
import { cellsOf, IN_WALL, leafSeen, openings, screened, seenThrough } from '../../src/world/doorway.ts';
import { STATION } from '../../src/world/layout.ts';
import { CONTROL_ROOM, HALLS, type HallName, within } from '../../src/world/rooms.ts';
import { TURNING_FROM } from '../../src/world/signs.ts';
import type { Place } from '../../src/world/sight.ts';
import { nextRandom } from '../../src/sim/rng.ts';

interface Spot {
  x: number;
  y: number;
  z: number;
}

const { DECKS, DECK_THICKNESS, DOORS, FLOORS, ROOFS, SOLIDS, WALL_HEIGHT } = STATION;
/** How high a player's eyes can be at a spot: standing on the ground or on a deck over it. */
const eyes = (x: number, z: number) => FLOORS.filter((f) => !('ramp' in f) && x > f.minX && x < f.maxX && z > f.minZ && z < f.maxZ).map((f) => (f.top ?? 0) + 1.7);
const walls = [
  ...SOLIDS.filter((s) => s.kind === 'wall').map((w) => [w.minX, w.maxX, w.bottom ?? 0, w.top ?? WALL_HEIGHT, w.minZ, w.maxZ] as const),
  ...DECKS.map((d) => [d.minX, d.maxX, (d.top ?? 0) - DECK_THICKNESS, d.top ?? 0, d.minZ, d.maxZ] as const),
  // From up on the boiler an eye is over the walls, and the roofs are in the way.
  ...ROOFS.map((r) => [r.minX, r.maxX, WALL_HEIGHT, WALL_HEIGHT + DECK_THICKNESS, r.minZ, r.maxZ] as const),
];
const leaves = DOORS.map((d) => [d.minX, d.maxX, d.bottom, d.top, d.minZ, d.maxZ] as const);

/** True if a wall, a deck or a shut door stands between two points. */
function hidden(a: Spot, b: Spot, doors: readonly Door[]): boolean {
  const shut = leaves.filter((_, i) => doors[i]!.amount === 0);
  return [...walls, ...shut].some(([x0, x1, y0, y1, z0, z1]) => {
    let [enter, leave] = [0, 1];
    for (const [from, run, low, high] of [[a.x, b.x - a.x, x0, x1], [a.y, b.y - a.y, y0, y1], [a.z, b.z - a.z, z0, z1]] as const) {
      if (run === 0) {
        if (from < low || from > high) return false;
        continue;
      }
      const [first, second] = [(low - from) / run, (high - from) / run];
      [enter, leave] = [Math.max(enter, Math.min(first, second)), Math.min(leave, Math.max(first, second))];
      if (enter > leave) return false;
    }
    return true;
  });
}

const rooms = Object.entries({ control: CONTROL_ROOM, ...HALLS }) as [Place & (HallName | 'control'), (typeof HALLS)[HallName]][];

test('nothing in a room that can be seen from outside it is left out', () => {
  let state = 7;
  const random = (low: number, high: number) => {
    const next = nextRandom(state);
    state = next.state;
    return low + next.value * (high - low);
  };
  // All doors open, and each open by itself.
  const settings = [DOORS.map(() => true), ...DOORS.map((_, one) => DOORS.map((__, i) => i === one))].map((open) => open.map((o) => ({ open: o, amount: o ? 1 : 0 })));
  let checked = 0;
  for (const doors of settings) {
    for (const [name, whole] of rooms) {
      // What stands over the walls is drawn apart from the room, from wherever it could be seen.
      const room = { ...whole, top: Math.min(whole.top, WALL_HEIGHT) };
      const holes = openings(name, doors);
      for (let n = 0; n < 1500; n++) {
        // Half the eyes are close to a hole, where the most can be seen through it.
        const near = holes.length > 0 && n % 2 === 0 ? holes[n % holes.length]!.hole : undefined;
        const [x, z] = near ? [random(near.minX - 3, near.maxX + 3), random(near.minZ - 3, near.maxZ + 3)] : [random(-16, 72), random(-12, 42)];
        const floors = eyes(x, z);
        const y = floors[Math.floor(random(0, floors.length))];
        if (y === undefined) continue;
        const eye = { x, y, z };
        // An eye in the room, or in the wall around it, is shown the whole of it.
        if (within(whole, eye.x, eye.y, eye.z, IN_WALL) || hidden(eye, { x: eye.x + 1e-3, y: eye.y, z: eye.z }, doors)) continue;
        const seen = seenThrough(eye, name, holes);
        for (let m = 0; m < 30; m++) {
          const at = near && m % 2 === 0
            ? { x: random(Math.max(room.minX, near.minX - 5), Math.min(room.maxX, near.maxX + 5)), y: random(room.bottom, Math.min(room.top, near.top + 1)), z: random(Math.max(room.minZ, near.minZ - 5), Math.min(room.maxZ, near.maxZ + 5)) }
            : { x: random(room.minX - 0.4, room.maxX + 0.4), y: random(room.bottom, room.top), z: random(room.minZ - 0.4, room.maxZ + 0.4) };
          if (hidden(eye, at, doors)) continue;
          checked++;
          const tiny = { minX: at.x, maxX: at.x, minZ: at.z, maxZ: at.z, bottom: at.y, top: at.y };
          expect(seen(tiny), `${name} at ${JSON.stringify(at)} from ${JSON.stringify(eye)}`).toBe(true);
        }
      }
    }
  }
  expect(checked).toBeGreaterThan(5000);
  // Thousands of rays: a few seconds, and longer beside the other tests.
}, 30_000);

test('far to the side of a doorway is left out, and so is all of a room behind shut doors', () => {
  const open = DOORS.map(() => ({ open: true, amount: 1 }));
  const eye = { x: 47, y: 1.7, z: 15 };
  const seen = seenThrough(eye, 'turbine', openings('turbine', open));
  const at = (x: number, z: number) => ({ minX: x, maxX: x + 0.5, minZ: z, maxZ: z + 0.5, bottom: 0, top: 0.5 });
  expect(seen(at(36, 15))).toBe(true);
  expect(seen(at(42, 2))).toBe(false);
  expect(seen(at(42, 28))).toBe(false);
  const shut = DOORS.map(() => ({ open: false, amount: 0 }));
  expect(openings('pump', shut)).toEqual([]);
  // The control room's windows are always open to the turbine hall.
  expect(openings('turbine', shut).length).toBeGreaterThan(0);
});

test('walking on sends only what comes into view, and drawing what has left it is bounded', () => {
  const floor = new PlaneGeometry(16, 30, 64, 120).rotateX(-Math.PI / 2).translate(37, 0, 15);
  const cells = cellsOf(new Mesh(floor, new MeshBasicMaterial()), 'turbine');
  const index = floor.index!;
  cells.show((box) => box.minX < 33);
  const first = floor.drawRange.count;
  index.clearUpdateRanges();
  cells.show((box) => box.minX < 36);
  expect(index.updateRanges).toEqual([{ start: first, count: floor.drawRange.count - first }]);
  // Everything a test asks for is drawn, with no more than the allowance over.
  for (const edge of [44, 41, 38, 35, 32]) {
    const seen = (box: { minX: number }) => box.minX < edge;
    cells.show(seen);
    const at = floor.getAttribute('position');
    const drawn = new Set<string>();
    let over = 0;
    for (let i = 0; i < floor.drawRange.count; i += 3) {
      const three = [0, 1, 2].map((k) => index.getX(i + k));
      drawn.add(three.join());
      if (Math.min(...three.map((c) => at.getX(c))) >= edge + 2.5) over++;
    }
    expect(drawn.size).toBe(floor.drawRange.count / 3);
    expect(over).toBeLessThanOrEqual(500);
  }
});

test('a room’s mesh keeps every triangle, and draws fewer when some can’t be seen', () => {
  const floor = new PlaneGeometry(16, 30, 64, 120).rotateX(-Math.PI / 2).translate(37, 0, 15);
  const mesh = new Mesh(floor, new MeshBasicMaterial());
  const all = floor.index!.count;
  const cells = cellsOf(mesh, 'turbine');
  expect(floor.drawRange.count).toBe(all);
  cells.show((box) => box.minX < 33);
  expect(floor.drawRange.count).toBeGreaterThan(0);
  expect(floor.drawRange.count).toBeLessThan(all / 2);
  cells.show(undefined);
  expect(floor.drawRange.count).toBe(all);
  // What reaches well out of the room can be seen from next door, so it stays.
  const reaching = new BoxGeometry(6, 1, 1).translate(29, 1, 15);
  cellsOf(new Mesh(reaching, new MeshBasicMaterial()), 'turbine').show(() => false);
  expect(reaching.drawRange.count).toBeGreaterThan(0);
});

test('what turns is always drawn, as it leaves the box it stood in', () => {
  // Big enough that what can't be seen is left out at once.
  const floor = new PlaneGeometry(16, 30, 64, 120).rotateX(-Math.PI / 2).translate(37, 0, 15);
  // The first corner's triangle turns, and the rest only shake.
  const slots = new Float32Array(floor.getAttribute('position').count).fill(1);
  slots[0] = TURNING_FROM;
  floor.setAttribute('motion', new BufferAttribute(slots, 1));
  const mesh = new Mesh(floor, new MeshBasicMaterial());
  cellsOf(mesh, 'turbine').show(() => false);
  expect(floor.drawRange.count).toBeGreaterThan(0);
  expect(floor.drawRange.count).toBeLessThan(12);
  const drawn = Array.from({ length: floor.drawRange.count }, (_, i) => floor.index!.getX(i));
  expect(drawn).toContain(0);
});

test('a door’s leaf is drawn from a side it can be seen from, and left out otherwise', () => {
  const open = DOORS.map(() => ({ open: true, amount: 1 }));
  const everything = new Set<Place>(['open', 'control', ...(Object.keys(HALLS) as HallName[])]);
  const east = DOORS.findIndex((d) => d.minX > 45);
  const west = DOORS.findIndex((d) => d.maxX < 0);
  const gateYard = { x: 50, y: 1.7, z: 15 };
  expect(leafSeen(everything, gateYard, east, open)).toBe(true);
  expect(leafSeen(everything, gateYard, west, open)).toBe(false);
  // From within a room, its own doors.
  expect(leafSeen(everything, { x: 37, y: 1.7, z: 15 }, east, open)).toBe(true);
  expect(leafSeen(new Set(), gateYard, east, open)).toBe(false);
});

test('the yard left out from beside the building can’t be seen from there', () => {
  const doors = DOORS.map(() => ({ open: true, amount: 1 }));
  let state = 11;
  const random = (low: number, high: number) => {
    const next = nextRandom(state);
    state = next.state;
    return low + next.value * (high - low);
  };
  let checked = 0;
  for (let n = 0; n < 4000; n++) {
    const eye = { x: n % 2 ? random(46, 50) : random(-5, -1), y: 1.7, z: random(-1, 31) };
    const side = screened(eye);
    if (!side) continue;
    for (let m = 0; m < 20; m++) {
      const at = { x: side === 'west' ? random(-16, -1.01) : random(46.01, 72), y: random(0, WALL_HEIGHT), z: random(-12, 42) };
      expect(hidden(eye, at, doors), `${JSON.stringify(at)} from ${JSON.stringify(eye)}`).toBe(true);
      checked++;
    }
  }
  expect(checked).toBeGreaterThan(20000);
  expect(screened({ x: 70, y: 1.7, z: 15 })).toBeUndefined();
  expect(screened({ x: 47, y: 1.7, z: 30 })).toBeUndefined();
});
