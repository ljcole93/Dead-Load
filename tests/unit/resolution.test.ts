import { expect, test } from 'vitest';
import tune from '../../src/data/resolution.json' with { type: 'json' };
import { FULL_RESOLUTION, type Resolution, stepResolution } from '../../src/world/resolution.ts';

function run(from: Resolution, fps: number, seconds: number): Resolution {
  let now = from;
  for (let i = 0; i < Math.round(fps * seconds); i++) now = stepResolution(now, 1 / fps);
  return now;
}

/** A phone on which drawing is what is slow, so fewer pixels mean more frames. */
function struggle(fps: number, seconds: number): Resolution {
  let now = FULL_RESOLUTION;
  for (let time = 0; time < seconds; ) {
    const frame = (now.scale * now.scale) / fps;
    now = stepResolution(now, frame);
    time += frame;
  }
  return now;
}

test('slow frames lower the resolution, but not below the least', () => {
  expect(run(FULL_RESOLUTION, 35, 1.1).scale).toBeCloseTo(1 - tune.step);
  expect(struggle(8, 60).scale).toBe(tune.minScale);
});

test('a frame rate capped at 30 keeps full resolution', () => {
  expect(run(FULL_RESOLUTION, 30, 60).scale).toBe(1);
});

test('quick frames keep full resolution, and bring it back after a slow patch', () => {
  expect(run(FULL_RESOLUTION, 120, 30).scale).toBe(1);
  const slowed = run(FULL_RESOLUTION, 20, 2.2);
  expect(slowed.scale).toBeLessThan(1);
  expect(run(slowed, 60, 30).scale).toBe(1);
});

test('a rise that proves too much is tried again only after a longer wait', () => {
  let now = run(FULL_RESOLUTION, 20, 1.1);
  now = run(now, 60, tune.raiseAfterSeconds + 0.1);
  expect(now.scale).toBe(1);
  now = run(now, 20, 1.1);
  expect(now.wait).toBe(tune.raiseAfterSeconds * 2);
});

test('leaving the app does not count as a slow frame', () => {
  expect(stepResolution(FULL_RESOLUTION, 30)).toEqual(FULL_RESOLUTION);
});
