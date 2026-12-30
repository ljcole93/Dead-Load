import { expect, test } from 'vitest';
import { runShift } from '../../scripts/operator.ts';
import {
  closeBreaker,
  coldPlant,
  type Plant,
  readPlant,
  runningPlant,
  setAir,
  setFeedwater,
  setFuel,
  setLevelControl,
  setLoad,
  startMachine,
  startPurge,
  stepPlant,
  stopMachine,
  tripBoiler,
  tripTurbine,
} from '../../src/sim/plant.ts';
import { TICKS_PER_SECOND } from '../../src/sim/world.ts';

function run(plant: Plant, seconds: number): Plant {
  for (let i = 0; i < seconds * TICKS_PER_SECOND; i++) plant = stepPlant(plant);
  return plant;
}
const auto = (p: Plant): Plant => setLevelControl(p, true);
const demand = (p: Plant): number => readPlant(p).feedwaterDemand;

test('the level controller starts off, and working the feedwater by hand switches it off', () => {
  for (const p of [runningPlant(0.6), coldPlant()]) expect(readPlant(p).levelControl).toBe(false);
  const on = auto(runningPlant(0.6));
  expect(readPlant(run(on, 10)).levelControl).toBe(true);
  expect(readPlant(setFeedwater(on, 0.6)).levelControl).toBe(false);
});

test('handing the feedwater over or taking it back never makes it jump', () => {
  const low = run(setFeedwater(runningPlant(0.8), 0.3), 30);
  const handedOver = auto(low);
  expect(demand(handedOver)).toBe(demand(low));
  expect(Math.abs(demand(run(handedOver, 1)) - demand(low))).toBeLessThan(0.01);
  const later = run(handedOver, 60);
  expect(demand(later)).toBeGreaterThan(demand(low));
  expect(demand(setLevelControl(later, false))).toBe(demand(later));
});

test('the level controller brings a wrong level back to normal and keeps it there', () => {
  for (const load of [0.3, 0.6, 1]) {
    for (const feedwater of [load - 0.3, load + 0.3]) {
      const off = run(setFeedwater(runningPlant(load), feedwater), 60);
      expect(Math.abs(readPlant(off).drumLevel - 0.5)).toBeGreaterThan(0.1);
      let p = run(auto(off), 600);
      for (let i = 0; i < 10; i++) expect(readPlant((p = run(p, 30))).drumLevel).toBeCloseTo(0.5, 1);
    }
  }
});

test('a swell fools the level controller into cutting feedwater just as more is needed', () => {
  const before = auto(runningPlant(0.5));
  const swollen = run(setLoad(before, 0.9), 5);
  expect(readPlant(swollen).steamFlow).toBeGreaterThan(readPlant(before).steamFlow);
  expect(demand(swollen)).toBeLessThan(demand(before));
});

test('the level controller stays within the range of the feedwater control', () => {
  const noPump = stopMachine(auto(runningPlant(0.6)), 'feedPumpA');
  expect(demand(run(noPump, 900))).toBe(1.5);
  const flooded = run(auto({ ...tripTurbine(tripBoiler(runningPlant(0.3))), water: 1 }), 900);
  expect(demand(flooded)).toBe(0);
});

test('in the dark the level controller stops where it is, and picks up when power returns', () => {
  const dark = run(tripTurbine(stopMachine(auto(runningPlant(0.6)), 'backupGenerator')), 1);
  expect(readPlant(dark)).toMatchObject({ stationPowered: false, levelControl: true });
  const later = run(dark, 60);
  expect(demand(later)).toBe(demand(dark));
  expect(demand(run(startMachine(later, 'backupGenerator'), 30))).not.toBe(demand(dark));
});

test('the level controller can be left on through a whole cold start', () => {
  for (const load of [0.3, 0.5]) {
    let p = auto(setAir(coldPlant(), 0.8));
    for (let i = 0; i < 900 * TICKS_PER_SECOND; i++) {
      for (const machine of ['backupGenerator', 'idFan', 'primaryAirFan', 'feedPumpA', 'conveyor', 'feederA', 'feederB'] as const) {
        p = startMachine(p, machine);
      }
      p = setFuel(startPurge(p), load);
      for (const machine of ['oilPump', 'burnerA', 'burnerB'] as const) p = startMachine(p, machine);
      const now = readPlant(p);
      p = setLoad(p, now.steamPressure > 0.7 || now.breakerClosed ? load : 0);
      if (Math.abs(now.turbineSpeed - 1) < 0.03 && Math.abs(now.outOfStep) < 0.05) p = closeBreaker(p);
      p = stepPlant(p);
      expect(readPlant(p).boilerTripped || readPlant(p).turbineTripped).toBe(false);
    }
    expect(readPlant(p).townPower).toBeGreaterThan(0.1);
    expect(readPlant(p).drumLevel).toBeCloseTo(0.5, 1);
  }
});

test('a plant saved while the level controller is working carries on exactly where it stopped', () => {
  const plant = run(setLoad(auto(runningPlant(0.6)), 0.9), 7);
  const loaded = JSON.parse(JSON.stringify(plant)) as Plant;
  expect(run(loaded, 60)).toEqual(run(plant, 60));
});

test('a stopped plant does not wear, and wear stops at worn out', () => {
  expect(readPlant(run(coldPlant(), 600)).wear).toBe(0);
  expect(readPlant(run(runningPlant(1), 3600)).wear).toBe(1);
  expect(readPlant(tripBoiler({ ...runningPlant(1), wear: 0.99 })).wear).toBe(1);
});

test('pressing a trip that has already happened adds no wear', () => {
  for (const trip of [tripBoiler, tripTurbine]) {
    const once = trip(runningPlant(0.6));
    expect(readPlant(trip(once)).wear).toBe(readPlant(once).wear);
  }
});

test('the scripted operator reaches full load from cold and holds it without a trip', () => {
  const shift = runShift(1200);
  expect(shift.townPowered).toBeLessThan(180);
  expect(shift.fullLoad).toBeLessThan(480);
  expect(shift.trips).toBe(0);
  expect(shift.lowestLevel).toBeGreaterThan(0.2);
  expect(shift.highestLevel).toBeLessThan(0.8);
});
