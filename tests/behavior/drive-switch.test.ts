import { describe, expect, test } from 'vitest';
import night from '../../src/data/night.json' with { type: 'json' };
import { breakDown, tripBreaker } from '../../src/sim/casualties.ts';
import { IDLE, jobsAt, startJob, stepJobs } from '../../src/sim/jobs.ts';
import { type Motor, type Plant, readPlant, runningPlant, startMachine, stepPlant, stopMachine } from '../../src/sim/plant.ts';
import { press, SWITCHES } from '../../src/ui/boardActions.ts';
import { blackOut } from '../../src/ui/testPlant.ts';

const MOTORS: Partial<Record<Motor, string>> = { feedPumpA: 'Feed pump A', feedPumpB: 'Feed pump B', primaryAirFan: 'Primary air fan', idFan: 'ID fan' };
const EACH = Object.keys(MOTORS) as Motor[];
const KINDS = [
  { trip: breakDown, where: 'controller' },
  { trip: tripBreaker, where: 'breaker' },
] as const;

const after = (plant: Plant, seconds: number): Plant => {
  for (let i = 0; i < seconds * night.ticksPerSecond; i++) plant = stepPlant(plant);
  return plant;
};
const running = (motor: Motor): Plant => startMachine(runningPlant(0.6), motor);
const isRunning = (plant: Plant, motor: Motor): boolean => readPlant(plant).running[motor];
/** What the drive offers, by each job's first word. */
const offered = (plant: Plant, motor: Motor): string[] => jobsAt(`${MOTORS[motor]} controller`, plant).map((job) => job.label.split(' ')[0]!);

/** Works a job at a place through to the end, which the plant has to allow. */
function work(plant: Plant, place: string, first: string): Plant {
  const job = jobsAt(place, plant).find((found) => found.label.startsWith(first));
  expect(job, `${first} at ${place}`).toBeDefined();
  const started = startJob(IDLE, plant, job!);
  expect(started.reason).toBeUndefined();
  let { hands, plant: now } = started;
  while (hands.busy) ({ hands, plant: now } = stepJobs(hands, now));
  return now;
}
const atDrive = (plant: Plant, motor: Motor, first: string): Plant => work(plant, `${MOTORS[motor]} controller`, first);

/** Presses its button at the board. */
const board = (plant: Plant, motor: Motor) => press(plant, SWITCHES[motor].press(readPlant(plant)));
const button = (plant: Plant, motor: Motor): string => SWITCHES[motor].state(readPlant(plant));

describe('A pump or a fan that has tripped has to be started at its drive after its reset, as the board can’t start it until then. Starting or stopping at a drive leaves its switch in local, and the board can neither start nor stop that motor until the switch is turned back to remote there.', () => {
  test.each(EACH)('%s: reset it, start it at its drive, turn the switch back', (motor) => {
    for (const { trip, where } of KINDS) {
      let plant = work(trip(running(motor), motor), `${MOTORS[motor]} ${where}`, 'Reset');
      expect(offered(plant, motor)).toEqual(['Start']);

      const refused = board(plant, motor);
      expect(refused.reason).toMatch(/at its drive/);
      expect(refused.plant).toBe(plant);

      plant = atDrive(plant, motor, 'Start');
      expect(isRunning(plant, motor)).toBe(true);
      expect(offered(plant, motor)).toEqual(['Stop', 'Switch']);
      // Neither way, while it is in local.
      for (const held of [plant, atDrive(plant, motor, 'Stop')]) {
        expect(button(held, motor)).toMatch(/local/);
        const pressed = board(held, motor);
        expect(pressed.reason).toMatch(/REMOTE at its drive/);
        expect(pressed.plant).toBe(held);
      }

      plant = atDrive(plant, motor, 'Switch');
      expect(offered(plant, motor)).toEqual(['Stop']);
      expect(button(plant, motor)).not.toMatch(/local/);
      plant = board(plant, motor).plant;
      expect(isRunning(plant, motor)).toBe(false);
      // The block is gone with it, so the board starts it again.
      expect(isRunning(board(plant, motor).plant, motor)).toBe(true);
    }
  });

  test.each(EACH)('%s that stopped for any other reason starts from the board', (motor) => {
    const byHand = stopMachine(running(motor), motor);
    const blackout = startMachine(after(blackOut(running(motor)), 5), 'backupGenerator');
    for (const plant of [byHand, blackout]) {
      // A fan needs the ID fan drawing before it starts.
      const ready = motor === 'primaryAirFan' ? startMachine(plant, 'idFan') : plant;
      expect(isRunning(board(ready, motor).plant, motor)).toBe(true);
    }
  });

  test('the primary air fan that the ID fan took down starts from the board', () => {
    const down = after(stopMachine(runningPlant(0.6), 'idFan'), 1);
    expect(isRunning(down, 'primaryAirFan')).toBe(false);
    expect(isRunning(board(startMachine(down, 'idFan'), 'primaryAirFan').plant, 'primaryAirFan')).toBe(true);
  });

  test.each(EACH)('a trip stops %s in local too', (motor) => {
    const local = atDrive(atDrive(running(motor), motor, 'Stop'), motor, 'Start');
    for (const { trip } of KINDS) {
      const tripped = trip(local, motor);
      expect(isRunning(tripped, motor)).toBe(false);
      expect(offered(tripped, motor)).toEqual(['Reset']);
    }
  });
});
