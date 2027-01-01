// What a person adds to the hand movements, which alone leave two stiff hands
// bolted to a gun: fingers that loosen and close, wrists that give, a body that
// works the pump, and a time of its own for each movement. All of it is numbers
// in weapon.json under life. Nothing here is drawn, and nothing presses a finger
// further into the gun than the grip does.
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
  | 'roll'
  | 'slide'
  | 'handDown'
  | 'sag';

interface Lift {
  hand: string;
  at: number;
  rise: number;
  hold?: number;
  fall: number;
  degrees: number;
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
 * The fingers in a movement, t seconds into it. The same hand never moves them
 * all at once, and for one seed (a shell) they go in an order of their own.
 * clock keeps the small unrest going from one movement into the next, and share
 * is how much of that there is.
 */
export function fingersIn(clip: Clip, t: number, clock: number, share: number, seed = 0, leftShare = share): Lifted {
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
      const much = rises(t - lift.at - i * life.stagger, lift.rise, lift.hold ?? 0, lift.fall);
      if (much > 0) raise_(out, lift.hand as Side, name, lift.degrees * much);
    });
  }
  // On top of those, so that a finger held off the gun is not held stiff.
  const { degrees, rate, phases } = life.ripple;
  for (const side of ['left', 'right'] as const)
    FINGERS.forEach((name, i) => {
      const phase = phases[i]! + (side === 'right' ? 0.43 : 0);
      out[side][name] += (side === 'left' ? leftShare : share) * life.ripple.shares[side][i]! * degrees * (0.5 - 0.5 * Math.cos(Math.PI * 2 * (clock * rate + phase)));
    });
  return out;
}

/** The fingers while it is only held: now and then one or two of them shift. */
export function fingersIdle(clock: number): Lifted {
  const out = unlifted();
  const { every, degrees, rise, fall } = life.idle;
  const next = chances(517);
  const between = ([low, high]: number[]) => low! + next() * (high! - low!);
  for (let at = between(every) / 2; at <= clock; at += between(every)) {
    const side = next() < 0.6 ? 'left' : 'right';
    // The right forefinger is the trigger's.
    const free = FINGERS.filter((name) => side === 'left' || name !== 'index');
    const first = Math.floor(next() * free.length);
    const names = next() < 0.5 ? [free[first]!] : [free[first]!, free[(first + 1) % free.length]!];
    const much = between(degrees);
    names.forEach((name, i) => raise_(out, side, name, much * rises(clock - at - i * life.stagger * 2, rise, 0, fall)));
  }
  return out;
}

/** A hand's pose with its fingers lifted so far. The right forefinger stays by its trigger. */
export function lifted(side: Side, pose: Pose, by: Record<Finger, number>): Pose {
  return held(
    Object.fromEntries(
      FINGERS.map((name) => {
        const shares = name === 'thumb' ? life.thumbShares[side] : life.shares;
        const much = side === 'right' && name === 'index' ? 0 : by[name];
        return [name, pose[name].map((v, i) => v - much * (shares[i] ?? 0))];
      }),
    ) as Pose,
  );
}
