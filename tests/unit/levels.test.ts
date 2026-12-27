import { expect, test } from 'vitest';
import player from '../../src/data/player.json' with { type: 'json' };
import { floorUnder } from '../../src/world/collision.ts';
import { buildLayout } from '../../src/world/layout.ts';
import { type Walker, walk } from '../../src/world/walker.ts';
import map from './rooms.json' with { type: 'json' };

// The two small test rooms, so these tests don't move with the station.
const { FLOORS, SOLIDS, START } = buildLayout(map);

const LANDING = map.decks[0]!.height;
const NORTH = 0;
const WEST = Math.PI / 2;
const SOUTH = Math.PI;
const EAST = -Math.PI / 2;

/** Walks straight ahead, a frame at a time, and reports every height passed. */
function go(from: Walker, yaw: number, seconds: number, frame = 1 / 60, heights: number[] = []): Walker {
  let walker = { ...from, yaw };
  for (let t = 0; t < seconds - 1e-9; t += frame) {
    walker = walk(walker, { right: 0, forward: 1 }, 3, frame, SOLIDS, FLOORS);
    heights.push(walker.y);
  }
  return walker;
}

const at = (x: number, z: number, y = 0): Walker => ({ x, y, z, yaw: 0, pitch: 0 });

test.each([1 / 120, 1 / 60, 0.1])(
  'up one stairway, along the landing and down the other, in frames of %f s',
  (frame) => {
    const heights: number[] = [0];
    const up = go({ ...START, pitch: 0 }, NORTH, 4, frame, heights);
    expect(up.y).toBeCloseTo(LANDING);
    const along = go(up, EAST, 5, frame, heights);
    expect(along.x).toBeGreaterThan(13);
    expect(along.y).toBeCloseTo(LANDING);
    const down = go(along, SOUTH, 4, frame, heights);
    expect(down.z).toBeGreaterThan(7);
    expect(down.y).toBe(0);
    // No jolts: the height never changes faster than the slope allows.
    const most = 3 * frame * (LANDING / 4) + 1e-6;
    for (let i = 1; i < heights.length; i++) {
      expect(Math.abs(heights[i]! - heights[i - 1]!)).toBeLessThanOrEqual(most);
    }
  },
);

test('walking on a slant up a stairway slides along its rail without sticking', () => {
  const end = go({ ...START, pitch: 0 }, NORTH + 0.3, 4);
  expect(end.y).toBeCloseTo(LANDING);
});

test('a stairway cannot be climbed from its side', () => {
  const end = go(at(1.5, 3.5), EAST, 3);
  expect(end.y).toBe(0);
  expect(end.x).toBeLessThan(3 - player.radius);
});

test('the ground under the landing can be walked, up to the back of the stairs', () => {
  const under = go(at(6.5, 1), WEST, 0.3);
  expect(under.y).toBe(0);
  const stopped = go(at(4, 1), SOUTH, 2);
  expect(stopped.y).toBe(0);
  expect(stopped.z).toBeLessThan(2 - player.radius + 1e-6);
});

test('the ground doorway leads from one room to the other', () => {
  const end = go(at(5.5, 7), EAST, 2);
  expect(end.x).toBeGreaterThan(10);
  expect(end.y).toBe(0);
});

test('a long wander from the ground or the landing never falls or leaves the floor', () => {
  const starts = [at(START.x, START.z), at(6.5, 1, LANDING), at(11, 1, LANDING), at(4, 4, LANDING / 2)];
  let highest = 0;
  for (const start of starts) {
    let walker = start;
    for (let i = 0; i < 5000; i++) {
      walker = { ...walker, yaw: walker.yaw + Math.sin(i / 23) * 0.3 };
      const before = walker.y;
      walker = walk(walker, { right: 0, forward: 1 }, player.sprintSpeed.max, 0.1, SOLIDS, FLOORS);
      highest = Math.max(highest, walker.y);
      expect(floorUnder(FLOORS, walker.x, walker.z, walker.y)).toBeCloseTo(walker.y);
      // A fall would be the whole height at once.
      expect(Math.abs(walker.y - before)).toBeLessThanOrEqual((player.sprintSpeed.max * 0.1 * LANDING) / 4 + 1e-6);
    }
  }
  expect(highest).toBeCloseTo(LANDING);
});

test('every open edge of the landing holds the player in', () => {
  // Straight at each edge from the middle of each stretch of it.
  const tries: [number, number, number][] = [
    [6.5, 1, SOUTH], [10.5, 1, SOUTH], [6.5, 1, NORTH], [4, 1, WEST], [13, 1, EAST],
  ];
  for (const [x, z, yaw] of tries) expect(go(at(x, z, LANDING), yaw, 3).y).toBeCloseTo(LANDING);
});
