// What a person adds to the hand movements, which alone leave two stiff hands
// bolted to a gun: fingers that loosen and close, wrists that give, a body that
// works the pump, and a time of its own for each movement. All of it is numbers
// in weapon.json under life. Nothing here is drawn, and nothing presses a finger
// further into the gun than the grip does.
import { Quaternion, Vector3 } from 'three';
import data from '../data/weapon.json' with { type: 'json' };
import { type Clip, secondsOf } from './hand-moves.ts';
import { along } from './hand-path.ts';
import { FINGERS, type Finger, type Pose, type Side, held } from './hands.ts';
import { chances } from './weapon-shot.ts';

const life = data.life;
const ORDER = life.order as Finger[];
export type Track =
  | 'gunBack'
  | 'gunUp'
  | 'gunPitch'
  | 'gunYaw'
  | 'gunRoll'
  | 'viewPitch'
  | 'viewYaw'
  | 'giveLeft'
  | 'giveRight'
  | 'handDown'
  | 'sag';

interface Lift {
  hand: string;
  at: number;
  rise: number;
  hold?: number;
  fall: number;
  degrees: number;
  /** Seconds from one finger to the next, where not the usual stagger. */
  apart?: number;
  fingers?: string[];
}
const movesOf = (clip: Clip) => life.moves[clip] as unknown as { time: number[][]; lifts: Lift[]; tracks: Partial<Record<Track, number[][]>> };

const keysOf = (pairs: number[][]) => pairs.map(([t, v]) => ({ t: t!, v: [v!] }));
const clamp = (x: number, low = 0, high = 1) => Math.min(high, Math.max(low, x));
const smooth = (x: number) => clamp(x) ** 3 * (10 - 15 * clamp(x) + 6 * clamp(x) ** 2);

const TIMES = new Map<Clip, { there: ReturnType<typeof keysOf>; back: ReturnType<typeof keysOf> }>();
function times(clip: Clip) {
  let found = TIMES.get(clip);
  if (!found) {
    const pairs = movesOf(clip).time;
    TIMES.set(clip, (found = { there: keysOf(pairs), back: keysOf(pairs.map(([t, u]) => [u!, t!])) }));
  }
  return found;
}

/** How long a movement takes as it is played. */
export const lengthOf = (clip: Clip): number => movesOf(clip).time.at(-1)![0]!;
/** Where in hand-moves.json a movement is, so many seconds into it. It goes there quicker or slower, never back. */
export const timeIn = (clip: Clip, t: number): number => clamp(along(times(clip).there, t, true)[0]!, 0, secondsOf(clip));
/** The other way: when it gets to a time of hand-moves.json. */
export const timeOf = (clip: Clip, u: number): number => along(times(clip).back, u, true)[0]!;

const TRACKS = new Map<string, ReturnType<typeof keysOf> | null>();
/** One of the added moves, so far into a movement. It rests at every turn, so it never goes past its numbers. */
export function track(clip: Clip, name: Track, t: number): number {
  const id = `${clip} ${name}`;
  let keys = TRACKS.get(id);
  if (keys === undefined) {
    const pairs = movesOf(clip).tracks[name];
    TRACKS.set(id, (keys = pairs ? keysOf(pairs) : null));
  }
  return keys ? along(keys, t, true)[0]! : 0;
}

/** Degrees that each finger of each hand is off the grip. */
export type Lifted = Record<Side, Record<Finger, number>>;
export const unlifted = (): Lifted => {
  const none = () => Object.fromEntries(FINGERS.map((name) => [name, 0])) as Record<Finger, number>;
  return { left: none(), right: none() };
};
const raise_ = (into: Lifted, side: Side, name: Finger, degrees: number) => void (into[side][name] = Math.max(into[side][name], degrees));
const rises = (t: number, rise: number, hold: number, fall: number) => smooth(t / rise) * (1 - smooth((t - rise - hold) / fall));

/**
 * The fingers in a movement, t seconds into it: off the grip outwards and back,
 * one after another, and for one seed (a shell) in an order of their own.
 */
export function fingersIn(clip: Clip, t: number, seed = 0): Lifted {
  const out = unlifted();
  const order = [...ORDER];
  if (seed) {
    const next = chances(seed + 300);
    for (let i = order.length - 1; i > 0; i--) {
      const k = Math.floor(next() * (i + 1));
      [order[i], order[k]] = [order[k]!, order[i]!];
    }
  }
  for (const lift of movesOf(clip).lifts) {
    const which = order.filter((name) => !lift.fingers || lift.fingers.includes(name));
    which.forEach((name, i) => {
      const much = rises(t - lift.at - i * (lift.apart ?? life.stagger), lift.rise, lift.hold ?? 0, lift.fall);
      if (much > 0) raise_(out, lift.hand as Side, name, lift.degrees * much);
    });
  }
  return out;
}

/** What is done just holding it, one of these at a time. */
export type Shift = 'hold' | 'cant' | 'thumb';
const SHIFTS: Shift[] = ['hold', 'cant', 'thumb'];

/** One clear shift every so often, never the same twice running: by a random of its own. */
export function shifts(): (clock: number) => { kind: Shift; age: number; way: number; is: number } {
  const next = chances(517);
  const between = ([low, high]: number[]) => low! + next() * (high! - low!);
  let at = between(life.idle.first);
  let now = { kind: 'cant' as Shift, at: -99, way: 1, is: 0 };
  return (clock) => {
    if (clock >= at) {
      const others = SHIFTS.filter((kind) => kind !== now.kind);
      now = { kind: now.is ? others[Math.floor(next() * others.length)]! : 'hold', at, way: next() < 0.5 ? -1 : 1, is: now.is + 1 };
      at += between(life.idle.every);
    }
    return { kind: now.kind, age: clock - now.at, way: now.way, is: now.is };
  };
}

/** Up and down again: from nought to 1 in rise seconds, there for hold, and back in fall. */
export const bump = (t: number, [rise, hold, fall]: number[]): number => rises(t, rise!, hold!, fall!);

const WOOD = new Vector3(0, -0.013, 0);
const PADS = new Vector3(0.04, -0.035, 0);
const ALONG = new Vector3(0, 0, 1);

/**
 * The left hand's other hold on the wood, so far on the way to it from 0 to 1:
 * slid along it and rolled round it, the heel coming off on the way. at and turn
 * are the hand's on the gun, and are changed.
 */
export function newHold(at: Vector3, turn: Quaternion, far: number): void {
  if (far <= 0) return;
  const { slide, roll, heel } = life.newHold;
  const about = (axis: Vector3, degrees: number) => {
    const by = new Quaternion().setFromAxisAngle(ALONG, degrees * (Math.PI / 180));
    const from = axis.clone().setZ(at.z);
    at.sub(from).applyQuaternion(by).add(from);
    turn.premultiply(by);
  };
  about(WOOD, roll * smooth((far - 0.2) / 0.8));
  about(PADS, heel * Math.sin(Math.PI * far) ** 2 + life.newHold.set * smooth(far));
  at.z -= slide * smooth(far / 0.85);
  const [x, y] = life.newHold.off;
  at.x += x! * smooth(far);
  at.y += y! * smooth(far);
}

/** A hand's pose with its fingers lifted so far. */
export function lifted(side: Side, pose: Pose, by: Record<Finger, number>): Pose {
  return held(
    Object.fromEntries(
      FINGERS.map((name) => {
        const shares = name === 'thumb' ? life.thumbShares[side] : life.shares;
        return [name, pose[name].map((v, i) => v - by[name] * (shares[i] ?? 0))];
      }),
    ) as Pose,
  );
}
