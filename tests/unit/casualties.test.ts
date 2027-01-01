import { expect, test } from 'vitest';
import { runShift } from '../../scripts/operator.ts';
import data from '../../src/data/casualties.json' with { type: 'json' };
import {
  breakDown,
  createSchedule,
  EQUIPMENT,
  fix,
  type Schedule,
  stepCasualties,
  whyNotFix,
} from '../../src/sim/casualties.ts';
import {
  coldPlant,
  type Equipment,
  openBreaker,
  type Motor,
  type Plant,
  readPlant,
  resetBoiler,
  runningPlant,
  setFeedwater,
  setFuel,
  setLevelControl,
  startMachine,
  stepPlant,
  stopMachine,
  tripBoiler,
  tripTurbine,
  turnFeedwaterValve,
  whyNot,
} from '../../src/sim/plant.ts';
import { TICKS_PER_SECOND } from '../../src/sim/world.ts';

const TRIPPING = ['feedPumpA', 'feedPumpB', 'primaryAirFan', 'idFan'] as const satisfies Equipment[];

function run(plant: Plant, seconds: number): Plant {
  for (let i = 0; i < seconds * TICKS_PER_SECOND; i++) plant = stepPlant(plant);
  return plant;
}
const tripped = (p: Plant): boolean => readPlant(p).boilerTripped || readPlant(p).turbineTripped;

/** Seconds until the first trip, or Infinity if there isn't one within half an hour. */
function secondsToTrip(plant: Plant): number {
  for (let ticks = 0; ticks < 1800 * TICKS_PER_SECOND; ticks++) {
    if (tripped(plant)) return ticks / TICKS_PER_SECOND;
    plant = stepPlant(plant);
  }
  return Infinity;
}

/** For the tests that play out hours of the plant a tick at a time: past Vitest's five seconds on a slow machine. */
const SLOW = 30_000;

test('every casualty leaves at least 45 seconds before a trip, except a fan trip, which is instant', () => {
  for (const load of [0.3, 0.6, 1]) {
    for (const levelControl of [false, true]) {
      const before = setLevelControl(runningPlant(load), levelControl);
      for (const equipment of ['feedPumpA', 'feedwaterValve', 'chuteA', 'chuteB'] as const) {
        expect(secondsToTrip(breakDown(before, equipment)), `${equipment} at ${load}`).toBeGreaterThanOrEqual(45);
      }
      for (const fan of ['primaryAirFan', 'idFan'] as const) expect(secondsToTrip(breakDown(before, fan))).toBeLessThan(0.1);
    }
  }
});

test('a fix made 40 seconds late still saves the plant, with the level controller left on', () => {
  for (const load of [0.3, 0.6, 1]) {
    const before = setLevelControl(runningPlant(load), true);
    const late = (equipment: Equipment): Plant => run(breakDown(before, equipment), 40);
    const saved = [
      startMachine(late('feedPumpA'), 'feedPumpB'),
      fix(late('feedwaterValve'), 'feedwaterValve'),
      startMachine(fix(stopMachine(late('chuteB'), 'feederB'), 'chuteB'), 'feederB'),
    ];
    for (const p of saved) {
      expect(secondsToTrip(p)).toBe(Infinity);
      expect(readPlant(run(p, 600))).toMatchObject({ drumLevel: expect.closeTo(0.5, 1), steamPressure: expect.closeTo(1, 1) });
    }
  }
}, SLOW);

test('a tripped pump or fan is refused until it is reset, and then waits to be started', () => {
  for (const machine of TRIPPING) {
    const broken = breakDown(startMachine(runningPlant(0.6), machine), machine);
    expect(readPlant(broken).running[machine]).toBe(false);
    expect(whyNot(broken, machine)).toMatch(/won’t start/);
    expect(startMachine(broken, machine)).toBe(broken);
    const reset = run(fix(broken, machine), 5);
    expect(readPlant(reset).running[machine]).toBe(false);
    expect(readPlant(startMachine(reset, machine)).running[machine]).toBe(true);
  }
});

test('fixing something that is not broken is refused, and breaking it twice changes nothing', () => {
  const steady = runningPlant(0.6);
  for (const equipment of EQUIPMENT) {
    expect(whyNotFix(steady, equipment)).toMatch(/Nothing is wrong/);
    expect(fix(steady, equipment)).toBe(steady);
    const broken = breakDown(steady, equipment);
    expect(broken).not.toEqual(steady);
    expect(breakDown(broken, equipment)).toBe(broken);
  }
});

