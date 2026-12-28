import { expect, test } from 'vitest';
import light from '../../src/data/light.json' with { type: 'json' };
import player from '../../src/data/player.json' with { type: 'json' };
import map from '../../src/data/map.json' with { type: 'json' };
import { type Rect, slide } from '../../src/world/collision.ts';
import { doorInReach, SHUT } from '../../src/world/doors.ts';
import { lightFrom } from '../../src/world/emergency.ts';
import { STATION } from '../../src/world/layout.ts';
import { lightParts } from '../../src/world/light.ts';
import { reachTo } from '../../src/world/reach.ts';

const { DOORS, FLOORS, SOLIDS, START, VALVE, CELL, BOUNDS, FENCE } = STATION;

// Flood the station from the start in half-metre steps, moving exactly as the
// player does, to find everywhere that can be stood on.
const SPACING = 0.5;
interface Spot {
  x: number;
  y: number;
  z: number;
}

const key = (s: Spot) => `${Math.round(s.x / SPACING)},${Math.round(s.z / SPACING)},${s.y.toFixed(1)}`;

/** Only what is close enough to matter to one step, so the flood stays quick. */
function sorted(solids: readonly Rect[]) {
  const cells = new Map<string, readonly Rect[]>();
  return (from: Spot) => {
    const x = Math.floor(from.x);
    const z = Math.floor(from.z);
    let near = cells.get(`${x},${z}`);
    if (!near) {
      near = solids.filter((s) => s.minX < x + 3 && s.maxX > x - 2 && s.minZ < z + 3 && s.maxZ > z - 2);
      cells.set(`${x},${z}`, near);
    }
    return near;
  };
}

function explore(solids: readonly Rect[]) {
  const near = sorted(solids);
  const spots = new Map<string, Spot>();
  const links = new Map<string, string[]>();
  const queue: Spot[] = [START];
  spots.set(key(START), START);
  for (let i = 0; i < queue.length; i++) {
    const from = queue[i]!;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const to = slide(from, dx * SPACING, dz * SPACING, player.radius, near(from), FLOORS);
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
    expect(s.x > BOUNDS.minX && s.x < BOUNDS.maxX && s.z > BOUNDS.minZ && s.z < BOUNDS.maxZ).toBe(true);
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

/** Metres of the shortest walk from the start to every spot, taking diagonals, and the spot before each. */
function walkingDistances(): { best: Map<string, number>; before: Map<string, string> } {
  const best = new Map([[key(START), 0]]);
  const before = new Map<string, string>();
  const queue: string[] = [key(START)];
  for (let i = 0; i < queue.length; i++) {
    const from = queue[i]!;
    const near = open.links.get(from) ?? [];
    // A diagonal is two straight steps that can be taken in either order.
    const corners = near.flatMap((a) =>
      (open.links.get(a) ?? []).filter((b) => b !== from && !near.includes(b) && near.some((c) => c !== a && open.links.get(c)?.includes(b))),
    );
    for (const [to, length] of [...near.map((n) => [n, SPACING] as const), ...corners.map((n) => [n, SPACING * Math.SQRT2] as const)]) {
      const distance = best.get(from)! + length;
      if (distance >= (best.get(to) ?? Infinity) - 1e-9) continue;
      best.set(to, distance);
      before.set(to, from);
      queue.push(to);
    }
  }
  return { best, before };
}
const walks = walkingDistances();

test('the nearest fence is about 20 seconds walk from the control room', () => {
  const edge = player.radius + SPACING;
  const atFence = [...walks.best].filter(([id]) => {
    const s = open.spots.get(id)!;
    return s.x < BOUNDS.minX + edge || s.x > BOUNDS.maxX - edge || s.z < BOUNDS.minZ + edge || s.z > BOUNDS.maxZ - edge;
  });
  const seconds = Math.min(...atFence.map(([, metres]) => metres)) / player.walkSpeed.start;
  expect(seconds).toBeGreaterThan(18);
  expect(seconds).toBeLessThan(23);
});

test('the gate stands shut in the fence', () => {
  const { gate } = FENCE!;
  expect(gate.x).toBe(BOUNDS.maxX);
  const z = (gate.minZ + gate.maxZ) / 2;
  const out = slide({ x: gate.x - 2, y: 0, z }, 5, 0, player.radius, SOLIDS, FLOORS);
  expect(out.x).toBeCloseTo(gate.x - player.radius);
});

const { EMERGENCY_LAMPS, EQUIPMENT, SIGNS } = STATION;
const touchable = EQUIPMENT.filter((e) => !e.high);

test.each([...new Set(touchable.map((e) => e.name))])('%s can be reached on foot', (name) => {
  const parts = touchable.filter((e) => e.name === name);
  const reached = parts.map((part) =>
    [...open.spots.values()].some((s) =>
      Array.from({ length: 8 }, (_, turn) => ({ ...s, yaw: (turn * Math.PI) / 4 })).some(
        (body) => reachTo(body, part, SOLIDS) !== undefined,
      ),
    ),
  );
  expect(reached).toContain(true);
});

test('in a blackout, emergency lamps light the way from the control room to the backup generator', () => {
  const generator = EQUIPMENT.find((e) => e.name === 'Backup generator')!;
  const there = [...walks.best]
    .filter(([id]) => Array.from({ length: 8 }, (_, turn) => ({ ...open.spots.get(id)!, yaw: (turn * Math.PI) / 4 })).some((body) => reachTo(body, generator, SOLIDS) !== undefined))
    .sort(([, a], [, b]) => a - b)[0]!;
  const way: string[] = [there[0]];
  for (let at = walks.before.get(there[0]); at; at = walks.before.get(at)) way.unshift(at);
  expect(way[0]).toBe(key(START));
  const lit = lightParts(EMERGENCY_LAMPS.map(lightFrom), [
    ...SOLIDS.filter((s) => s.kind === 'wall').map((s) => ({ ...s, top: s.top ?? STATION.WALL_HEIGHT })),
    ...STATION.DECKS.map((d) => ({ ...d, bottom: d.top! - STATION.DECK_THICKNESS })),
  ]);
  // Brighter than the night sky all the way, but for a step inside each doorway.
  let dark = 0;
  for (const id of way) {
    const { sky, glow } = lit(open.spots.get(id)!, { x: 0, y: 1, z: 0 });
    dark = glow * light.emergency.strength > sky ? 0 : dark + 1;
    expect(dark, id).toBeLessThan(2);
  }
});

test('every area has a sign naming it', () => {
  const words = new Set(SIGNS.map((s) => s.text));
  for (const area of map.areas) expect(words, area.name).toContain(area.name);
});
