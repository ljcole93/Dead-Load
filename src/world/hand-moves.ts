// The movements of the hands and the gun, as data: src/data/hand-moves.json,
// made by art/just_fit.ts from JUST's "Animated Shotgun" (CC BY 4.0, see
// docs/ASSETS.md). Nothing here is drawn, so that tests can run it.
import { Quaternion, Vector3 } from 'three';
import data from '../data/hand-moves.json' with { type: 'json' };
import { along } from './hand-path.ts';

export type Clip = keyof typeof data.moves;
type Track = keyof (typeof data.moves)['loadShell'];

export const secondsOf = (clip: Clip): number => data.moves[clip].seconds;

const rows = (clip: Clip, track: Track): number[][] => {
  const found = (data.moves[clip] as Record<string, unknown>)[track] as number[] | number[][];
  return typeof found[0] === 'number' ? (found as number[]).map((v) => [v]) : (found as number[][]);
};
/** Each track as keys, worked out once. */
const keys = new Map<string, { t: number; v: number[] }[]>();

/**
 * A track's numbers at a time: one flowing line through its pictures, at rest at
 * both ends. Kept is for what has limits, which no number then goes past.
 */
export function read(clip: Clip, track: Track, t: number, kept = false): number[] {
  const name = `${clip} ${track}`;
  let all = keys.get(name);
  if (!all) keys.set(name, (all = rows(clip, track).map((v, i) => ({ t: i / data.rate, v }))));
  // The two pictures either side are all that the line needs.
  const i = Math.max(0, Math.min(all.length - 2, Math.floor(t * data.rate)));
  return along(all.slice(Math.max(0, i - 1), i + 3), t, kept);
}

export const vectorAt = (clip: Clip, track: Track, t: number): Vector3 => new Vector3(...(read(clip, track, t) as [number, number, number]));
export const turnAt = (clip: Clip, track: Track, t: number): Quaternion => new Quaternion(...(read(clip, track, t) as [number, number, number, number])).normalize();

/** When a movement's pump starts back, stops there and is home again. */
export function pumpTimes(clip: Clip): { from: number; back: number; home: number } {
  const pump = data.moves[clip].pump;
  const first = pump.findIndex((v) => v > 0.02);
  const most = Math.max(...pump);
  const back = pump.findIndex((v) => v > most - 0.001);
  const home = pump.findIndex((v, i) => i > back && v < 0.02);
  return { from: (first - 1) / data.rate, back: back / data.rate, home: home / data.rate };
}
