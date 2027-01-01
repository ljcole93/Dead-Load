// Work done by hand out in the plant. The simulation holds how far each job has
// got. Whoever is doing one only starts it and lets go. The jobs themselves are
// in src/data/jobs.json. A new one that does what these do needs no code, unless
// `lookAt` has no words for the thing it is done to.
import data from '../data/jobs.json' with { type: 'json' };
import night from '../data/night.json' with { type: 'json' };
import plantData from '../data/plant.json' with { type: 'json' };
import { fix, resetBreaker, whyNotFix } from './casualties.ts';
import {
  closeBreaker,
  type Equipment,
  type Machine,
  type Motor,
  MOTORS,
  motorTripped,
  type Plant,
  readPlant,
  startAtDrive,
  startMachine,
  stopAtDrive,
  stopMachine,
  switchToRemote,
  turnBoilerDrain,
  turnFeedwaterValve,
  turnIsolationValve,
  whyNot,
} from './plant.ts';

/** What a job does to the plant. */
interface Task {
  /** Whether there is any call for it just now. */
  wanted: (p: Plant) => boolean;
  /** Why the plant would refuse it, in words for the player. */
  whyNot: (p: Plant) => string | undefined;
  /** Turning a wheel tells on every tick. Anything else only tells once it is finished. */
  bitByBit: boolean;
  act: (p: Plant) => Plant;
}

export interface Job extends Task {
  /** Names it in a save. */
  id: string;
  /** The machine or valve it is done at. */
  at: string;
  label: string;
  /** From start to finish, or from one end of a handwheel to the other. 0 is done the moment it is pressed. */
  ticks: number;
}

/** What someone standing at the generator breaker sees. */
function breakerWords(p: Plant): string {
  if (p.breakerClosed) return 'Closed';
  if (p.turbineTripped) return 'Open. The turbine has tripped';
  if (p.turbineSpeed < 0.01 && p.isolationValve === 0) return 'Open. No steam: the isolation valve is shut';
  if (p.turbineSpeed < 0.01 && p.loadDemand === 0) return 'Open. Raise load to spin the turbine';
  return `Open. Turbine at ${Math.round(p.turbineSpeed * 100)}% speed`;
}

/**
 * Where the matching dial's needle stands, in turns from the top. It has nothing
 * to compare until there is a live supply and the turbine is near its speed, and
 * until then it rests at the bottom.
 */
export function dialNeedle(p: Plant, fromSpeed: number): number {
  const live = p.breakerClosed || (readPlant(p).stationPowered && p.turbineSpeed >= fromSpeed);
  return live ? p.outOfStep : 0.5;
}

/** The breaker is closed in a moment, as it is all in the timing. */
const connecting: Task = {
  wanted: (p) => !p.breakerClosed,
  whyNot: (p) => whyNot(p, 'closeBreaker'),
  bitByBit: false,
  act: closeBreaker,
};

/** A valve that only its own wheel moves, and so stays where it is left. */
function handValve(read: (p: Plant) => number, turn: (p: Plant, to: number) => Plant) {
  return {
    most: 1,
    read,
    turn,
    takesHold: (_: Plant) => true,
    words: (p: Plant) => (read(p) === 0 ? 'Shut' : read(p) === 1 ? 'Open' : `${Math.round(read(p) * 100)}% open`),
  };
}

/** The valves with a handwheel that does something, and how far open each can go. */
const WHEELS = {
  feedwaterValve: {
    most: plantData.feedwaterMost,
    read: (p: Plant) => p.feedwaterValve,
    turn: turnFeedwaterValve,
    // One that works goes straight back to where the board has it.
    takesHold: (p: Plant) => p.broken.feedwaterValve,
    words: (p: Plant) => {
      const open = `${Math.round(p.feedwaterValve * 100)}%`;
      return p.broken.feedwaterValve ? `Stuck at ${open}` : `${open}, set from the board`;
    },
  },
  isolationValve: handValve((p) => p.isolationValve, turnIsolationValve),
  boilerDrain: handValve((p) => p.boilerDrain, turnBoilerDrain),
};
export type Wheel = keyof typeof WHEELS;

