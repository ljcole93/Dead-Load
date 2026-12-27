import { expect, test } from 'vitest';
import night from '../../src/data/night.json' with { type: 'json' };
import {
  acknowledge,
  type Alarm,
  type Alarms,
  AMBER_ALARMS,
  NO_ALARMS,
  readAlarm,
  RED_ALARMS,
  stepAlarms,
} from '../../src/sim/alarms.ts';
import {
  openBreaker,
  type Plant,
  readPlant,
  resetBoiler,
  runningPlant,
  setFeedwater,
  setLoad,
  stepPlant,
  stopMachine,
  tripBoiler,
  tripTurbine,
} from '../../src/sim/plant.ts';

/** The plant with its alarms, as the game runs them. */
interface Station {
  plant: Plant;
  alarms: Alarms;
}

const ALL = [...RED_ALARMS, ...AMBER_ALARMS];
const quiet = (plant: Plant): Station => ({ plant, alarms: NO_ALARMS });
const marked = ({ alarms }: Station): Alarm[] => ALL.filter((alarm) => readAlarm(alarms, alarm).first);
const lit = ({ alarms }: Station): Alarm[] => ALL.filter((alarm) => readAlarm(alarms, alarm).lit);

/** The station at every tick of this many seconds, starting with the one given. */
function run(station: Station, seconds: number): Station[] {
  const seen = [station];
  for (let i = 0; i < seconds * night.ticksPerSecond; i++) {
    const plant = stepPlant(station.plant);
    station = { plant, alarms: stepAlarms(station.alarms, readPlant(plant)) };
    seen.push(station);
  }
  return seen;
}
const after = (station: Station, seconds: number): Station => run(station, seconds).at(-1)!;
/** The same alarms, with the player's hand on the plant. */
const act = ({ plant, alarms }: Station, action: (p: Plant) => Plant): Station => ({ plant: action(plant), alarms });
const press = ({ plant, alarms }: Station): Station => ({ plant, alarms: acknowledge(alarms) });

test('The first alarm in a trip is marked and stays marked until the trip is reset, so the player can work out the cause.', () => {
  // The drum runs dry. Its alarm is the cause, and the boiler trip only follows.
  const starving = run(quiet(setFeedwater(runningPlant(0.6), 0)), 300);
  const tripAt = starving.findIndex(({ plant }) => readPlant(plant).boilerTripped);
  expect(tripAt).toBeGreaterThan(0);
  for (const before of starving.slice(0, tripAt)) expect(marked(before)).toEqual([]);
  const tripped = starving[tripAt]!;
  expect(lit(tripped)).toContain('boilerTrip');
  expect(marked(tripped)).toEqual(['drumLevelCritical']);

  // Later alarms don't take the mark, and nor does acknowledging it or fixing the cause.
  for (const later of starving.slice(tripAt)) expect(marked(later)).toEqual(['drumLevelCritical']);
  const refilled = after(act(press(tripped), (p) => setLoad(setFeedwater(p, 1), 0)), 60);
  expect(lit(refilled)).not.toContain('drumLevelCritical');
  expect(marked(refilled)).toEqual(['drumLevelCritical']);
  const reset = after(act(refilled, resetBoiler), 1);
  expect(readPlant(reset.plant).boilerTripped).toBe(false);
  expect(marked(reset)).toEqual([]);

  // Several alarms at once still show which came first.
  const alone = stopMachine(runningPlant(0.6), 'backupGenerator');
  const turbineLost = after(quiet(tripTurbine(alone)), 1);
  expect(lit(turbineLost)).toEqual(expect.arrayContaining(['turbineTrip', 'stationPowerLost', 'boilerTrip']));
  expect(marked(turbineLost)).toEqual(['turbineTrip']);
  const powerLost = after(quiet(stopMachine(openBreaker(runningPlant(0.1)), 'backupGenerator')), 1);
  expect(lit(powerLost)).toEqual(expect.arrayContaining(['stationPowerLost', 'boilerTrip']));
  expect(marked(powerLost)).toEqual(['stationPowerLost']);

  // With nothing before it, the trip itself is the first alarm.
  expect(marked(after(quiet(tripBoiler(runningPlant(0.6))), 1))).toEqual(['boilerTrip']);
});

test('An alarm keeps sounding until it is acknowledged, and stays lit until the problem is gone.', () => {
  const level = ({ alarms }: Station) => readAlarm(alarms, 'drumLevelOffNormal');
  const steady = after(quiet(runningPlant(0.6)), 60);
  expect(lit(steady)).toEqual([]);

  // The level falls until the alarm comes on, and is then held where it is.
  const falling = run(act(steady, (p) => setFeedwater(p, 0)), 300);
  const on = falling.find((s) => level(s).lit)!;
  const holding = act(on, (p) => setFeedwater(p, readPlant(p).steamFlow));
  for (const s of run(holding, 60)) expect(level(s)).toMatchObject({ lit: true, sounding: true });

  // Acknowledged, it goes quiet but stays lit.
  const quieted = press(after(holding, 60));
  for (const s of run(quieted, 60)) expect(level(s)).toMatchObject({ lit: true, sounding: false });

  // It goes out by itself once the level is back.
  const filling = run(act(quieted, (p) => setFeedwater(p, 1)), 60);
  for (const s of filling) expect(level(s).sounding).toBe(false);
  expect(level(filling.at(-1)!).lit).toBe(false);

  // One nobody has acknowledged keeps on, even after its problem is gone.
  const missed = after(act(holding, (p) => setFeedwater(p, 1)), 60);
  expect(level(missed)).toMatchObject({ lit: true, sounding: true });
  expect(level(press(missed))).toMatchObject({ lit: false, sounding: false });

  // The same problem coming back sounds again.
  const again = run(act(filling.at(-1)!, (p) => setFeedwater(p, 0)), 300).find((s) => level(s).lit)!;
  expect(level(again).sounding).toBe(true);
});
