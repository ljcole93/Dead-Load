import { expect, test } from 'vitest';
import night from '../../src/data/night.json' with { type: 'json' };
import {
  closeBreaker,
  coldPlant,
  type Machine,
  type Plant,
  type Readings,
  readPlant,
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

/** Everything that runs on the station's supply. */
const POWERED: Machine[] = ['primaryAirFan', 'idFan', 'feedPumpA', 'feedPumpB', 'conveyor', 'feederA', 'feederB'];

const level = (p: Plant): number => readPlant(p).drumLevel;

/** The plant at every tick of this many seconds, starting with the one given. */
function run(plant: Plant, seconds: number): Plant[] {
  const seen = [plant];
  for (let i = 0; i < seconds * night.ticksPerSecond; i++) seen.push((plant = stepPlant(plant)));
  return seen;
}
const after = (plant: Plant, seconds: number): Plant => run(plant, seconds).at(-1)!;

/** Refused with some words for the player, and the plant is left just as it was. */
function expectRefused(p: Plant, step: Step, action: (p: Plant) => Plant): void {
  expect(whyNot(p, step), step).toMatch(/\w/);
  expect(action(p), step).toEqual(p);
}

test('With the plant off and no backup power, the station goes dark and needs a black start.', () => {
  // Either one is enough to keep the station alive: the backup generator or the plant.
  const backedUp = after(tripTurbine(tripBoiler(runningPlant(0.6))), 60);
  expect(readPlant(backedUp)).toMatchObject({ stationPowered: true, running: { primaryAirFan: true, idFan: true } });
  const alone = after(stopMachine(runningPlant(0.6), 'backupGenerator'), 60);
  expect(readPlant(alone)).toMatchObject({ stationPowered: true, running: { primaryAirFan: true, idFan: true } });

  // With no backup, losing the turbine is instant.
  expect(readPlant(tripTurbine(alone)).stationPowered).toBe(false);
  // Losing the fire takes until the steam runs low. Feedwater is cut, so a full
  // drum doesn't trip the turbine first.
  const noFire = setFeedwater(tripBoiler(alone), 0);
  expect(readPlant(after(noFire, 5)).stationPowered).toBe(true);
  const steamGone = after(noFire, 300);
  expect(readPlant(steamGone).turbineTripped).toBe(false);

  for (const dark of [after(tripTurbine(alone), 60), steamGone]) {
    expect(readPlant(dark)).toMatchObject({ stationPowered: false, airFlow: 0, feedwaterFlow: 0, fireLit: false, townPower: 0 });
    for (const machine of POWERED) expect(readPlant(dark).running[machine], machine).toBe(false);

    // Nothing comes back by itself, or can be started without the backup generator.
    const later = after(dark, 60);
    expect(readPlant(later).stationPowered).toBe(false);
    for (const machine of POWERED) expectRefused(later, machine, (p) => startMachine(p, machine));
    expectRefused(later, 'closeBreaker', closeBreaker);

    // With it running, the rest still waits for the player to start it.
    const live = after(startMachine(later, 'backupGenerator'), 10);
    expect(readPlant(live).stationPowered).toBe(true);
    for (const machine of POWERED) expect(readPlant(live).running[machine], machine).toBe(false);
    let started = live;
    for (const machine of ['idFan', 'primaryAirFan', 'feedPumpA'] satisfies Machine[]) {
      started = startMachine(started, machine);
      expect(readPlant(after(started, 1)).running[machine], machine).toBe(true);
    }
  }
});

/** Each part of a cold start, in order, and how the gauges show that it is done. */
const PARTS: { name: string; done: (now: Readings) => boolean }[] = [
  { name: 'backup generator', done: (now) => now.stationPowered },
  { name: 'fans and feed pump', done: ({ running }) => running.primaryAirFan && running.idFan && running.feedPumpA },
  { name: 'purge', done: (now) => now.purgeProgress === 1 },
  { name: 'fire', done: (now) => now.fireLit },
  { name: 'pressure', done: (now) => now.steamPressure > VISIBLE },
  { name: 'turbine', done: (now) => Math.abs(now.turbineSpeed - 1) < VISIBLE },
  { name: 'breaker', done: (now) => now.breakerClosed },
  { name: 'town', done: (now) => now.townPower > VISIBLE },
];

/** What the operator does for each part. Some have more than one job, and every job matters. */
const JOBS: { part: string; job: string; press: (p: Plant) => Plant }[] = [
  { part: 'backup generator', job: 'start it', press: (p) => startMachine(p, 'backupGenerator') },
  { part: 'fans and feed pump', job: 'air fan', press: (p) => startMachine(p, 'primaryAirFan') },
  { part: 'fans and feed pump', job: 'exhaust fan', press: (p) => startMachine(p, 'idFan') },
  { part: 'fans and feed pump', job: 'feed pump', press: (p) => startMachine(p, 'feedPumpA') },
  { part: 'purge', job: 'start it', press: startPurge },
  { part: 'fire', job: 'oil pump', press: (p) => startMachine(p, 'oilPump') },
  { part: 'fire', job: 'burner', press: (p) => startMachine(p, 'burnerA') },
  { part: 'pressure', job: 'feed the fire', press: (p) => startMachine(startMachine(p, 'feederA'), 'feederB') },
  { part: 'turbine', job: 'raise the load', press: (p) => setLoad(p, 0.3) },
  { part: 'breaker', job: 'close it in step', press: closeWhenInStep },
];

function closeWhenInStep(p: Plant): Plant {
  const now = readPlant(p);
  return Math.abs(now.turbineSpeed - 1) < 0.03 && Math.abs(now.outOfStep) < 0.05 ? closeBreaker(p) : p;
}

/**
 * Five minutes from cold and dark with an operator who presses everything, every
 * tick, last job first. Only the plant can put the parts in order. Gives the tick
 * at which each part was first done, or Infinity.
 */
function coldStart(without?: (typeof JOBS)[number]): number[] {
  const firstDone = PARTS.map(() => Infinity);
  let p = setFuel(setAir(coldPlant(), 0.8), 0.5);
  for (let tick = 0; tick < 300 * night.ticksPerSecond; tick++) {
    for (const job of [...JOBS].reverse()) if (job !== without) p = job.press(p);
    p = stepPlant(startMachine(setFeedwater(p, readPlant(p).steamFlow), 'conveyor'));
    const now = readPlant(p);
    PARTS.forEach((part, i) => {
      if (part.done(now)) firstDone[i] = Math.min(firstDone[i]!, tick);
    });
  }
  return firstDone;
}

test('From cold and dark, the plant only comes back in order: backup generator, fans and feed pump, purge, fire, pressure, turbine, breaker, town.', () => {
  const cold = coldPlant();
  expect(readPlant(cold)).toMatchObject({ stationPowered: false, fireLit: false, steamPressure: 0, turbineSpeed: 0, breakerClosed: false });
  for (const machine of POWERED) expectRefused(cold, machine, (p) => startMachine(p, machine));
  expectRefused(cold, 'startPurge', startPurge);
  expectRefused(cold, 'burnerA', (p) => startMachine(p, 'burnerA'));
  expectRefused(cold, 'closeBreaker', closeBreaker);

  // Each part gets done, and only after the one before it.
  const order = coldStart();
  order.forEach((tick, i) => {
    expect(tick, PARTS[i]!.name).toBeLessThan(Infinity);
    if (i > 0) expect(tick, PARTS[i]!.name).toBeGreaterThan(order[i - 1]!);
  });

  // Leave out any one job, and nothing after it ever happens.
  for (const job of JOBS) {
    const firstDone = coldStart(job);
    const missed = PARTS.findIndex((part) => part.name === job.part);
    PARTS.slice(missed + 1).forEach((part, i) => {
      expect(firstDone[missed + 1 + i], `${part.name} without: ${job.part}, ${job.job}`).toBe(Infinity);
    });
  }

  // A turbine that isn't turning can't be connected.
  const still = after(startMachine(cold, 'backupGenerator'), 5);
  expect(readPlant(closeBreaker(still)).breakerClosed).toBe(false);
});

test('Water swells as the boiler warms, so drum level climbs on its own during a cold start.', () => {
  let ready = startMachine(setAir(coldPlant(), 0.8), 'backupGenerator');
  for (const machine of ['idFan', 'primaryAirFan', 'feedPumpA'] satisfies Machine[]) ready = startMachine(ready, machine);
  const purged = after(startPurge(after(ready, 15)), 30);
  // The burners warm the bed until it will light wood.
  const warmed = after(startMachine(startMachine(startMachine(purged, 'oilPump'), 'burnerA'), 'burnerB'), 45);
  const lit = setFuel(startMachine(startMachine(warmed, 'feederA'), 'feederB'), 0.3);
  expect(readPlant(lit).fireLit).toBe(true);

  // The feedwater valve stays shut the whole time, so no water is added.
  const warming = run(lit, 90);
  for (const p of warming) {
    expect(readPlant(p).feedwaterFlow).toBe(0);
    expect(level(p)).toBeGreaterThan(level(lit) - VISIBLE / 3);
  }
  const warm = warming.at(-1)!;
  const halfWay = warming[45 * night.ticksPerSecond]!;
  expect(level(halfWay)).toBeGreaterThan(level(lit) + VISIBLE);
  expect(level(warm)).toBeGreaterThan(level(halfWay));

  // It was only swelling: once the boiler is cold again, the level is back where it was.
  const cooled = after(tripBoiler(warm), 1800);
  expect(level(cooled)).toBeLessThan(level(warm) - VISIBLE);
  expect(Math.abs(level(cooled) - level(lit))).toBeLessThan(VISIBLE);
});
