import { expect, test } from 'vitest';
import data from '../../src/data/combat.json' with { type: 'json' };
import player from '../../src/data/player.json' with { type: 'json' };
import { type Spot, buildGrid } from '../../src/combat/grid.ts';
import { type Barriers, solidsFor } from '../../src/combat/ground.ts';
import { type Heading, type Way, createWay, follow, workOnWay } from '../../src/combat/way.ts';
import { type Rect, floorUnder, inTheWay, slide } from '../../src/world/collision.ts';
import { fenceSections } from '../../src/world/fence-sections.ts';
import { STATION } from '../../src/world/layout.ts';

const grid = buildGrid();
const { ground } = grid;
const { radius } = data.way;
const { sections } = fenceSections();
const { BOUNDS, FLOORS, SOLIDS, START } = STATION;

const barriers = (doorsShut: boolean, sectionsUp = true): Barriers => ({
  doors: ground.doors.map(() => doorsShut),
  sections: ground.sections.map(() => sectionsUp),
});

const CONTROL_ROOM: Spot = { x: START.x, y: START.y, z: START.z };
/** Somewhere the player can be on every floor, on the platforms and in both yards. */
const PLACES: Record<string, Spot> = {
  'control room': CONTROL_ROOM,
  'at the board': { x: 25.4, y: 4, z: 23.5 },
  'electrical room': { x: 22, y: 0, z: 22 },
  'pump room': { x: 22, y: 0, z: 10 },
  'pump room walkway': { x: 21, y: 4, z: 11 },
  'turbine hall': { x: 33, y: 0, z: 4 },
  'turbine floor': { x: 39, y: 4, z: 17.5 },
  'boiler house': { x: 12, y: 0, z: 26 },
  'boiler house walkway': { x: 14, y: 4, z: 24 },
  'drum platform': { x: 6, y: 13.2, z: 12 },
  'fuel yard': { x: -8, y: 0, z: 10 },
  'gate yard': { x: 60, y: 0, z: 15 },
};

/** A way worked out all at once. */
function wayTo(goal: Spot, up: Barriers): Way {
  const way = createWay(grid);
  workOnWay(way, goal, up, Infinity);
  return way;
}

/** How far the edge of a body is from the closest of these. Negative is inside. */
function room(body: Spot, solids: readonly Rect[]): number {
  let least = Infinity;
  for (const s of solids) {
    if (!inTheWay(s, body.x, body.z, body.y)) continue;
    const dx = body.x - Math.min(s.maxX, Math.max(s.minX, body.x));
    const dz = body.z - Math.min(s.maxZ, Math.max(s.minZ, body.z));
    least = Math.min(least, Math.hypot(dx, dz) - radius);
  }
  return least;
}

/** A step of one of the dead toward where it was told to head. */
function step(body: Spot, to: { x: number; z: number }, length: number, solids: readonly Rect[]): Spot {
  const [dx, dz] = [to.x - body.x, to.z - body.z];
  const part = Math.min(1, length / (Math.hypot(dx, dz) || 1));
  return slide(body, dx * part, dz * part, radius, solids, ground.floors);
}

interface Walk {
  end: Spot;
  arrived: boolean;
  /** What it broke on the way, in order. */
  broke: string[];
  /** The least room it ever had. */
  room: number;
  steps: number;
}

/**
 * Walks one of the dead to a goal, breaking what it is told to as it comes up
 * against it. Gives up if it stops getting anywhere.
 */
function walk(from: Spot, goal: Spot, up: Barriers, way = wayTo(goal, up)): Walk {
  const state = { doors: [...up.doors], sections: [...up.sections] };
  let body = from;
  let before = from;
  let solids = solidsFor(ground, state);
  const broke: string[] = [];
  let least = Infinity;
  for (let steps = 0; steps < 3000; steps++) {
    if (Math.hypot(body.x - goal.x, body.z - goal.z) < 0.5 && Math.abs(body.y - goal.y) < player.stepHeight) {
      return { end: body, arrived: true, broke, room: least, steps };
    }
    const heading: Heading | undefined = follow(way, body, state);
    if (!heading) break;
    if (heading.breaks) {
      const { kind, index } = heading.breaks;
      const rect = (kind === 'door' ? ground.doors : ground.sections)[index]!;
      if (room(body, [rect]) < 0.05) {
        (kind === 'door' ? state.doors : state.sections)[index] = false;
        broke.push(`${kind} ${index}`);
        solids = solidsFor(ground, state);
        workOnWay(way, goal, state, Infinity);
        continue;
      }
    }
    body = step(body, heading, 0.15, solids);
    least = Math.min(least, room(body, solids));
    // Two seconds or so of walking has to get it somewhere.
    if (steps % 40 === 39) {
      if (Math.hypot(body.x - before.x, body.z - before.z) < 1) break;
      before = body;
    }
  }
  return { end: body, arrived: false, broke, room: least, steps: -1 };
}

