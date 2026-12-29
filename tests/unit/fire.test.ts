import { expect, test } from 'vitest';
import {
  type Machine,
  type Plant,
  readPlant,
  runningPlant,
  setAir,
  setFuel,
  startMachine,
  startPurge,
  stepPlant,
  stopMachine,
} from '../../src/sim/plant.ts';
import { TICKS_PER_SECOND } from '../../src/sim/world.ts';

function run(plant: Plant, seconds: number): Plant {
  for (let i = 0; i < seconds * TICKS_PER_SECOND; i++) plant = stepPlant(plant);
  return plant;
}

/** Fire out, both feeders stopped, plenty of air. */
const shutDown = run(setAir(setFuel(runningPlant(0.1), 0), 1), 60);
const purged = run(startPurge(shutDown), 15);
/** Tries to light a burner, with its oil on. */
const light = (p: Plant): Plant => startMachine(startMachine(p, 'oilPump'), 'burnerA');
const flame = (p: Plant): boolean => readPlant(p).fireLit;

test('a steady plant burns clean at any load', () => {
  for (const load of [0, 0.3, 0.6, 1]) {
    const now = readPlant(run(runningPlant(load), 300));
    expect(now.smoke).toBe(0);
    expect(now.furnaceHeat).toBeCloseTo(load);
    expect(now.fuelFlow).toBeCloseTo(load);
    expect(now.fuelBinLevel).toBeCloseTo(0.8);
    expect(now.fireLit).toBe(load > 0);
  }
});

test('full air is enough for full fuel', () => {
  expect(readPlant(run(setAir(runningPlant(1), 1), 60)).smoke).toBe(0);
});

test('too much air wastes heat but never blows a fire out', () => {
  const small = run(setAir(runningPlant(0.1), 1), 300);
  expect(readPlant(small).fireLit).toBe(true);
  expect(readPlant(small).furnaceHeat).toBeGreaterThan(0.05);
  expect(readPlant(small).furnaceHeat).toBeLessThan(0.09);
});

test('smoke clears once the air catches up', () => {
  const smoking = run(setFuel(runningPlant(0.5), 1), 5);
  expect(readPlant(smoking).smoke).toBeGreaterThan(0.1);
  expect(readPlant(run(setAir(smoking, 1), 10)).smoke).toBe(0);
});

test('it takes the ID fan and the primary air fan to move air', () => {
  for (const fan of ['primaryAirFan', 'idFan'] as const) {
    const stopped = run(stopMachine(runningPlant(0.6), fan), 10);
    expect(readPlant(stopped).airFlow).toBe(0);
    const restarted = startMachine(startMachine(stopped, fan), 'primaryAirFan');
    expect(readPlant(run(restarted, 10)).airFlow).toBeCloseTo(readPlant(stopped).airDemand);
  }
});

test('each feeder carries half the fuel', () => {
  const oneSide = stopMachine(runningPlant(0.6), 'feederA');
  expect(readPlant(oneSide).fuelFlow).toBeCloseTo(0.3);
  expect(readPlant(stopMachine(oneSide, 'feederB')).fuelFlow).toBe(0);
  expect(readPlant(startMachine(oneSide, 'feederA')).fuelFlow).toBeCloseTo(0.6);
});

test('the bin empties without the conveyor, and the fire goes out', () => {
  const noBelt = stopMachine(runningPlant(1), 'conveyor');
  const draining = run(noBelt, 60);
  expect(readPlant(draining).fuelBinLevel).toBeLessThan(0.5);
  expect(readPlant(draining).furnaceHeat).toBeCloseTo(1);
  expect(readPlant(run(startMachine(draining, 'conveyor'), 300)).fuelBinLevel).toBeCloseTo(0.8);

  const empty = readPlant(run(noBelt, 180));
  expect(empty.fuelBinLevel).toBe(0);
  expect(empty.fuelFlow).toBe(0);
  expect(empty.fireLit).toBe(false);
});

test('the fire dies without air, and the feeders stop with it', () => {
  const now = readPlant(run(stopMachine(runningPlant(0.6), 'primaryAirFan'), 60));
  expect(now).toMatchObject({ fireLit: false, fuelFlow: 0, smoke: 0 });
  expect(now.running).toMatchObject({ feederA: false, feederB: false, idFan: true });
});

test("a feeder won't start on an unpurged furnace, and lights the wood on a hot bed", () => {
  for (const feeder of ['feederA', 'feederB'] satisfies Machine[]) {
    expect(startMachine(shutDown, feeder)).toBe(shutDown);
    expect(readPlant(startMachine(purged, feeder))).toMatchObject({ fireLit: true, running: { [feeder]: true } });
  }
});

test('a purge needs strong air and no fire, and pressing it again changes nothing', () => {
  const burning = setAir(runningPlant(0.6), 1);
  expect(startPurge(burning)).toBe(burning);
  const still = run(setAir(shutDown, 0.1), 10);
  expect(startPurge(still)).toBe(still);
  const halfway = run(startPurge(shutDown), 5);
  expect(readPlant(halfway).purgeProgress).toBeCloseTo(0.5, 1);
  expect(startPurge(halfway)).toBe(halfway);
  expect(flame(light(halfway))).toBe(false);
});

test('a finished purge lasts until the air stops', () => {
  expect(readPlant(run(purged, 300)).purgeProgress).toBe(1);
  const airless = run(stopMachine(purged, 'idFan'), 10);
  expect(readPlant(airless).purgeProgress).toBe(0);
  expect(flame(light(airless))).toBe(false);
});

test('a new fire leaves time to start the feeders, then dies and needs another purge', () => {
  const lit = startMachine(purged, 'feederA');
  expect(readPlant(run(lit, 10)).fireLit).toBe(true);
  const dead = run(lit, 30);
  expect(readPlant(dead)).toMatchObject({ fireLit: false, purgeProgress: 0 });
  expect(startMachine(dead, 'feederA')).toBe(dead);
});
