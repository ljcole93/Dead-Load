// Where the shotgun and the hands are at a moment of a movement. It only reads
// the data, so that tests can check that one movement runs on into the next.
import data from '../data/weapon.json' with { type: 'json' };

export type Move = 'raise' | 'hold' | 'fire' | 'loadStart' | 'loadShell' | 'loadEnd';
export const MOVES: Move[] = ['raise', 'hold', 'fire', 'loadStart', 'loadShell', 'loadEnd'];

export interface Held {
  /** x, y, z in metres, then pitch, yaw and roll in degrees, from where it is held. */
  gun: number[];
  hand: number[];
  spent: number[];
  shell: number[];
  /** The forearms, turned about the wrists. */
  armL: number[];
  armR: number[];
  /** How far back the pump is. */
  pump: number;
  show: { shell: boolean; spent: boolean };
}

interface Key {
  at: number;
  gun?: number[];
  hand?: number[];
  spent?: number[];
  shell?: number[];
  armL?: number[];
  armR?: number[];
  pump?: number;
  show?: string[];
  /** How it goes from here to the next key. */
  ease?: 'in' | 'out' | 'linear';
}

const moves = data.moves as unknown as Record<Move, { seconds: number; keys: Key[] }>;

export const seconds = (move: Move): number => moves[move].seconds;

/** share is how far through the movement, from 0 to 1. */
export function held(move: Move, share: number): Held {
  const { keys } = moves[move];
  const at = Math.min(1, Math.max(0, share));
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1]!.at <= at) i++;
  const [a, b] = [keys[i]!, keys[i + 1]!];
  const part = Math.min(1, (at - a.at) / (b.at - a.at));
  // Gently away and gently there, unless the key says it snaps off or runs into a stop.
  const t = a.ease === 'out' ? 1 - (1 - part) ** 3 : a.ease === 'in' ? part * part : a.ease === 'linear' ? part : part * part * (3 - 2 * part);
  const between = (x: number[] | undefined, y: number[] | undefined, n: number) =>
    Array.from({ length: n }, (_, k) => (x?.[k] ?? 0) + ((y?.[k] ?? 0) - (x?.[k] ?? 0)) * t);
  const now = part >= 1 ? b : a;
  const shows = (what: string) => now.show?.includes(what) ?? false;
  return {
    gun: between(a.gun, b.gun, 6),
    hand: between(a.hand, b.hand, 6),
    spent: between(a.spent, b.spent, 6),
    shell: between(a.shell, b.shell, 3),
    armL: between(a.armL, b.armL, 3),
    armR: between(a.armR, b.armR, 3),
    pump: (a.pump ?? 0) + ((b.pump ?? 0) - (a.pump ?? 0)) * t,
    show: { shell: shows('shell'), spent: shows('spent') },
  };
}

/** What plays when the address asks to see them all: each in turn, with three shells loaded. */
const ALL: Move[] = ['raise', 'hold', 'fire', 'hold', 'fire', 'loadStart', 'loadShell', 'loadShell', 'loadShell', 'loadEnd', 'hold'];

/**
 * What ?weapon asks for: nothing more plays them all, a movement's name plays
 * that one over and over, and name:0.5 holds it half way through.
 */
export function playing(asked: string): (time: number) => { move: Move; share: number } {
  const [name, moment] = asked.split(':');
  const one = MOVES.find((m) => m === name);
  if (one && moment !== undefined) return () => ({ move: one, share: Number(moment) });
  const list = one ? [one] : ALL;
  const whole = list.reduce((sum, m) => sum + seconds(m), 0);
  return (time) => {
    let left = time % whole;
    for (const move of list) {
      if (left < seconds(move)) return { move, share: left / seconds(move) };
      left -= seconds(move);
    }
    return { move: list[0]!, share: 0 };
  };
}
