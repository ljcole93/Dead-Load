// The plant: fuel and air make heat, heat makes steam, and feedwater replaces
// the water that leaves as steam. The steam turns the turbine, and its generator
// powers the station and the town. Every amount is a share: 1 is full flow,
// normal pressure or the supply's speed, and drum and bin levels run from 0,
// empty, to 1, full.
import night from '../data/night.json' with { type: 'json' };
import data from '../data/plant.json' with { type: 'json' };

/** The machines the player can start and stop. */
export type Machine =
  | 'primaryAirFan'
  | 'idFan'
  | 'secondaryAirFan'
  | 'fgrFan'
  | 'oilPump'
  | 'burnerA'
  | 'burnerB'
  | 'feedPumpA'
  | 'feedPumpB'
  | 'conveyor'
  | 'feederA'
  | 'feederB'
  | 'backupGenerator';

/** What can go wrong by itself, each in its own way. A chute is above the feeder with its letter. */
export type Equipment = Motor | 'feedwaterValve' | 'chuteA' | 'chuteB';

/** The machines driven by a motor with a drive of its own, and an overload in it. */
export const MOTORS = ['feedPumpA', 'feedPumpB', 'primaryAirFan', 'idFan', 'secondaryAirFan', 'fgrFan', 'feederA', 'feederB'] as const satisfies readonly Machine[];
export type Motor = (typeof MOTORS)[number];

const eachMotor = <T>(of: (motor: Motor) => T): Readonly<Record<Motor, T>> =>
  Object.fromEntries(MOTORS.map((motor) => [motor, of(motor)])) as Record<Motor, T>;

/** The steps the plant can refuse. A machine's name means starting it. */
export type Step =
  | Machine
  | 'setFuel'
  | 'setLoad'
  | 'startPurge'
  | 'closeBreaker'
  | 'resetBoiler'
  | 'resetTurbine';

/** Plain data, so it can be saved. Look at it through readPlant. */
export interface Plant {
  /** Where the player has set each control. */
  loadDemand: number;
  fuelDemand: number;
  feedwaterDemand: number;
  /** The old level controller is working the feedwater control. */
  levelControl: boolean;
  /** The primary air, which fluidizes the bed. */
  airDemand: number;
  secondaryDemand: number;
  fgrDemand: number;
  running: Readonly<Record<Machine, boolean>>;
  /** Tripped, stuck or plugged, until someone puts it right by hand. */
  broken: Readonly<Record<Equipment, boolean>>;
  /** A motor stopped by its breaker in the switchgear. `broken` is then its overload, so the two are reset apart. */
  motorBreakerTripped: Readonly<Record<Motor, boolean>>;
  /** A drive whose switch is on LOCAL, which only its drive can start or stop. The rest are on REMOTE. */
  inLocal: Readonly<Record<Motor, boolean>>;
  /** A motor that has tripped, either way, and not been started at its drive since. The board can't start it. */
  startAtDriveDue: Readonly<Record<Motor, boolean>>;
  /** Charge left in the batteries. They run down in the dark and refill with the supply. */
  battery: number;
  /** Fuel waiting above the feeders. */
  fuelBin: number;
  /** Primary air coming up through the bed. */
  air: number;
  /** Air over the bed, and gas taken back from after the ID fan. */
  secondaryAir: number;
  fgr: number;
  /** Temperature of the bed in °F. It stays hot long after the fire is out. */
  bed: number;
  /** Diesel left for the burners and the backup generator, out of a full tank. */
  diesel: number;
  /** Ticks of the night so far. After dawn the generator has had its night's diesel. */
  nightTicks: number;
  /** The wood is alight. A burner is a flame too, but shows in `running`. */
  fireLit: boolean;
  boilerTripped: boolean;
  /** Ticks of purge so far. 0 means none has started. */
  purgeTicks: number;
  /** How far open each valve is. They take time to travel. */
  steamValve: number;
  feedwaterValve: number;
  /** The stop valve before the turbine, from 0, shut, to 1. Only its handwheel moves it. */
  isolationValve: number;
  /** The drain under the drum, from 0, shut, to 1. Only its handwheel moves it. */
  boilerDrain: number;
  /** Heat from the fire, and how much of it has reached the water. */
  fire: number;
  heat: number;
  pressure: number;
  /** Water in the drum, as the level it would show at full fire and normal, steady pressure. */
  water: number;
  /** Level added by extra bubbles, or lost with missing ones and with colder water. */
  swell: number;
  /** 1 is the speed that matches the station's supply. */
  turbineSpeed: number;
  /** How far the generator is ahead of the supply, from -0.5 to 0.5 of a turn. */
  outOfStep: number;
  /** Shut while the generator is connected to the station. */
  breakerClosed: boolean;
  turbineTripped: boolean;
  /** Power sent to the town so far, in seconds of full output. */
  powerSent: number;
  /** 0 is freshly repaired and 1 is worn out. It only ever builds up. */
  wear: number;
}

/**
 * What the board, the handheld and the tests can see. The locked tests use
 * these and the actions below: add to them, but never rename or remove one.
 */
