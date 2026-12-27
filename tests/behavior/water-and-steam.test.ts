import { expect, test } from 'vitest';
import night from '../../src/data/night.json' with { type: 'json' };
import { type Plant, readPlant, runningPlant, setFeedwater, setFuel, setLoad, stepPlant } from '../../src/sim/plant.ts';

/** The smallest change on a gauge that a player would notice on a phone. */
const VISIBLE = 0.03;

const level = (p: Plant): number => readPlant(p).drumLevel;
const pressure = (p: Plant): number => readPlant(p).steamPressure;

/** The plant at every tick of this many seconds, starting with the one given. */
function run(plant: Plant, seconds: number): Plant[] {
  const seen = [plant];
  for (let i = 0; i < seconds * night.ticksPerSecond; i++) seen.push((plant = stepPlant(plant)));
  return seen;
}
const after = (plant: Plant, seconds: number): Plant => run(plant, seconds).at(-1)!;

test("Raising load quickly drops steam pressure and makes drum level swell briefly. If feedwater doesn't increase, level then falls.", () => {
  const before = runningPlant(0.6);
  const swelling = run(setLoad(before, 0.8), 10);
  expect(pressure(swelling.at(-1)!)).toBeLessThan(pressure(before) - VISIBLE);
  expect(Math.max(...swelling.map(level))).toBeGreaterThan(level(before) + VISIBLE);

  // Fuel follows the load, so only feedwater is left behind.
  const fueled = setFuel(swelling.at(-1)!, 0.8);
  const ignored = after(fueled, 80);
  const fed = after(setFeedwater(fueled, 0.8), 80);
  expect(level(ignored)).toBeLessThan(level(before) - VISIBLE);
  expect(level(fed)).toBeGreaterThan(level(ignored) + VISIBLE);
});

test("Cutting load quickly raises steam pressure and makes drum level shrink briefly. If feedwater isn't cut, level then climbs.", () => {
  const before = runningPlant(0.8);
  const shrinking = run(setLoad(before, 0.6), 10);
  expect(pressure(shrinking.at(-1)!)).toBeGreaterThan(pressure(before) + VISIBLE);
  expect(Math.min(...shrinking.map(level))).toBeLessThan(level(before) - VISIBLE);

  // Fuel follows the load, so only feedwater is left behind.
  const fueled = setFuel(shrinking.at(-1)!, 0.6);
  const ignored = after(fueled, 80);
  const cut = after(setFeedwater(fueled, 0.6), 80);
  expect(level(ignored)).toBeGreaterThan(level(before) + VISIBLE);
  expect(level(cut)).toBeLessThan(level(ignored) - VISIBLE);
});

test('Adding fuel barely moves steam pressure at first, then raises it.', () => {
  const before = runningPlant(0.6);
  const early = after(setFuel(before, 0.7), 4);
  expect(Math.abs(pressure(early) - pressure(before))).toBeLessThan(VISIBLE / 3);
  expect(pressure(after(early, 56))).toBeGreaterThan(pressure(before) + VISIBLE);
});

test('More feedwater than steam raises drum level over time. Less lowers it.', () => {
  const before = runningPlant(0.6);
  const more = after(setFeedwater(before, 0.8), 30);
  expect(level(more)).toBeGreaterThan(level(before) + VISIBLE);
  expect(level(after(more, 30))).toBeGreaterThan(level(more) + VISIBLE);

  const less = after(setFeedwater(before, 0.4), 30);
  expect(level(less)).toBeLessThan(level(before) - VISIBLE);
  expect(level(after(less, 30))).toBeLessThan(level(less) - VISIBLE);
});
