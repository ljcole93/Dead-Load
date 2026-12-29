import { expect, test } from 'vitest';
import { breakDown, EQUIPMENT, fix } from '../../src/sim/casualties.ts';
import {
  closeBreaker,
  coldPlant,
  type Plant,
  readPlant,
  resetBoiler,
  resetTurbine,
  runningPlant,
  setAir,
  setFeedwater,
  setFuel,
  setLevelControl,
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
import { nextRandom } from '../../src/sim/rng.ts';
import { TICKS_PER_SECOND } from '../../src/sim/world.ts';

function run(plant: Plant, seconds: number): Plant {
  for (let i = 0; i < seconds * TICKS_PER_SECOND; i++) plant = stepPlant(plant);
  return plant;
}

/** Seconds until this is true, or Infinity if it isn't within half an hour. */
function secondsUntil(plant: Plant, done: (p: Plant) => boolean, act = (p: Plant): Plant => p): number {
  for (let ticks = 0; ticks < 1800 * TICKS_PER_SECOND; ticks++) {
    if (done(plant)) return ticks / TICKS_PER_SECOND;
    plant = stepPlant(act(plant));
  }
  return Infinity;
}

const boilerTripped = (p: Plant): boolean => readPlant(p).boilerTripped;
const turbineTripped = (p: Plant): boolean => readPlant(p).turbineTripped;
const backInService = (p: Plant): boolean => readPlant(p).fireLit && readPlant(p).townPower > 0.03;

const burners = (p: Plant): Plant => startMachine(startMachine(startMachine(p, 'oilPump'), 'burnerA'), 'burnerB');

/** Fixes everything, presses every step as soon as the plant allows it, and keeps the drum level steady. */
function operate(p: Plant): Plant {
  const now = readPlant(p);
  if (p.broken.chuteA) p = stopMachine(p, 'feederA');
  if (p.broken.chuteB) p = stopMachine(p, 'feederB');
  for (const equipment of EQUIPMENT) p = fix(p, equipment);
  // The backup generator goes first, or the rest are refused.
  for (const machine of ['backupGenerator', 'idFan', 'primaryAirFan', 'feedPumpA', 'conveyor'] as const) {
    p = startMachine(p, machine);
  }
  p = burners(startPurge(setAir(resetTurbine(resetBoiler(p)), 0.8)));
  p = setFuel(startMachine(startMachine(p, 'feederA'), 'feederB'), 0.5);
  p = setFeedwater(p, now.steamFlow + 4 * (0.5 - now.drumLevel));
  p = setLoad(p, now.steamPressure > 0.7 ? 0.3 : 0);
  const inStep = Math.abs(now.turbineSpeed - 1) < 0.03 && Math.abs(now.outOfStep) < 0.05;
  return inStep ? closeBreaker(p) : p;
}

/** Every step that can be refused, and what pressing it does. */
const STEPS: Record<Step, (p: Plant) => Plant> = {
  primaryAirFan: (p) => startMachine(p, 'primaryAirFan'),
  idFan: (p) => startMachine(p, 'idFan'),
  secondaryAirFan: (p) => startMachine(p, 'secondaryAirFan'),
  fgrFan: (p) => startMachine(p, 'fgrFan'),
  oilPump: (p) => startMachine(p, 'oilPump'),
  burnerA: (p) => startMachine(p, 'burnerA'),
  burnerB: (p) => startMachine(p, 'burnerB'),
  feedPumpA: (p) => startMachine(p, 'feedPumpA'),
  feedPumpB: (p) => startMachine(p, 'feedPumpB'),
  conveyor: (p) => startMachine(p, 'conveyor'),
  feederA: (p) => startMachine(p, 'feederA'),
  feederB: (p) => startMachine(p, 'feederB'),
  backupGenerator: (p) => startMachine(p, 'backupGenerator'),
  setFuel: (p) => setFuel(p, 0.7),
  setLoad: (p) => setLoad(p, 0.7),
  startPurge,
  closeBreaker,
  resetBoiler,
  resetTurbine,
};
const MISTAKES: ((p: Plant) => Plant)[] = [
  tripBoiler,
  tripTurbine,
  (p) => setFeedwater(p, 0),
  (p) => setFeedwater(p, 1.5),
  (p) => setLevelControl(p, true),
  (p) => setAir(p, 0),
  (p) => setAir(p, 1),
  (p) => stopMachine(p, 'primaryAirFan'),
  (p) => stopMachine(p, 'idFan'),
  (p) => stopMachine(p, 'oilPump'),
  (p) => stopMachine(p, 'feedPumpA'),
  (p) => stopMachine(p, 'feederB'),
  (p) => stopMachine(p, 'conveyor'),
  (p) => stopMachine(p, 'backupGenerator'),
  ...EQUIPMENT.map((equipment) => (p: Plant): Plant => breakDown(p, equipment)),
];

/** The plant after each of this many random presses, a few seconds apart. */
function mash(seed: number, presses: number): Plant[] {
  const steps = Object.values(STEPS);
  const choices = [...steps, ...MISTAKES];
  const seen: Plant[] = [];
  let plant = runningPlant(0.6);
  for (let i = 0, rng = seed; i < presses; i++) {
    const roll = nextRandom(rng);
    rng = roll.state;
    plant = run(choices[Math.floor(roll.value * choices.length)]!(plant), 5);
    seen.push(plant);
  }
  return seen;
}

test('a steady plant never trips at any load', () => {
  for (const load of [0, 0.1, 0.5, 1]) {
    expect(readPlant(run(runningPlant(load), 600))).toMatchObject({ boilerTripped: false, turbineTripped: false });
  }
});

test('losing all feedwater leaves at least 45 seconds before the boiler trips', () => {
  for (const load of [0.3, 0.6, 1]) {
    const seconds = secondsUntil(setFeedwater(runningPlant(load), 0), boilerTripped);
    expect(seconds).toBeGreaterThanOrEqual(45);
    expect(seconds).toBeLessThan(300);
  }
});

test('a big load change trips nothing if fuel, air and feedwater follow it', () => {
  for (const [from, to] of [[0.3, 1], [1, 0.3]] as const) {
    const change = setFeedwater(setFuel(setAir(setLoad(runningPlant(from), to), 1), to), to);
    expect(secondsUntil(change, (p) => boilerTripped(p) || turbineTripped(p))).toBeGreaterThan(120);
  }
});

test('a tripped boiler takes no fuel until it is reset, purged and lit', () => {
  const tripped = tripBoiler(runningPlant(0.6));
  expect(readPlant(tripped)).toMatchObject({ fuelDemand: 0, running: { feederA: false, feederB: false } });
  // The purge can run while the trip is still there, so no time is wasted.
  const purged = run(startPurge(tripped), 15);
  expect(readPlant(purged).purgeProgress).toBe(1);
  expect(readPlant(burners(purged)).fireLit).toBe(false);
  const pushed = run(startMachine(setFuel(purged, 1), 'feederA'), 10);
  expect(readPlant(pushed)).toMatchObject({ fireLit: false, fuelFlow: 0 });
  expect(readPlant(burners(resetBoiler(purged))).fireLit).toBe(true);
});

test('a trip on one side leaves the other side alone', () => {
  expect(readPlant(tripBoiler(runningPlant(0.6)))).toMatchObject({ turbineTripped: false, breakerClosed: true });
  expect(readPlant(tripTurbine(runningPlant(0.6)))).toMatchObject({ boilerTripped: false, fireLit: true });
});

test('a flooded drum trips the turbine again if it is reset and left', () => {
  const flooded = setFeedwater(runningPlant(0.4), 1);
  let trips = 0;
  let last = false;
  secondsUntil(flooded, (p) => {
    if (turbineTripped(p) && !last) trips++;
    last = turbineTripped(p);
    return trips === 2;
  }, resetTurbine);
  expect(trips).toBe(2);
});

test("an overspeed trip can't be reset until the turbine slows", () => {
  const racing = tripTurbine({ ...runningPlant(0.6), turbineSpeed: 1.2 });
  expect(whyNot(racing, 'resetTurbine')).toMatch(/too fast/);
  expect(resetTurbine(racing)).toBe(racing);
  const slower = run(racing, 15);
  expect(readPlant(resetTurbine(slower)).turbineTripped).toBe(false);
  // The load stayed at zero, so the turbine doesn't take off by itself.
  expect(readPlant(run(resetTurbine(slower), 10)).turbineSpeed).toBeLessThan(readPlant(slower).turbineSpeed);
});

test('a boiler with no fire cools slowly, and keeps its heat for a few minutes', () => {
  const out = tripTurbine(tripBoiler(runningPlant(0.5)));
  const pressureAfter = (minutes: number): number => readPlant(run(out, minutes * 60)).steamPressure;
  expect(pressureAfter(1)).toBeGreaterThan(0.8);
  expect(pressureAfter(5)).toBeLessThan(0.6);
  expect(pressureAfter(30)).toBeLessThan(0.02);
});

test('a quick operator is back within a minute while hot, and within three from cold', () => {
  const out = setFeedwater(tripTurbine(tripBoiler(runningPlant(0.6))), 0);
  expect(secondsUntil(run(out, 30), backInService, operate)).toBeLessThan(60);
  expect(secondsUntil(run(out, 3600), backInService, operate)).toBeLessThan(180);
  // Dark as well, which adds the backup generator, the fans and the feed pump.
  expect(secondsUntil(coldPlant(), backInService, operate)).toBeLessThan(180);
});

test('a refused step changes nothing, whatever state the plant is in', () => {
  const refusals = new Set<string>();
  for (let seed = 1; seed <= 20; seed++) {
    for (const plant of mash(seed, 60)) {
      for (const [step, press] of Object.entries(STEPS) as [Step, (p: Plant) => Plant][]) {
        const reason = whyNot(plant, step);
        if (reason === undefined) continue;
        refusals.add(`${step}: ${reason}`);
        expect(press(plant), `${step}: ${reason}`).toBe(plant);
      }
    }
  }
  // Enough of the reasons came up for this to mean something.
  expect(refusals.size).toBeGreaterThanOrEqual(15);
});

test('no run of mistakes and casualties is a dead end', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const wrecked = mash(seed, 60).at(-1)!;
    expect(secondsUntil(wrecked, backInService, operate), `seed ${seed}`).toBeLessThan(600);
  }
  // The two worst cases: the drum full to the top, and empty.
  for (const feedwater of [1.5, 0]) {
    const left = run(setFeedwater(tripBoiler(runningPlant(0.6)), feedwater), 1200);
    expect(secondsUntil(left, backInService, operate)).toBeLessThan(600);
  }
});
