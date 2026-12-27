import { expect, test } from 'vitest';
import player from '../../src/data/player.json' with { type: 'json' };
import { type Door, SHUT, doorInReach, doorSolids, inDoorway, stepDoor } from '../../src/world/doors.ts';
import { buildLayout } from '../../src/world/layout.ts';
import { type Walker, walk } from '../../src/world/walker.ts';
import map from './rooms.json' with { type: 'json' };

// The two small test rooms, so these tests don't move with the station.
const { DOORS, DOOR_SECONDS, FLOORS, SOLIDS } = buildLayout(map);

const WEST = Math.PI / 2;
const SOUTH = Math.PI;
const EAST = -Math.PI / 2;

const OPEN: Door = { open: true, amount: 1 };
const closed = [SHUT, SHUT];
const at = (x: number, z: number, yaw: number, y = 0): Walker => ({ x, y, z, yaw, pitch: 0 });

function go(from: Walker, doors: readonly Door[], seconds: number, frame = 1 / 60): Walker {
  let walker = from;
  const solids = [...SOLIDS, ...doorSolids(DOORS, doors)];
  for (let t = 0; t < seconds - 1e-9; t += frame) {
    walker = walk(walker, { right: 0, forward: 1 }, player.sprintSpeed.max, frame, solids, FLOORS);
  }
  return walker;
}

const inReach = (walker: Walker, doors: readonly Door[] = closed): number | undefined =>
  doorInReach(walker, DOORS, doors, SOLIDS);

test.each([0, 1])('shut door %i cannot be walked through, even on slow frames', (i) => {
  const y = DOORS[i]!.bottom;
  const z = (DOORS[i]!.minZ + DOORS[i]!.maxZ) / 2;
  for (const frame of [1 / 60, 0.1, 2]) {
    expect(go(at(6.5, z, EAST, y), closed, 2, frame).x).toBeLessThanOrEqual(DOORS[i]!.minX - player.radius + 1e-6);
    expect(go(at(10.5, z, WEST, y), closed, 2, frame).x).toBeGreaterThanOrEqual(DOORS[i]!.maxX + player.radius - 1e-6);
  }
});

test.each([0, 1])('open door %i, walk through and shut it behind you', (i) => {
  const y = DOORS[i]!.bottom;
  const z = (DOORS[i]!.minZ + DOORS[i]!.maxZ) / 2;
  let walker = at(7.2, z, EAST, y);
  expect(inReach(walker)).toBe(i);
  let doors = closed.map((d, n) => (n === i ? { ...d, open: true } : d));
  for (let f = 0; f < 60; f++) doors = doors.map((d) => stepDoor(d, 1 / 60, DOOR_SECONDS));
  walker = go(walker, doors, 0.3);
  expect(walker.x).toBeGreaterThan(9.5);
  walker = { ...walker, yaw: WEST };
  expect(inReach(walker, doors)).toBe(i);
  const shut = go(walker, closed, 2);
  expect(shut.x).toBeGreaterThanOrEqual(DOORS[i]!.maxX + player.radius - 1e-6);
});

test('a door is in the way until it is fully open, and as soon as it is shutting', () => {
  const opening = stepDoor({ open: true, amount: 0 }, DOOR_SECONDS / 2, DOOR_SECONDS);
  expect(doorSolids(DOORS, [opening, OPEN])).toHaveLength(1);
  expect(doorSolids(DOORS, [OPEN, OPEN])).toHaveLength(0);
  expect(doorSolids(DOORS, [{ open: false, amount: 1 }, OPEN])).toHaveLength(1);
});

test('a door cannot be shut on someone standing in it', () => {
  const standing = at(8.3, 7, EAST);
  expect(inDoorway(standing, DOORS[0]!)).toBe(true);
  expect(inReach(standing, [OPEN, SHUT])).toBeUndefined();
});

test('Use is offered only close to a door and facing it', () => {
  expect(inReach(at(7.2, 7, EAST))).toBe(0);
  expect(inReach(at(9.8, 7, WEST))).toBe(0);
  expect(inReach(at(7.2, 7, WEST))).toBeUndefined();
  expect(inReach(at(7.2, 7, SOUTH))).toBeUndefined();
  expect(inReach(at(5.5, 7, EAST))).toBeUndefined();
});

test('Use does not reach a door on another level or through a wall', () => {
  expect(inReach(at(7.2, 1, EAST))).toBeUndefined();
  expect(inReach(at(7.2, 7, EAST, 2.5))).toBeUndefined();
  // Beside the doorway, looking at it through the corner of the wall.
  expect(inReach(at(7.6, 5.4, Math.atan2(-0.9, -1.0)))).toBeUndefined();
});

test('working doors while wandering never leaves the player inside one', () => {
  let walker = at(6, 7, EAST);
  let doors: Door[] = [...closed];
  let used = 0;
  for (let i = 0; i < 20000; i++) {
    // Head back and forth across the ground doorway, weaving.
    const toward = Math.floor(i / 60) % 2 === 0 ? EAST : WEST;
    walker = { ...walker, yaw: toward + Math.sin(i / 13) * 0.6 };
    const reach = inReach(walker, doors);
    if (reach !== undefined && i % 17 === 0) {
      doors = doors.map((d, n) => (n === reach ? { ...d, open: !d.open } : d));
      used++;
    }
    doors = doors.map((d) => stepDoor(d, 1 / 30, DOOR_SECONDS));
    walker = go(walker, doors, 1 / 30, 1 / 30);
    for (const solid of doorSolids(DOORS, doors)) expect(inDoorway(walker, solid)).toBe(false);
  }
  expect(used).toBeGreaterThan(20);
});
