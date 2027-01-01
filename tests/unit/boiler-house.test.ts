import { expect, test } from 'vitest';
import player from '../../src/data/player.json' with { type: 'json' };
import { breakDown } from '../../src/sim/casualties.ts';
import { type Hands, IDLE, JOBS, jobsAt, lookAt, startJob, stepJobs, wheelAt } from '../../src/sim/jobs.ts';
import {
  coldPlant,
  type Plant,
  readPlant,
  resetBoiler,
  resetTurbine,
  runningPlant,
  setFuel,
  startMachine, stopMachine,
  startPurge,
  stepPlant,
  turnBoilerDrain,
} from '../../src/sim/plant.ts';
import { TICKS_PER_SECOND } from '../../src/sim/world.ts';
import { blackOut } from '../../src/ui/testPlant.ts';
import { STATION } from '../../src/world/layout.ts';
import { gapTo, reachTo } from '../../src/world/reach.ts';
import { workplaces } from '../../src/world/work.ts';

const labels = (place: string, p: Plant): string[] => jobsAt(place, p).map((job) => job.label);

function pass(plant: Plant, seconds: number, hands: Hands = IDLE): { hands: Hands; plant: Plant } {
  for (let i = 0; i < seconds * TICKS_PER_SECOND; i++) {
    ({ hands, plant } = stepJobs(hands, plant));
    plant = stepPlant(plant);
  }
  return { hands, plant };
}
/** Does a whole job by hand, which the plant has to allow. */
function does(plant: Plant, id: string): Plant {
  const job = JOBS.find((j) => j.id === id)!;
  const started = startJob(IDLE, plant, job);
  expect(started.reason, id).toBeUndefined();
  const done = pass(started.plant, job.ticks / TICKS_PER_SECOND + 0.1, started.hands);
  expect(done.hands.busy, id).toBeUndefined();
  return done.plant;
}

// Where to stand for each, facing it: x, height, z and the way to look.
const NORTH = 0;
const WEST = Math.PI / 2;
const STANDING: [string, number, number, number, number][] = [
  ['Fuel feeder A', 10.2, 4, 12, WEST],
  ['Fuel feeder B', 10.2, 4, 17.8, WEST],
  ['ID fan', 4.8, 0, 2, WEST],
  ['ID fan controller', 8.05, 0, 1.4, NORTH],
  ['Primary air fan', 4.8, 0, 28, WEST],
  ['Primary air fan controller', 5.45, 0, 28.6, Math.PI],
  ['Boiler drain', 9.5, 0, 7.6, WEST],
  ['Sight glass', 4, 13.2, 21.1, NORTH],
  ['Level gauge', 6.1, 13.2, 11.25, WEST],
  ['Level gauge', 6.1, 13.2, 14.25, WEST],
  ['Level gauge', 6.1, 13.2, 17.25, WEST],
];

test('everything in the boiler house can be reached from where there is room to stand', () => {
  const used = new Set<object>();
  for (const [name, x, y, z, yaw] of STANDING) {
    const body = { x, y, z, yaw };
    const found = workplaces(name).find((at) => reachTo(body, at, STATION.SOLIDS) !== undefined);
    expect(found, `${name} from ${x}, ${z}`).toBeDefined();
    used.add(found!);
    const inTheWay = STATION.SOLIDS.filter((s) => (s.bottom ?? 0) < y + player.bodyHeight && (s.top ?? Infinity) > y + player.stepHeight && gapTo(body, s) < player.radius);
    expect(inTheWay, `room to stand at ${name}`).toEqual([]);
  }
  expect(used.size).toBe(STANDING.length);
});

