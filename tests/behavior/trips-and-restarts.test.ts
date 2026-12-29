import { expect, test } from 'vitest';
import night from '../../src/data/night.json' with { type: 'json' };
import {
  closeBreaker,
  openBreaker,
  type Plant,
  readPlant,
  resetBoiler,
  resetTurbine,
  runningPlant,
  setAir,
  setFeedwater,
  setFuel,
  setLoad,
  startMachine,
  startPurge,
  type Step,
  stepPlant,
  stopMachine,
  tripBoiler,
  tripTurbine,
  whyNot,
} from '../../src/sim/plant.ts';

/** The smallest change on a gauge that a player would notice on a phone. */
const VISIBLE = 0.03;

const level = (p: Plant): number => readPlant(p).drumLevel;
const output = (p: Plant): number => readPlant(p).generatorOutput;

/** The plant at every tick of this many seconds, starting with the one given. */
function run(plant: Plant, seconds: number): Plant[] {
  const seen = [plant];
  for (let i = 0; i < seconds * night.ticksPerSecond; i++) seen.push((plant = stepPlant(plant)));
  return seen;
}
const after = (plant: Plant, seconds: number): Plant => run(plant, seconds).at(-1)!;

/** The moment each trip happens when feedwater is badly wrong. */
const starving = run(setFeedwater(runningPlant(0.6), 0), 300);
const lowTrip = starving.find((p) => readPlant(p).boilerTripped)!;
const flooding = run(setFeedwater(runningPlant(0.4), 1), 300);
const highTrip = flooding.find((p) => readPlant(p).turbineTripped)!;

/**
 * Presses every step as soon as the plant allows it, and counts the seconds
 * until there is a fire in the boiler and power in the town.
 */
function secondsToRestart(p: Plant): number {
  for (let ticks = 0; ticks < 1800 * night.ticksPerSecond; ticks++) {
    const now = readPlant(p);
    if (now.fireLit && now.townPower > VISIBLE) return ticks / night.ticksPerSecond;
    p = startPurge(setAir(resetTurbine(resetBoiler(p)), 0.8));
    p = startMachine(startMachine(startMachine(p, 'oilPump'), 'burnerA'), 'burnerB');
    p = setFuel(startMachine(startMachine(p, 'feederA'), 'feederB'), 0.5);
    p = setFeedwater(p, now.steamFlow + 4 * (0.5 - now.drumLevel));
    p = setLoad(p, now.steamPressure > 0.7 ? 0.3 : 0);
    if (Math.abs(now.turbineSpeed - 1) < 0.03 && Math.abs(now.outOfStep) < 0.05) p = closeBreaker(p);
    p = stepPlant(p);
  }
  return Infinity;
}

test('A boiler trip stops the fuel at once, but output fades gradually on stored heat.', () => {
  const before = runningPlant(0.7);
  expect(readPlant(before).fuelFlow).toBeGreaterThan(VISIBLE);

  const tripped = tripBoiler(before);
  expect(readPlant(tripped)).toMatchObject({ boilerTripped: true, fireLit: false, fuelFlow: 0 });
  expect(output(tripped)).toBeCloseTo(output(before));

  // Feedwater is cut too, so a filling drum doesn't get in the way.
  const fading = run(setFeedwater(tripped, 0), 120);
  for (const p of fading) expect(readPlant(p).fuelFlow).toBe(0);
  const firstHalfMinute = fading.slice(0, 30 * night.ticksPerSecond);
  firstHalfMinute.slice(1).forEach((p, i) => {
    expect(output(firstHalfMinute[i]!) - output(p)).toBeLessThan(VISIBLE);
  });
  expect(output(after(setFeedwater(tripped, 0), 10))).toBeGreaterThan(output(before) / 2);
  expect(output(fading.at(-1)!)).toBeLessThan(output(before) / 2);
});

