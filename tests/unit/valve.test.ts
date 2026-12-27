import { expect, test } from 'vitest';
import player from '../../src/data/player.json' with { type: 'json' };
import { SHUT_VALVE, TURN_TICKS, type Valve, startTurning, stepValve, stopTurning, valvePosition } from '../../src/sim/valve.ts';
import { buildLayout } from '../../src/world/layout.ts';
import { gapTo, reachTo } from '../../src/world/reach.ts';
import { type Walker, walk } from '../../src/world/walker.ts';
import { keepWorking, startWork } from '../../src/world/work.ts';
import map from './rooms.json' with { type: 'json' };

// The two small test rooms, so these tests don't move with the station.
const { SOLIDS, VALVE } = buildLayout(map);

const WEST = Math.PI / 2;
const EAST = -Math.PI / 2;
const at = (x: number, z: number, yaw: number, y = 0): Walker => ({ x, y, z, yaw, pitch: 0 });
const front = at(VALVE.maxX + 0.8, VALVE.at.z, WEST);

function turn(valve: Valve, ticks: number): Valve {
  for (let i = 0; i < ticks; i++) valve = stepValve(valve);
  return valve;
}

test('half-turn it, leave, come back and finish from where you stopped', () => {
  let valve = turn(startTurning(SHUT_VALVE), TURN_TICKS / 2);
  expect(valvePosition(valve)).toBe(0.5);
  valve = turn(stopTurning(valve), 1000);
  expect(valvePosition(valve)).toBe(0.5);
  valve = turn(startTurning(valve), TURN_TICKS / 2);
  expect(valve).toEqual({ ticks: TURN_TICKS, opening: false, turning: false });
});

test('an open valve closes on the next turn, and stops when shut', () => {
  const open = turn(startTurning(SHUT_VALVE), TURN_TICKS * 2);
  expect(valvePosition(open)).toBe(1);
  expect(turn(startTurning(open), TURN_TICKS * 2)).toEqual(SHUT_VALVE);
});

test('Use reaches the valve only close up and facing it', () => {
  expect(reachTo(front, VALVE, SOLIDS)).toBeDefined();
  expect(reachTo({ ...front, yaw: EAST }, VALVE, SOLIDS)).toBeUndefined();
  expect(reachTo({ ...front, x: VALVE.maxX + 2.5 }, VALVE, SOLIDS)).toBeUndefined();
  expect(reachTo({ ...front, y: 2.5 }, VALVE, SOLIDS)).toBeUndefined();
});

test('the valve cannot be walked through', () => {
  let walker = front;
  for (let i = 0; i < 120; i++) walker = walk(walker, { right: 0, forward: 1 }, 5, 1 / 60, SOLIDS);
  expect(gapTo(walker, VALVE)).toBeCloseTo(player.radius);
});

test('looking around keeps working, walking away stops it', () => {
  let work = startWork(front, VALVE);
  expect(keepWorking(work, { ...front, yaw: EAST }, VALVE)).toBeDefined();
  // A small shuffle is not walking away.
  expect(keepWorking(work, { ...front, x: front.x + 0.2 }, VALVE)).toBeDefined();
  expect(keepWorking(work, { ...front, x: front.x + 0.6 }, VALVE)).toBeUndefined();
  // Stepping closer and then back counts from the closest point.
  work = keepWorking(work, { ...front, x: front.x - 0.4 }, VALVE)!;
  expect(keepWorking(work, { ...front, x: front.x + 0.2 }, VALVE)).toBeUndefined();
});