test('a plugged chute: stop the feeder, clear it and start the feeder again', () => {
  for (const letter of ['A', 'B'] as const) {
    const at = `Fuel feeder ${letter}`;
    const feeder = `feeder${letter}` as const;
    let p = breakDown(runningPlant(0.6), `chute${letter}`);
    expect(lookAt(at, p)).toBe('Turning, but no fuel is coming down');
    expect(labels(at, p)).toEqual([`Clear chute ${letter}`]);
    // It can't be cleared while the feeder turns under it.
    const clearing = JOBS.find((j) => j.id === `fix chute${letter}`)!;
    expect(startJob(IDLE, p, clearing).reason).toBe(`Stop feeder ${letter} first, at its drive or the board.`);
    // The feeder is stopped and started from the board.
    p = stopMachine(p, feeder);
    expect(lookAt(at, p)).toBe('Stopped. Its chute is plugged');
    p = does(p, `fix chute${letter}`);
    expect(labels(at, p)).toEqual([]);
    p = startMachine(p, feeder);
    expect(readPlant(p).feederFlow[feeder]).toBeGreaterThan(0.2);
    expect(lookAt(at, p)).toBe('Running');
  }
});

test('a tripped fan: reset it and start it by hand, then purge and relight', () => {
  for (const [fan, at] of [['primaryAirFan', 'Primary air fan'], ['idFan', 'ID fan']] as const) {
    let p = pass(breakDown(runningPlant(0.6), fan), 1).plant;
    expect(readPlant(p).boilerTripped).toBe(true);
    expect(lookAt(at, p)).toBe('Stopped');
    expect(labels(at, p)).toEqual([]);
    expect(labels(`${at} controller`, p)).toEqual(['Reset fan']);
    p = does(p, `fix ${fan}`);
    expect(labels(`${at} controller`, p)).toEqual(['Start fan']);
    p = does(p, `start ${fan}`);
    // The ID fan takes the primary air fan down with it.
    if (fan === 'idFan') p = does(p, 'start primaryAirFan');
    p = resetBoiler(p);
    p = pass(p, 10).plant;
    p = pass(startPurge(p), 15).plant;
    p = setFuel(startMachine(startMachine(p, 'feederA'), 'feederB'), 0.5);
    p = pass(p, 10).plant;
    expect(readPlant(p)).toMatchObject({ fireLit: true, boilerTripped: false });
  }
});

test('an overfilled cold drum is drained by hand, and then the trip resets', () => {
  // Water has been pumped into a cold boiler until the turbine tripped on high level.
  let p = pass({ ...coldPlant(), water: 2 }, 1).plant;
  expect(readPlant(p)).toMatchObject({ drumLevel: 1, turbineTripped: true, stationPowered: false });
  expect(labels('Boiler drain', p)).toEqual(['Open drain']);
  p = does(p, 'open boilerDrain');
  expect(lookAt('Boiler drain', p)).toBe('Open');
  p = pass(p, 20).plant;
  expect(labels('Boiler drain', p)).toEqual(['Close drain']);
  p = does(p, 'close boilerDrain');
  const level = readPlant(p).drumLevel;
  expect(level).toBeGreaterThan(0.2);
  expect(level).toBeLessThan(0.8);
  expect(readPlant(pass(p, 30).plant).drumLevel).toBe(level);
  expect(resetTurbine(p).turbineTripped).toBe(false);
  expect(readPlant(p).boilerTripped).toBe(false);
});

test('the drain panel shows how far the wheel has turned', () => {
  const half = turnBoilerDrain(runningPlant(0.6), 0.5);
  expect(lookAt('Boiler drain', half)).toBe('50% open');
  expect(wheelAt('Boiler drain', half)).toEqual({ turn: 0.5, full: undefined });
});

test('the sight glass and the drum gauges read true in a blackout with flat batteries', () => {
  const dark = pass({ ...blackOut(runningPlant(0.6)), battery: 0 }, 1).plant;
  expect(readPlant(dark).gaugesLive).toBe(false);
  for (const place of ['Sight glass', 'Level gauge']) {
    const level = Math.round(readPlant(dark).drumLevel * 100);
    expect(lookAt(place, dark)).toBe(`Drum level ${level}%`);
    expect(wheelAt(place, dark)?.turn).toBe(readPlant(dark).drumLevel);
    expect(labels(place, dark)).toEqual([]);
  }
});