export interface Readings {
  loadDemand: number;
  fuelDemand: number;
  feedwaterDemand: number;
  /** The old level controller is working the feedwater control. */
  levelControl: boolean;
  drumLevel: number;
  steamPressure: number;
  /** Steam to the turbine. What the safety valves blow off isn't counted. */
  steamFlow: number;
  /** How far the safety valves are open. They work by themselves. */
  safetyValves: number;
  feedwaterFlow: number;
  /** How far open the steam isolation valve is. */
  isolationValve: number;
  /** How far open the boiler drain is. */
  boilerDrain: number;
  /** A feed pump that has tripped, either way, and hasn't been reset, whether or not the other carries the flow. */
  feedPumpTripped: Readonly<Record<'feedPumpA' | 'feedPumpB', boolean>>;
  /** A motor whose overload has tripped and hasn't been reset at its controller. */
  overloadTripped: Readonly<Record<Motor, boolean>>;
  /** A motor whose breaker has tripped and hasn't been reset at the switchgear. */
  motorBreakerTripped: Readonly<Record<Motor, boolean>>;
  /** A drive whose switch is on LOCAL rather than REMOTE. */
  inLocal: Readonly<Record<Motor, boolean>>;
  /** It has tripped and not been started at its drive since, so the board can't start it. */
  startAtDriveDue: Readonly<Record<Motor, boolean>>;
  airDemand: number;
  airFlow: number;
  secondaryDemand: number;
  secondaryFlow: number;
  fgrDemand: number;
  fgrFlow: number;
  /** In °F. Wood lights from woodLights in the data, and the burners get it there. */
  bedTemp: number;
  /** Oxygen left in the flue gas, as a share of the gas. */
  oxygen: number;
  /** In inches of water. A small negative figure is good, and 0 is none. */
  draft: number;
  diesel: number;
  /** Fuel reaching the furnace, which is less than demand if a feeder stops. */
  fuelFlow: number;
  /** Fuel through each feeder. One that turns with none has a plugged chute above it. */
  feederFlow: Readonly<Record<'feederA' | 'feederB', number>>;
  fuelBinLevel: number;
  /** Heat from the fire. Too little air or too much lowers it. */
  furnaceHeat: number;
  /** Fuel going up the stack unburned. 0 is a clear stack. */
  smoke: number;
  /** There is a flame in the furnace, from the wood or a burner. */
  fireLit: boolean;
  /** Stays true, with no fire or fuel allowed, until the trip is reset. */
  boilerTripped: boolean;
  /** 1 once the furnace is purged and safe to light. */
  purgeProgress: number;
  running: Readonly<Record<Machine, boolean>>;
  /** 1 is the speed that matches the station's supply. */
  turbineSpeed: number;
  /** The matching dial, from -0.5 to 0.5 of a turn. Close the breaker near 0. */
  outOfStep: number;
  breakerClosed: boolean;
  /** Stays true, with no steam allowed, until the trip is reset. */
  turbineTripped: boolean;
  /**
   * How fast each motor's drive turns it, from 0, stopped, to 1, its top speed.
   * Each fan follows its own air or gas demand, the pumps the feedwater demand and the feeders the fuel demand. It is only a
   * reading: the flows go by the controls, as they did before.
   */
  motorSpeed: Readonly<Record<Motor, number>>;
  /**
   * What each feed pump pushes out, ahead of its own check valve, in the same
   * units as steam pressure. A stopped pump shows 0, whatever the other does.
   */
  dischargePressure: Readonly<Record<'feedPumpA' | 'feedPumpB', number>>;
  /** The station's supply is live, from the backup generator or the plant itself. */
  stationPowered: boolean;
  /** Runs the gauges and emergency lamps in the dark. Nothing needs it to start. */
  batteryCharge: number;
  /** False once the station is dark and its batteries are flat too. The board and the handheld then show nothing. */
  gaugesLive: boolean;
  generatorOutput: number;
  /** What the town gets once the station has taken its own share. */
  townPower: number;
  /** Power sent to the town so far, in seconds of full output. */
  powerSent: number;
  /** 0 is freshly repaired and 1 is worn out. */
  wear: number;
}

const PURGE_TICKS = data.purgeSeconds * night.ticksPerSecond;
const NIGHT_TICKS = night.nightSeconds * night.ticksPerSecond;

const share = (value: number): number => Math.min(1, Math.max(0, value));

const NOTHING_BROKEN: Plant['broken'] = {
  feedPumpA: false,
  feedPumpB: false,
  feedwaterValve: false,
  chuteA: false,
  chuteB: false,
  primaryAirFan: false,
  idFan: false,
  secondaryAirFan: false,
  fgrFan: false,
  feederA: false,
  feederB: false,
};

const NO_MOTOR = eachMotor(() => false);

/** Stopped by its overload or its breaker, and so not to be started. */
export const motorTripped = (p: Plant, motor: Motor): boolean => p.broken[motor] || p.motorBreakerTripped[motor];

/**
 * A steady plant at this load, with every control worked by hand and nothing
 * due to go wrong. The locked tests start here, so keep it that way.
 */
