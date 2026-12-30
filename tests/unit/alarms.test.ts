import { describe, expect, test } from 'vitest';
import limits from '../../src/data/alarms.json' with { type: 'json' };
import night from '../../src/data/night.json' with { type: 'json' };
import data from '../../src/data/plant.json' with { type: 'json' };
import { acknowledge, type Alarm, type Alarms, newestAlarm, NO_ALARMS, stepAlarms } from '../../src/sim/alarms.ts';
import { breakDown } from '../../src/sim/casualties.ts';
import {
  coldPlant,
  type Equipment,
  type Plant,
  readPlant,
  resetBoiler,
  resetTurbine,
  runningPlant,
  setFuel,
  setLevelControl,
  stepPlant,
  stopMachine,
  tripBoiler,
  tripTurbine,
} from '../../src/sim/plant.ts';

const TICKS = night.ticksPerSecond;
const names = (alarms: Alarms): Alarm[] => alarms.lit.map((a) => a.alarm);

/** Runs both together, and notes the second at which each alarm first came on. */
function run(plant: Plant, seconds: number, alarms: Alarms = NO_ALARMS) {
  const cameOn: Partial<Record<Alarm, number>> = {};
  for (let i = 1; i <= seconds * TICKS; i++) {
    plant = stepPlant(plant);
    alarms = stepAlarms(alarms, readPlant(plant));
    for (const alarm of names(alarms)) cameOn[alarm] ??= i / TICKS;
  }
  return { plant, alarms, cameOn };
}
const automatic = (load: number): Plant => setLevelControl(runningPlant(load), true);

test('a steady plant has no alarms at any load', () => {
  for (const load of [0.3, 0.6, 1]) expect(run(automatic(load), 300).alarms).toEqual(NO_ALARMS);
});

test('each limit comes before the one behind it', () => {
  expect(limits.levelOffNormalBy).toBeLessThan(limits.levelCriticalBy);
  expect(data.normalLevel - limits.levelCriticalBy).toBeGreaterThan(data.lowLevelTrip);
  expect(data.normalLevel + limits.levelCriticalBy).toBeLessThan(data.highLevelTrip);
  expect(1 + limits.pressureOffNormalBy).toBeLessThan(data.safetyOpensAt);
});

describe('each casualty raises an alarm', () => {
  const casualties: [Equipment, Alarm][] = [
    ['feedPumpA', 'feedPumpTripped'],
    ['feedwaterValve', 'drumLevelOffNormal'],
    ['chuteA', 'fuelNotReachingFurnace'],
    ['primaryAirFan', 'boilerTrip'],
  ];
  test.each(casualties)('%s: %s comes first', (equipment, alarm) => {
    const { cameOn } = run(breakDown(automatic(0.6), equipment), 240);
    expect(Object.entries(cameOn).sort(([, a], [, b]) => a - b)[0]![0]).toBe(alarm);
    // Everything but a fan leaves time to walk there after the alarm.
    if (cameOn.boilerTrip && alarm !== 'boilerTrip') expect(cameOn.boilerTrip - cameOn[alarm]!).toBeGreaterThan(40);
  });
});

test('a feeder that turns with no fuel, or has stopped, is noticed', () => {
  expect(names(run(stopMachine(runningPlant(0.6), 'feederB'), 1).alarms)).toEqual(['fuelNotReachingFurnace']);
  expect(names(run(setFuel(stopMachine(runningPlant(0.6), 'feederB'), 0), 1).alarms)).toEqual([]);
});

test('low pressure is only a problem while the generator is connected', () => {
  expect(names(run(tripBoiler(runningPlant(0.6)), 60).alarms)).toContain('steamPressureOffNormal');
  const cold = run(coldPlant(), 60).alarms;
  expect(names(cold)).toEqual(['stationPowerLost']);
  expect(cold.first).toBeUndefined();
});

test('a level hovering at the limit sounds only once', () => {
  let alarms = NO_ALARMS;
  const at = (drumLevel: number) => {
    alarms = stepAlarms(alarms, { ...readPlant(runningPlant(0.6)), drumLevel });
  };
  const limit = data.normalLevel - limits.levelOffNormalBy;
  at(limit - 0.001);
  alarms = acknowledge(alarms);
  for (let i = 0; i < 20; i++) at(limit + (i % 2 ? 0.01 : -0.01));
  expect(alarms.lit).toEqual([{ alarm: 'drumLevelOffNormal', sounding: false, present: true }]);
  at(limit + limits.levelClearsBy + 0.001);
  expect(alarms.lit).toEqual([]);
});

test('the mark stays on the first of two trips until both are reset', () => {
  const both = run(tripBoiler(run(tripTurbine(runningPlant(0.6)), 1).plant), 1, run(tripTurbine(runningPlant(0.6)), 1).alarms);
  expect(names(both.alarms)).toEqual(expect.arrayContaining(['turbineTrip', 'boilerTrip']));
  expect(both.alarms.first).toBe('turbineTrip');
  const one = run(resetTurbine(both.plant), 1, both.alarms);
  expect(readPlant(one.plant)).toMatchObject({ turbineTripped: false, boilerTripped: true });
  expect(one.alarms.first).toBe('turbineTrip');
  expect(run(resetBoiler(one.plant), 1, one.alarms).alarms.first).toBeUndefined();
});

test('the newest alarm is the last to come on', () => {
  expect(newestAlarm(NO_ALARMS)).toBeUndefined();
  const falling = run(breakDown(automatic(0.6), 'feedPumpA'), 70);
  expect(names(falling.alarms)).toEqual(['feedPumpTripped', 'drumLevelOffNormal', 'drumLevelCritical']);
  expect(newestAlarm(falling.alarms)).toBe('drumLevelCritical');
});

test('the gauges go dead only when the station is dark and its batteries are flat', () => {
  const dark = coldPlant();
  expect(readPlant(dark).gaugesLive).toBe(true);
  const flat = run(dark, data.batterySeconds + 1).plant;
  expect(readPlant(flat)).toMatchObject({ batteryCharge: 0, gaugesLive: false });
  expect(readPlant({ ...flat, running: { ...flat.running, backupGenerator: true } }).gaugesLive).toBe(true);
});

test('an alarm that went away unacknowledged and comes back is the newest, not the oldest', () => {
  // A trip that is put right, with nobody pressing Acknowledge.
  const tripped = run(tripBoiler(automatic(0.6)), 1);
  const relit = run(automatic(0.6), 1, tripped.alarms);
  expect(names(relit.alarms)).toContain('boilerTrip');
  // Then a feed pump, which shows in the drum before it trips the boiler.
  const second = run(breakDown(relit.plant, 'feedPumpA'), 120, relit.alarms);
  expect(second.plant.boilerTripped).toBe(true);
  expect(second.alarms.first).toBe('drumLevelCritical');
  expect(names(second.alarms).indexOf('boilerTrip')).toBeGreaterThan(names(second.alarms).indexOf('drumLevelCritical'));
});