test('a plugged chute can only be cleared with its own feeder stopped', () => {
  for (const [chute, feeder, other] of [['chuteA', 'feederA', 'feederB'], ['chuteB', 'feederB', 'feederA']] as const) {
    const broken = breakDown(runningPlant(0.6), chute);
    expect(whyNotFix(stopMachine(broken, other), chute)).toMatch(/Stop feeder/);
    expect(whyNotFix(stopMachine(broken, feeder), chute)).toBeUndefined();
  }
});

test('everything can be fixed in the dark, and stays broken until it is', () => {
  let p = coldPlant();
  for (const equipment of EQUIPMENT) p = breakDown(p, equipment);
  p = run(p, 60);
  for (const equipment of EQUIPMENT) {
    expect(whyNotFix(p, equipment)).toBeUndefined();
    p = fix(p, equipment);
    expect(whyNotFix(p, equipment)).toBeDefined();
  }
  expect(p.broken).toEqual(coldPlant().broken);
});

test('one feeder carries up to half load by itself, if the fuel is turned up', () => {
  const half = setLevelControl(setFuel(breakDown(runningPlant(0.5), 'chuteA'), 1), true);
  expect(secondsToTrip(half)).toBe(Infinity);
  expect(readPlant(run(half, 600)).steamPressure).toBeCloseTo(1, 1);
});

test('with both pumps running, losing one costs no feedwater', () => {
  const both = startMachine(runningPlant(0.6), 'feedPumpB');
  expect(readPlant(breakDown(both, 'feedPumpA')).feedwaterFlow).toBeCloseTo(0.6);
});

test('the handwheel holds a stuck valve, but a working one goes back to its control', () => {
  const steady = runningPlant(0.6);
  const flowAfter = (p: Plant): number => readPlant(run(turnFeedwaterValve(p, 0.2), 20)).feedwaterFlow;
  expect(flowAfter(breakDown(steady, 'feedwaterValve'))).toBeCloseTo(0.2);
  expect(flowAfter(steady)).toBeCloseTo(0.6);
  expect(readPlant(turnFeedwaterValve(steady, 9)).feedwaterFlow).toBeCloseTo(1.5);
  expect(readPlant(turnFeedwaterValve(steady, -1)).feedwaterFlow).toBe(0);
});

test('stopping a fan by hand trips a lit boiler too, and it stays tripped until both fans run', () => {
  for (const fan of ['primaryAirFan', 'idFan'] as const) {
    const stopped = run(stopMachine(runningPlant(0.6), fan), 1);
    expect(readPlant(stopped)).toMatchObject({ boilerTripped: true, fireLit: false });
    expect(whyNot(stopped, 'resetBoiler')).toMatch(/fans/);
    expect(resetBoiler(stopped)).toBe(stopped);
    expect(readPlant(resetBoiler(startMachine(startMachine(stopped, fan), 'primaryAirFan'))).boilerTripped).toBe(false);
    // With no fire, there is nothing to trip.
    expect(tripped(run(stopMachine(runningPlant(0), fan), 60))).toBe(false);
  }
});

/** Broken, whether a motor went by its overload or its breaker. */
const stopped = (p: Plant, e: Equipment): boolean => p.broken[e] || (e in p.motorBreakerTripped && p.motorBreakerTripped[e as Motor]);