export function runningPlant(load: number): Plant {
  const flow = share(load);
  // With no load there is no fire, only a hot boiler that slowly cools.
  const fireLit = flow > data.fireOutBelow;
  const air = goodAir(flow);
  const swell = fireSwell(flow);
  return {
    loadDemand: flow,
    fuelDemand: flow,
    feedwaterDemand: flow,
    levelControl: false,
    airDemand: air,
    secondaryDemand: data.normalSecondary,
    fgrDemand: data.normalFgr,
    running: {
      primaryAirFan: true,
      idFan: true,
      secondaryAirFan: true,
      fgrFan: true,
      oilPump: false,
      burnerA: false,
      burnerB: false,
      feedPumpA: true,
      // The standby. One pump carries the whole flow.
      feedPumpB: false,
      conveyor: true,
      feederA: fireLit,
      feederB: fireLit,
      backupGenerator: true,
    },
    broken: NOTHING_BROKEN,
    motorBreakerTripped: NO_MOTOR,
    inLocal: NO_MOTOR,
    startAtDriveDue: NO_MOTOR,
    battery: 1,
    fuelBin: data.normalBinLevel,
    air,
    secondaryAir: data.normalSecondary,
    fgr: data.normalFgr,
    bed: data.normalBed,
    diesel: 1,
    nightTicks: 0,
    fireLit,
    boilerTripped: false,
    purgeTicks: 0,
    steamValve: flow,
    feedwaterValve: flow,
    isolationValve: 1,
    boilerDrain: 0,
    fire: flow,
    heat: flow,
    pressure: 1,
    water: data.normalLevel - swell,
    swell,
    turbineSpeed: 1,
    outOfStep: 0,
    breakerClosed: true,
    turbineTripped: false,
    powerSent: 0,
    wear: 0,
  };
}

const NOTHING_RUNNING: Plant['running'] = {
  primaryAirFan: false,
  idFan: false,
  secondaryAirFan: false,
  fgrFan: false,
  oilPump: false,
  burnerA: false,
  burnerB: false,
  feedPumpA: false,
  feedPumpB: false,
  conveyor: false,
  feederA: false,
  feederB: false,
  backupGenerator: false,
};

/**
 * Shut down in good order long ago: cold, dark and stopped, with nothing tripped
 * and nothing due to go wrong. Locked tests start here too, so keep it that way.
 */
export function coldPlant(): Plant {
  return {
    ...runningPlant(0),
    running: NOTHING_RUNNING,
    secondaryAir: 0,
    fgr: 0,
    bed: data.coldBed,
    pressure: 0,
    swell: fireSwell(0) + warmSwell(0),
    turbineSpeed: 0,
    breakerClosed: false,
  };
}

/** By itself, a connected turbine has to make at least what the station uses. */
const stationPowered = (p: Plant): boolean =>
  p.running.backupGenerator || (p.breakerClosed && generatorOutput(p) >= data.stationUse);

const feedPumpOn = (p: Plant): boolean => p.running.feedPumpA || p.running.feedPumpB;

/** The ID fan draws the gas out and the primary air fan holds up the bed, so it takes both. */
const fansOn = (p: Plant): boolean => p.running.primaryAirFan && p.running.idFan;

const burners = (p: Plant): number => Number(p.running.burnerA) + Number(p.running.burnerB);
const flame = (p: Plant): boolean => p.fireLit || burners(p) > 0;

/** Everything here is refused in the dark. The breaker is too, in its own words. */
const NEEDS_POWER: ReadonlySet<Step> = new Set<Step>([
  'primaryAirFan',
  'idFan',
  'secondaryAirFan',
  'fgrFan',
  'oilPump',
  'burnerA',
  'burnerB',
  'feedPumpA',
  'feedPumpB',
  'conveyor',
  'feederA',
  'feederB',
  'startPurge',
]);
const NO_POWER = 'The station has no power. Start the backup generator.';
// None of these names a fan: after a trip the player finds out which from the board.
const NO_DRAFT = 'The furnace has no draft. Get the gas moving out of it first.';
const FANS_DOWN = 'The furnace has no draft, or no air under the bed. Check the fans.';
const TRIPPED = 'The boiler has tripped. Reset it first.';
const UNPURGED = 'The furnace needs a full purge first.';
const NO_DIESEL = 'There is no diesel left.';

// What trips the plant. A trip can't be reset while its cause is still there, so
// the trips and their resets both look here.

const drumLevel = (p: Plant): number => share(p.water + p.swell);

function boilerTripCause(p: Plant): string | undefined {
  // Losing power or a fan trips a lit boiler. One with no fire has nothing to trip.
  const canTrip = flame(p) || p.boilerTripped;
  if (canTrip && !stationPowered(p)) return NO_POWER;
  if (canTrip && !fansOn(p)) return FANS_DOWN;
  if (drumLevel(p) <= data.lowLevelTrip) return 'Drum level is too low. Add feedwater.';
  return undefined;
}

function turbineTripCause(p: Plant): string | undefined {
  if (drumLevel(p) >= data.highLevelTrip) return 'Drum level is too high. Cut feedwater.';
  if (p.turbineSpeed > data.overspeedTrip) return 'The turbine is spinning too fast. Wait for it to slow down.';
  return undefined;
}

