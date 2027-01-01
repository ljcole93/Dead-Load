import { describe, expect, test } from 'vitest';
import night from '../../src/data/night.json' with { type: 'json' };
import { acknowledge, type Alarms, NO_ALARMS, readAlarm, stepAlarms } from '../../src/sim/alarms.ts';
import { breakDown, createSchedule, EQUIPMENT, stepCasualties, tripBreaker } from '../../src/sim/casualties.ts';
import { IDLE, jobsAt, lookAt, startJob, stepJobs, WORKPLACES } from '../../src/sim/jobs.ts';
import { type Motor, type Plant, readPlant, runningPlant, startMachine, stepPlant, stopMachine, whyNot } from '../../src/sim/plant.ts';
import { press, SWITCHES } from '../../src/ui/boardActions.ts';
import { blackOut } from '../../src/ui/testPlant.ts';
import { overloadLit } from '../../src/world/signs.ts';

const MOTORS: Record<Motor, string> = { feedPumpA: 'Feed pump A', feedPumpB: 'Feed pump B', primaryAirFan: 'Primary air fan', idFan: 'ID fan', secondaryAirFan: 'Secondary air fan', fgrFan: 'FGR fan', feederA: 'Fuel feeder A', feederB: 'Fuel feeder B' };
const EACH = Object.keys(MOTORS) as Motor[];
/** Each kind of trip, and where it is put right. */
const KINDS = [
  { trip: breakDown, right: 'controller', wrong: 'breaker' },
  { trip: tripBreaker, right: 'breaker', wrong: 'controller' },
] as const;

const after = (plant: Plant, seconds: number): Plant => {
  for (let i = 0; i < seconds * night.ticksPerSecond; i++) plant = stepPlant(plant);
  return plant;
};
/** A running plant with this motor running too. */
const running = (motor: Motor): Plant => startMachine(runningPlant(0.6), motor);

/** What there is to press at a place to reset this motor. */
function resetAt(plant: Plant, motor: Motor, where: 'controller' | 'breaker') {
  const jobs = jobsAt(`${MOTORS[motor]} ${where}`, plant);
  expect(jobs, `${where} of ${motor}`).toHaveLength(1);
  return jobs[0]!;
}

/** Works a reset through to the end, which the plant has to allow and say nothing about. */
function reset(plant: Plant, motor: Motor, where: 'controller' | 'breaker'): Plant {
  const job = resetAt(plant, motor, where);
  const started = startJob(IDLE, plant, job);
  expect(started.reason).toBeUndefined();
  let { hands, plant: now } = started;
  for (let ticks = 0; hands.busy && ticks < 600 * night.ticksPerSecond; ticks++) {
    const worked = stepJobs(hands, now);
    expect(worked.reason).toBeUndefined();
    ({ hands, plant: now } = worked);
  }
  expect(hands.busy).toBeUndefined();
  // It starts from the beginning next time, whether or not it did any good.
  expect(hands.done[job.id]).toBeUndefined();
  return now;
}

/** Everything written anywhere: at each place in the plant, on its buttons, on the board and in the alarms. */
function words(plant: Plant, alarms: Alarms) {
  const now = readPlant(plant);
  // The two readings behind the lamp and the handle, which are there to be seen and never written.
  const { overloadTripped, motorBreakerTripped, ...gauges } = now;
  return {
    places: WORKPLACES.map((place) => [place, lookAt(place, plant), jobsAt(place, plant).map((job) => [job.label, job.ticks, job.whyNot(plant)])]),
    refusals: EACH.map((motor) => whyNot(plant, motor)),
    board: Object.values(SWITCHES).map((s) => [s.label(now), s.state(now), press(plant, s.press(now)).reason]),
    alarms,
    gauges,
  };
}

