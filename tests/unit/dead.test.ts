import { expect, test } from 'vitest';
import data from '../../src/data/combat.json' with { type: 'json' };
import { type Around, type Blow, type Dead, type Siege, FALL_TICKS, HIT_TICKS, TICK, addWalker, createDead, createSiege, hitWalker, hunt, reaching, stepDead } from '../../src/combat/dead.ts';
import { type Barriers, solidsFor } from '../../src/combat/ground.ts';
import { type Spot, buildGrid } from '../../src/combat/grid.ts';
import { type Noise, noiseAt, plantNoise } from '../../src/combat/noise.ts';
import { nextRandom } from '../../src/sim/rng.ts';
import { readPlant, runningPlant } from '../../src/sim/plant.ts';
import { floorUnder, inTheWay } from '../../src/world/collision.ts';
import { fenceSections } from '../../src/world/fence-sections.ts';
import { STATION } from '../../src/world/layout.ts';

const grid = buildGrid();
const { ground } = grid;
const { radius } = data.way;
const siege = createSiege(grid);
const { sections } = fenceSections();
const { BOUNDS } = STATION;

const barriers = (doorsShut: boolean, sectionsUp = true): Barriers => ({
  doors: ground.doors.map(() => doorsShut),
  sections: ground.sections.map(() => sectionsUp),
});
const loud = (at: Spot, loudness = 500): Noise => ({ ...at, loudness });
const apart = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

/** Random places a body can stand, within a box, the same every time. */
function scatter(count: number, seed: number, x: [number, number], z: [number, number], y = 0): Spot[] {
  let state = seed;
  const next = ([low, high]: [number, number]) => {
    const roll = nextRandom(state);
    state = roll.state;
    return low + roll.value * (high - low);
  };
  const solids = solidsFor(ground, barriers(true));
  const found: Spot[] = [];
  for (let tries = 0; found.length < count; tries++) {
    if (tries > 10_000) throw new Error('Nowhere to stand');
    const at = { x: next(x), y, z: next(z) };
    if (floorUnder(ground.floors, at.x, at.z, y) !== y || room(at, solids) < 0) continue;
    if (found.some((o) => Math.hypot(o.x - at.x, o.z - at.z) < 2 * radius)) continue;
    found.push(at);
  }
  return found;
}

/** How far the edge of a body is from the closest of these. Negative is inside. */
function room(body: Spot, solids: ReturnType<typeof solidsFor>): number {
  let least = Infinity;
  for (const s of solids) {
    if (!inTheWay(s, body.x, body.z, body.y)) continue;
    const dx = body.x - Math.min(s.maxX, Math.max(s.minX, body.x));
    const dz = body.z - Math.min(s.maxZ, Math.max(s.minZ, body.z));
    least = Math.min(least, Math.hypot(dx, dz) - radius);
  }
  return least;
}

const nightOf = (places: readonly Spot[], seed = 1) => places.reduce((dead, at) => addWalker(dead, at), createDead(seed));

interface Run {
  dead: Dead;
  blows: Blow[];
  /** The least room any of them ever had. */
  room: number;
}

function run(dead: Dead, around: Around | ((tick: number) => Around), seconds: number, each?: (dead: Dead) => void, with_: Siege = siege): Run {
  const blows: Blow[] = [];
  let least = Infinity;
  let shut = '';
  let solids = solidsFor(ground, barriers(true));
  for (let i = 0; i < seconds / TICK; i++) {
    const now = typeof around === 'function' ? around(dead.tick) : around;
    const stepped = stepDead(with_, dead, now);
    dead = stepped.dead;
    blows.push(...stepped.blows);
    const key = JSON.stringify(now.barriers);
    if (key !== shut) [shut, solids] = [key, solidsFor(ground, now.barriers)];
    for (const w of dead.walkers) {
      least = Math.min(least, room(w, solids));
      expect(floorUnder(ground.floors, w.x, w.z, w.y)).toBe(w.y);
    }
    each?.(dead);
  }
  return { dead, blows, room: least };
}

const west = (z: number) => sections.findIndex((s) => s.x === BOUNDS.minX && Math.abs(s.z - z) <= s.length / 2);

