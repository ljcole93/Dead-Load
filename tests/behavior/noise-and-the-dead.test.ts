import { expect, test } from 'vitest';
import { type Around, type Dead, TICK, addWalker, createDead, createSiege, stepDead } from '../../src/combat/dead.ts';
import { type Spot, buildGrid } from '../../src/combat/grid.ts';
import { type Noise, noiseAt, plantNoise } from '../../src/combat/noise.ts';
import { type Plant, readPlant, runningPlant, stepPlant, tripTurbine } from '../../src/sim/plant.ts';

const grid = buildGrid();
const siege = createSiege(grid);

/** Every door open and the fence up: nothing here is about breaking things. */
const barriers = { doors: grid.ground.doors.map(() => false), sections: grid.ground.sections.map(() => true) };

const at = (x: number, z: number, y = 0): Spot => ({ x, y, z });
const nightOf = (places: readonly Spot[]) => places.reduce((dead, place) => addWalker(dead, place), createDead(1));

/** Spread about both yards, near the building and far out. */
const YARDS = [
  at(48, 10), at(48, 20), at(52, 15), at(56, 5), at(60, 25), at(68, 15),
  at(-3, 10), at(-3, 20), at(-6, 2), at(-8, 14), at(-10, 36), at(-14, 8),
];

/** Lets the night go on, with whatever is sounding at each tick. */
function run(dead: Dead, seconds: number, around: (tick: number) => Partial<Around>): Dead {
  for (let tick = 0; tick < seconds / TICK; tick++) dead = stepDead(siege, dead, { barriers, noises: [], ...around(tick) }).dead;
  return dead;
}

const far = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/**
 * One night is luck: which way they happen to wander can leave one of them short
 * whatever it can hear. So it is the average of several, each with its own luck.
 */
const NIGHTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

/** How many of those in the yards have come well toward what they can now hear, on average. */
function drawn(noises: (tick: number) => Noise[], source: Spot, seconds = 30): number {
  const came = NIGHTS.map((seed) => {
    const night = YARDS.reduce((dead, place) => addWalker(dead, place), createDead(seed));
    const after = run(night, seconds, (tick) => ({ noises: noises(tick) }));
    return after.walkers.filter((w, i) => far(YARDS[i]!, source) - far(w, source) > 5).length;
  });
  return came.reduce((a, b) => a + b) / came.length;
}

const sounding = (plant: Plant) => plantNoise(readPlant(plant));

test('Noise draws the dead. High load, safety valves and gunfire are all loud.', () => {
  const full = runningPlant(1);
  const low = runningPlant(0.3);
  const turbine = sounding(full)[0]!;
  const quiet = drawn(() => [], turbine);
  const atLow = drawn(() => sounding(low), turbine);
  const atFull = drawn(() => sounding(full), turbine);
  // Wandering hardly brings any of them in, and high load brings far more than low.
  expect(quiet).toBeLessThanOrEqual(1);
  expect(atFull).toBeGreaterThanOrEqual(YARDS.length / 2);
  expect(atFull).toBeGreaterThanOrEqual(atLow + 3);

  // With the turbine tripped under full load the safety valves lift.
  let tripped = tripTurbine(full);
  for (let i = 0; i < 2000 && readPlant(tripped).safetyValves < 0.5; i++) tripped = stepPlant(tripped);
  expect(readPlant(tripped).safetyValves).toBeGreaterThanOrEqual(0.5);
  expect(readPlant(tripped).generatorOutput).toBe(0);
  const valves = sounding(tripped)[0]!;
  expect(drawn(() => sounding(tripped), valves)).toBeGreaterThanOrEqual(drawn(() => [], valves) + 4);

  // One shot in the gate yard, heard once, and they come to look.
  const shot = at(62, 14);
  const gunfire = drawn((tick) => (tick === 0 ? [noiseAt('shot', shot)] : []), shot, 20);
  expect(gunfire).toBeGreaterThanOrEqual(drawn(() => [], shot, 20) + 4);
}, 180_000);

test('The dead go to the loudest thing they hear, and chase the player on sight', () => {
  // Out in the gate yard with a noise to the north and one to the south, as far off as each other.
  const start = at(62, 15);
  const north = at(62, 1);
  const south = at(62, 29);
  for (const [loud, soft] of [[north, south], [south, north]] as const) {
    const after = run(nightOf([start]), 12, () => ({ noises: [{ ...loud, loudness: 60 }, { ...soft, loudness: 30 }] }));
    const w = after.walkers[0]!;
    expect(far(w, loud)).toBeLessThan(far(start, loud) - 5);
    expect(far(w, soft)).toBeGreaterThan(far(start, soft));
  }

  // The player in plain view beats the loudest noise there is, on the other side.
  const player = at(62, 25);
  const noise = () => [{ ...north, loudness: 500 }];
  let chased = false;
  let dead = nightOf([start]);
  for (let i = 0; i < 20; i++) {
    dead = run(dead, 0.5, () => ({ player, noises: noise() }));
    chased ||= dead.walkers[0]!.doing === 'chase';
  }
  expect(chased).toBe(true);
  expect(dead.walkers[0]!.doing).toBe('reach');

  // Behind the wall of the building the player isn't seen, and so isn't chased.
  const hidden = at(40, 25);
  let seen = false;
  let other = nightOf([at(50, 25)]);
  for (let i = 0; i < 20; i++) {
    other = run(other, 0.5, () => ({ player: hidden, noises: noise() }));
    seen ||= ['chase', 'reach'].includes(other.walkers[0]!.doing);
  }
  expect(seen).toBe(false);
  expect(far(other.walkers[0]!, north)).toBeLessThan(far(at(50, 25), north) - 3);
}, 30_000);
