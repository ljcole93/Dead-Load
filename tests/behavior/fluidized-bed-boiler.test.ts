import { expect, test } from 'vitest';
import night from '../../src/data/night.json' with { type: 'json' };
import plant from '../../src/data/plant.json' with { type: 'json' };
import {
  coldPlant,
  type Machine,
  type Plant,
  readPlant,
  runningPlant,
  setAir,
  setFgr,
  setFuel,
  startMachine,
  startPurge,
  stepPlant,
  stopMachine,
  tripBoiler,
  whyNot,
} from '../../src/sim/plant.ts';

/** The smallest change on a gauge that a player would notice on a phone. */
const VISIBLE = 0.03;
/** And the smallest change in bed temperature, in °F. */
const WARMER = 50;

function run(p: Plant, seconds: number): Plant {
  for (let i = 0; i < seconds * night.ticksPerSecond; i++) p = stepPlant(p);
  return p;
}
const start = (p: Plant, ...machines: Machine[]): Plant => machines.reduce(startMachine, p);

/** Cold, with the backup generator, both fans a fire needs and a feed pump running, and the furnace purged. */
function purged(): Plant {
  const ready = start(setAir(coldPlant(), 0.6), 'backupGenerator', 'idFan', 'primaryAirFan', 'feedPumpA');
  return run(startPurge(run(ready, 10)), 15);
}
/** Lights both burners, waits for the bed and puts wood on it. */
function lightUp(p: Plant): Plant {
  const warm = run(start(p, 'oilPump', 'burnerA', 'burnerB'), 45);
  return run(start(setFuel(warm, 0.5), 'conveyor', 'feederA', 'feederB'), 20);
}

test('The ID fan holds the furnace draft. If it stops, the primary and secondary fans stop, the fuel stops and the boiler trips. It has to run before the other fans can start.', () => {
  const before = runningPlant(0.6);
  expect(readPlant(before).draft).toBeLessThan(0);
  const after = run(stopMachine(before, 'idFan'), 10);
  expect(readPlant(after)).toMatchObject({
    draft: 0,
    boilerTripped: true,
    fireLit: false,
    fuelFlow: 0,
    running: { primaryAirFan: false, secondaryAirFan: false, fgrFan: false },
  });
  expect(readPlant(after).secondaryFlow).toBeLessThan(VISIBLE);
  for (const fan of ['primaryAirFan', 'secondaryAirFan', 'fgrFan'] as const) {
    expect(whyNot(after, fan), fan).toMatch(/draft/);
    expect(startMachine(after, fan), fan).toBe(after);
    expect(readPlant(start(after, 'idFan', fan)).running[fan], fan).toBe(true);
  }
});

test('Primary air fluidizes the bed. If its fan stops, the bed slumps and the boiler trips.', () => {
  const after = readPlant(run(stopMachine(runningPlant(0.6), 'primaryAirFan'), 10));
  expect(after).toMatchObject({ boilerTripped: true, fireLit: false, fuelFlow: 0, running: { idFan: true } });
  expect(after.airFlow).toBeLessThan(VISIBLE);
});

test('Secondary air burns off the gas above the bed. Without it a big fire smokes and loses heat, but nothing trips.', () => {
  for (const load of [0.6, 1]) {
    const before = runningPlant(load);
    const after = run(stopMachine(before, 'secondaryAirFan'), 30);
    expect(readPlant(after).smoke).toBeGreaterThan(VISIBLE);
    expect(readPlant(after).furnaceHeat).toBeLessThan(readPlant(before).furnaceHeat - VISIBLE);
    expect(readPlant(after)).toMatchObject({ boilerTripped: false, fireLit: true });
  }
});

