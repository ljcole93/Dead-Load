import { expect, test } from 'vitest';
import night from '../../src/data/night.json' with { type: 'json' };
import {
  closeBreaker,
  openBreaker,
  type Plant,
  readPlant,
  runningPlant,
  setFeedwater,
  setFuel,
  setLoad,
  startMachine,
  stepPlant,
  stopMachine,
  tripTurbine,
} from '../../src/sim/plant.ts';

/** The smallest change on a gauge that a player would notice on a phone. */
const VISIBLE = 0.03;

const level = (p: Plant): number => readPlant(p).drumLevel;
const pressure = (p: Plant): number => readPlant(p).steamPressure;
/** How far the matching dial is from the top, either way. */
const dial = (p: Plant): number => Math.abs(readPlant(p).outOfStep);

/** The plant at every tick of this many seconds, starting with the one given. */
function run(plant: Plant, seconds: number): Plant[] {
  const seen = [plant];
  for (let i = 0; i < seconds * night.ticksPerSecond; i++) seen.push((plant = stepPlant(plant)));
  return seen;
}
const after = (plant: Plant, seconds: number): Plant => run(plant, seconds).at(-1)!;

/** The turbine spinning by itself beside the backup generator's supply. */
const spinning = after(setLoad(startMachine(openBreaker(runningPlant(0.1)), 'backupGenerator'), 0.2), 20);
const bestMoment = (seen: Plant[]): Plant => seen.reduce((best, p) => (dial(p) < dial(best) ? p : best));
const worstMoment = (seen: Plant[]): Plant => seen.reduce((worst, p) => (dial(p) > dial(worst) ? p : worst));

test("The generator only connects when its speed and timing match the station's live supply, held up by the backup generator. Closing the breaker badly out of step trips the turbine.", () => {
  const inStep = bestMoment(run(spinning, 60));
  const connected = after(closeBreaker(inStep), 5);
  expect(readPlant(connected)).toMatchObject({ breakerClosed: true, turbineTripped: false });
  expect(readPlant(connected).generatorOutput).toBeGreaterThan(VISIBLE);

  // The right speed at the wrong moment.
  const badlyTimed = worstMoment(run(spinning, 60));
  expect(dial(badlyTimed)).toBeGreaterThan(0.4);
  // The right moment at the wrong speed.
  const slowingDown = run(setLoad(spinning, 0), 60).filter((p) => readPlant(p).turbineSpeed < 0.8);
  const tooSlow = bestMoment(slowingDown);
  expect(dial(tooSlow)).toBeLessThan(0.05);
  for (const p of [badlyTimed, tooSlow]) {
    expect(readPlant(p).turbineTripped).toBe(false);
    expect(readPlant(closeBreaker(p))).toMatchObject({ breakerClosed: false, turbineTripped: true });
  }

  // With the backup generator off there is no live supply to match.
  const noSupply = closeBreaker(stopMachine(inStep, 'backupGenerator'));
  expect(readPlant(noSupply).breakerClosed).toBe(false);
});

test('A turbine trip takes output to zero at once. Pressure jumps, the safety valves open, and drum level shrinks, then keeps falling unless the player adds feedwater.', () => {
  const before = runningPlant(0.7);
  expect(readPlant(before).generatorOutput).toBeGreaterThan(VISIBLE);
  expect(readPlant(before).safetyValves).toBe(0);

  const tripped = tripTurbine(before);
  expect(readPlant(tripped).generatorOutput).toBe(0);
  const first = run(tripped, 15);
  expect(pressure(first.at(-1)!)).toBeGreaterThan(pressure(before) + VISIBLE);
  expect(readPlant(first.at(-1)!).safetyValves).toBeGreaterThan(VISIBLE);
  expect(Math.min(...first.map(level))).toBeLessThan(level(before) - VISIBLE);

  const settled = after(first.at(-1)!, 5);
  const ignored = after(settled, 60);
  expect(level(ignored)).toBeLessThan(level(settled) - VISIBLE);
  expect(level(after(ignored, 60))).toBeLessThan(level(ignored) - VISIBLE);
  const fed = after(setFeedwater(settled, 1), 60);
  expect(level(fed)).toBeGreaterThan(level(settled));
});

test('The town has power only while the plant is sending it, and goes dark the moment the turbine trips.', () => {
  // A turbine that spins but isn't connected sends nothing.
  for (const p of run(spinning, 10)) expect(readPlant(p).townPower).toBe(0);

  const connected = closeBreaker(bestMoment(run(spinning, 60)));
  const sending = after(setFeedwater(setFuel(setLoad(connected, 0.5), 0.5), 0.5), 15);
  expect(readPlant(sending).townPower).toBeGreaterThan(VISIBLE);
  expect(readPlant(sending).powerSent).toBeGreaterThan(readPlant(connected).powerSent);

  const tripped = tripTurbine(sending);
  for (const p of run(tripped, 30)) {
    expect(readPlant(p).townPower).toBe(0);
    expect(readPlant(p).powerSent).toBe(readPlant(sending).powerSent);
  }
});
