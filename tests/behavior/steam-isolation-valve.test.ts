import { expect, test } from 'vitest';
import night from '../../src/data/night.json' with { type: 'json' };
import { type Plant, readPlant, runningPlant, stepPlant, turnIsolationValve } from '../../src/sim/plant.ts';

/** The smallest change on a gauge that a player would notice on a phone. */
const VISIBLE = 0.03;

/** The plant at every tick of this many seconds, starting with the one given. */
function run(plant: Plant, seconds: number): Plant[] {
  const seen = [plant];
  for (let i = 0; i < seconds * night.ticksPerSecond; i++) seen.push((plant = stepPlant(plant)));
  return seen;
}

test('Shutting the steam isolation valve cuts the turbine off from the boiler. Output falls to zero and steam pressure climbs.', () => {
  for (const load of [0.3, 0.7, 1]) {
    const before = runningPlant(load);
    expect(readPlant(before).generatorOutput).toBeGreaterThan(VISIBLE);

    const shut = run(turnIsolationValve(before, 0), 15);
    for (const p of shut) {
      expect(readPlant(p)).toMatchObject({ steamFlow: 0, generatorOutput: 0, townPower: 0 });
    }
    expect(readPlant(shut.at(-1)!).steamPressure).toBeGreaterThan(readPlant(before).steamPressure + VISIBLE);
    // Left open, nothing of the kind happens.
    const open = readPlant(run(before, 15).at(-1)!);
    expect(open.generatorOutput).toBeGreaterThan(VISIBLE);
    expect(open.steamPressure).toBeLessThan(readPlant(before).steamPressure + VISIBLE);
  }
});