test('Drum level too low trips the boiler. Drum level too high trips the turbine.', () => {
  expect(readPlant(starving[0]!).boilerTripped).toBe(false);
  expect(level(lowTrip)).toBeLessThan(level(starving[0]!) - VISIBLE);
  expect(readPlant(lowTrip)).toMatchObject({ fireLit: false, fuelFlow: 0, turbineTripped: false });

  expect(readPlant(flooding[0]!).turbineTripped).toBe(false);
  expect(level(highTrip)).toBeGreaterThan(level(flooding[0]!) + VISIBLE);
  expect(readPlant(highTrip)).toMatchObject({ breakerClosed: false, generatorOutput: 0, boilerTripped: false });

  // With the level left where it belongs, nothing trips.
  for (const p of run(runningPlant(0.6), 300)) {
    expect(readPlant(p)).toMatchObject({ boilerTripped: false, turbineTripped: false });
  }
});

test('A hot restart is quicker than a cold one, so a fast fix is rewarded.', () => {
  const tripped = setFeedwater(tripTurbine(tripBoiler(runningPlant(0.6))), 0);
  const quickFix = after(tripped, 30);
  const hot = secondsToRestart(quickFix);
  for (const minutes of [5, 30]) {
    const slowFix = after(tripped, minutes * 60);
    expect(readPlant(slowFix).steamPressure).toBeLessThan(readPlant(quickFix).steamPressure - VISIBLE);
    const cold = secondsToRestart(slowFix);
    expect(cold).toBeLessThan(Infinity);
    expect(cold).toBeGreaterThan(hot + 10);
  }
});

test("A step taken too early is refused with a reason and never breaks the plant. A trip can't be reset while its cause is still there. The breaker is the one exception: closing it out of step isn't refused (6).", () => {
  /** Refused with some words for the player, and the plant is left just as it was. */
  const expectRefused = (p: Plant, step: Step, action: (p: Plant) => Plant): void => {
    expect(whyNot(p, step)).toMatch(/\w/);
    expect(action(p)).toEqual(p);
  };
  const running = runningPlant(0.6);

  // Relighting the boiler out of order.
  const boilerDown = after(tripBoiler(running), 10);
  expectRefused(running, 'startPurge', startPurge);
  const light = (p: Plant): Plant => startMachine(p, 'burnerA');
  expectRefused(startMachine(boilerDown, 'oilPump'), 'burnerA', light);
  expectRefused(boilerDown, 'setFuel', (p) => setFuel(p, 0.5));
  const unpurged = resetBoiler(boilerDown);
  expect(readPlant(unpurged).boilerTripped).toBe(false);
  expectRefused(startMachine(unpurged, 'oilPump'), 'burnerA', light);
  expectRefused(unpurged, 'feederA', (p) => startMachine(p, 'feederA'));
  expectRefused(after(setAir(unpurged, 0), 30), 'startPurge', startPurge);

  // Running the turbine up out of order.
  const turbineDown = tripTurbine(running);
  expectRefused(turbineDown, 'setLoad', (p) => setLoad(p, 0.5));
  expectRefused(turbineDown, 'closeBreaker', closeBreaker);
  expectRefused(stopMachine(openBreaker(running), 'backupGenerator'), 'closeBreaker', closeBreaker);

  // Resetting a trip before fixing what caused it.
  expectRefused(lowTrip, 'resetBoiler', resetBoiler);
  const refilled = after(setFeedwater(lowTrip, 1), 60);
  expect(whyNot(refilled, 'resetBoiler')).toBeUndefined();
  expect(readPlant(resetBoiler(refilled)).boilerTripped).toBe(false);
  expectRefused(highTrip, 'resetTurbine', resetTurbine);
  const drained = after(setFeedwater(highTrip, 0), 60);
  expect(whyNot(drained, 'resetTurbine')).toBeUndefined();
  expect(readPlant(resetTurbine(drained)).turbineTripped).toBe(false);

  // The breaker goes ahead, and the turbine pays for it.
  const spinning = run(openBreaker(runningPlant(0.1)), 60);
  const outOfStep = spinning.find((p) => Math.abs(readPlant(p).outOfStep) > 0.4)!;
  expect(whyNot(outOfStep, 'closeBreaker')).toBeUndefined();
  expect(readPlant(closeBreaker(outOfStep)).turbineTripped).toBe(true);
});
