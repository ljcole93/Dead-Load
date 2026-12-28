import { expect, test } from 'vitest';
import night from '../../src/data/night.json' with { type: 'json' };
import { coldPlant, type Plant, readPlant, runningPlant, stepPlant, turnBoilerDrain } from '../../src/sim/plant.ts';

/** The smallest change on a gauge that a player would notice on a phone. */
const VISIBLE = 0.03;

/** The plant at every tick of this many seconds, starting with the one given. */
function run(plant: Plant, seconds: number): Plant[] {
  const seen = [plant];
  for (let i = 0; i < seconds * night.ticksPerSecond; i++) seen.push((plant = stepPlant(plant)));
  return seen;
}

const level = (p: Plant): number => readPlant(p).drumLevel;

test('Opening the boiler drain lowers drum level quickly, even when the boiler is cold. Left open, it trips the boiler on low level.', () => {
  for (const start of [coldPlant(), runningPlant(0.3), runningPlant(0.7), runningPlant(1)]) {
    const shut = run(start, 120);
    const open = run(turnBoilerDrain(start, 1), 120);

    // Quickly: within ten seconds there is a change anyone would see.
    const soon = 10 * night.ticksPerSecond;
    expect(level(open[soon]!)).toBeLessThan(level(start) - VISIBLE);
    expect(level(open[soon]!)).toBeLessThan(level(shut[soon]!) - VISIBLE);

    // Left open, the level falls first and the trip comes after.
    const tripped = open.findIndex((p) => readPlant(p).boilerTripped);
    expect(tripped).toBeGreaterThan(soon);
    expect(level(open[tripped]!)).toBeLessThan(level(start) - 5 * VISIBLE);
    expect(level(open.at(-1)!)).toBeLessThan(level(open[tripped]!) + VISIBLE);

    // Left shut, nothing of the kind happens.
    expect(shut.some((p) => readPlant(p).boilerTripped)).toBe(false);
    expect(Math.abs(level(shut.at(-1)!) - level(start))).toBeLessThan(VISIBLE);
  }
});
