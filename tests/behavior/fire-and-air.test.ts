import { expect, test } from 'vitest';
import night from '../../src/data/night.json' with { type: 'json' };
import {
  type Plant,
  readPlant,
  runningPlant,
  setAir,
  setFeedwater,
  setFuel,
  setLoad,
  startMachine,
  startPurge,
  stepPlant,
} from '../../src/sim/plant.ts';

/** The smallest change on a gauge that a player would notice on a phone. */
const VISIBLE = 0.03;

const pressure = (p: Plant): number => readPlant(p).steamPressure;
const furnace = (p: Plant): number => readPlant(p).furnaceHeat;
/** The air a steady plant uses at this load. */
const airAt = (load: number): number => readPlant(runningPlant(load)).airDemand;

/** The plant at every tick of this many seconds, starting with the one given. */
function run(plant: Plant, seconds: number): Plant[] {
  const seen = [plant];
  for (let i = 0; i < seconds * night.ticksPerSecond; i++) seen.push((plant = stepPlant(plant)));
  return seen;
}
const after = (plant: Plant, seconds: number): Plant => run(plant, seconds).at(-1)!;
const thickestSmoke = (plant: Plant, seconds: number): number =>
  Math.max(...run(plant, seconds).map((p) => readPlant(p).smoke));

test('Too little air for the fuel makes smoke and wastes heat. Air goes up before fuel, and fuel comes down before air.', () => {
  const low = runningPlant(0.5);
  const fuelFirst = setFuel(low, 0.8);
  const airFirst = setFuel(after(setAir(low, airAt(0.8)), 10), 0.8);
  expect(thickestSmoke(fuelFirst, 15)).toBeGreaterThan(VISIBLE);
  expect(thickestSmoke(airFirst, 15)).toBeLessThan(VISIBLE / 3);
  // The same fuel makes less heat without the air to burn it.
  const starved = after(fuelFirst, 15);
  const fed = after(airFirst, 15);
  expect(readPlant(starved).fuelFlow).toBeCloseTo(readPlant(fed).fuelFlow);
  expect(furnace(starved)).toBeLessThan(furnace(fed) - VISIBLE);

  const high = runningPlant(0.8);
  const airCutFirst = setAir(high, airAt(0.5));
  const fuelCutFirst = setAir(after(setFuel(high, 0.5), 10), airAt(0.5));
  expect(thickestSmoke(airCutFirst, 15)).toBeGreaterThan(VISIBLE);
  expect(thickestSmoke(setFuel(high, 0.5), 10)).toBeLessThan(VISIBLE / 3);
  expect(thickestSmoke(fuelCutFirst, 15)).toBeLessThan(VISIBLE / 3);
});

test('Too much air carries heat up the stack.', () => {
  const before = runningPlant(0.5);
  const windy = after(setAir(before, 1), 60);
  // The same fuel burns with a clear stack, but less of its heat stays.
  expect(readPlant(windy).fuelFlow).toBeCloseTo(readPlant(before).fuelFlow);
  expect(thickestSmoke(setAir(before, 1), 60)).toBeLessThan(VISIBLE / 3);
  expect(furnace(windy)).toBeLessThan(furnace(before) - VISIBLE);
  expect(pressure(windy)).toBeLessThan(pressure(before) - VISIBLE);

  const trimmed = after(setAir(windy, airAt(0.5)), 30);
  expect(furnace(trimmed)).toBeGreaterThan(furnace(windy) + VISIBLE);
});

test("The boiler can't be relit until the furnace has been purged with air.", () => {
  /** Tries to light a burner. */
  const light = (p: Plant): Plant => startMachine(startMachine(p, 'oilPump'), 'burnerA');
  /** Tries to light the fire and feed it. A burner that lights is given time to warm the bed. */
  const relight = (p: Plant): Plant => {
    let lit = startMachine(light(p), 'burnerB');
    if (readPlant(lit).fireLit) lit = after(lit, 45);
    return after(setFuel(startMachine(startMachine(lit, 'feederA'), 'feederB'), 0.2), 15);
  };

  // An orderly shutdown from low load, so nothing here should ever cause a trip.
  const shutDown = setFeedwater(setLoad(setFuel(runningPlant(0.1), 0), 0), 0);
  const out = after(setAir(shutDown, 1), 60);
  expect(readPlant(out).fireLit).toBe(false);

  // Air alone isn't a purge. Neither is one with no air, one that has only just
  // begun, or one cut short.
  const airless = after(startPurge(after(setAir(out, 0), 30)), 60);
  const justBegun = after(startPurge(out), 1);
  const cutShort = after(setAir(justBegun, 0), 60);
  for (const unpurged of [out, airless, justBegun, cutShort]) {
    expect(readPlant(light(unpurged)).fireLit).toBe(false);
    expect(furnace(relight(unpurged))).toBeLessThan(VISIBLE);
  }

  const purged = after(startPurge(out), 60);
  expect(readPlant(light(purged)).fireLit).toBe(true);
  expect(furnace(relight(purged))).toBeGreaterThan(VISIBLE);
});
