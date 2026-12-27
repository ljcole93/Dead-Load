import { expect, test } from 'vitest';
import {
  closeBreaker,
  openBreaker,
  type Plant,
  readPlant,
  runningPlant,
  setFuel,
  setLoad,
  stepPlant,
  stopMachine,
  tripTurbine,
} from '../../src/sim/plant.ts';
import { TICKS_PER_SECOND } from '../../src/sim/world.ts';

function run(plant: Plant, seconds: number): Plant {
  for (let i = 0; i < seconds * TICKS_PER_SECOND; i++) plant = stepPlant(plant);
  return plant;
}

/** A hot boiler with the turbine stopped and disconnected. */
const stopped = run(openBreaker(setLoad(runningPlant(0.1), 0)), 90);
const spinning = run(setLoad(stopped, 0.2), 30);

test('a steady plant stays connected and in step at any load', () => {
  for (const load of [0, 0.3, 0.6, 1]) {
    const now = readPlant(run(runningPlant(load), 300));
    expect(now).toMatchObject({ breakerClosed: true, turbineTripped: false, turbineSpeed: 1, outOfStep: 0, safetyValves: 0 });
    expect(now.generatorOutput).toBeCloseTo(load);
  }
});

test('the turbine runs up on a little steam and settles just above the supply', () => {
  expect(readPlant(stopped).turbineSpeed).toBe(0);
  const partWay = readPlant(run(setLoad(stopped, 0.2), 10)).turbineSpeed;
  expect(partWay).toBeGreaterThan(0.3);
  expect(partWay).toBeLessThan(0.7);
  // Asking for more load doesn't spin it faster.
  for (const load of [0.2, 1]) {
    const now = readPlant(run(setLoad(stopped, load), 60));
    expect(now.turbineSpeed).toBeCloseTo(1.02);
    expect(now.steamFlow).toBeLessThan(0.15);
    expect(now.generatorOutput).toBe(0);
  }
});

test("the turbine won't reach speed without steam pressure", () => {
  expect(readPlant(run({ ...setLoad(setFuel(stopped, 0), 0.2), pressure: 0.2 }, 60)).turbineSpeed).toBeLessThan(0.6);
  expect(readPlant(run({ ...setLoad(setFuel(stopped, 0), 0.2), pressure: 0, heat: 0, fire: 0 }, 60)).turbineSpeed).toBe(0);
});

test('the matching dial goes around slowly enough to time by eye', () => {
  let closable = 0;
  let turns = 0;
  let last = readPlant(spinning).outOfStep;
  for (let p = spinning, i = 0; i < 60 * TICKS_PER_SECOND; i++) {
    p = stepPlant(p);
    const now = readPlant(p).outOfStep;
    expect(Math.abs(now)).toBeLessThanOrEqual(0.5);
    if (now < last) turns++;
    last = now;
    if (readPlant(closeBreaker(p)).breakerClosed) closable++;
  }
  expect(turns).toBeGreaterThanOrEqual(6);
  expect(turns).toBeLessThanOrEqual(20);
  // Long enough each time around for a thumb to hit.
  expect(closable / TICKS_PER_SECOND / turns).toBeGreaterThan(0.5);
});

test('the breaker does nothing without a live supply, after a trip or when already closed', () => {
  const noSupply = stopMachine(spinning, 'backupGenerator');
  expect(readPlant(noSupply).stationPowered).toBe(false);
  expect(closeBreaker(noSupply)).toBe(noSupply);
  const tripped = tripTurbine(spinning);
  expect(closeBreaker(tripped)).toBe(tripped);
  const connected = runningPlant(0.5);
  expect(closeBreaker(connected)).toBe(connected);
});

test('a connected plant powers the station by itself until the turbine trips', () => {
  const alone = run(stopMachine(runningPlant(0.5), 'backupGenerator'), 10);
  expect(readPlant(alone).stationPowered).toBe(true);
  expect(readPlant(tripTurbine(alone)).stationPowered).toBe(false);
  expect(readPlant(tripTurbine(runningPlant(0.5))).stationPowered).toBe(true);
});

test('a tripped turbine takes no steam and coasts to a stop', () => {
  const tripped = tripTurbine(runningPlant(0.6));
  expect(readPlant(tripped)).toMatchObject({ steamFlow: 0, loadDemand: 0 });
  const pushed = run(setLoad(tripped, 1), 10);
  expect(readPlant(pushed).steamFlow).toBe(0);
  expect(readPlant(pushed).turbineSpeed).toBeLessThan(1);
  expect(readPlant(run(pushed, 90)).turbineSpeed).toBe(0);
});

test('the safety valves hold pressure at full fire, then shut again', () => {
  const blowing = run(tripTurbine(runningPlant(1)), 60);
  expect(readPlant(blowing).safetyValves).toBeGreaterThan(0.3);
  expect(readPlant(blowing).safetyValves).toBeLessThan(1);
  expect(readPlant(blowing).steamPressure).toBeLessThan(1.15);
  expect(readPlant(run(setFuel(blowing, 0), 60)).safetyValves).toBeLessThan(0.01);
});

test('drum level survives the first half minute of a trip at full load', () => {
  let lowest = 1;
  let plant = tripTurbine(runningPlant(1));
  for (let i = 0; i < 30 * TICKS_PER_SECOND; i++) {
    plant = stepPlant(plant);
    lowest = Math.min(lowest, readPlant(plant).drumLevel);
  }
  expect(lowest).toBeGreaterThan(0.2);
});

test('the station takes its share before the town, and only power sent is counted', () => {
  const now = readPlant(runningPlant(0.6));
  expect(now.townPower).toBeGreaterThan(0);
  expect(now.townPower).toBeLessThan(now.generatorOutput);
  const idle = readPlant(run(runningPlant(0), 60));
  expect(idle).toMatchObject({ townPower: 0, powerSent: 0 });
  expect(readPlant(run(runningPlant(0.6), 60)).powerSent).toBeCloseTo(now.townPower * 60, 1);
});

test('a plant saved with the dial turning carries on exactly where it stopped', () => {
  const loaded = JSON.parse(JSON.stringify(spinning)) as Plant;
  expect(run(loaded, 30)).toEqual(run(spinning, 30));
});
