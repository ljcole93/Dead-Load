// Casualties: what goes wrong in the plant, how it is put right, and when it
// strikes. What each one does to the plant is worked out in plant.ts.
import data from '../data/casualties.json' with { type: 'json' };
import night from '../data/night.json' with { type: 'json' };
import { type Equipment, type Plant, readPlant } from './plant.ts';
import { nextRandom } from './rng.ts';

/** Each casualty, as the equipment it can strike. */
const CASUALTIES: readonly (readonly Equipment[])[] = [
  ['feedPumpA', 'feedPumpB'],
  ['feedwaterValve'],
  ['chuteA', 'chuteB'],
  ['airFan', 'exhaustFan'],
];

export const EQUIPMENT: readonly Equipment[] = CASUALTIES.flat();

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

/** Trips a pump or a fan, sticks the valve or plugs a chute. Again changes nothing. */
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
      return { ...p, broken, running: { ...p.running, [equipment]: false } };
  }
}

/**
 * Why this can't be put right just now, in words for the player, or nothing if
 * it can. It never takes power, so there is always a way back.
 */
export function whyNotFix(p: Plant, equipment: Equipment): string | undefined {
  if (!p.broken[equipment]) return 'Nothing is wrong with it.';
  if (equipment === 'chuteA' && p.running.feederA) return 'Stop feeder A first.';
  if (equipment === 'chuteB' && p.running.feederB) return 'Stop feeder B first.';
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
  const place = places?.[Math.floor(where.value * places.length)];
  return { schedule: nextWait(where.state, now.wear), plant: place ? breakDown(p, place) : p };
}