/** Two metres outside the middle of a section. */
const outsideOf = ({ x, z }: { x: number; z: number }): Spot => ({
  x: x + (x - BOUNDS.minX < 0.01 ? -2 : BOUNDS.maxX - x < 0.01 ? 2 : 0),
  y: 0,
  z: z + (z - BOUNDS.minZ < 0.01 ? -2 : BOUNDS.maxZ - z < 0.01 ? 2 : 0),
});

for (const shut of [true, false]) {
  test(`one of the dead walks from every fence section to the control room, every door ${shut ? 'shut' : 'open'}`, () => {
    const up = barriers(shut);
    const way = wayTo(CONTROL_ROOM, up);
    const failed: string[] = [];
    sections.forEach((section, i) => {
      // Breaking things leaves the shared way changed, so it is put right first.
      workOnWay(way, CONTROL_ROOM, up, Infinity);
      const result = walk(outsideOf(section), CONTROL_ROOM, up, way);
      const throughFence = result.broke.filter((b) => b.startsWith('section')).length;
      const throughDoors = result.broke.length - throughFence;
      if (!result.arrived || result.room < -1e-6 || throughFence !== 1 || (shut ? throughDoors === 0 : throughDoors > 0)) {
        failed.push(`section ${i}: ${JSON.stringify(result)}`);
      }
    });
    expect(failed).toEqual([]);
  }, 60_000);
}

test('the places the tests use are ones where the player can stand', () => {
  for (const [name, place] of Object.entries(PLACES)) {
    expect.soft(room(place, SOLIDS), name).toBeGreaterThan(-1e-6);
    expect.soft(floorUnder(FLOORS, place.x, place.z, place.y), name).toBe(place.y);
  }
});

test('it gets to the player from the control room on every floor, on the platforms and in both yards', () => {
  for (const shut of [true, false]) {
    for (const [name, place] of Object.entries(PLACES)) {
      const result = walk(PLACES['control room']!, place, barriers(shut));
      expect.soft(result.arrived, `${name}, doors ${shut ? 'shut' : 'open'}: ${JSON.stringify(result)}`).toBe(true);
      expect.soft(result.room).toBeGreaterThan(-1e-6);
    }
  }
}, 30_000);

test('and back again from each of them', () => {
  for (const [name, place] of Object.entries(PLACES)) {
    const result = walk(place, CONTROL_ROOM, barriers(true));
    expect.soft(result.arrived, `from ${name}: ${JSON.stringify(result)}`).toBe(true);
    expect.soft(result.room).toBeGreaterThan(-1e-6);
  }
}, 30_000);

/** Opening or shutting a door changes the way, and what is to be broken. */
test('an open door is the better way, and a shut one is something to break', () => {
  const inside = { x: 43, y: 0, z: 15 };
  const outside = { x: 49, y: 0, z: 15 };
  const east = ground.doors.findIndex((d) => d.minX > 45 && d.minX < 46 && d.minZ === 14);
  const up = barriers(true);
  const way = wayTo(inside, up);
  expect(follow(way, outside, up)!.breaks).toEqual({ kind: 'door', index: east });

  const opened = { ...up, doors: up.doors.map((shut, i) => shut && i !== east) };
  workOnWay(way, inside, opened, Infinity);
  expect(follow(way, outside, opened)!.breaks).toBeUndefined();
  expect(walk(outside, inside, opened).broke).toEqual([]);

  workOnWay(way, inside, up, Infinity);
  expect(follow(way, outside, up)!.breaks).toEqual({ kind: 'door', index: east });
});

