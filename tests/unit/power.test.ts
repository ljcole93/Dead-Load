import { expect, test } from 'vitest';
import {
  coldPlant,
  type Machine,
  type Plant,
  readPlant,
  resetBoiler,
  runningPlant,
  setAir,
  setFeedwater,
  setFuel,
  setLoad,
  startMachine,
  startPurge,
  stepPlant,
  stopMachine,
  tripBoiler,
  tripTurbine,
  whyNot,
} from '../../src/sim/plant.ts';
import { TICKS_PER_SECOND } from '../../src/sim/world.ts';

function run(plant: Plant, seconds: number): Plant {
  for (let i = 0; i < seconds * TICKS_PER_SECOND; i++) plant = stepPlant(plant);
  return plant;
}

/** Running on its own output, with the backup generator stopped. */
const alone = (load: number): Plant => stopMachine(runningPlant(load), 'backupGenerator');
const dark = run(tripTurbine(alone(0.6)), 1);

test('a cold plant left alone stays cold, dark and still, with nothing tripped', () => {
  // Only the batteries run down, and the gauges die with them.
  const { batteryCharge: _, gaugesLive: __, ...before } = readPlant(coldPlant());
  const { batteryCharge, gaugesLive, ...later } = readPlant(run(coldPlant(), 1200));
  expect(later).toEqual(before);
  expect(batteryCharge).toBe(0);
  expect(gaugesLive).toBe(false);
  expect(later).toMatchObject({ boilerTripped: false, turbineTripped: false });
  // Low enough to leave room for the swell, and clear of the trip.
  expect(later.drumLevel).toBeGreaterThan(0.2);
  expect(later.drumLevel).toBeLessThan(0.45);
});

test('a plant shut down and left to cool ends up like the cold plant', () => {
  const cooled = readPlant(run(tripTurbine(tripBoiler(runningPlant(0))), 3600));
  expect(cooled.drumLevel).toBeCloseTo(readPlant(coldPlant()).drumLevel, 1);
});

test('a plant on its own goes dark when it makes less than the station uses', () => {
  expect(readPlant(run(alone(0.3), 60)).stationPowered).toBe(true);
  expect(readPlant(run(alone(0.1), 1))).toMatchObject({ stationPowered: false, breakerClosed: false });
  const lowered = run(setLoad(alone(0.6), 0), 10);
  expect(readPlant(lowered)).toMatchObject({ stationPowered: false, breakerClosed: false, boilerTripped: true });
});

test('a blackout trips the boiler, which stays tripped until the power is back', () => {
  expect(readPlant(dark)).toMatchObject({ boilerTripped: true, fireLit: false, fuelFlow: 0 });
  expect(whyNot(dark, 'resetBoiler')).toMatch(/no power/);
  expect(resetBoiler(dark)).toBe(dark);
  const live = startMachine(dark, 'backupGenerator');
  // The fans stopped with the power, and the boiler can't be reset without a draft.
  expect(whyNot(live, 'resetBoiler')).toMatch(/draft/);
  const drafty = startMachine(startMachine(live, 'idFan'), 'primaryAirFan');
  expect(readPlant(resetBoiler(drafty)).boilerTripped).toBe(false);
});

test('losing power with no fire lit trips nothing', () => {
  const idle = run(stopMachine(tripTurbine(runningPlant(0)), 'backupGenerator'), 10);
  expect(readPlant(idle)).toMatchObject({ stationPowered: false, boilerTripped: false });
});

test('a fire cannot be lit in the dark, even straight after a purge', () => {
  const purged = startMachine(run(startPurge(run(setAir(runningPlant(0), 1), 10)), 15), 'oilPump');
  expect(whyNot(purged, 'burnerA')).toBeUndefined();
  const out = run(stopMachine(tripTurbine(purged), 'backupGenerator'), 0.5);
  expect(readPlant(out).purgeProgress).toBe(1);
  expect(whyNot(out, 'burnerA')).toMatch(/no power/);
  expect(startMachine(out, 'burnerA')).toBe(out);
});

test('a short blackout still stops every machine', () => {
  const back = run(startMachine(dark, 'backupGenerator'), 10);
  expect(Object.entries(readPlant(back).running).filter(([, on]) => on)).toEqual([['backupGenerator', true]]);
});

test('the backup generator can stop without a blackout while the plant carries the station', () => {
  expect(readPlant(run(alone(0.6), 600))).toMatchObject({ stationPowered: true, boilerTripped: false });
});

test('the batteries run down in the dark and refill once the power is back', () => {
  expect(readPlant(run(runningPlant(0.5), 60)).batteryCharge).toBe(1);
  const low = run(coldPlant(), 120);
  expect(readPlant(low).batteryCharge).toBeGreaterThan(0.4);
  expect(readPlant(low).batteryCharge).toBeLessThan(0.8);
  const live = run(startMachine(low, 'backupGenerator'), 60);
  expect(readPlant(live).batteryCharge).toBeGreaterThan(readPlant(low).batteryCharge);
  expect(readPlant(run(live, 1200)).batteryCharge).toBe(1);
});

test('the backup generator starts even with flat batteries', () => {
  const flat = run(coldPlant(), 1200);
  expect(readPlant(flat).batteryCharge).toBe(0);
  expect(readPlant(startMachine(flat, 'backupGenerator')).stationPowered).toBe(true);
});

test('either feed pump carries the whole flow, two add nothing, and none means no feedwater', () => {
  const flowWith = (...pumps: Machine[]): number => {
    let p = stopMachine(setFeedwater(runningPlant(0.6), 0.6), 'feedPumpA');
    for (const pump of pumps) p = startMachine(p, pump);
    return readPlant(run(p, 10)).feedwaterFlow;
  };
  expect(flowWith()).toBe(0);
  for (const pumps of [['feedPumpA'], ['feedPumpB'], ['feedPumpA', 'feedPumpB']] as const) {
    expect(flowWith(...pumps)).toBeCloseTo(0.6);
  }
});

test('a purge needs a feed pump running, and either one will do', () => {
  const out = run(setAir(setFuel(runningPlant(0), 0), 1), 10);
  const dry = stopMachine(out, 'feedPumpA');
  expect(whyNot(dry, 'startPurge')).toMatch(/feed pump/);
  expect(startPurge(dry)).toBe(dry);
  expect(whyNot(startMachine(dry, 'feedPumpB'), 'startPurge')).toBeUndefined();
});
