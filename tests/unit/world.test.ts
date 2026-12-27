import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import { NIGHT_TICKS, clockText, createWorld, isDawn, step, type World } from '../../src/sim/world.ts';

function run(seed: number, ticks: number): World {
  let world = createWorld(seed);
  for (let i = 0; i < ticks; i++) world = step(world);
  return world;
}

test('the same seed always plays the same night', () => {
  expect(run(42, 2000)).toEqual(run(42, 2000));
});

test('different seeds play different nights', () => {
  expect(run(1, 2000).wind).not.toBe(run(2, 2000).wind);
});

test('the night runs from 18:00 to 06:00 and then stops', () => {
  expect(clockText(createWorld(1))).toBe('18:00');
  expect(clockText(run(1, NIGHT_TICKS / 2))).toBe('00:00');
  expect(isDawn(run(1, NIGHT_TICKS - 1))).toBe(false);
  const dawn = run(1, NIGHT_TICKS);
  expect(isDawn(dawn)).toBe(true);
  expect(clockText(dawn)).toBe('06:00');
  expect(step(dawn)).toEqual(dawn);
});

test('the simulation never touches the screen, the real clock or unseeded random', () => {
  for (const file of readdirSync('src/sim')) {
    const code = readFileSync(`src/sim/${file}`, 'utf8').replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '');
    expect(code, file).not.toMatch(/\b(document|window|localStorage|Math\.random|Date|performance)\b/);
  }
});