test('twenty come through one gap in the fence from both sides of it, and none is held up', () => {
  const gap = west(10);
  const section = sections[gap]!;
  const up = { ...barriers(false), sections: sections.map((_, i) => i !== gap) };
  const goal = { x: section.x + 8, y: 0, z: section.z };
  for (const seed of [1, 2, 3]) {
    const outside = scatter(14, seed, [section.x - 5.5, section.x - 0.6], [section.z - 9, section.z + 9]);
    const inside = scatter(6, seed + 10, [section.x + 0.6, section.x + 2], [section.z - 9, section.z + 9]);
    // None has arrived until it has been within a few metres of the noise.
    const got = new Set<number>();
    const result = run(nightOf([...outside, ...inside], seed), { barriers: up, noises: [loud(goal)] }, 60, (dead) => {
      for (const w of dead.walkers) if (Math.hypot(w.x - goal.x, w.z - goal.z) < 4) got.add(w.id);
    });
    expect(got.size, `seed ${seed}`).toBe(20);
    expect(result.blows).toEqual([]);
    expect(result.room).toBeGreaterThan(-1e-6);
  }
}, 60_000);

test('twenty go through one open doorway, and none is stuck or inside anything', () => {
  // The gate yard door, with the noise well inside it.
  const up = barriers(false);
  const goal = { x: 39, y: 0, z: 15 };
  for (const seed of [4, 5, 6]) {
    const places = scatter(20, seed, [46.5, 55], [9, 21]);
    const through = new Set<number>();
    const result = run(nightOf(places, seed), { barriers: up, noises: [loud(goal)] }, 90, (dead) => {
      for (const w of dead.walkers) if (w.x < 45) through.add(w.id);
    });
    expect(through.size, `seed ${seed}`).toBe(20);
    expect(result.room).toBeGreaterThan(-1e-6);
  }
}, 60_000);

test('they climb the stairs to a noise, and get there from anywhere', () => {
  const up = barriers(false);
  // The control room, a floor up, and the drum platform, two.
  for (const goal of [{ x: 22, y: 4, z: 22 }, { x: 6, y: 13.2, z: 12 }]) {
    const places = [...scatter(6, 7, [17, 27], [17, 24]), ...scatter(3, 8, [-12, -2], [0, 15]), ...scatter(3, 9, [50, 68], [2, 30])];
    const got = new Set<number>();
    const result = run(nightOf(places), { barriers: up, noises: [loud(goal)] }, 150, (dead) => {
      for (const w of dead.walkers) if (w.y === goal.y && Math.hypot(w.x - goal.x, w.z - goal.z) < 4) got.add(w.id);
    });
    expect(got.size, `to ${JSON.stringify(goal)}, missing ${places.flatMap((p, i) => (got.has(i) ? [] : [JSON.stringify([p, result.dead.walkers[i]])]))}`).toBe(places.length);
    expect(result.room).toBeGreaterThan(-1e-6);
  }
}, 90_000);

test('at a shut door they beat on it, and only what they are up against is reported', () => {
  const up = barriers(true);
  const east = ground.doors.findIndex((d) => d.minX > 45 && d.minX < 46 && d.minZ === 14);
  const night = nightOf(scatter(5, 11, [47, 52], [12, 18]));
  const result = run(night, { barriers: up, noises: [loud({ x: 39, y: 0, z: 15 })] }, 20);
  expect(result.blows.length).toBeGreaterThan(5);
  expect(new Set(result.blows.map((b) => `${b.on.kind} ${b.on.index}`))).toEqual(new Set([`door ${east}`]));
  expect(result.dead.walkers.some((w) => w.doing === 'beat')).toBe(true);
  expect(result.room).toBeGreaterThan(-1e-6);
  // It gives way, and they stop beating and go through.
  const open = { ...up, doors: up.doors.map((shut, i) => shut && i !== east) };
  const after = run(result.dead, { barriers: open, noises: [loud({ x: 39, y: 0, z: 15 })] }, 30);
  expect(after.blows).toEqual([]);
  expect(after.dead.walkers.filter((w) => w.x < 45).length).toBe(5);
}, 30_000);

test('walls and shut doors block the view, and an open door and the fence do not', () => {
  const chases = (from: Spot, player: Spot, up: Barriers) => {
    let seen = false;
    run(nightOf([from]), { player, barriers: up, noises: [] }, 1, (dead) => (seen ||= dead.walkers[0]!.seen > 0));
    return seen;
  };
  const inside = { x: 40, y: 0, z: 15 };
  const outside = { x: 50, y: 0, z: 15 };
  expect(chases(outside, inside, barriers(true))).toBe(false);
  expect(chases(outside, inside, barriers(false))).toBe(true);
  // Beside the door is wall.
  expect(chases({ ...outside, z: 24 }, { ...inside, z: 24 }, barriers(false))).toBe(false);
  // Through the wire.
  expect(chases({ x: BOUNDS.minX - 3, y: 0, z: 5 }, { x: BOUNDS.minX + 3, y: 0, z: 5 }, barriers(true))).toBe(true);
  // Too far off.
  expect(chases({ x: 48, y: 0, z: -5 }, { x: 70, y: 0, z: 40 }, barriers(true))).toBe(false);
});

