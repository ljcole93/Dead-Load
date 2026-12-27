import { expect, test } from 'vitest';
import player from '../../src/data/player.json' with { type: 'json' };
import map from '../../src/data/map.json' with { type: 'json' };
import { type Rect, slide } from '../../src/world/collision.ts';
import { doorInReach, SHUT } from '../../src/world/doors.ts';
import { STATION } from '../../src/world/layout.ts';
import { reachTo } from '../../src/world/reach.ts';

const { DOORS, FLOORS, SOLIDS, START, VALVE, CELL, ROOM_WIDTH, ROOM_DEPTH } = STATION;

// Flood the station from the start in half-metre steps, moving exactly as the
// player does, to find everywhere that can be stood on.
const SPACING = 0.5;
interface Spot {
  x: number;
  y: number;
  z: number;
}

const key = (s: Spot) => `${Math.round(s.x / SPACING)},${Math.round(s.z / SPACING)},${s.y.toFixed(1)}`;

function explore(solids: readonly Rect[]) {
  const spots = new Map<string, Spot>();
  const links = new Map<string, string[]>();
  const queue: Spot[] = [START];
  spots.set(key(START), START);
  for (let i = 0; i < queue.length; i++) {
    const from = queue[i]!;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const to = slide(from, dx * SPACING, dz * SPACING, player.radius, solids, FLOORS);
      if (Math.hypot(to.x - from.x - dx * SPACING, to.z - from.z - dz * SPACING) > 1e-6) continue;
      const id = key(to);
      links.set(key(from), [...(links.get(key(from)) ?? []), id]);
      if (spots.has(id)) continue;
      spots.set(id, to);
      queue.push(to);
    }
  }
  return { spots, links };
}

const open = explore(SOLIDS);
type Area = (typeof map.areas)[number];
const inside = (s: Spot, a: Area) =>
  s.x > a.x * CELL && s.x < (a.x + a.w) * CELL && s.z > a.z * CELL && s.z < (a.z + a.d) * CELL &&
  Math.abs(s.y - a.height) < 0.05;

/** Separate places where a step leads from outside an area into it. */
function waysIn(area: Area): number {
  const entries: Spot[] = [];
  for (const [from, tos] of open.links) {
    if (inside(open.spots.get(from)!, area)) continue;
    for (const to of tos) {
      const spot = open.spots.get(to)!;
      if (inside(spot, area)) entries.push(spot);
    }
  }
  // Steps side by side are one way in.
  const groups: Spot[][] = [];
  for (const spot of entries) {
    const near = groups.filter((g) => g.some((o) => Math.hypot(o.x - spot.x, o.z - spot.z) < 2 * SPACING + 1e-6));
    for (const g of near) groups.splice(groups.indexOf(g), 1);
    groups.push([spot, ...near.flat()]);
  }
  return groups.length;
}

test.each(map.areas)('$name can be reached and has two ways in', (area) => {
  expect([...open.spots.values()].some((s) => inside(s, area))).toBe(true);
  expect(waysIn(area)).toBeGreaterThanOrEqual(2);
});

test.each(DOORS.map((_, i) => i))('with door %i stuck shut, every area can still be reached', (i) => {
  const { spots } = explore([...SOLIDS, DOORS[i]!]);
  for (const area of map.areas) expect([...spots.values()].some((s) => inside(s, area)), area.name).toBe(true);
});

test('nowhere on foot leads out of the station', () => {
  for (const s of open.spots.values()) {
    expect(s.x > 0 && s.x < ROOM_WIDTH && s.z > 0 && s.z < ROOM_DEPTH).toBe(true);
  }
});

test('every door and the valve can be used from somewhere on foot', () => {
  const shut = DOORS.map(() => SHUT);
  const found = new Set<number>();
  let valve = false;
  for (const s of open.spots.values()) {
    for (let turn = 0; turn < 8; turn++) {
      const body = { ...s, yaw: (turn * Math.PI) / 4 };
      const door = doorInReach(body, DOORS, shut, SOLIDS);
      if (door !== undefined) found.add(door);
      valve ||= reachTo(body, VALVE, SOLIDS) !== undefined;
    }
  }
  expect(found.size).toBe(DOORS.length);
  expect(valve).toBe(true);
});

test('no stair is steeper than 45 degrees', () => {
  for (const s of map.stairs) {
    expect(Math.abs(s.to - s.from)).toBeLessThanOrEqual((s.along === 'x' ? s.w : s.d) * CELL);
  }
});
