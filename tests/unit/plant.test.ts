import { expect, test } from 'vitest';
import { type Plant, readPlant, runningPlant, setFeedwater, setFuel, setLoad, stepPlant } from '../../src/sim/plant.ts';
import { TICKS_PER_SECOND } from '../../src/sim/world.ts';

function run(plant: Plant, seconds: number): Plant {
  for (let i = 0; i < seconds * TICKS_PER_SECOND; i++) plant = stepPlant(plant);
  return plant;
}

test('a steady plant stays where it is at any load', () => {
  for (const load of [0, 0.3, 0.6, 1]) {
    const now = readPlant(run(runningPlant(load), 300));
    expect(now.steamPressure).toBeCloseTo(1);
    expect(now.drumLevel).toBeCloseTo(0.5);
    expect(now.steamFlow).toBeCloseTo(load);
  }
});

test('a saved plant carries on exactly where it stopped', () => {
  const plant = run(setLoad(runningPlant(0.6), 0.9), 7);
  const loaded = JSON.parse(JSON.stringify(plant)) as Plant;
  expect(run(loaded, 60)).toEqual(run(plant, 60));
});

test('controls stop at shut and full', () => {
  const low = setLoad(setFuel(setFeedwater(runningPlant(0.5), -1), -1), -1);
  expect(readPlant(low)).toMatchObject({ loadDemand: 0, fuelDemand: 0, feedwaterDemand: 0 });
  const high = setLoad(setFuel(setFeedwater(runningPlant(0.5), 2), 2), 2);
  expect(readPlant(high)).toMatchObject({ loadDemand: 1, fuelDemand: 1, feedwaterDemand: 1.5 });
});

test('valves take time to follow their controls', () => {
  const plant = setFeedwater(setLoad(runningPlant(0.2), 1), 1);
  const soon = readPlant(run(plant, 1));
  expect(soon.feedwaterFlow).toBeGreaterThan(0.2);
  expect(soon.feedwaterFlow).toBeLessThan(0.6);
  expect(soon.steamFlow).toBeLessThan(0.6);
  expect(readPlant(run(plant, 10)).feedwaterFlow).toBe(1);
});

test('gauges stay on the scale when the plant is left to run away', () => {
  const flooded = readPlant(run(setLoad(setFeedwater(runningPlant(0.5), 1), 0.1), 600));
  expect(flooded.drumLevel).toBeLessThanOrEqual(1);
  const starved = readPlant(run(setFuel(setFeedwater(runningPlant(1), 0), 0), 600));
  expect(starved.drumLevel).toBeGreaterThanOrEqual(0);
  expect(starved.steamPressure).toBeGreaterThanOrEqual(0);
  expect(starved.steamPressure).toBeLessThan(0.05);
});
