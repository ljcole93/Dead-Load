// The alarms: which are lit, which are still sounding and which came first in a
// trip. They only watch the plant's readings and never change the plant.
import data from '../data/alarms.json' with { type: 'json' };
import plant from '../data/plant.json' with { type: 'json' };
import type { Readings } from './plant.ts';

export type Alarm =
  | 'drumLevelCritical'
  | 'turbineTrip'
  | 'stationPowerLost'
  | 'boilerTrip'
  | 'feedPumpTripped'
  | 'drumLevelOffNormal'
  | 'steamPressureOffNormal'
  | 'fuelNotReachingFurnace';

/**
 * Red means act now. When several come on the same tick, the one higher up came
 * first, because each of these can set off the ones below it.
 */
export const RED_ALARMS: readonly Alarm[] = ['drumLevelCritical', 'turbineTrip', 'stationPowerLost', 'boilerTrip'];
/** Amber means find out why. */
export const AMBER_ALARMS: readonly Alarm[] = [
  'feedPumpTripped',
  'drumLevelOffNormal',
  'steamPressureOffNormal',
  'fuelNotReachingFurnace',
];

export interface LitAlarm {
  alarm: Alarm;
  /** Until someone acknowledges it, even if the problem goes away by itself. */
  sounding: boolean;
  /** The problem is still there. */
  present: boolean;
  /** How many machines have this problem, for an alarm that more than one can raise. */
  count?: number;
}

/** Plain data, so it can be saved. */
export interface Alarms {
  /** Oldest first. One whose problem comes back counts as new. */
  lit: readonly LitAlarm[];
  /** The first alarm in a trip. It stays marked until the trip is reset, lit or not. */
  first: Alarm | undefined;
}

export const NO_ALARMS: Alarms = { lit: [], first: undefined };

const findLit = (alarms: Alarms, alarm: Alarm): LitAlarm | undefined => alarms.lit.find((a) => a.alarm === alarm);

export function readAlarm(alarms: Alarms, alarm: Alarm): { lit: boolean; sounding: boolean; first: boolean } {
  const lit = findLit(alarms, alarm);
  return { lit: lit !== undefined, sounding: lit?.sounding ?? false, first: alarms.first === alarm };
}

export const newestAlarm = (alarms: Alarms): Alarm | undefined => alarms.lit.at(-1)?.alarm;

/** Each feed pump trips by itself, and the second is news even while the first is still lit. */
function machinesWith(alarm: Alarm, now: Readings): number | undefined {
  return alarm === 'feedPumpTripped' ? Object.values(now.feedPumpTripped).filter(Boolean).length : undefined;
}

function isPresent(alarm: Alarm, now: Readings, before: Alarms): boolean {
  // Once on, it takes a bit more than the limit to clear it, so a reading that
  // hovers there doesn't set it off over and over.
  const wasPresent = findLit(before, alarm)?.present ?? false;
  const beyond = (offBy: number, limit: number, clearsBy: number): boolean => offBy > limit - (wasPresent ? clearsBy : 0);
  const levelOffBy = Math.abs(now.drumLevel - plant.normalLevel);
  switch (alarm) {
    case 'drumLevelCritical':
      return beyond(levelOffBy, data.levelCriticalBy, data.levelClearsBy);
    case 'turbineTrip':
      return now.turbineTripped;
    case 'stationPowerLost':
      return !now.stationPowered;
    case 'boilerTrip':
      return now.boilerTripped;
    case 'feedPumpTripped':
      return machinesWith(alarm, now)! > 0;
    case 'drumLevelOffNormal':
      return beyond(levelOffBy, data.levelOffNormalBy, data.levelClearsBy);
    case 'steamPressureOffNormal': {
      // Low pressure is only a problem once the generator is connected. Before
      // that the boiler is still warming up.
      const offBy = now.breakerClosed ? Math.abs(now.steamPressure - 1) : now.steamPressure - 1;
      return beyond(offBy, data.pressureOffNormalBy, data.pressureClearsBy);
    }
    case 'fuelNotReachingFurnace':
      return now.fuelDemand - now.fuelFlow > data.fuelMissing;
  }
}

/** Call once after every tick of the plant. */
export function stepAlarms(alarms: Alarms, now: Readings): Alarms {
  const kept: LitAlarm[] = [];
  /**
   * One that went away unacknowledged and has come back arrives again, so it
   * can't pass for the older. So does one that another machine has now raised.
   */
  const again = new Set<Alarm>();
  const counted = (alarm: Alarm): { count?: number } => {
    const count = machinesWith(alarm, now);
    return count === undefined ? {} : { count };
  };
  for (const a of alarms.lit) {
    const present = isPresent(a.alarm, now, alarms);
    const more = (machinesWith(a.alarm, now) ?? 0) > (a.count ?? 0);
    if (present && (!a.present || more)) again.add(a.alarm);
    else if (present || a.sounding) kept.push({ ...a, ...counted(a.alarm), present });
  }
  const arrived = [...RED_ALARMS, ...AMBER_ALARMS]
    .filter((alarm) => again.has(alarm) || (!findLit(alarms, alarm) && isPresent(alarm, now, alarms)))
    .map((alarm) => ({ alarm, sounding: true, present: true, ...counted(alarm) }));
  const lit = [...kept, ...arrived];
  // What tripped the plant is always red, so an amber one is never the mark.
  const oldestRed = lit.find((a) => a.present && RED_ALARMS.includes(a.alarm))?.alarm;
  const tripped = now.boilerTripped || now.turbineTripped;
  return { lit, first: tripped ? (alarms.first ?? oldestRed) : undefined };
}

/** Silences everything. Only an alarm whose problem is still there stays lit. */
export const acknowledge = (alarms: Alarms): Alarms => ({
  ...alarms,
  lit: alarms.lit.filter((a) => a.present).map((a) => ({ ...a, sounding: false })),
});