test('they come up to the player and reach, without walking into them or each other', () => {
  const player = { x: 60, y: 0, z: 15 };
  const night = nightOf(scatter(20, 12, [52, 68], [4, 26]));
  let closest = Infinity;
  const result = run(night, { player, barriers: barriers(true), noises: [] }, 20);
  for (const a of result.dead.walkers) {
    expect(Math.hypot(a.x - player.x, a.z - player.z)).toBeGreaterThan(radius);
    for (const b of result.dead.walkers) if (a.id < b.id) closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
  }
  expect(closest).toBeGreaterThan(data.dead.apart / 2);
  expect(reaching(result.dead).length).toBeGreaterThan(1);
  expect(result.room).toBeGreaterThan(-1e-6);
}, 30_000);

test('it staggers when hit, falls when that was enough, and then lies still', () => {
  const player = { x: 60, y: 0, z: 15 };
  const around = { player, barriers: barriers(true), noises: [] };
  let dead = run(nightOf([{ x: 52, y: 0, z: 15 }]), around, 2).dead;
  expect(dead.walkers[0]!.doing).toBe('chase');

  dead = hitWalker(dead, 0);
  expect(dead.walkers[0]!.doing).toBe('hit');
  const where = dead.walkers[0]!.x;
  dead = run(dead, around, (HIT_TICKS - 1) * TICK).dead;
  expect(dead.walkers[0]!.doing).toBe('hit');
  expect(dead.walkers[0]!.x).toBe(where);
  dead = run(dead, around, 1).dead;
  expect(dead.walkers[0]!.doing).toBe('chase');

  dead = hitWalker(dead, 0);
  expect(dead.walkers[0]!.doing).toBe('fall');
  dead = run(dead, around, (FALL_TICKS - 1) * TICK).dead;
  expect(dead.walkers[0]!.doing).toBe('fall');
  const lying = run(dead, around, 3).dead;
  expect(lying.walkers[0]!.doing).toBe('down');
  expect(lying.walkers[0]!.x).toBe(dead.walkers[0]!.x);
  expect(hitWalker(lying, 0).walkers[0]!.doing).toBe('down');
});

test('with nothing to see or hear they wander', () => {
  const places = scatter(8, 13, [50, 68], [2, 30]);
  const did = new Set<string>();
  const result = run(nightOf(places), { barriers: barriers(true), noises: [] }, 40, (dead) => dead.walkers.forEach((w) => did.add(w.doing)));
  expect([...did].sort()).toEqual(['idle', 'walk']);
  const moved = result.dead.walkers.filter((w, i) => Math.hypot(w.x - places[i]!.x, w.z - places[i]!.z) > 1);
  expect(moved.length).toBeGreaterThan(4);
  expect(result.blows).toEqual([]);
});

test('out of sight long enough, the player is forgotten', () => {
  const seen = { x: 62, y: 0, z: 25 };
  // Inside the building, with the wall in the way.
  const hidden = { x: 40, y: 0, z: 25 };
  const up = barriers(true);
  let dead = run(nightOf([{ x: 62, y: 0, z: 15 }]), { player: seen, barriers: up, noises: [] }, 1).dead;
  expect(dead.walkers[0]!.doing).toBe('chase');
  dead = run(dead, { player: hidden, barriers: up, noises: [] }, data.dead.forgetSeconds - 1.5).dead;
  expect(dead.walkers[0]!.seen).toBeGreaterThan(0);
  dead = run(dead, { player: hidden, barriers: up, noises: [] }, 2).dead;
  expect(dead.walkers[0]!.seen).toBe(0);
  expect(['idle', 'walk']).toContain(dead.walkers[0]!.doing);
});

test('a way is worked out again when a door is shut or a section comes down', () => {
  // Bound through the building for the far yard, and a door on the way is shut
  // behind its back. There is another way round, and it takes it: it doesn't
  // stop to beat on the one that was open when it set out.
  const far = { x: -6, y: 0, z: 15 };
  const open = barriers(false);
  const between = ground.doors.findIndex((d) => d.minX > 28 && d.minX < 29 && d.minZ === 3);
  const shut = { ...open, doors: open.doors.map((_, i) => i === between) };
  const coming = run(nightOf([{ x: 36, y: 0, z: 15 }]), { barriers: open, noises: [loud(far)] }, 5).dead;
  expect(coming.walkers[0]!.x).toBeGreaterThan(29);
  const round = run(coming, { barriers: shut, noises: [loud(far)] }, 80);
  expect(round.blows).toEqual([]);
  expect(apart(round.dead.walkers[0]!, far)).toBeLessThan(3);

  // Beating at the fence, and then a section a few metres along is down: they go round by the gap.
  const gap = west(10);
  const section = sections[gap]!;
  const goal = [loud({ x: section.x + 8, y: 0, z: section.z })];
  const atFence = run(nightOf([{ x: section.x - 3, y: 0, z: section.z + 9 }]), { barriers: barriers(false), noises: goal }, 10);
  expect(atFence.blows.length).toBeGreaterThan(0);
  const down = { ...barriers(false), sections: sections.map((_, i) => i !== gap) };
  const through = run(atFence.dead, { barriers: down, noises: goal }, 40);
  expect(through.dead.walkers[0]!.x).toBeGreaterThan(section.x + 1);
}, 30_000);