describe('A feed pump or a fan can also stop because its breaker tripped. Only resetting the breaker, at its door in the switchgear, lets it start again. Resetting the overload at its controller does nothing then, and the other way round, and no alarm or words say which it was.', () => {
  test.each(EACH)('%s starts again only when the right one is reset', (motor) => {
    for (const { trip, right, wrong } of KINDS) {
      const tripped = trip(running(motor), motor);
      expect(readPlant(tripped).running[motor]).toBe(false);
      expect(startMachine(tripped, motor)).toBe(tripped);
      // Both are offered, under the same words and taking as long.
      const [a, b] = [resetAt(tripped, motor, 'controller'), resetAt(tripped, motor, 'breaker')];
      expect([a.label, a.ticks]).toEqual([b.label, b.ticks]);

      const tried = reset(tripped, motor, wrong);
      expect(tried).toEqual(tripped);
      expect(whyNot(tried, motor)).toBeDefined();

      const fixed = reset(tripped, motor, right);
      expect(readPlant(fixed).running[motor]).toBe(false);
      expect(readPlant(startMachine(fixed, motor)).running[motor]).toBe(true);
      expect([jobsAt(`${MOTORS[motor]} controller`, fixed).map((job) => job.label.split(' ')[0]), jobsAt(`${MOTORS[motor]} breaker`, fixed)]).toEqual([['Start'], []]);
    }
  });

  test.each(EACH)('only the lamp and the handle tell how %s stopped, with power or without', (motor) => {
    // Started or not, then left, then blacked out.
    const moments: ((p: Plant) => Plant)[] = [(p) => p, (p) => startMachine(p, motor), (p) => after(p, 5), (p) => after(blackOut(p), 5)];
    let [overload, breaker] = KINDS.map(({ trip }) => trip(running(motor), motor)) as [Plant, Plant];
    let [heard, seen] = [NO_ALARMS, NO_ALARMS];
    for (const moment of moments) {
      [overload, breaker] = [moment(overload), moment(breaker)];
      [heard, seen] = [stepAlarms(heard, readPlant(overload)), stepAlarms(seen, readPlant(breaker))];
      expect(words(breaker, seen)).toEqual(words(overload, heard));
      const [a, b] = [readPlant(overload), readPlant(breaker)];
      expect(overloadLit(a, motor)).toBe(a.stationPowered);
      expect(overloadLit(b, motor)).toBe(false);
      expect([a.motorBreakerTripped[motor], b.motorBreakerTripped[motor]]).toEqual([false, true]);
    }
  });

  test.each(['feedPumpA', 'feedPumpB'] as const)('the amber alarm stays lit until the right one is reset for %s', (motor) => {
    for (const { trip, right, wrong } of KINDS) {
      let plant = trip(running(motor), motor);
      let alarms = NO_ALARMS;
      const look = (next: Plant): boolean => {
        plant = next;
        // Acknowledged, so that only the pump itself keeps it lit.
        alarms = acknowledge(stepAlarms(alarms, readPlant(plant)));
        return readAlarm(alarms, 'feedPumpTripped').lit;
      };
      expect(look(plant)).toBe(true);
      expect(look(reset(plant, motor, wrong))).toBe(true);
      expect(look(stopMachine(plant, motor))).toBe(true);
      expect(look(reset(plant, motor, right))).toBe(false);
    }
  });

  test('pumps and fans stop both ways by themselves, one at a time, and a seed always gives the same night', () => {
    /** The first few things to go wrong, on a plant held just as it is. */
    function strikes(seed: number): string[] {
      const plant = startMachine(runningPlant(1), 'feedPumpB');
      const found: string[] = [];
      let schedule = createSchedule(seed, plant);
      for (let ticks = 0; found.length < 6 && ticks < 7200 * night.ticksPerSecond; ticks++) {
        const next = stepCasualties(schedule, plant);
        schedule = next.schedule;
        if (next.plant === plant) continue;
        const now = readPlant(next.plant);
        const overloads = EQUIPMENT.filter((e) => next.plant.broken[e]).map((e) => `overload ${e}`);
        const breakers = EACH.filter((m) => now.motorBreakerTripped[m]).map((m) => `breaker ${m}`);
        expect(overloads.length + breakers.length).toBe(1);
        found.push(...overloads, ...breakers);
      }
      return found;
    }
    const nights = Array.from({ length: 40 }, (_, i) => strikes(i + 1));
    nights.forEach((found, i) => expect(strikes(i + 1)).toEqual(found));
    const all = new Set(nights.flat());
    for (const motor of EACH) expect([...all]).toEqual(expect.arrayContaining([`overload ${motor}`, `breaker ${motor}`]));
  });
});
