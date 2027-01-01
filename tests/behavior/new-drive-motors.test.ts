import { describe, expect, test } from 'vitest';
import night from '../../src/data/night.json' with { type: 'json' };
import { breakDown, createSchedule, EQUIPMENT, stepCasualties, tripBreaker } from '../../src/sim/casualties.ts';
import { IDLE, jobsAt, startJob, stepJobs } from '../../src/sim/jobs.ts';
import { type Motor, type Plant, readPlant, runningPlant, stepPlant } from '../../src/sim/plant.ts';
import { press, SWITCHES } from '../../src/ui/boardActions.ts';

const MOTORS = { secondaryAirFan: 'Secondary air fan', fgrFan: 'FGR fan', feederA: 'Fuel feeder A', feederB: 'Fuel feeder B' } satisfies Partial<Record<Motor, string>>;
type New = keyof typeof MOTORS;
const EACH = Object.keys(MOTORS) as New[];
const KINDS = [
  { trip: breakDown, where: 'controller' },
  { trip: tripBreaker, where: 'breaker' },
] as const;
/** Enough of a change to notice on a phone. */
const VISIBLE = 0.05;

const after = (plant: Plant, seconds: number): Plant => {
  for (let i = 0; i < seconds * night.ticksPerSecond; i++) plant = stepPlant(plant);
  return plant;
};

/** Works the job at a place whose label starts this way through to the end. */
function work(plant: Plant, place: string, first: string): Plant {
  const job = jobsAt(place, plant).find((found) => found.label.startsWith(first));
  expect(job, `${first} at ${place}`).toBeDefined();
  const started = startJob(IDLE, plant, job!);
  expect(started.reason).toBeUndefined();
  let { hands, plant: now } = started;
  while (hands.busy) ({ hands, plant: now } = stepJobs(hands, now));
  return now;
}

/** Reset where it tripped, started at its drive, and the switch turned back for the board. */
function putRight(plant: Plant, motor: New, where: 'controller' | 'breaker'): Plant {
  let now = work(plant, `${MOTORS[motor]} ${where}`, 'Reset');
  expect(press(now, SWITCHES[motor].press(readPlant(now))).reason).toMatch(/at its drive/);
  now = work(now, `${MOTORS[motor]} controller`, 'Start');
  return work(now, `${MOTORS[motor]} controller`, 'Switch');
}

describe('Secondary air fan trips: a big fire smokes and loses heat. Nothing else trips. Reset it, at the drive by it or at its breaker, start it at its drive, turn the switch back to REMOTE.', () => {
  test.each(KINDS)('stopped, then put right at its $where', ({ trip, where }) => {
    const before = after(runningPlant(1), 60);
    const struck = after(trip(before, 'secondaryAirFan'), 60);
    expect(readPlant(struck).running.secondaryAirFan).toBe(false);
    expect(readPlant(struck).smoke).toBeGreaterThan(readPlant(before).smoke + VISIBLE);
    expect(readPlant(struck).furnaceHeat).toBeLessThan(readPlant(before).furnaceHeat - VISIBLE);
    expect(readPlant(struck).boilerTripped).toBe(false);
    const saved = after(putRight(struck, 'secondaryAirFan', where), 60);
    expect(readPlant(saved).running.secondaryAirFan).toBe(true);
    expect(readPlant(saved).smoke).toBeLessThan(VISIBLE);
  });
});

describe('FGR fan trips: oxygen and bed temperature climb. Nothing else trips. Reset it, at the drive by it or at its breaker, start it at its drive, turn the switch back to REMOTE.', () => {
  test.each(KINDS)('stopped, then put right at its $where', ({ trip, where }) => {
    const before = after(runningPlant(1), 60);
    const struck = after(trip(before, 'fgrFan'), 120);
    expect(readPlant(struck).running.fgrFan).toBe(false);
    expect(readPlant(struck).oxygen).toBeGreaterThan(readPlant(before).oxygen);
    expect(readPlant(struck).bedTemp).toBeGreaterThan(readPlant(before).bedTemp);
    expect(readPlant(struck).boilerTripped).toBe(false);
    const saved = after(putRight(struck, 'fgrFan', where), 120);
    expect(readPlant(saved).bedTemp).toBeLessThan(readPlant(struck).bedTemp);
  });
});

describe('Fuel feeder trips: that feeder stops, less fuel reaches the fire and pressure sags. Reset it, at the drive by it or at its breaker in the motor control center, start it at its drive, turn the switch back to REMOTE.', () => {
  test.each([...KINDS.map((kind) => ({ ...kind, feeder: 'feederA' as const })), ...KINDS.map((kind) => ({ ...kind, feeder: 'feederB' as const }))])('$feeder stopped, then put right at its $where', ({ trip, where, feeder }) => {
    const before = after(runningPlant(1), 60);
    const struck = after(trip(before, feeder), 60);
    expect(readPlant(struck).running[feeder]).toBe(false);
    expect(readPlant(struck).fuelFlow).toBeLessThan(readPlant(before).fuelFlow - VISIBLE);
    expect(readPlant(struck).steamPressure).toBeLessThan(readPlant(before).steamPressure - VISIBLE);
    const saved = after(putRight(struck, feeder, where), 60);
    expect(readPlant(saved).fuelFlow).toBeCloseTo(readPlant(before).fuelFlow);
  });
});

test('the new motors stop both ways by themselves, one at a time', () => {
  const plant = runningPlant(1);
  const found = new Set<string>();
  for (let seed = 1; seed <= 200; seed++) {
    let schedule = createSchedule(seed, plant);
    for (;;) {
      const next = stepCasualties(schedule, plant);
      schedule = next.schedule;
      if (next.plant === plant) continue;
      const now = readPlant(next.plant);
      for (const motor of EACH) {
        if (now.motorBreakerTripped[motor]) found.add(`breaker ${motor}`);
        if (EQUIPMENT.includes(motor) && next.plant.broken[motor]) found.add(`overload ${motor}`);
      }
      break;
    }
  }
  expect([...found].sort()).toEqual(EACH.flatMap((motor) => [`breaker ${motor}`, `overload ${motor}`]).sort());
});
