import { Vector3 } from 'three';
import { expect, test } from 'vitest';
import { type Side, gripOf } from '../../src/world/hands.ts';
import { type Frame } from '../../src/world/weapon-motion.ts';
import { film, moving } from './hand-films.ts';
import { gaps, patches } from './hand-measure.ts';

// Wherever a hand holds the gun in a movement, it lies on it. By itself, so
// that it runs beside the other tests of the hands.

/**
 * The re-grips: when, which hand, which of its fingers, and how much further off
 * the gun those may be then, in millimetres. Seconds into a movement.
 */
const REGRIPS: [move: string, from: number, to: number, side: Side, fingers: string[], more: number][] = [
  ['raise', 0, 0.68, 'left', ['little', 'ring', 'middle', 'index', 'thumb'], 25], // closing as it comes up
  ['raise', 0, 0.68, 'right', ['little', 'ring', 'middle', 'thumb'], 25],
  ['fire', 0, 0.15, 'left', ['little', 'ring', 'middle'], 20], // the clench
  ['fire', 0, 0.15, 'right', ['little', 'ring', 'middle'], 20],
  ['fire', 0.13, 0.46, 'left', ['little', 'ring', 'middle'], 22], // the new hold before the pull
  ['fire', 0.12, 0.36, 'left', ['thumb'], 22], // and its thumb with them
  ['fire', 0, 0.38, 'right', ['thumb'], 20], // up off the stock with the shot
  ['fire', 0.6, 0.82, 'right', ['thumb'], 18],
  ['fire', 0.36, 0.8, 'right', ['index'], 22], // off the trigger while the fore-end works
  ['fire', 0.55, 0.83, 'left', ['little', 'ring', 'thumb'], 18], // settling
  ['fire', 0.55, 0.85, 'right', ['little', 'ring'], 18],
  // The slide to the new hold, after the push: the heel comes off and the fingers loosen.
  ['fire', 0.56, 0.75, 'left', ['web', 'base', 'little', 'ring', 'middle', 'index', 'thumb'], 12],
  // And its slide home, if it is still on the new hold when the next shot goes.
  ['fire', 0.1, 0.34, 'left', ['web', 'base', 'little', 'ring', 'middle', 'index', 'thumb'], 12],
  ['lower', 0.12, 0.7, 'left', ['little', 'ring', 'middle'], 18], // letting go
  ['lower', 0.12, 0.7, 'right', ['little', 'ring', 'middle', 'thumb'], 18],
  ['loadStart', 0, 0.2, 'left', ['little', 'ring', 'index'], 8], // peeling off the wood
  ['loadStart', 0.08, 0.4, 'right', ['little', 'ring'], 16],
  ['loadStart', 0.36, 0.69, 'right', ['middle', 'thumb'], 16],
  ['loadShell', 0.1, 0.38, 'right', ['little', 'ring'], 16],
  ['loadShell', 0.34, 0.6, 'right', ['thumb'], 16],
  ['loadShell', 0.52, 0.8, 'right', ['ring', 'middle'], 18],
  ['loadEnd', 0.1, 0.4, 'right', ['little', 'ring'], 16],
  ['loadEnd', 0.4, 0.69, 'right', ['middle', 'thumb'], 16],
  ['loadEnd', 0.56, 0.78, 'left', ['little', 'ring', 'thumb'], 16], // settling back on the wood
];

/**
 * How much further off the gun than the grip a part of a hand may be. Every part
 * at the blow of a shot and on the way up, where nothing is meant to be tight;
 * otherwise only the fingers that are taking a new hold.
 */
function loose(move: string, t: number, side: Side, part: string): number {
  const blow = (move === 'fire' && t < 0.35) || (move === 'raise' && t < 0.45) ? 6 : 0;
  const finger = part.split(' ')[0]!.replace(/'s$/, '');
  return Math.max(blow, ...REGRIPS.filter(([m, from, to, s, fingers]) => m === move && s === side && t >= from && t <= to && fingers.includes(finger)).map((r) => r[5]));
}

/**
 * How far into its own shell a picture of the shells is. One begins as the next
 * shell comes into sight, and they are not all as long: as if each took 0.8 s.
 */
function intoShell(frames: Frame[], n: number): number {
  const starts = frames.flatMap((frame, i) => (i === 0 || (frame.shellSeen && !frames[i - 1]!.shellSeen) ? [i] : []));
  const from = starts.filter((i) => i <= n).at(-1)!;
  const to = starts.find((i) => i > n) ?? frames.length;
  return ((n - from) / (to - from)) * 0.8;
}

test.each([
  ['L', 'left'],
  ['R', 'right'],
] as const)('wherever the %s hand is meant to hold the gun, its web, thumb and fingers lie on it', (end, side) => {
  const of = patches(end, side);
  const at = gripOf(side).at;
  const measured = new Set<string>();
  const worst: Record<string, [number, string]> = {};
  for (const [name, frames] of [...moving(), ['hold', film('hold', 0.5, 0.5)] as [string, Frame[]], ['new hold', film('hold', 0.5, 1.8, 'fire').slice(60)] as [string, Frame[]]])
    frames.forEach((frame, n) => {
      // The right hand never lets go. The left does to load, and is not holding until it is back.
      const on = at.clone().add(new Vector3(0, 0, frame.pump)).applyQuaternion(frame.gunTurn).add(frame.gun);
      if (side === 'left' && frame.move.startsWith('load') && frame.hand.distanceTo(on) > 0.001) return;
      const t = frame.move === 'loadShell' ? intoShell(frames, n) : n / 60;
      measured.add(frame.move);
      for (const [part, gap] of Object.entries(gaps(frame, of))) {
        // The little finger alone may stand off further: a wrong shape would be worse.
        const limit = (part.startsWith('little') ? 6 : side === 'right' && part.startsWith('base') ? 10 : 3) + loose(frame.move, t, side, part);
        const over = Math.max(gap - limit, -2 - gap);
        if (over > (worst[part]?.[0] ?? 0)) worst[part] = [over, `${part} ${gap.toFixed(1)} mm, allowed ${limit}, in ${name} picture ${n}`];
      }
    });
  for (const move of ['raise', 'hold', 'fire', 'lower']) expect(measured).toContain(move);
  expect(Object.values(worst).map(([, said]) => said)).toEqual([]);
}, 300_000);