function starting(machine: Machine): Task {
  return {
    // A drive that has tripped offers only its reset. Without power it offers this
    // and refuses, as the board does.
    wanted: (p) => !p.running[machine] && !(isMotor(machine) && motorTripped(p, machine)),
    whyNot: (p) => whyNot(p, machine),
    bitByBit: false,
    act: (p) => (isMotor(machine) ? startAtDrive(p, machine) : startMachine(p, machine)),
  };
}

function stopping(machine: Machine): Task {
  return {
    wanted: (p) => p.running[machine],
    whyNot: () => undefined,
    bitByBit: false,
    act: (p) => (isMotor(machine) ? stopAtDrive(p, machine) : stopMachine(p, machine)),
  };
}

const isMotor = (name: string): name is Motor => (MOTORS as readonly string[]).includes(name);

/** Turns a drive's switch back. One that has tripped offers only its reset. */
function remoting(motor: Motor): Task {
  return {
    wanted: (p) => p.inLocal[motor] && !motorTripped(p, motor),
    whyNot: () => undefined,
    bitByBit: false,
    act: (p) => switchToRemote(p, motor),
  };
}

/**
 * A reset at a motor's controller or at its breaker. Both are offered after a
 * trip of either kind, and the wrong one finishes like any other and changes nothing.
 */
function resetting(motor: Motor, act: (p: Plant) => Plant): Task {
  return { wanted: (p) => motorTripped(p, motor), whyNot: () => undefined, bitByBit: false, act };
}

function fixing(equipment: Equipment): Task {
  if (isMotor(equipment)) return resetting(equipment, (p) => fix(p, equipment));
  return {
    wanted: (p) => p.broken[equipment],
    whyNot: (p) => whyNotFix(p, equipment),
    bitByBit: false,
    act: (p) => fix(p, equipment),
  };
}

function turning(name: Wheel, way: 1 | -1, ticks: number): Task {
  const { most, read, turn, takesHold } = WHEELS[name];
  return {
    wanted: (p) => takesHold(p) && (way > 0 ? read(p) < most : read(p) > 0),
    whyNot: () => undefined,
    bitByBit: true,
    act: (p) => turn(p, read(p) + (way * most) / ticks),
  };
}

function task({ does, what }: { does: string; what: string }, ticks: number): Task {
  switch (does) {
    case 'start':
      return starting(what as Machine);
    case 'stop':
      return stopping(what as Machine);
    case 'remote':
      return remoting(what as Motor);
    case 'fix':
      return fixing(what as Equipment);
    case 'reset':
      return resetting(what as Motor, (p) => resetBreaker(p, what as Motor));
    case 'open':
      return turning(what as Wheel, 1, ticks);
    case 'close':
      return turning(what as Wheel, -1, ticks);
    case 'connect':
      return connecting;
    default:
      throw new Error(`No job does "${does}"`);
  }
}

export const JOBS: readonly Job[] = data.jobs.map((job) => {
  const ticks = job.seconds * night.ticksPerSecond;
  return { id: `${job.does} ${job.what}`, at: job.at, label: job.label, ticks, ...task(job, ticks) };
});

/** Everywhere there is ever something to do or to read. */
export const WORKPLACES: readonly string[] = [...new Set([...JOBS, ...data.reads].map((place) => place.at))];

/** What the player's hands are doing. Plain data, so it can be saved. */
export interface Hands {
  /** The job being done now. */
  busy?: string;
  /** Ticks of work put into each unfinished job. It is all still there after walking away. */
  done: Readonly<Record<string, number>>;
}

export const IDLE: Hands = { done: {} };

export const jobNow = (hands: Hands): Job | undefined => JOBS.find((job) => job.id === hands.busy);

/** What there is to do here just now. */
export const jobsAt = (place: string, p: Plant): Job[] => JOBS.filter((job) => job.at === place && job.wanted(p));

/** How much of a job is behind the player, from 0 to 1. */
export const workDone = (hands: Hands, job: Job): number => (hands.done[job.id] ?? 0) / job.ticks;

/**
 * If the plant refuses, nothing starts and this has its reason. A job that takes
 * no time is done at once, and the plant comes back changed.
 */
