// Work done by hand out in the plant. The simulation holds how far each job has
// got. Whoever is doing one only starts it and lets go. The jobs themselves are
// in src/data/jobs.json. A new one that does what these do needs no code, unless
// `lookAt` has no words for the thing it is done to.
import data from '../data/jobs.json' with { type: 'json' };
import night from '../data/night.json' with { type: 'json' };
import plantData from '../data/plant.json' with { type: 'json' };
import { EQUIPMENT, fix, whyNotFix } from './casualties.ts';
import { type Equipment, type Machine, type Plant, startMachine, turnFeedwaterValve, whyNot } from './plant.ts';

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
  /** From start to finish, or from one end of a handwheel to the other. */
  ticks: number;
}

/** The valves with a handwheel that does something, and how far open each can go. */
const WHEELS = {
  feedwaterValve: {
    most: plantData.feedwaterMost,
    read: (p: Plant) => p.feedwaterValve,
    turn: turnFeedwaterValve,
    // One that works goes straight back to where the board has it.
    takesHold: (p: Plant) => p.broken.feedwaterValve,
  },
};
type Wheel = keyof typeof WHEELS;

const canBreak = (name: string): name is Equipment => (EQUIPMENT as readonly string[]).includes(name);

function starting(machine: Machine): Task {
  return {
    // A tripped one has to be reset first, which is a job of its own.
    wanted: (p) => !p.running[machine] && !(canBreak(machine) && p.broken[machine]),
    whyNot: (p) => whyNot(p, machine),
    bitByBit: false,
    act: (p) => startMachine(p, machine),
  };
}

function fixing(equipment: Equipment): Task {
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
    case 'fix':
      return fixing(what as Equipment);
    case 'open':
      return turning(what as Wheel, 1, ticks);
    case 'close':
      return turning(what as Wheel, -1, ticks);
    default:
      throw new Error(`No job does "${does}"`);
  }
}

export const JOBS: readonly Job[] = data.jobs.map((job) => {
  const ticks = job.seconds * night.ticksPerSecond;
  return { id: `${job.does} ${job.what}`, at: job.at, label: job.label, ticks, ...task(job, ticks) };
});

/** Everywhere there is ever something to do. */
export const WORKPLACES: readonly string[] = [...new Set(JOBS.map((job) => job.at))];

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

/** If the plant refuses, nothing starts and this has its reason. */
export function startJob(hands: Hands, p: Plant, job: Job): { hands: Hands; reason: string | undefined } {
  const reason = job.whyNot(p);
  return { hands: reason ? hands : { ...hands, busy: job.id }, reason };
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
  return { hands: { done: unfinished(done, plant) }, plant };
}

/** How far round a valve's wheel is, from 0, shut, to 1, as open as it goes. */
export const wheelTurn = (valve: Wheel, p: Plant): number => WHEELS[valve].read(p) / WHEELS[valve].most;

const isWheel = (name: string): name is Wheel => name in WHEELS;
const whatIsAt = (place: string): string => data.jobs.find((job) => job.at === place)?.what ?? '';

/** The same for the wheel at this place, if there is one, and how far round full flow is. */
export function wheelAt(place: string, p: Plant): { turn: number; full: number } | undefined {
  const what = whatIsAt(place);
  return isWheel(what) ? { turn: wheelTurn(what, p), full: 1 / WHEELS[what].most } : undefined;
}

/** What someone standing there sees, in words for the player. */
export function lookAt(place: string, p: Plant): string {
  const what = whatIsAt(place);
  const broken = canBreak(what) && p.broken[what];
  if (isWheel(what)) {
    const open = `${Math.round(WHEELS[what].read(p) * 100)}%`;
    return broken ? `Stuck at ${open}` : `${open}, set from the board`;
  }
  return broken ? 'Tripped' : p.running[what as Machine] ? 'Running' : 'Stopped';
}