test('Recirculated flue gas takes oxygen from the bed and cools it. Too much starves the fire. If it stops, oxygen and bed temperature climb with no trip, and a bed that hot wears the boiler faster.', () => {
  const before = runningPlant(0.7);
  const now = readPlant(before);
  const more = readPlant(run(setFgr(before, now.fgrDemand + 0.15), 60));
  expect(more.oxygen).toBeLessThan(now.oxygen - 0.01);
  expect(more.bedTemp).toBeLessThan(now.bedTemp - WARMER);
  expect(more.smoke).toBeLessThan(VISIBLE / 3);

  const tooMuch = readPlant(run(setFgr(before, 1), 60));
  expect(tooMuch.oxygen).toBeLessThan(0.005);
  expect(tooMuch.smoke).toBeGreaterThan(VISIBLE);
  expect(tooMuch.furnaceHeat).toBeLessThan(now.furnaceHeat - VISIBLE);

  const stopped = run(stopMachine(before, 'fgrFan'), 120);
  expect(readPlant(stopped).oxygen).toBeGreaterThan(now.oxygen + 0.01);
  expect(readPlant(stopped).bedTemp).toBeGreaterThan(plant.hotBed);
  expect(readPlant(stopped)).toMatchObject({ boilerTripped: false, fireLit: true });
  expect(readPlant(stopped).wear).toBeGreaterThan(readPlant(run(before, 120)).wear + 0.01);
});

test('The startup burners warm the bed on diesel, and need draft, a purge and oil. Wood only lights once the bed is hot enough, and then the burners go off.', () => {
  const ready = start(purged(), 'oilPump');
  const refused: [Plant, RegExp][] = [
    [start(coldPlant(), 'backupGenerator'), /draft/],
    [start(coldPlant(), 'backupGenerator', 'idFan', 'primaryAirFan', 'oilPump'), /purge/],
    [purged(), /oil pump/],
    [{ ...ready, diesel: 0 }, /diesel/],
  ];
  for (const [p, why] of refused) {
    expect(whyNot(p, 'burnerA')).toMatch(why);
    expect(startMachine(p, 'burnerA')).toBe(p);
  }

  const lit = start(ready, 'burnerA');
  expect(readPlant(lit).fireLit).toBe(true);
  for (const feeder of ['feederA', 'feederB'] as const) {
    expect(whyNot(lit, feeder)).toMatch(/too cold/);
    expect(startMachine(lit, feeder)).toBe(lit);
  }
  const warmed = run(lit, 90);
  expect(readPlant(warmed).bedTemp).toBeGreaterThanOrEqual(plant.woodLights);
  expect(readPlant(warmed).diesel).toBeLessThan(readPlant(lit).diesel - VISIBLE);
  // The burners alone make no steam.
  expect(readPlant(warmed).steamPressure).toBeLessThan(VISIBLE);

  const wood = run(start(setFuel(warmed, 0.5), 'conveyor', 'feederA'), 30);
  expect(readPlant(wood)).toMatchObject({ fireLit: true, running: { burnerA: false, burnerB: false } });
  expect(readPlant(wood).bedTemp).toBeGreaterThan(plant.woodLights + WARMER);
});

test('The bed stays hot for a while after a trip, so wood can go back on with no burner.', () => {
  const tripped = tripBoiler(runningPlant(0.6));
  /** Resets, purges and feeds, with no burner. */
  const feed = (p: Plant): Plant => start(run(startPurge(start(p, 'idFan', 'primaryAirFan')), 15), 'feederA');
  const soon = feed({ ...run(tripped, 60), boilerTripped: false });
  expect(readPlant(soon)).toMatchObject({ fireLit: true, running: { feederA: true, burnerA: false } });
  const late = feed({ ...run(tripped, 300), boilerTripped: false });
  expect(readPlant(late).bedTemp).toBeLessThan(plant.woodLights);
  expect(readPlant(late)).toMatchObject({ fireLit: false, running: { feederA: false } });
});

test('The burners and the backup generator burn diesel from one tank, and both stop when it is empty. A normal night leaves plenty, and one with several cold starts can run it dry.', () => {
  const normal = readPlant(run(lightUp(purged()), night.nightSeconds));
  expect(normal.diesel).toBeGreaterThan(0.5);
  expect(normal.diesel).toBeLessThan(0.8);

  let p = lightUp(purged());
  for (let starts = 1; starts < 4; starts++) {
    // Tripped, and left until the bed is cold again.
    p = run(tripBoiler(p), 600);
    p = run(startPurge({ ...p, boilerTripped: false }), 15);
    p = lightUp(p);
  }
  expect(readPlant(p).diesel).toBe(0);
  expect(readPlant(p).running).toMatchObject({ backupGenerator: false, burnerA: false, burnerB: false });
  for (const machine of ['backupGenerator', 'burnerA'] as const) {
    expect(whyNot({ ...p, boilerTripped: false }, machine), machine).toMatch(/diesel|power/);
    expect(readPlant(startMachine(p, machine)).running[machine], machine).toBe(false);
  }
});