/**
 * Why the plant would refuse this step right now, in words for the player, or
 * nothing if it would go ahead. A refused action changes nothing.
 */
export function whyNot(p: Plant, step: Step): string | undefined {
  if (NEEDS_POWER.has(step) && !stationPowered(p)) return NO_POWER;
  switch (step) {
    case 'setFuel':
      return p.boilerTripped ? TRIPPED : undefined;
    case 'setLoad':
      return p.turbineTripped ? 'The turbine has tripped. Reset it first.' : undefined;
    case 'primaryAirFan':
    case 'idFan':
    case 'feedPumpA':
    case 'feedPumpB':
      // The same words whichever it was: finding out is the player's job.
      if (motorTripped(p, step)) return 'It won’t start.';
      return step === 'primaryAirFan' && !p.running.idFan ? NO_DRAFT : undefined;
    case 'secondaryAirFan':
    case 'fgrFan':
      if (motorTripped(p, step)) return 'It won’t start.';
      return p.running.idFan ? undefined : NO_DRAFT;
    case 'backupGenerator':
      return p.diesel > 0 ? undefined : NO_DIESEL;
    case 'burnerA':
    case 'burnerB':
      if (p.boilerTripped) return TRIPPED;
      if (p.fireLit) return 'The wood is alight. No burner is needed.';
      if (!fansOn(p)) return FANS_DOWN;
      if (p.diesel === 0) return NO_DIESEL;
      if (!p.running.oilPump) return 'The burners have no oil. Start the oil pump.';
      return !flame(p) && p.purgeTicks < PURGE_TICKS ? UNPURGED : undefined;
    case 'startPurge':
      if (flame(p)) return 'The fire is lit. Put it out first.';
      if (p.purgeTicks > 0) return p.purgeTicks < PURGE_TICKS ? 'The purge is already running.' : 'The furnace is already purged.';
      if (!feedPumpOn(p)) return 'The boiler has no feedwater. Start a feed pump.';
      return p.air < data.purgeAir ? 'Not enough air. Run the fans and raise the primary air.' : undefined;
    case 'feederA':
    case 'feederB':
      if (motorTripped(p, step)) return 'It won’t start.';
      if (p.fireLit) return undefined;
      if (p.boilerTripped) return TRIPPED;
      if (p.bed < data.woodLights) return 'The bed is too cold to light wood. Heat it with the burners, from the board.';
      if (!flame(p) && p.purgeTicks < PURGE_TICKS) return UNPURGED;
      return fansOn(p) ? undefined : FANS_DOWN;
    case 'closeBreaker':
      if (p.breakerClosed) return 'The breaker is already closed.';
      if (p.turbineTripped) return 'The turbine has tripped. Reset it first.';
      return stationPowered(p) ? undefined : 'There is no live supply to match. Start the backup generator.';
    case 'resetBoiler':
      return p.boilerTripped ? boilerTripCause(p) : 'The boiler has not tripped.';
    case 'resetTurbine':
      return p.turbineTripped ? turbineTripCause(p) : 'The turbine has not tripped.';
    default:
      return undefined;
  }
}

// Actions. The set ones move a control from 0 to 1, and the plant takes time to
// follow. Any that whyNot covers do nothing if it gives a reason.

/** Until the breaker is closed, this only runs the turbine up to speed. */
export const setLoad = (p: Plant, to: number): Plant =>
  whyNot(p, 'setLoad') ? p : { ...p, loadDemand: share(to) };
export const setFuel = (p: Plant, to: number): Plant =>
  whyNot(p, 'setFuel') ? p : { ...p, fuelDemand: share(to) };
const feedwaterSetting = (to: number): number => Math.min(data.feedwaterMost, Math.max(0, to));
/**
 * Goes past 1, so there is feedwater to spare when high pressure holds some back.
 * Working it by hand switches the level controller off.
 */
export const setFeedwater = (p: Plant, to: number): Plant => ({
  ...p,
  feedwaterDemand: feedwaterSetting(to),
  levelControl: false,
});
/** Hands the feedwater to the level controller, or takes it back, right where it is set. */
export const setLevelControl = (p: Plant, on: boolean): Plant => ({ ...p, levelControl: on });
export const setAir = (p: Plant, to: number): Plant => ({ ...p, airDemand: share(to) });
export const setSecondaryAir = (p: Plant, to: number): Plant => ({ ...p, secondaryDemand: share(to) });
export const setFgr = (p: Plant, to: number): Plant => ({ ...p, fgrDemand: share(to) });

/**
 * Works the feedwater valve by its handwheel, which moves it even when it is
 * stuck. One that isn't stuck goes straight back to where the board has it.
 */
export const turnFeedwaterValve = (p: Plant, to: number): Plant => ({ ...p, feedwaterValve: feedwaterSetting(to) });

/** Works the steam isolation valve by its handwheel. It stays where it is left. */
export const turnIsolationValve = (p: Plant, to: number): Plant => ({ ...p, isolationValve: share(to) });

