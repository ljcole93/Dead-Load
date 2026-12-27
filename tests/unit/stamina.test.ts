import { expect, test } from 'vitest';
import player from '../../src/data/player.json' with { type: 'json' };
import { FULL_STAMINA, type Stamina, stepStamina } from '../../src/world/stamina.ts';

const length = player.staminaSeconds.start;

/** Runs sixty frames a second and returns how much of the time was sprinting. */
function run(from: Stamina, wantsSprint: boolean, seconds: number): { stamina: Stamina; sprinted: number } {
  let stamina = from;
  let sprinted = 0;
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    const step = stepStamina(stamina, wantsSprint, 1 / 60, length);
    stamina = step.stamina;
    sprinted += step.sprintSeconds;
  }
  return { stamina, sprinted };
}

const empty: Stamina = { level: 0, spent: true };

test('a full bar sprints for 6 seconds', () => {
  expect(run(FULL_STAMINA, true, 5.9).stamina.spent).toBe(false);
  const done = run(FULL_STAMINA, true, 6);
  expect(done.sprinted).toBeCloseTo(6);
  expect(done.stamina).toEqual({ level: 0, spent: true });
});

test('an empty bar is full again after 10 seconds', () => {
  expect(run(empty, false, 9.9).stamina.level).toBeLessThan(1);
  expect(run(empty, false, 10).stamina).toEqual(FULL_STAMINA);
});

test('once emptied there is no sprint until the bar is a quarter full', () => {
  const early = run(empty, true, 2.4);
  expect(early.sprinted).toBe(0);
  expect(early.stamina.spent).toBe(true);
  const recovered = run(empty, false, 2.5).stamina;
  expect(recovered.spent).toBe(false);
  expect(run(recovered, true, 0.5).sprinted).toBeCloseTo(0.5);
});

test('a bar that was never emptied can sprint again at any level', () => {
  const low: Stamina = { level: 0.1, spent: false };
  expect(run(low, true, 0.5).sprinted).toBeCloseTo(0.5);
});

test('a longer stamina setting sprints longer', () => {
  expect(stepStamina(FULL_STAMINA, true, 100, 12).sprintSeconds).toBeCloseTo(12);
});

test('one long frame cannot sprint past the end of the bar', () => {
  expect(stepStamina(FULL_STAMINA, true, 100, length).sprintSeconds).toBeCloseTo(length);
});
