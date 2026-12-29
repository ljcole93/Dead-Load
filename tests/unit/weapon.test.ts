import { expect, test } from 'vitest';
import { chances, flashAt, lightAt } from '../../src/world/weapon-shot.ts';
import { type Held, type Move, MOVES, held, playing, seconds } from '../../src/world/weapon-pose.ts';

/** Everything of a pose that is seen to move, apart from what is out of sight. */
const where = ({ gun, hand, armL, armR, pump }: Held) => [...gun, ...hand, ...armL, ...armR, pump];
const same = (a: [Move, number], b: [Move, number]) => where(held(...a)).forEach((v, i) => expect(v, `${a} to ${b}, ${i}`).toBeCloseTo(where(held(...b))[i]!, 6));

test('one movement of the shotgun runs on into the next without a jump', () => {
  same(['raise', 1], ['hold', 0]);
  same(['hold', 1], ['hold', 0]);
  same(['fire', 0], ['hold', 0]);
  same(['fire', 1], ['hold', 0]);
  same(['loadStart', 0], ['hold', 0]);
  same(['loadStart', 1], ['loadShell', 0]);
  // Once for each shell, and then away.
  same(['loadShell', 1], ['loadShell', 0]);
  same(['loadShell', 1], ['loadEnd', 0]);
  same(['loadEnd', 1], ['hold', 0]);
});

test('nothing in a movement jumps from one sixtieth of a second to the next', () => {
  for (const move of MOVES) {
    for (let t = 0; t < seconds(move); t += 1 / 60) {
      const [a, b] = [held(move, t / seconds(move)), held(move, (t + 1 / 60) / seconds(move))];
      // Metres a second. The kick of a shot snaps the gun back far faster than hands move it.
      for (const [name, limit] of [['gun', move === 'fire' ? 5 : 3], ['hand', 3]] as const) {
        const gone = Math.hypot(...[0, 1, 2].map((i) => b[name][i]! - a[name][i]!));
        expect(gone * 60, `${move} ${name} at ${t.toFixed(2)}`).toBeLessThan(limit);
      }
      expect(Math.abs(b.pump - a.pump) * 60, `${move} pump at ${t.toFixed(2)}`).toBeLessThan(2);
    }
  }
});

test('the hand stays on the pump while it is held and worked', () => {
  for (const move of ['hold', 'fire'] as const) {
    for (let share = 0; share <= 1; share += 0.02) expect(held(move, share).hand, move).toEqual([0, 0, 0, 0, 0, 0]);
  }
  expect(Math.max(...Array.from({ length: 50 }, (_, i) => held('fire', i / 50).pump))).toBeGreaterThan(0.05);
});

test('the kick is over in the first sixteenth of a second and settles past where it was', () => {
  const at = (ms: number) => held('fire', ms / 1000 / seconds('fire')).gun;
  // Back into the shoulder and muzzle up, then down past level and to rest.
  expect(at(50)[3]).toBeGreaterThan(9);
  expect(at(50)[2]).toBeGreaterThan(0.05);
  expect(at(270)[3]).toBeLessThan(-1);
  expect(Math.abs(at(380)[3]!)).toBeLessThan(0.6);
});

test('a shell is only seen in the hand while loading, and thrown out while firing', () => {
  for (const move of MOVES) {
    const shown = Array.from({ length: 101 }, (_, i) => held(move, i / 100).show);
    expect(shown.some((s) => s.shell), move).toBe(move === 'loadShell');
    expect(shown.some((s) => s.spent), move).toBe(move === 'fire');
  }
});

test('the address picks a movement and a moment, or plays them all', () => {
  expect(playing('fire:0.5')(9)).toEqual({ move: 'fire', share: 0.5 });
  expect(playing('fire')(seconds('fire') * 1.5).share).toBeCloseTo(0.5);
  expect(playing('')(0)).toEqual({ move: 'raise', share: 0 });
  expect(playing('')(seconds('raise') + 0.1).move).toBe('hold');
});

test('a flash is over in two pictures at thirty a second, and no two shots are alike', () => {
  expect(flashAt(0)).toBe(1);
  expect(flashAt(1 / 30)).toBeLessThan(0.5);
  expect(flashAt(2 / 30)).toBe(0);
  expect(lightAt(0.1)).toBe(0);
  const draws = (shot: number) => Array.from({ length: 6 }, chances(shot));
  expect(draws(1)).toEqual(draws(1));
  expect(draws(1)).not.toEqual(draws(2));
});