/** Works the boiler drain by its handwheel. It stays where it is left. */
export const turnBoilerDrain = (p: Plant, to: number): Plant => ({ ...p, boilerDrain: share(to) });

/**
 * Only the backup generator starts in the dark. Lighting a burner uses up the
 * purge, and a feeder that starts on a hot bed lights the wood.
 */
export function startMachine(p: Plant, machine: Machine): Plant {
  if (whyNot(p, machine)) return p;
  const started = { ...p, running: { ...p.running, [machine]: true } };
  if (machine === 'burnerA' || machine === 'burnerB') return { ...started, purgeTicks: 0 };
  const lights = (machine === 'feederA' || machine === 'feederB') && !p.fireLit;
  return lights ? { ...started, fireLit: true, purgeTicks: 0, fire: Math.max(p.fire, data.lightingFire) } : started;
}

export const stopMachine = (p: Plant, machine: Machine): Plant => ({
  ...p,
  running: { ...p.running, [machine]: false },
});

const turnSwitch = (p: Plant, motor: Motor, local: boolean): Plant => ({ ...p, inLocal: { ...p.inLocal, [motor]: local } });

/** Start pressed at a motor's drive, which turns its switch to LOCAL. A refused one changes nothing. */
export function startAtDrive(p: Plant, motor: Motor): Plant {
  if (whyNot(p, motor)) return p;
  return turnSwitch({ ...startMachine(p, motor), startAtDriveDue: { ...p.startAtDriveDue, [motor]: false } }, motor, true);
}

/** Stop pressed at a motor's drive, which turns its switch to LOCAL. */
export const stopAtDrive = (p: Plant, motor: Motor): Plant => turnSwitch(stopMachine(p, motor), motor, true);

/** Gives a motor back to the board. */
export const switchToRemote = (p: Plant, motor: Motor): Plant => turnSwitch(p, motor, false);

/** Starts blowing leftover fuel out of the furnace. It can run before a trip is reset. */
export const startPurge = (p: Plant): Plant => (whyNot(p, 'startPurge') ? p : { ...p, purgeTicks: 1 });

/** Every trip jolts the machinery. Pressing a trip that has already happened doesn't. */
const jolt = (p: Plant, alreadyTripped: boolean): number => (alreadyTripped ? p.wear : share(p.wear + data.tripWear));

/** Stops the fuel at once. The turbine runs on while the boiler's stored heat lasts. */
export const tripBoiler = (p: Plant): Plant => ({
  ...p,
  fuelDemand: 0,
  fireLit: false,
  running: { ...p.running, feederA: false, feederB: false, burnerA: false, burnerB: false },
  boilerTripped: true,
  wear: jolt(p, p.boilerTripped),
});

/** Stops the turbine and cuts it off from the station at once. */
export const tripTurbine = (p: Plant): Plant => ({
  ...p,
  loadDemand: 0,
  steamValve: 0,
  breakerClosed: false,
  turbineTripped: true,
  wear: jolt(p, p.turbineTripped),
});

/** Only clears the trip. The furnace still has to be purged and lit again. */
export const resetBoiler = (p: Plant): Plant => (whyNot(p, 'resetBoiler') ? p : { ...p, boilerTripped: false });

/** Only clears the trip. Raising the load then runs the turbine up again. */
export const resetTurbine = (p: Plant): Plant => (whyNot(p, 'resetTurbine') ? p : { ...p, turbineTripped: false });

/**
 * Connects the generator if it is in step with the station's supply, and trips
 * the turbine if it isn't. Bad timing is the one mistake the plant won't refuse.
 */
export function closeBreaker(p: Plant): Plant {
  if (whyNot(p, 'closeBreaker')) return p;
  const inStep =
    Math.abs(p.turbineSpeed - 1) <= data.matchSpeed && Math.abs(p.outOfStep) <= data.matchTurn;
  return inStep ? { ...p, breakerClosed: true, turbineSpeed: 1, outOfStep: 0 } : tripTurbine(p);
}

/** Opened under load, it leaves the steam nothing to push against, and the turbine races. */
export const openBreaker = (p: Plant): Plant => ({ ...p, breakerClosed: false });

const steamFlow = (p: Plant): number => p.steamValve * p.isolationValve * p.pressure;

/** They open by themselves as pressure climbs, and can pass more than a full fire makes. */
const safetyValves = (p: Plant): number => share((p.pressure - data.safetyOpensAt) / data.safetyRange);

/** Pressure high enough to lift the safety valves also holds some feedwater back. */
const feedwaterFlow = (p: Plant): number =>
  feedPumpOn(p) ? p.feedwaterValve * (1 - safetyValves(p) * data.feedwaterHeldBack) : 0;

/** The steam that only keeps the turbine spinning makes no power. A full flow still makes 1. */
const generatorOutput = (p: Plant): number =>
  p.breakerClosed ? Math.max(0, steamFlow(p) - data.spinSteam) / (1 - data.spinSteam) : 0;
const townPower = (p: Plant): number => Math.max(0, generatorOutput(p) - data.stationUse);