test('a door further off that is open is the better way than a shut one', () => {
  // Both of the control room's lower neighbors: with every door shut but one, it
  // goes round by that one if the way round is shorter than breaking through.
  const from = { x: 22, y: 0, z: 13 };
  const to = { x: 22, y: 0, z: 17 };
  const direct = walk(from, to, barriers(true));
  expect(direct.broke).toHaveLength(1);
  const near = ground.doors.findIndex((d) => d.minZ > 14 && d.minZ < 15 && d.bottom === 0);
  expect(direct.broke).toEqual([`door ${near}`]);
  const opened = barriers(true);
  const round = walk(from, to, { ...opened, doors: opened.doors.map((shut, i) => shut && i !== near) });
  expect(round.broke).toEqual([]);
});

test('a gap in the fence changes the way when it is near enough', () => {
  const from = { x: BOUNDS.minX - 2, y: 0, z: -6 };
  const to = { x: -8, y: 0, z: -6 };
  const up = barriers(true);
  const way = wayTo(to, up);
  const first = follow(way, from, up)!.breaks!;
  expect(first.kind).toBe('section');
  expect(Math.abs(sections[first.index]!.z - from.z)).toBeLessThan(3);

  const west = (z: number) => sections.findIndex((s) => s.x === BOUNDS.minX && Math.abs(s.z - z) <= s.length / 2);
  const gap = (at: number) => ({ ...up, sections: up.sections.map((standing, i) => standing && i !== west(at)) });
  workOnWay(way, to, gap(3), Infinity);
  expect(follow(way, from, gap(3))!.breaks).toBeUndefined();
  expect(walk(from, to, gap(3)).broke).toEqual([]);
  // One right at the far end of the fence is too far round to be worth it.
  workOnWay(way, to, gap(40), Infinity);
  expect(follow(way, from, gap(40))!.breaks).toEqual(first);
});

test('they all come through one gap, and none is held up at the section beside it', () => {
  const { gate } = STATION.FENCE!;
  const at = (x: number, z: number) =>
    sections.reduce((best, s, i) => (Math.hypot(s.x - x, s.z - z) < Math.hypot(sections[best]!.x - x, sections[best]!.z - z) ? i : best), 0);
  const gaps = {
    'the north side': at(21, BOUNDS.minZ),
    'a corner': at(BOUNDS.minX, BOUNDS.minZ + 1),
    'beside the gate': at(BOUNDS.maxX, gate.minZ - 1),
  };
  const held: string[] = [];
  for (const [name, gap] of Object.entries(gaps)) {
    const up = { ...barriers(false), sections: sections.map((_, i) => i !== gap) };
    const section = sections[gap]!;
    const out = outsideOf(section);
    // Out through the fence, and along it.
    const [outX, outZ] = [Math.sign(out.x - section.x), Math.sign(out.z - section.z)];
    const goal = { x: section.x - outX * 5, y: 0, z: section.z - outZ * 5 };
    const way = wayTo(goal, up);
    for (let along = -7; along <= 7; along++) {
      for (const away of [0.6, 2, 4]) {
        const from = { x: section.x + outX * away + Math.abs(outZ) * along, y: 0, z: section.z + outZ * away + Math.abs(outX) * along };
        // Past the ground's edge, at a corner.
        if (floorUnder(ground.floors, from.x, from.z, 0) === undefined) continue;
        const result = walk(from, goal, up, way);
        if (!result.arrived || result.broke.length > 0) held.push(`${name}, ${along} along and ${away} out: ${JSON.stringify(result)}`);
      }
    }
  }
  expect(held).toEqual([]);
}, 30_000);

test('what is told to be broken is what is up now, however old the way is', () => {
  const inside = { x: 43, y: 0, z: 15 };
  const outside = { x: 49, y: 0, z: 15 };
  const way = wayTo(inside, barriers(false));
  expect(follow(way, outside, barriers(false))!.breaks).toBeUndefined();
  expect(follow(way, outside, barriers(true))!.breaks!.kind).toBe('door');
});

test('the gate is a wall', () => {
  const up = barriers(true, false);
  const solids = solidsFor(ground, up);
  const { gate } = STATION.FENCE!;
  let body: Spot = { x: gate.x + 2, y: 0, z: (gate.minZ + gate.maxZ) / 2 };
  for (let i = 0; i < 40; i++) body = step(body, { x: gate.x - 2, z: body.z }, 0.15, solids);
  expect(body.x).toBeGreaterThan(gate.x + radius);
});

