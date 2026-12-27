import { expect, test } from 'vitest';
import player from '../../src/data/player.json' with { type: 'json' };
import { type Rect, slide } from '../../src/world/collision.ts';
import { ROOM_DEPTH, ROOM_WIDTH, SOLIDS, START } from '../../src/world/layout.ts';
import { type Walker, look, stickFrom, walk } from '../../src/world/walker.ts';

const r = player.radius;
const wall: Rect = { minX: 2, minZ: -10, maxX: 3, maxZ: 10 };

/** How far the player's edge is from the nearest solid. Negative is inside. */
function gap(x: number, z: number): number {
  return Math.min(
    ...SOLIDS.map((s) => Math.hypot(x - Math.min(s.maxX, Math.max(s.minX, x)), z - Math.min(s.maxZ, Math.max(s.minZ, z))) - r),
  );
}

test('walking at a wall on a slant slides along it', () => {
  const end = slide({ x: 1, z: 0 }, 3, 3, r, [wall]);
  expect(end.x).toBeCloseTo(2 - r);
  expect(end.z).toBeCloseTo(3);
});

test('a long step cannot jump over a thin wall', () => {
  const thin: Rect = { minX: 2, minZ: -1, maxX: 2.1, maxZ: 1 };
  expect(slide({ x: 0, z: 0 }, 10, 0, r, [thin]).x).toBeCloseTo(2 - r);
});

test('two boxes side by side have no seam to catch on', () => {
  const row: Rect[] = [
    { minX: 2, minZ: -10, maxX: 3, maxZ: 0 },
    { minX: 2, minZ: 0, maxX: 3, maxZ: 10 },
  ];
  let p = { x: 2 - r, z: -2 };
  for (let i = 0; i < 100; i++) p = slide(p, 0.01, 0.05, r, row);
  expect(p.x).toBeCloseTo(2 - r);
  expect(p.z).toBeCloseTo(3);
});

test('a long wander never ends inside a wall, box or pillar', () => {
  let walker: Walker = { ...START, pitch: 0 };
  let closest = Infinity;
  for (let i = 0; i < 20000; i++) {
    walker = { ...walker, yaw: walker.yaw + Math.sin(i / 37) * 0.08 };
    walker = walk(walker, { right: Math.sin(i / 91), forward: 1 }, player.walkSpeed.max, 0.1, SOLIDS);
    closest = Math.min(closest, gap(walker.x, walker.z));
    expect(walker.x).toBeGreaterThan(0);
    expect(walker.x).toBeLessThan(ROOM_WIDTH);
    expect(walker.z).toBeGreaterThan(0);
    expect(walker.z).toBeLessThan(ROOM_DEPTH);
  }
  expect(closest).toBeGreaterThan(-1e-6);
});

test('forward and right follow where the player faces', () => {
  const east: Walker = { x: 0, z: 0, yaw: -Math.PI / 2, pitch: 0 };
  const ahead = walk(east, { right: 0, forward: 1 }, 2, 1, []);
  expect([ahead.x, ahead.z]).toEqual([expect.closeTo(2), expect.closeTo(0)]);
  const aside = walk(east, { right: 1, forward: 0 }, 2, 1, []);
  expect([aside.x, aside.z]).toEqual([expect.closeTo(0), expect.closeTo(2)]);
});

test('the stick has a dead zone, grows from zero and stops at full speed', () => {
  expect(stickFrom(0, 0)).toEqual({ right: 0, forward: 0 });
  expect(stickFrom(0, -player.stickRadiusPixels * player.stickDeadZone)).toEqual({ right: 0, forward: 0 });
  expect(stickFrom(0, -player.stickRadiusPixels * 0.2).forward).toBeLessThan(0.15);
  const far = stickFrom(300, -400);
  expect(Math.hypot(far.right, far.forward)).toBeCloseTo(1);
  expect(far.forward).toBeGreaterThan(0);
});

test('looking turns with the drag and stops short of straight up', () => {
  const start: Walker = { x: 0, z: 0, yaw: 0, pitch: 0 };
  expect(look(start, 100, 0, 1).yaw).toBeLessThan(0);
  expect(look(start, 100, 0, 2).yaw).toBeCloseTo(look(start, 100, 0, 1).yaw * 2);
  expect(look(start, 0, -10000, 1).pitch).toBeCloseTo((player.pitchLimitDegrees * Math.PI) / 180);
});
