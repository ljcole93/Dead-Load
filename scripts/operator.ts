// A scripted operator who brings the plant up from cold and runs it at full
// load. It goes by the gauges and presses one thing at a time, like a player at
// the board. With casualties on, it walks out to fix them and presses nothing
// until it is back. A motor that tripped it also starts at its drive, and then
// gives back to the board.
import { createSchedule, EQUIPMENT, fix, resetBreaker, type Schedule, stepCasualties, whyNotFix } from '../src/sim/casualties.ts';
import {
  closeBreaker,
  coldPlant,
  type Machine,
  type Motor,
  MOTORS,
  motorTripped,
  type Plant,
  readPlant,
  resetBoiler,
  resetTurbine,
  setAir,
  setFeedwater,
  setFuel,
  setLevelControl,
  setLoad,
  startAtDrive,
  startMachine,
  startPurge,
  stepPlant,
  stopMachine,
  switchToRemote,
  whyNot,
} from '../src/sim/plant.ts';
import { TICKS_PER_SECOND } from '../src/sim/world.ts';
import { press as pressButton, SWITCHES } from '../src/ui/boardActions.ts';

const SECONDS_BETWEEN_PRESSES = 2;
/** To walk to a casualty and fix it, and then to walk back. */
const SECONDS_OUT = 20;
const SECONDS_BACK = 15;
/** More again for a tripped breaker: the controller’s lamp is dark, so it is about 17 m on to the switchgear, and a second reset. */
const SECONDS_TO_BREAKER = 15;
/** And from the switchgear back to the drive, to start it there. */
const SECONDS_BACK_TO_DRIVE = 10;
/** Start at a drive, then the switch back to REMOTE. */
const SECONDS_AT_DRIVE = 3;
/** How finely it moves a control. */
const STEP = 0.05;
/** Fuel for warming the boiler, and enough air to purge and to burn it. */
const WARMING_FUEL = 0.5;
const WARMING_AIR = 0.6;

const inSteps = (value: number): number => Math.min(1, Math.max(0, Math.round(value / STEP) * STEP));

/** The ID fan first, as no other starts without it. */
const START_UP: Machine[] = ['backupGenerator', 'idFan', 'primaryAirFan', 'conveyor', 'secondaryAirFan', 'fgrFan'];
const LIGHTING: Machine[] = ['oilPump', 'burnerA', 'burnerB'];

/** Its button at the board, which starts a stopped machine, if the board can. */
const board = (p: Plant, machine: keyof typeof SWITCHES & Machine): Plant => pressButton(p, SWITCHES[machine].press(readPlant(p))).plant;
/** Any machine from the board. The generator has no button there that it goes by. */
const start = (p: Plant, machine: Machine): Plant => (machine === 'backupGenerator' ? startMachine(p, machine) : board(p, machine));

/** At a motor's drive: start it there if the board may not, then hand it back to the board. */
const atDrive = (p: Plant, motor: Motor): Plant => switchToRemote(p.startAtDriveDue[motor] ? startAtDrive(p, motor) : p, motor);
/** Whether there is any call to walk out to a drive. */
const owed = (p: Plant, motor: Motor): boolean =>
  !motorTripped(p, motor) && (p.startAtDriveDue[motor] ? !whyNot(p, motor) : p.inLocal[motor]);

/** What to press before walking out to a casualty, or no change if nothing is that urgent. */
function pressFirst(p: Plant): Plant {
  const now = readPlant(p);
  // A feeder that turns with no fuel has a plugged chute, which can't be cleared until it stops.
  if (now.running.feederA && now.feederFlow.feederA === 0 && now.feederFlow.feederB > 0) return stopMachine(p, 'feederA');
  if (now.running.feederB && now.feederFlow.feederB === 0 && now.feederFlow.feederA > 0) return stopMachine(p, 'feederB');
  if (now.fireLit && !now.running.feedPumpA && !now.running.feedPumpB) return startFeedPump(p);
  // After a trip, hold on to the heat and don't flood the drum.
  if (!now.fireLit && now.loadDemand > 0) return setLoad(p, 0);
  const refill = now.drumLevel < 0.3 ? 0.5 : 0;
  return !now.fireLit && now.feedwaterDemand !== refill ? setFeedwater(p, refill) : p;
}

function startFeedPump(p: Plant): Plant {
  const a = board(p, 'feedPumpA');
  return a === p ? board(p, 'feedPumpB') : a;
}