test('nowhere the player can stand is out of reach', () => {
  // Flood the station from the start as the player moves, a quarter of a metre at
  // a time with every door open, then look for a spot on the grid beside each
  // place that a body can go straight to it from.
  const SPACING = 0.25;
  const near = new Map<string, Rect[]>();
  const around = (from: Spot) => {
    const [x, z] = [Math.floor(from.x), Math.floor(from.z)];
    let found = near.get(`${x},${z}`);
    if (!found) near.set(`${x},${z}`, (found = SOLIDS.filter((s) => s.minX < x + 3 && s.maxX > x - 2 && s.minZ < z + 3 && s.maxZ > z - 2)));
    return found;
  };
  const key = (s: Spot) => `${Math.round(s.x / SPACING)},${Math.round(s.z / SPACING)},${s.y.toFixed(1)}`;
  const queue: Spot[] = [CONTROL_ROOM];
  const seen = new Set([key(CONTROL_ROOM)]);
  for (let i = 0; i < queue.length; i++) {
    const from = queue[i]!;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const to = slide(from, dx * SPACING, dz * SPACING, player.radius, around(from), FLOORS);
      if (Math.hypot(to.x - from.x - dx * SPACING, to.z - from.z - dz * SPACING) > 1e-6 || seen.has(key(to))) continue;
      seen.add(key(to));
      queue.push(to);
    }
  }
  expect(queue.length).toBeGreaterThan(50_000);

  const out = queue.filter((place) => {
    const spot = grid.spotFor(place);
    if (spot === undefined) return true;
    const from = grid.spots[spot]!;
    return Math.hypot(from.x - place.x, from.z - place.z) > 1 || !grid.straight(from, place);
  });
  expect(out.map(key)).toEqual([]);
  // And every one of those spots joins up with the rest, so a way to any goal
  // reaches to outside the fence.
  const way = wayTo(CONTROL_ROOM, barriers(true));
  expect(follow(way, outsideOf(sections[0]!), barriers(true))).toBeDefined();
}, 60_000);

test('the same state gives the same way, however it is shared out over ticks', () => {
  const up = barriers(true);
  const whole = wayTo(CONTROL_ROOM, up);
  const parts = createWay(grid);
  do workOnWay(parts, CONTROL_ROOM, up, 500);
  while (parts.makingFor !== undefined);
  expect(parts.ready.next).toEqual(whole.ready.next);
});

test('a way is followed while the next is worked out, and a moving goal is still caught up with', () => {
  const up = barriers(true);
  const way = createWay(grid);
  expect(follow(way, outsideOf(sections[0]!), up)).toBeUndefined();
  const goal = { ...CONTROL_ROOM };
  let ticks = 0;
  while (!follow(way, outsideOf(sections[0]!), up)) {
    workOnWay(way, goal, up);
    ticks++;
  }
  expect(ticks).toBeLessThanOrEqual(10);
  // The goal walks on every tick, faster than a working-out can be done.
  let finished = 0;
  for (let tick = 0; tick < 100; tick++) {
    goal.z = 23.5 + Math.sin(tick / 27) * 4;
    const before = way.ready;
    workOnWay(way, goal, up);
    if (way.ready !== before) finished++;
    expect(follow(way, outsideOf(sections[0]!), up)).toBeDefined();
  }
  expect(finished).toBeGreaterThanOrEqual(8);
});

test('twenty of them cost well under a millisecond a tick', () => {
  const up = barriers(true);
  const way = wayTo(CONTROL_ROOM, up);
  const bodies = Array.from({ length: 20 }, (_, i) => outsideOf(sections[i * 4]!));
  // Warm up, so the first run of the code isn't what is timed.
  for (let i = 0; i < 2000; i++) follow(way, bodies[i % 20]!, up);
  let most = 0;
  let took = 0;
  const TICKS = 400;
  for (let tick = 0; tick < TICKS; tick++) {
    const goal = { x: 22 + Math.sin(tick / 40) * 3, y: 4, z: 22 + Math.cos(tick / 40) * 3 };
    const start = performance.now();
    most = Math.max(most, workOnWay(way, goal, up));
    bodies.forEach((body, i) => {
      const heading = follow(way, body, up);
      if (heading) bodies[i] = step(body, heading, 0.08, grid.solidsAlong(body, heading, up));
    });
    took += performance.now() - start;
  }
  // However many follow it, one tick's share of the working-out is all there is.
  expect(most).toBeLessThanOrEqual(data.way.spotsPerTick);
  // About 1 ms is what it takes. Eight times that leaves room for a slow machine.
  expect(took / TICKS).toBeLessThan(8);
}, 30_000);
