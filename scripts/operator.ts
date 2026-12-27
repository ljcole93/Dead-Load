// A scripted operator who brings the plant up from cold and runs it at full
// load. It goes by the gauges and presses one thing at a time, like a player at
// the board, but it never has to walk anywhere.
import {
  closeBreaker,
  coldPlant,
  lightFire,
  type Machine,
  type Plant,
  readPlant,
  setAir,
  setFeedwater,
  setFuel,
  setLevelControl,
  setLoad,
  startMachine,
  startPurge,
  stepPlant,
} from '../src/sim/plant.ts';
import { TICKS_PER_SECOND } from '../src/sim/world.ts';

const SECONDS_BETWEEN_PRESSES = 2;
/** How finely it moves a control. */
const STEP = 0.05;
/** Fuel for warming the boiler, and enough air to purge and to burn it. */
const WARMING_FUEL = 0.5;
const WARMING_AIR = 0.6;

const inSteps = (value: number): number => Math.min(1, Math.max(0, Math.round(value / STEP) * STEP));

const START_UP: Machine[] = ['backupGenerator', 'airFan', 'exhaustFan', 'feedPumpA', 'conveyor'];

/** The next press, or no change if there is nothing to do. The breaker is timed separately. */
function press(p: Plant): Plant {
  const now = readPlant(p);
  const stopped = START_UP.find((machine) => !now.running[machine]);
  if (stopped) return startMachine(p, stopped);
  if (!now.fireLit) {
    if (now.airDemand !== WARMING_AIR) return setAir(p, WARMING_AIR);
    return now.purgeProgress < 1 ? startPurge(p) : lightFire(p);
  }
  if (!now.running.feederA) return startMachine(p, 'feederA');
  if (!now.running.feederB) return startMachine(p, 'feederB');
  if (!now.breakerClosed) {
    if (now.fuelDemand !== WARMING_FUEL) return setFuel(p, WARMING_FUEL);
    return now.steamPressure > 0.7 ? setLoad(p, 0.2) : p;
  }
  // Fuel follows the load, with a bit more or less to bring pressure back to
  // normal. Air goes up before it and comes down after it, and more than this
  // only carries heat up the stack.
  const fuel = inSteps(now.loadDemand + 2 * (1 - now.steamPressure));
  const air = inSteps(fuel * 0.9);
  if (fuel > now.fuelDemand) return now.airDemand < air ? setAir(p, air) : setFuel(p, fuel);
  if (fuel < now.fuelDemand) return setFuel(p, fuel);
  if (now.airDemand !== air) return setAir(p, air);
  if (now.levelControl) return p;
  // Feedwater follows the steam by hand on the way up, because the level
  // controller is too slow for it. At full load the controller takes over.
  const feedwater = inSteps(now.steamFlow + 0.5 - now.drumLevel);
  if (now.feedwaterDemand !== feedwater) return setFeedwater(p, feedwater);
  if (now.steamPressure < 0.95) return p;
  return now.loadDemand < 1 ? setLoad(p, inSteps(now.loadDemand + STEP)) : setLevelControl(p, true);
}

export interface Shift {
  /** Seconds from cold and dark, or Infinity if it never happened. */
  townPowered: number;
  fullLoad: number;
  trips: number;
  lowestLevel: number;
  highestLevel: number;
  wear: number;
  powerSent: number;
}

/** One shift of this many seconds, starting cold and dark. */
export function runShift(seconds: number): Shift {
  let p = coldPlant();
  const shift = { townPowered: Infinity, fullLoad: Infinity, trips: 0, lowestLevel: 1, highestLevel: 0 };
  for (let tick = 1; tick <= seconds * TICKS_PER_SECOND; tick++) {
    if (tick % (SECONDS_BETWEEN_PRESSES * TICKS_PER_SECOND) === 0) p = press(p);
    const before = readPlant(p);
    if (Math.abs(before.turbineSpeed - 1) < 0.03 && Math.abs(before.outOfStep) < 0.05) p = closeBreaker(p);
    p = stepPlant(p);
    const now = readPlant(p);
    if (now.townPower > 0) shift.townPowered = Math.min(shift.townPowered, tick / TICKS_PER_SECOND);
    if (now.generatorOutput > 0.99) shift.fullLoad = Math.min(shift.fullLoad, tick / TICKS_PER_SECOND);
    shift.trips += Number(now.boilerTripped && !before.boilerTripped) + Number(now.turbineTripped && !before.turbineTripped);
    shift.lowestLevel = Math.min(shift.lowestLevel, now.drumLevel);
    shift.highestLevel = Math.max(shift.highestLevel, now.drumLevel);
  }
  const { wear, powerSent } = readPlant(p);
  return { ...shift, wear, powerSent };
}