test('one blow lands for each swing', () => {
  const up = barriers(true);
  const noises = [loud({ x: 39, y: 0, z: 15 })];
  const there = run(nightOf([{ x: 47, y: 0, z: 15 }]), { barriers: up, noises }, 10).dead;
  expect(there.walkers[0]!.doing).toBe('beat');
  const swings = 5;
  expect(run(there, { barriers: up, noises }, swings * data.dead.blowSeconds).blows.length).toBe(swings);
});

test('a chase past a gap too narrow for a body never goes into a wall', () => {
  // Between the makeup water tank and the wall there is 60 cm, and a body is 70 cm across.
  const player = { x: 54.75, y: 0, z: -17.75 };
  const night = hunt(nightOf([{ x: 44.25, y: 0, z: 3.95 }]));
  const up = barriers(true);
  const result = run(night, (tick) => ({ player: tick < 30 / TICK ? player : undefined, barriers: up, noises: [] }), 30);
  expect(result.room).toBeGreaterThan(-1e-6);
}, 30_000);

/** A night with plenty going on: a player on the move, the plant loud, shots, and a section down. */
function busy(tick: number): Around {
  const player = { x: 56 + Math.sin(tick / 60) * 6, y: 0, z: 15 + Math.cos(tick / 45) * 8 };
  const noises = plantNoise(readPlant(runningPlant(1)));
  if (tick % 100 === 0) noises.push(noiseAt('shot', player));
  const up = barriers(tick < 600, true);
  return { player, barriers: { ...up, sections: up.sections.map((standing, i) => standing && i !== west(10)) }, noises };
}

const twenty = (seed = 99) => nightOf([...scatter(12, 14, [-20, -2], [0, 30]), ...scatter(8, 15, [48, 75], [-10, 40])], seed);

test('the same seed gives the same night', () => {
  const [a, b] = [run(twenty(), busy, 40, undefined, createSiege(grid)), run(twenty(), busy, 40, undefined, createSiege(grid))];
  expect(b.dead).toEqual(a.dead);
  expect(b.blows).toEqual(a.blows);
  const other = run(twenty(5), busy, 40);
  expect(other.dead.walkers).not.toEqual(a.dead.walkers);
}, 60_000);

test('a night saved and loaded again goes on the same way', () => {
  const whole = run(twenty(), busy, 40, undefined, createSiege(grid));
  // Saved at several moments, some with a way half worked out, and loaded into paths that have never been used.
  let dead = twenty();
  const blows: Blow[] = [];
  let halfDone = 0;
  for (let part = 0; part < 40; part++) {
    const next = run(JSON.parse(JSON.stringify(dead)) as Dead, busy, 1, undefined, createSiege(grid));
    dead = next.dead;
    blows.push(...next.blows);
    if (dead.ways.making) halfDone++;
  }
  expect(halfDone).toBeGreaterThan(0);
  expect(dead).toEqual(whole.dead);
  expect(blows).toEqual(whole.blows);
}, 60_000);

test('twenty of them cost well under a millisecond a tick', () => {
  // A minute of a busy night, run once first so that the first run of the code isn't what is timed.
  run(twenty(), busy, 20);
  const own = createSiege(grid);
  let dead = twenty();
  const took: number[] = [];
  for (let tick = 0; tick < 60 / TICK; tick++) {
    const around = busy(tick);
    const start = performance.now();
    dead = stepDead(own, dead, around).dead;
    took.push(performance.now() - start);
  }
  const mean = took.reduce((a, b) => a + b) / took.length;
  const sorted = [...took].sort((a, b) => a - b);
  console.log(`dead: ${took.length} ticks, mean ${mean.toFixed(3)} ms, 99th ${sorted[Math.floor(took.length * 0.99)]!.toFixed(3)} ms, worst ${sorted.at(-1)!.toFixed(3)} ms`);
  // About half a millisecond is what it takes. Five times that leaves room for a slow
  // machine, and still catches `slide` being given every solid in the station.
  expect(mean).toBeLessThan(2.5);
}, 60_000);
