import { describe, expect, test } from 'vitest';
import night from '../../src/data/night.json' with { type: 'json' };
import { acknowledge, type Alarms, AMBER_ALARMS, NO_ALARMS, readAlarm, stepAlarms } from '../../src/sim/alarms.ts';
import { breakDown, fix } from '../../src/sim/casualties.ts';
import { type Plant, readPlant, runningPlant, startMachine, stepPlant, stopMachine } from '../../src/sim/plant.ts';

/** The smallest change on a gauge that a player would notice on a phone. */
const VISIBLE = 0.03;

const PUMPS = ['feedPumpA', 'feedPumpB'] as const;

/** The plant with its alarms, as the game runs them. */
interface Station {
  plant: Plant;
  alarms: Alarms;
}

function after({ plant, alarms }: Station, seconds: number): Station {
  for (let i = 0; i < seconds * night.ticksPerSecond; i++) {
    plant = stepPlant(plant);
    alarms = stepAlarms(alarms, readPlant(plant));
  }
  return { plant, alarms };
}
const act = ({ plant, alarms }: Station, action: (p: Plant) => Plant): Station => ({ plant: action(plant), alarms });
const press = ({ plant, alarms }: Station): Station => ({ plant, alarms: acknowledge(alarms) });
const alarm = ({ alarms }: Station) => readAlarm(alarms, 'feedPumpTripped');

describe('Either feed pump tripping raises an amber alarm, even if the other carries on. It stays lit until the pump is reset, and sounds again if the second pump trips too.', () => {
  test.each([
    [PUMPS[0], PUMPS[1]],
    [PUMPS[1], PUMPS[0]],
  ])('%s trips first', (first, second) => {
    const both = after({ plant: startMachine(startMachine(runningPlant(0.6), first), second), alarms: NO_ALARMS }, 5);
    expect(alarm(both).lit).toBe(false);
    expect(AMBER_ALARMS).toContain('feedPumpTripped');

    // Each pump alone raises it, with the other still feeding the boiler.
    for (const pump of PUMPS) expect(alarm(after(act(both, (p) => breakDown(p, pump)), 1)).lit).toBe(true);
    const one = after(act(both, (p) => breakDown(p, first)), 30);
    expect(readPlant(one.plant).feedwaterFlow).toBeGreaterThan(VISIBLE);
    expect(alarm(one)).toMatchObject({ lit: true, sounding: true });

    // Acknowledged, it stays lit, and the second pump tripping sounds it again.
    const quieted = after(press(one), 30);
    expect(alarm(quieted)).toMatchObject({ lit: true, sounding: false });
    const neither = after(act(quieted, (p) => breakDown(p, second)), 1);
    expect(alarm(neither)).toMatchObject({ lit: true, sounding: true });

    // With one of the two reset it is still lit, and that one tripping again sounds it.
    const half = after(act(press(neither), (p) => fix(p, second)), 5);
    expect(alarm(half)).toMatchObject({ lit: true, sounding: false });
    expect(alarm(after(act(half, (p) => breakDown(startMachine(p, second), second)), 1)).sounding).toBe(true);

    // Stopping or starting a pump doesn't put it out. Only resetting does.
    const stopped = after(act(half, (p) => stopMachine(p, first)), 5);
    expect(alarm(stopped).lit).toBe(true);
    expect(alarm(after(act(stopped, (p) => fix(p, first)), 1)).lit).toBe(false);
  });
});

test('Wear builds faster while both feed pumps run.', () => {
  const wearAfter = (plant: Plant, seconds: number): number => readPlant(after({ plant, alarms: NO_ALARMS }, seconds).plant).wear;
  for (const load of [0.6, 1]) {
    const one = runningPlant(load);
    const both = startMachine(one, 'feedPumpB');
    // Ten minutes from the same start.
    expect(wearAfter(both, 600)).toBeGreaterThan(wearAfter(one, 600) + VISIBLE);
    // With either one stopped, it wears as before.
    for (const pump of PUMPS) {
      const alone = stopMachine(both, pump);
      expect(Math.abs(wearAfter(alone, 600) - wearAfter(one, 600))).toBeLessThan(VISIBLE);
    }
  }
});