/** Each feeder carries half, unless it is stopped or the chute above it is plugged. */
function feederFlow(p: Plant): Readings['feederFlow'] {
  const half = p.fuelBin > 0 ? p.fuelDemand / 2 : 0;
  return {
    feederA: p.running.feederA && !p.broken.chuteA ? half : 0,
    feederB: p.running.feederB && !p.broken.chuteB ? half : 0,
  };
}

function fuelFlow(p: Plant): number {
  const { feederA, feederB } = feederFlow(p);
  return feederA + feederB;
}

/** Past this much recirculated gas there isn't the oxygen for a whole fire. */
const choked = (p: Plant): number => data.fgrChoke * share((p.fgr - data.fgrMost) / (1 - data.fgrMost));

/** Fuel that finds enough air to burn in the bed. The rest leaves as smoke. */
const burning = (p: Plant): number =>
  p.fireLit ? Math.min(fuelFlow(p), p.air / data.airForFullFuel) * (1 - choked(p)) : 0;

/** Gas off the bed that the secondary air should burn and doesn't. A small fire needs none. */
const unburnedGas = (p: Plant): number =>
  Math.min(burning(p), Math.max(0, fuelFlow(p) - data.secondaryFree - p.secondaryAir) * data.secondaryShare);

/** The air that burns this much fuel cleanly, with the usual amount to spare. */
const goodAir = (fuel: number): number => share(fuel * data.airForFullFuel * (1 + data.spareAir));

/** Heat left in the furnace. Any air past the good amount carries some up the stack. */
function heatMade(p: Plant): number {
  const extraAir = Math.max(0, p.air - goodAir(fuelFlow(p)));
  return (burning(p) - unburnedGas(p)) * Math.max(0, 1 - extraAir * data.extraAirLoss);
}

const AIR_OXYGEN = 0.21;

/** What the fuel doesn't use of the air's oxygen, less what recirculated gas crowds out. Too much leaves none. */
function oxygen(p: Plant): number {
  const used = p.fireLit ? Math.min(p.air, fuelFlow(p) * data.airForFullFuel) : 0;
  if (used === 0) return AIR_OXYGEN;
  const left = AIR_OXYGEN * (1 - used / p.air);
  return Math.min(AIR_OXYGEN, Math.max(0, left - (p.fgr - data.normalFgr) * data.oxygenPerFgr));
}

/** Level lost because a fire below full makes fewer bubbles. */
const fireSwell = (heat: number): number => (heat - 1) * data.fireSwell;

/**
 * Level lost because colder water takes up less room. Water warms fastest while
 * pressure is still low, so most of it comes back early in a cold start.
 */
const warmSwell = (pressure: number): number => (Math.sqrt(pressure) - 1) * data.warmSwell;

/** A drive never turns a running motor slower than its least. */
const driveSpeed = (running: boolean, demand: number): number => (running ? data.leastSpeed + (1 - data.leastSpeed) * share(demand) : 0);

/** Both pumps running share the work, and the top speed is for one alone at the most feedwater. */
function motorSpeeds(p: Plant): Readings['motorSpeed'] {
  const each = p.feedwaterDemand / data.feedwaterMost / Math.max(1, Number(p.running.feedPumpA) + Number(p.running.feedPumpB));
  return {
    feedPumpA: driveSpeed(p.running.feedPumpA, each),
    feedPumpB: driveSpeed(p.running.feedPumpB, each),
    primaryAirFan: driveSpeed(p.running.primaryAirFan, p.airDemand),
    idFan: driveSpeed(p.running.idFan, p.airDemand),
    secondaryAirFan: driveSpeed(p.running.secondaryAirFan, p.secondaryDemand),
    fgrFan: driveSpeed(p.running.fgrFan, p.fgrDemand),
    feederA: driveSpeed(p.running.feederA, p.fuelDemand),
    feederB: driveSpeed(p.running.feederB, p.fuelDemand),
  };
}

/**
 * A running pump pushes a little above boiler pressure. When far less water gets
 * away than is asked for, or next to none, it pushes harder.
 */
function dischargePressure(p: Plant, pump: 'feedPumpA' | 'feedPumpB'): number {
  if (!p.running[pump]) return 0;
  const short = Math.max(p.feedwaterDemand, data.littleFlow) - feedwaterFlow(p);
  return p.pressure + data.dischargeOver + data.dischargeRise * share(short / data.dischargeShortfall);
}