export function startJob(hands: Hands, p: Plant, job: Job): { hands: Hands; plant: Plant; reason: string | undefined } {
  const reason = job.whyNot(p);
  if (reason) return { hands, plant: p, reason };
  if (job.ticks === 0) return { hands, plant: job.act(p), reason };
  return { hands: { ...hands, busy: job.id }, plant: p, reason };
}

export const letGo = ({ done }: Hands): Hands => ({ done });

/** Someone at the board, or a new trip, can leave a half-done job with no point to it. */
const unfinished = (done: Hands['done'], p: Plant): Hands['done'] =>
  Object.fromEntries(Object.entries(done).filter(([id]) => JOBS.some((job) => job.id === id && job.wanted(p))));

/** Works for exactly one tick. If the plant won't have it any more, the hands come off and this has its reason. */
export function stepJobs(hands: Hands, p: Plant): { hands: Hands; plant: Plant; reason?: string | undefined } {
  const done = unfinished(hands.done, p);
  const job = jobNow(hands);
  if (!job) return { hands: { done }, plant: p };
  const reason = job.whyNot(p);
  if (reason || !job.wanted(p)) return { hands: { done }, plant: p, reason };
  // At the end of its travel there is no more call to turn it, so the next tick lets go.
  if (job.bitByBit) return { hands: { ...hands, done }, plant: job.act(p) };
  const ticks = (done[job.id] ?? 0) + 1;
  if (ticks < job.ticks) return { hands: { ...hands, done: { ...done, [job.id]: ticks } }, plant: p };
  const plant = job.act(p);
  // A finished job starts from nothing next time, even if it changed nothing and is still offered.
  const { [job.id]: _, ...others } = done;
  return { hands: { done: unfinished(others, plant) }, plant };
}

/** How far round a valve's wheel is, from 0, shut, to 1, as open as it goes. */
export const wheelTurn = (valve: Wheel, p: Plant): number => WHEELS[valve].read(p) / WHEELS[valve].most;

const isWheel = (name: string): name is Wheel => name in WHEELS;
// A read comes first, as a feeder's is the feeder and its only job is its chute.
const whatIsAt = (place: string): string => [...data.reads, ...data.jobs].find((at) => at.at === place)?.what ?? '';

/** The sight glass and the drum gauges show the real level, with or without power. */
const readsLevel = (place: string): boolean => data.reads.some((at) => at.at === place && at.what === 'drumLevel');

/** A feeder that turns with no fuel on it is how a plugged chute shows. */
function feederWords(p: Plant, feeder: 'feederA' | 'feederB'): string {
  const plugged = p.broken[feeder === 'feederA' ? 'chuteA' : 'chuteB'];
  if (!p.running[feeder]) return plugged ? 'Stopped. Its chute is plugged' : 'Stopped';
  const { feederFlow, fuelDemand } = readPlant(p);
  return fuelDemand > 0 && feederFlow[feeder] === 0 ? 'Turning, but no fuel is coming down' : 'Running';
}

/** For a place with a bar: how far to fill it, and how far round full flow is, if it is marked. */
export function wheelAt(place: string, p: Plant): { turn: number; full: number | undefined } | undefined {
  if (readsLevel(place)) return { turn: readPlant(p).drumLevel, full: undefined };
  const what = whatIsAt(place);
  if (!isWheel(what)) return undefined;
  const { most } = WHEELS[what];
  // Only a valve with something to spare has a mark for full flow.
  return { turn: wheelTurn(what, p), full: most > 1 ? 1 / most : undefined };
}

/** What someone standing there sees, in words for the player. */
export function lookAt(place: string, p: Plant): string {
  const what = whatIsAt(place);
  if (isWheel(what)) return WHEELS[what].words(p);
  if (what === 'breaker') return breakerWords(p);
  if (what === 'drumLevel') return `Drum level ${Math.round(readPlant(p).drumLevel * 100)}%`;
  if (what === 'feederA' || what === 'feederB') return feederWords(p, what);
  return p.running[what as Machine] ? 'Running' : 'Stopped';
}
