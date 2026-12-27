import { expect, test } from 'vitest';
import night from '../../src/data/night.json' with { type: 'json' };
import {
  type Plant,
  readPlant,
  resetBoiler,
  resetTurbine,
  runningPlant,
  setAir,
  setFeedwater,
  setFuel,
  setLevelControl,
  setLoad,
  stepPlant,
  tripBoiler,
  tripTurbine,
} from '../../src/sim/plant.ts';

/** The smallest change on a gauge that a player would notice on a phone. */
const VISIBLE = 0.03;

const level = (p: Plant): number => readPlant(p).drumLevel;
const wear = (p: Plant): number => readPlant(p).wear;
const tripped = (p: Plant): boolean => readPlant(p).boilerTripped || readPlant(p).turbineTripped;

/** The plant at every tick of this many seconds, starting with the one given. */
function run(plant: Plant, seconds: number, act = (p: Plant, _second: number): Plant => p): Plant[] {
  const seen = [plant];
  for (let i = 0; i < seconds * night.ticksPerSecond; i++) {
    seen.push((plant = stepPlant(act(plant, i / night.ticksPerSecond))));
  }
  return seen;
}
const after = (plant: Plant, seconds: number): Plant => run(plant, seconds).at(-1)!;

test('Wear builds faster at high load and after every trip.', () => {
  // Ten minutes at each load, from the same start.
  const [low, middle, high] = [0.3, 0.6, 1].map((load) => run(runningPlant(load), 600));
  expect(wear(low!.at(-1)!)).toBeGreaterThan(0);
  expect(wear(middle!.at(-1)!)).toBeGreaterThan(wear(low!.at(-1)!) + VISIBLE);
  expect(wear(high!.at(-1)!)).toBeGreaterThan(wear(middle!.at(-1)!) + VISIBLE);
  // It never goes away by itself.
  for (const seen of [low!, middle!, high!]) {
    seen.slice(1).forEach((p, i) => expect(wear(p)).toBeGreaterThanOrEqual(wear(seen[i]!)));
  }

  // The ten seconds after a trip cost more than ten seconds of running, every time.
  const running = runningPlant(0.6);
  const usual = wear(after(running, 10)) - wear(running);
  for (const [trip, reset] of [[tripBoiler, resetBoiler], [tripTurbine, resetTurbine]] as const) {
    let p = running;
    for (let i = 0; i < 3; i++) {
      const before = p;
      p = after(trip(p), 10);
      expect(wear(p) - wear(before)).toBeGreaterThan(usual + VISIBLE);
      p = reset(p);
      expect(tripped(p)).toBe(false);
    }
  }
  // The same goes for a trip the plant does by itself.
  const starving = run(setFeedwater(running, 0), 300);
  const atTrip = starving.findIndex(tripped);
  expect(wear(starving[atTrip]!) - wear(starving[atTrip - 1]!)).toBeGreaterThan(VISIBLE);
});

/**
 * Ten minutes in which load goes from one setting to the other over this many
 * seconds, with fuel and air kept in line. Only feedwater is left to go wrong.
 */
function change(plant: Plant, to: number, seconds: number, feedwater = (p: Plant): Plant => p): Plant[] {
  const from = readPlant(plant).loadDemand;
  return run(plant, 600, (p, second) => {
    if (tripped(p)) return p;
    const load = from + (to - from) * Math.min(1, seconds > 0 ? second / seconds : 1);
    return feedwater(setLoad(setFuel(setAir(p, load), load), load));
  });
}

test('The old level controller holds drum level through slow changes, but a big swing beats it.', () => {
  const byHand = (p: Plant): Plant => setFeedwater(p, readPlant(p).steamFlow + 4 * (0.5 - level(p)));
  for (const [from, to] of [[0.3, 1], [1, 0.3]] as const) {
    const before = runningPlant(from);
    // Over four minutes, it keeps up and ends with level back where it was.
    const slow = change(setLevelControl(before, true), to, 240);
    expect(slow.some(tripped)).toBe(false);
    expect(Math.abs(level(slow.at(-1)!) - level(before))).toBeLessThan(VISIBLE);
    expect(readPlant(slow.at(-1)!).levelControl).toBe(true);
    // It was the controller that did it. With feedwater left alone, the plant trips.
    expect(change(before, to, 240).some(tripped)).toBe(true);
  }
  for (const [from, to] of [[0.1, 1], [1, 0.1]] as const) {
    const before = runningPlant(from);
    // All at once, it is too much for the controller, but not for a good operator.
    expect(change(setLevelControl(before, true), to, 0).some(tripped)).toBe(true);
    expect(change(before, to, 0, byHand).some(tripped)).toBe(false);
  }
});

test('Left alone at a steady load with nothing broken, the plant runs for at least a minute without a trip.', () => {
  for (const load of [0.1, 0.3, 0.6, 0.8, 1]) {
    // Nobody sets the controls exactly right, so each one is a little off, either way.
    for (const fuel of [-0.05, 0, 0.05]) {
      for (const feedwater of [-0.05, 0, 0.05]) {
        const left = setFeedwater(setFuel(runningPlant(load), load + fuel), load + feedwater);
        for (const levelControl of [false, true]) {
          const seen = run(setLevelControl(left, levelControl), 60);
          expect(seen.some(tripped), `load ${load}, fuel ${fuel}, feedwater ${feedwater}`).toBe(false);
          expect(readPlant(seen.at(-1)!)).toMatchObject({ fireLit: true, breakerClosed: true });
        }
      }
    }
  }
});