export function readPlant(p: Plant): Readings {
  return {
    loadDemand: p.loadDemand,
    fuelDemand: p.fuelDemand,
    feedwaterDemand: p.feedwaterDemand,
    levelControl: p.levelControl,
    drumLevel: drumLevel(p),
    steamPressure: p.pressure,
    steamFlow: steamFlow(p),
    safetyValves: safetyValves(p),
    feedwaterFlow: feedwaterFlow(p),
    feedPumpTripped: { feedPumpA: motorTripped(p, 'feedPumpA'), feedPumpB: motorTripped(p, 'feedPumpB') },
    overloadTripped: eachMotor((motor) => p.broken[motor]),
    motorBreakerTripped: p.motorBreakerTripped,
    inLocal: p.inLocal,
    startAtDriveDue: p.startAtDriveDue,
    isolationValve: p.isolationValve,
    boilerDrain: p.boilerDrain,
    airDemand: p.airDemand,
    airFlow: p.air,
    secondaryDemand: p.secondaryDemand,
    secondaryFlow: p.secondaryAir,
    fgrDemand: p.fgrDemand,
    fgrFlow: p.fgr,
    bedTemp: p.bed,
    oxygen: oxygen(p),
    draft: p.running.idFan ? data.draftInches : 0,
    diesel: p.diesel,
    fuelFlow: fuelFlow(p),
    feederFlow: feederFlow(p),
    fuelBinLevel: p.fuelBin,
    furnaceHeat: p.fire,
    smoke: fuelFlow(p) - burning(p) + unburnedGas(p),
    fireLit: flame(p),
    boilerTripped: p.boilerTripped,
    purgeProgress: p.purgeTicks / PURGE_TICKS,
    running: p.running,
    turbineSpeed: p.turbineSpeed,
    outOfStep: p.outOfStep,
    breakerClosed: p.breakerClosed,
    turbineTripped: p.turbineTripped,
    motorSpeed: motorSpeeds(p),
    dischargePressure: { feedPumpA: dischargePressure(p, 'feedPumpA'), feedPumpB: dischargePressure(p, 'feedPumpB') },
    stationPowered: stationPowered(p),
    batteryCharge: p.battery,
    gaugesLive: stationPowered(p) || p.battery > 0,
    generatorOutput: generatorOutput(p),
    townPower: townPower(p),
    powerSent: p.powerSent,
    wear: p.wear,
  };
}

const TICK = 1 / night.ticksPerSecond;

/** Closes part of the gap each tick, so it starts fast and settles slowly. */
const settle = (value: number, target: number, seconds: number): number =>
  value + ((target - value) * TICK) / seconds;

/** Moves at one speed, taking this many seconds from end to end. */
const travel = (value: number, target: number, seconds: number): number =>
  value + Math.min(TICK / seconds, Math.max(-TICK / seconds, target - value));

/** Where the steam valve is heading. */
function steamValveTarget(p: Plant): number {
  if (p.turbineTripped) return 0;
  // With nothing to push against, the turbine takes only the steam it needs to spin.
  return p.breakerClosed ? p.loadDemand : Math.min(p.loadDemand, data.spinSteam / p.pressure);
}

/** The station's supply holds a connected turbine at its own speed. */
function nextSpeed(p: Plant): number {
  if (p.breakerClosed) return 1;
  // Left to itself it settles a little fast, so the matching dial keeps turning.
  const target = data.spinSpeed * share(steamFlow(p) / data.spinSteam);
  const speed = travel(p.turbineSpeed, target, target > p.turbineSpeed ? data.runUpSeconds : data.coastSeconds);
  // Any steam it doesn't need races it, until the steam valve catches up.
  return speed + (Math.max(0, steamFlow(p) - data.spinSteam) * TICK) / data.raceSeconds;
}

/**
 * The old level controller goes by drum level alone, so a swell or a shrink
 * sends it the wrong way, and it moves the valve too slowly to recover from a
 * big one. In the dark it has no power, and the valve stays where it was.
 */
function controlLevel(before: Plant, now: Plant): Plant {
  if (!now.levelControl) return now;
  const level = drumLevel(now);
  const wanted = drumLevel(before) - level + ((data.normalLevel - level) * TICK) / data.levelControlSeconds;
  const target = now.feedwaterDemand + wanted * data.levelControlGain;
  return { ...now, feedwaterDemand: feedwaterSetting(travel(now.feedwaterDemand, target, data.levelControlTravelSeconds)) };
}

/** Everything on the station's supply stops at once, and stays stopped when it comes back. */
const goDark = (p: Plant): Plant => ({ ...p, breakerClosed: false, running: NOTHING_RUNNING });

/** Keeps a turn between -0.5 and 0.5. */
const wrap = (turn: number): number => turn - Math.round(turn);

/**
 * Hard running costs more than it earns: twice the steam is four times the wear.
 * A second feed pump adds to it, and so does a bed that is too hot.
 */
function wearRate(p: Plant): number {
  const both = p.running.feedPumpA && p.running.feedPumpB;
  const hot = flame(p) && p.bed > data.hotBed ? data.hotBedWear : 0;
  return (steamFlow(p) ** 2 * (both ? data.bothPumpsWear : 1) + hot) / data.wearSeconds;
}

/** Wood takes the bed to its working heat, burners only as far as it needs, and with neither it slowly cools. */
function nextBed(p: Plant): number {
  if (burning(p) > 0) {
    const working = data.woodLights + (data.normalBed - data.woodLights) * share(p.fire / data.bedFullFire);
    return settle(p.bed, working + (data.normalFgr - p.fgr) * data.bedPerFgr, data.bedSeconds);
  }
  const cooled = settle(p.bed, data.coldBed, data.bedCoolSeconds);
  if (burners(p) === 0) return cooled;
  return Math.max(cooled, Math.min(data.burnerBedMost, p.bed + burners(p) * data.burnerHeat * TICK));
}

