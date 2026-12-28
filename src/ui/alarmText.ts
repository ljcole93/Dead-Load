// What each alarm says, on the board and on the handheld.
import type { Alarm } from '../sim/alarms.ts';

export const ALARM_TEXT: Record<Alarm, string> = {
  boilerTrip: 'Boiler trip',
  feedPumpTripped: 'Feed pump tripped',
  turbineTrip: 'Turbine trip',
  stationPowerLost: 'Station power lost',
  drumLevelCritical: 'Drum level critical',
  drumLevelOffNormal: 'Drum level off normal',
  steamPressureOffNormal: 'Steam pressure off normal',
  fuelNotReachingFurnace: 'Fuel not reaching the furnace',
};

/** Shown in place of a reading while the gauges have no power. */
export const DEAD = '--';

export const percent = (share: number): string => `${Math.round(share * 100)}%`;
