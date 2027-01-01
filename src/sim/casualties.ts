// Casualties: what goes wrong in the plant, how it is put right, and when it
// strikes. What each one does to the plant is worked out in plant.ts.
import data from '../data/casualties.json' with { type: 'json' };
import night from '../data/night.json' with { type: 'json' };
import { type Equipment, type Motor, MOTORS, type Plant, readPlant } from './plant.ts';
import { nextRandom } from './rng.ts';

/** Each casualty, as the equipment it can strike. */
const CASUALTIES: readonly (readonly Equipment[])[] = [
  ['feedPumpA', 'feedPumpB'],
  ['feedwaterValve'],
  ['chuteA', 'chuteB', 'feederA', 'feederB'],
  ['primaryAirFan', 'idFan', 'secondaryAirFan', 'fgrFan'],
];

export const EQUIPMENT: readonly Equipment[] = CASUALTIES.flat();

const isMotor = (equipment: Equipment): equipment is Motor => (MOTORS as readonly Equipment[]).includes(equipment);

/** After a trip of either kind, only its drive can start it the first time. */
const startDue = (p: Plant, motor: Motor): Plant['startAtDriveDue'] => ({ ...p.startAtDriveDue, [motor]: true });

/** Stops a pump or a fan by its breaker rather than its overload. Again changes nothing. */
export function tripBreaker(p: Plant, motor: Motor): Plant {
  if (p.motorBreakerTripped[motor]) return p;
  const motorBreakerTripped = { ...p.motorBreakerTripped, [motor]: true };
  return { ...p, motorBreakerTripped, running: { ...p.running, [motor]: false }, startAtDriveDue: startDue(p, motor) };
}

/** Puts a motor's breaker back on. One that hasn't tripped is left as it is. */
export const resetBreaker = (p: Plant, motor: Motor): Plant =>
  p.motorBreakerTripped[motor] ? { ...p, motorBreakerTripped: { ...p.motorBreakerTripped, [motor]: false } } : p;

/** Only a machine that is running can fail. */
function canFail(p: Plant, equipment: Equipment): boolean {
  if (p.broken[equipment]) return false;
  switch (equipment) {
    case 'feedwaterValve':
      return true;
    case 'chuteA':
      return p.running.feederA;
    case 'chuteB':
      return p.running.feederB;
    default:
      return p.running[equipment];
  }
}

/** Trips a pump's or a fan's overload, sticks the valve or plugs a chute. Again changes nothing. */
export function breakDown(p: Plant, equipment: Equipment): Plant {
  if (p.broken[equipment]) return p;
  const broken = { ...p.broken, [equipment]: true };
  switch (equipment) {
    case 'feedwaterValve':
      // It slips partly shut as it sticks, so there is always something to notice.
      return { ...p, broken, feedwaterValve: p.feedwaterValve * data.valveSticksAt };
    case 'chuteA':
    case 'chuteB':
      return { ...p, broken };
    default:
      return { ...p, broken, running: { ...p.running, [equipment]: false }, startAtDriveDue: startDue(p, equipment) };
  }
}

/**
 * Why this can't be put right just now, in words for the player, or nothing if
 * it can. It never takes power, so there is always a way back.
 */
export function whyNotFix(p: Plant, equipment: Equipment): string | undefined {
  if (!p.broken[equipment]) return 'Nothing is wrong with it.';
  if (equipment === 'chuteA' && p.running.feederA) return 'Stop feeder A first, at its drive or the board.';
  if (equipment === 'chuteB' && p.running.feederB) return 'Stop feeder B first, at its drive or the board.';
  return undefined;
}

/** Resets, frees or clears it. A machine then waits to be started, like any other. */
export const fix = (p: Plant, equipment: Equipment): Plant =>
  whyNotFix(p, equipment) ? p : { ...p, broken: { ...p.broken, [equipment]: false } };

/** When the next casualty strikes. Plain data, so it can be saved. */
export interface Schedule {
  rng: number;
  ticksLeft: number;
}

/** A worn plant gets the shorter waits, and a fresh one the longer. */
function nextWait(rng: number, wear: number): Schedule {
  const roll = nextRandom(rng);
  const sooner = ((roll.value + wear) / 2) * (data.longestGapSeconds - data.shortestGapSeconds);
  return { rng: roll.state, ticksLeft: Math.round((data.longestGapSeconds - sooner) * night.ticksPerSecond) };
}

export const createSchedule = (seed: number, p: Plant): Schedule => nextWait(seed | 0, readPlant(p).wear);

/**
 * Counts down by exactly one tick, and strikes at the end of the wait. The clock
 * stops while there is no fire or the breaker is open, so a restart is left in
 * peace. It doesn't stop for a casualty that is being ignored.
 */
export function stepCasualties(schedule: Schedule, p: Plant): { schedule: Schedule; plant: Plant } {
  const now = readPlant(p);
  if (!now.fireLit || !now.breakerClosed) return { schedule, plant: p };
  if (schedule.ticksLeft > 1) return { schedule: { ...schedule, ticksLeft: schedule.ticksLeft - 1 }, plant: p };
  // Every casualty that could strike is as likely as the next, however many places it has.
  const possible = CASUALTIES.map((places) => places.filter((place) => canFail(p, place))).filter((places) => places.length > 0);
  const which = nextRandom(schedule.rng);
  const where = nextRandom(which.state);
  const places = possible[Math.floor(which.value * possible.length)];
  const at = where.value * (places?.length ?? 0);
  const place = places?.[Math.floor(at)];
  const next = nextWait(where.state, now.wear);
  if (!place) return { schedule: next, plant: p };
  // What is left of that roll says which way a motor stops, so it takes no roll of
  // its own and a seed's night keeps the same breakdowns at the same times.
  const breaker = isMotor(place) && at % 1 < data.breakerShare;
  return { schedule: next, plant: breaker ? tripBreaker(p, place) : breakDown(p, place) };
}