/** From a trip or from cold to wood on the bed: purge, warm the bed if it needs it, then feed it. */
function light(p: Plant): Plant {
  const now = readPlant(p);
  if (now.boilerTripped && !whyNot(p, 'resetBoiler')) return resetBoiler(p);
  if (now.airDemand !== WARMING_AIR) return setAir(p, WARMING_AIR);
  if (!now.fireLit && now.purgeProgress < 1) return startPurge(p);
  if (now.fuelDemand !== WARMING_FUEL) return setFuel(p, WARMING_FUEL);
  if (!whyNot(p, 'feederA')) return startMachine(p, 'feederA');
  const cold = LIGHTING.find((machine) => !now.running[machine]);
  return cold ? startMachine(p, cold) : p;
}

/** The next press, or no change if there is nothing to do. The breaker is timed separately. */
function press(p: Plant): Plant {
  const now = readPlant(p);
  const stopped = START_UP.find((machine) => !now.running[machine]);
  if (stopped) return start(p, stopped);
  if (!now.running.feedPumpA && !now.running.feedPumpB) return startFeedPump(p);
  // A pump just started at its drive leaves two running, and one is enough.
  if (now.running.feedPumpA && now.running.feedPumpB) return board(p, 'feedPumpB');
  if (now.turbineTripped && !whyNot(p, 'resetTurbine')) return resetTurbine(p);
  if (!now.running.feederA) return light(p);
  if (!now.running.feederB) return startMachine(p, 'feederB');
  if (!now.breakerClosed) {
    if (now.fuelDemand !== WARMING_FUEL) return setFuel(p, WARMING_FUEL);
    return now.steamPressure > 0.7 ? setLoad(p, 0.2) : p;
  }
  // Fuel follows the load, with a bit more or less to bring pressure back to
  // normal. Air goes up before it and comes down after it, and more than this
  // only carries heat up the stack. There is always enough fuel to keep the fire in.
  const fuel = inSteps(Math.max(0.1, now.loadDemand + 2 * (1 - now.steamPressure)));
  const air = inSteps(fuel * 0.9);
  if (fuel > now.fuelDemand) return now.airDemand < air ? setAir(p, air) : setFuel(p, fuel);
  if (fuel < now.fuelDemand) return setFuel(p, fuel);
  if (now.airDemand !== air) return setAir(p, air);
  if (now.levelControl && now.loadDemand === 1) return p;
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
  casualties: number;
  lowestLevel: number;
  highestLevel: number;
  wear: number;
  powerSent: number;
}

/** One shift of this many seconds, starting cold and dark. It has casualties only if it has a seed. */
export function runShift(seconds: number, seed?: number): Shift {
  let p = coldPlant();
  let schedule: Schedule | undefined = seed === undefined ? undefined : createSchedule(seed, p);
  /** Ticks until it is back at the board, and what it went out to fix. */
  let away = 0;
  let job: ((p: Plant) => Plant) | undefined;
  const shift = { townPowered: Infinity, fullLoad: Infinity, trips: 0, casualties: 0, lowestLevel: 1, highestLevel: 0 };
  for (let tick = 1; tick <= seconds * TICKS_PER_SECOND; tick++) {
    if (away > 0) {
      away--;
      if (job && away <= SECONDS_BACK * TICKS_PER_SECOND) {
        p = job(p);
        job = undefined;
      }
    } else if (tick % (SECONDS_BETWEEN_PRESSES * TICKS_PER_SECOND) === 0) {
      const first = pressFirst(p);
      const broken = first === p ? EQUIPMENT.find((equipment) => !whyNotFix(first, equipment)) : undefined;
      const breaker = first === p ? MOTORS.find((motor) => p.motorBreakerTripped[motor]) : undefined;
      const drive = first === p ? MOTORS.find((motor) => owed(p, motor)) : undefined;
      const motor = breaker ?? MOTORS.find((m) => m === broken) ?? drive;
      let seconds = SECONDS_OUT + SECONDS_BACK;
      if (broken) job = (at) => fix(at, broken);
      else if (breaker) {
        job = (at) => resetBreaker(at, breaker);
        seconds += SECONDS_TO_BREAKER + SECONDS_BACK_TO_DRIVE;
      } else job = drive ? (at) => at : undefined;
      // A motor's reset takes it to the drive, so it is started there on the same walk.
      if (job && motor) {
        const reset = job;
        job = (at) => atDrive(reset(at), motor);
        seconds += SECONDS_AT_DRIVE;
      }
      if (job) away = seconds * TICKS_PER_SECOND;
      else p = first === p ? press(p) : first;
    }
    const before = readPlant(p);
    if (away === 0 && Math.abs(before.turbineSpeed - 1) < 0.03 && Math.abs(before.outOfStep) < 0.05) p = closeBreaker(p);
    if (schedule) {
      const struck = stepCasualties(schedule, p);
      shift.casualties += Number(struck.plant !== p);
      ({ schedule, plant: p } = struck);
    }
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