const nextDiesel = (p: Plant): number => {
  const generator = p.running.backupGenerator && p.nightTicks < NIGHT_TICKS ? 1 / data.generatorDieselSeconds : 0;
  const left = p.diesel - (burners(p) / data.burnerDieselSeconds + generator) * TICK;
  return left > 1e-9 ? left : 0;
};

/**
 * What stops by itself: the other fans with the ID fan, the generator and the
 * burners with no diesel, and the burners without draft or oil, or once the wood
 * has taken over from them.
 */
function interlocks(p: Plant): Plant {
  const { running } = p;
  const draft = running.idFan;
  const burn = fansOn(p) && running.oilPump && p.diesel > 0 && burning(p) === 0;
  return {
    ...p,
    running: {
      ...running,
      primaryAirFan: draft && running.primaryAirFan,
      secondaryAirFan: draft && running.secondaryAirFan,
      fgrFan: draft && running.fgrFan,
      burnerA: burn && running.burnerA,
      burnerB: burn && running.burnerB,
      backupGenerator: running.backupGenerator && p.diesel > 0,
    },
  };
}

/** Advances the plant by exactly one tick. */
export function stepPlant(p: Plant): Plant {
  const steam = steamFlow(p) + safetyValves(p) * data.safetyFlow * p.pressure;
  // With no fire, the heat stored in the boiler slowly leaks away.
  const cooling = p.fireLit ? 0 : p.pressure / data.coolSeconds;
  // Making more steam than leaves raises pressure. Taking more lowers it.
  const pressure = Math.max(0, p.pressure + ((p.heat - steam) / data.pressureSeconds - cooling) * TICK);
  const pressureRate = (pressure - p.pressure) / TICK;
  const airTarget = fansOn(p) ? p.airDemand : 0;
  // Two delays in a row, so new fuel barely shows at first.
  const fire = settle(p.fire, heatMade(p), data.fireSeconds);
  const fireLit = p.fireLit && fire >= data.fireOutBelow;
  const purging = p.purgeTicks > 0 && p.air >= data.purgeAir;
  const belt = p.running.conveyor ? data.conveyorFlow : 0;
  // The drain runs by the weight of the water, so it works on a cold boiler too.
  const drained = p.boilerDrain * data.drainFlow;
  const next: Plant = {
    ...p,
    battery: stationPowered(p)
      ? travel(p.battery, 1, data.batteryChargeSeconds)
      : travel(p.battery, 0, data.batterySeconds),
    fuelBin: Math.min(data.normalBinLevel, share(p.fuelBin + ((belt - fuelFlow(p)) * TICK) / data.binSeconds)),
    air: travel(p.air, airTarget, data.airSeconds),
    secondaryAir: travel(p.secondaryAir, p.running.secondaryAirFan ? p.secondaryDemand : 0, data.airSeconds),
    fgr: travel(p.fgr, p.running.fgrFan ? p.fgrDemand : 0, data.airSeconds),
    bed: nextBed(p),
    diesel: nextDiesel(p),
    nightTicks: Math.min(NIGHT_TICKS, p.nightTicks + 1),
    fireLit,
    // The feeders stop with the fire, so no fuel piles up in a dead furnace.
    running: fireLit ? p.running : { ...p.running, feederA: false, feederB: false },
    purgeTicks: purging ? Math.min(PURGE_TICKS, p.purgeTicks + 1) : 0,
    steamValve: travel(p.steamValve, steamValveTarget(p), data.steamValveSeconds),
    feedwaterValve: p.broken.feedwaterValve
      ? p.feedwaterValve
      : travel(p.feedwaterValve, p.feedwaterDemand, data.feedwaterValveSeconds),
    fire,
    heat: settle(p.heat, p.fire, data.heatSeconds),
    pressure,
    // Once the drum is full, any more water is carried out with the steam.
    water: Math.min(1 - p.swell, Math.max(0, p.water + ((feedwaterFlow(p) - steam - drained) * TICK) / data.drumFillSeconds)),
    // A bigger fire makes more bubbles. Falling pressure lets the water boil up
    // into them too, and rising pressure squeezes them out.
    swell: settle(
      p.swell,
      fireSwell(p.heat) + warmSwell(p.pressure) - pressureRate * data.swellSize,
      data.swellSeconds,
    ),
    turbineSpeed: nextSpeed(p),
    outOfStep: p.breakerClosed ? 0 : wrap(p.outOfStep + (p.turbineSpeed - 1) * data.dialTurnsPerSecond * TICK),
    powerSent: p.powerSent + townPower(p) * TICK,
    wear: share(p.wear + wearRate(p) * TICK),
  };
  const locked = interlocks(next);
  // The turbine goes first, because losing it can cost the station its power.
  const afterTurbine = !locked.turbineTripped && turbineTripCause(locked) ? tripTurbine(locked) : locked;
  const afterBoiler =
    !afterTurbine.boilerTripped && boilerTripCause(afterTurbine) ? tripBoiler(afterTurbine) : afterTurbine;
  return stationPowered(afterBoiler) ? controlLevel(p, afterBoiler) : goDark(afterBoiler);
}