/** Lets casualties strike a plant that is held just as it is, and gives the wait before each and what it hit. */
function strikes(seed: number, plant: Plant, count: number): { seconds: number; equipment: Equipment }[] {
  const seen: { seconds: number; equipment: Equipment }[] = [];
  let schedule = createSchedule(seed, plant);
  for (let ticks = 1; seen.length < count; ticks++) {
    const next = stepCasualties(schedule, plant);
    schedule = next.schedule;
    if (next.plant === plant) continue;
    seen.push({ seconds: ticks / TICKS_PER_SECOND, equipment: EQUIPMENT.find((e) => stopped(next.plant, e))! });
    ticks = 0;
  }
  return seen;
}
const mean = (values: number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;

test('casualties strike between the shortest and the longest wait apart, and sooner on a worn plant', () => {
  const fresh = strikes(1, runningPlant(1), 200).map((s) => s.seconds);
  const worn = strikes(1, { ...runningPlant(1), wear: 1 }, 200).map((s) => s.seconds);
  for (const seconds of [...fresh, ...worn]) {
    expect(seconds).toBeGreaterThanOrEqual(data.shortestGapSeconds);
    expect(seconds).toBeLessThanOrEqual(data.longestGapSeconds);
  }
  // The same rolls, so every single wait is shorter.
  worn.forEach((seconds, i) => expect(seconds).toBeLessThan(fresh[i]! - 5));
  expect(new Set(fresh).size).toBeGreaterThan(50);
});

test('the four casualties are equally likely, and strike only what is running', () => {
  const struck = strikes(1, runningPlant(1), 1000).map((s) => s.equipment);
  const shareOf = (...equipment: Equipment[]): number => mean(struck.map((e) => Number(equipment.includes(e))));
  for (const share of [shareOf('feedPumpA'), shareOf('feedwaterValve'), shareOf('chuteA', 'chuteB', 'feederA', 'feederB'), shareOf('primaryAirFan', 'idFan', 'secondaryAirFan', 'fgrFan')]) {
    expect(share).toBeGreaterThan(0.2);
    expect(share).toBeLessThan(0.3);
  }
  // The standby pump isn't running, so it can't trip.
  expect(new Set(struck)).toEqual(new Set(EQUIPMENT.filter((e) => e !== 'feedPumpB')));
  // What is already broken isn't struck again, and no casualty is wasted on it.
  const oneFeeder = stopMachine(breakDown(runningPlant(1), 'feedwaterValve'), 'feederB');
  const left = new Set<Equipment>();
  let schedule = createSchedule(1, oneFeeder);
  for (let i = 0; i < 200 * 150 * TICKS_PER_SECOND; i++) {
    const next = stepCasualties(schedule, oneFeeder);
    if (next.schedule.ticksLeft > schedule.ticksLeft) expect(next.plant).not.toBe(oneFeeder);
    schedule = next.schedule;
    for (const e of EQUIPMENT) if (stopped(next.plant, e) && !stopped(oneFeeder, e)) left.add(e);
  }
  expect(left).toEqual(new Set(['feedPumpA', 'chuteA', 'feederA', 'primaryAirFan', 'idFan', 'secondaryAirFan', 'fgrFan']));
}, SLOW);

test('the clock stops while the plant is down, but not for a casualty that is ignored', () => {
  const steady = runningPlant(0.6);
  const schedule = createSchedule(1, steady);
  for (const down of [coldPlant(), tripBoiler(steady), tripTurbine(steady), openBreaker(steady)]) {
    expect(stepCasualties(schedule, down)).toEqual({ schedule, plant: down });
  }
  const ignored = stepCasualties(schedule, breakDown(steady, 'chuteA'));
  expect(ignored.schedule.ticksLeft).toBe(schedule.ticksLeft - 1);
});

/** A plant with casualties, left alone. */
function withCasualties(start: { schedule: Schedule; plant: Plant }, seconds: number): { schedule: Schedule; plant: Plant } {
  let { schedule, plant } = start;
  for (let i = 0; i < seconds * TICKS_PER_SECOND; i++) {
    ({ schedule, plant } = stepCasualties(schedule, plant));
    plant = stepPlant(plant);
  }
  return { schedule, plant };
}

test('the same seed gives the same casualties, even after a save, and another seed gives others', () => {
  const plant = setFeedwater(runningPlant(0.6), 0.61);
  const start = (seed: number): { schedule: Schedule; plant: Plant } => ({ schedule: createSchedule(seed, plant), plant });
  const saved = JSON.parse(JSON.stringify(withCasualties(start(7), 160))) as { schedule: Schedule; plant: Plant };
  expect(EQUIPMENT.some((e) => stopped(saved.plant, e))).toBe(true);
  expect(withCasualties(saved, 200)).toEqual(withCasualties(start(7), 360));
  const hits = (seed: number): string => strikes(seed, plant, 10).map((s) => s.equipment).join();
  expect(new Set([1, 2, 3, 4].map(hits)).size).toBe(4);
});

test('the scripted operator keeps the town powered through a shift of random casualties', () => {
  const calm = runShift(1200);
  expect(calm.casualties).toBe(0);
  for (let seed = 1; seed <= 20; seed++) {
    const shift = runShift(1200, seed);
    expect(shift.casualties, `seed ${seed}`).toBeGreaterThanOrEqual(4);
    expect(shift.powerSent, `seed ${seed}`).toBeGreaterThan(calm.powerSent * 0.3);
    expect(shift.powerSent, `seed ${seed}`).toBeLessThan(calm.powerSent);
  }
}, SLOW);
