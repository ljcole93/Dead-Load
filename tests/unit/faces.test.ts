import { expect, test } from 'vitest';
import data from '../../src/data/combat.json' with { type: 'json' };
import { type Around, type Blow, type Dead, type Walker, addWalker, createDead, createSiege, hitWalker, hunt, stepDead } from '../../src/combat/dead.ts';
import { type Face, keptOff, sizeOf } from '../../src/combat/faces.ts';
import type { Barriers } from '../../src/combat/ground.ts';
import { type Spot, buildGrid } from '../../src/combat/grid.ts';
import { TOP, past } from './dead-shape.ts';

// No part of one of the dead passes a shut door or a standing section, and its
// hands land on what it beats. The bodies are read from the finished model.

const grid = buildGrid();
const siege = createSiege(grid);
const { faces } = siege;
// The gate yard door, and a section of the east fence well away from the corners.
const DOOR = 1;
const door = faces.door[DOOR]!;
const SECTION = faces.section.findIndex((f) => f.axis === 'x' && f.middle === 72 && f.low > 3 && f.high < 10);
const section = faces.section[SECTION]!;
// A centimetre: less than the fingers of one hand are thick.
const THROUGH = 0.01;

const barriers = (open?: number): Barriers => ({
  doors: grid.ground.doors.map((_, i) => i !== open),
  sections: grid.ground.sections.map(() => true),
});
const inside: Spot = { x: 44, y: 0, z: 15 };
/** This many, in files going back from the door on the side away from the player. */
const crowd = (count: number, x: number, z: number) =>
  Array.from({ length: count }, (_, i) => ({ x: x + Math.floor(i / 5) * 0.8, y: 0, z: z + ((i % 5) - 2) * 0.8 })).reduce(
    (dead, at) => addWalker(dead, at, -Math.PI / 2),
    createDead(1),
  );

interface Run {
  dead: Dead;
  blows: Blow[];
  /** The furthest any part of any of them got past the face, and what it was doing. */
  worst: { by: number; doing: string };
}

function run(dead: Dead, around: Around, seconds: number, face: Face, each?: (walkers: readonly Walker[]) => void): Run {
  const blows: Blow[] = [];
  let worst = { by: -Infinity, doing: '' };
  for (let t = 0; t < seconds * 20; t++) {
    const stepped = stepDead(siege, hunt(dead), around);
    dead = stepped.dead;
    blows.push(...stepped.blows);
    for (const w of dead.walkers) {
      const by = past(w, face);
      if (by > worst.by) worst = { by, doing: w.doing };
    }
    each?.(dead.walkers);
  }
  return { dead, blows, worst };
}

const atDoor: Around = { player: inside, barriers: barriers(), noises: [] };

test('the numbers are the model’s own', () => {
  expect(data.face.modelMetres).toBeCloseTo(TOP, 3);
  /** How far in front of its own middle one of the model's size gets, read from 10 m behind a face. */
  const reach = (doing: Walker['doing'], cramped = false) => {
    const w: Walker = { ...addWalker(createDead(1), { x: 0, y: 0, z: -10 }).walkers[0]!, doing, cramped };
    return (past(w, { axis: 'z', middle: 0, half: 0, aside: 0, low: -99, high: 99, rect: grid.ground.doors[0]! }) + 10) / sizeOf(0);
  };
  expect(Math.abs(reach('beat') - data.face.armMetres)).toBeLessThan(0.015);
  expect(Math.abs(reach('reach') - data.face.reachArmMetres)).toBeLessThan(0.015);
  for (const doing of ['idle', 'walk', 'chase', 'hit'] as const) expect(reach(doing), doing).toBeLessThanOrEqual(data.face.armMetres);
  expect(reach('fall', true), 'a fall with no room').toBeLessThanOrEqual(data.face.armMetres);
});

test('twenty against a shut door for 30 s put nothing through it, and their blows land', () => {
  let onIt = -Infinity;
  const beaters = new Set<number>();
  const { blows, worst } = run(crowd(20, 47.2, 15), atDoor, 30, door, (walkers) => {
    for (const w of walkers) {
      if (w.doing !== 'beat') continue;
      beaters.add(w.id);
      onIt = Math.max(onIt, past(w, door));
    }
  });
  expect(worst.by, worst.doing).toBeLessThan(THROUGH);
  expect(blows.length).toBeGreaterThan(20);
  expect(blows.every((b) => b.on.kind === 'door' && b.on.index === DOOR)).toBe(true);
  expect(beaters.size).toBeGreaterThanOrEqual(2);
  // Their hands get to it: to within 2 cm of the face.
  expect(onIt).toBeGreaterThan(-0.02);
});

test('those pounding stand abreast at arm’s length, and the rest queue behind', () => {
  const { dead } = run(crowd(20, 47.2, 15), atDoor, 30, door);
  const front = dead.walkers.filter((w) => w.doing === 'beat');
  expect(front.length).toBeGreaterThanOrEqual(2);
  for (const w of front) expect(Math.abs(w.x - door.middle) - keptOff(door, w.id)).toBeLessThan(0.05);
  for (const [i, a] of front.entries()) for (const b of front.slice(i + 1)) expect(Math.abs(a.z - b.z)).toBeGreaterThan(0.45);
  for (const w of dead.walkers) expect(Math.abs(w.x - door.middle) - keptOff(door, w.id)).toBeGreaterThan(-1e-3);
});

test('and the same at a section of the fence', () => {
  const outside = crowd(20, 73.6, (section.low + section.high) / 2);
  const around: Around = { player: { x: 69, y: 0, z: (section.low + section.high) / 2 }, barriers: barriers(), noises: [] };
  let onIt = -Infinity;
  const { blows, worst } = run(outside, around, 30, section, (walkers) => {
    for (const w of walkers) if (w.doing === 'beat') onIt = Math.max(onIt, past(w, section));
  });
  expect(worst.by, worst.doing).toBeLessThan(THROUGH);
  expect(blows.length).toBeGreaterThan(20);
  expect(blows.every((b) => b.on.kind === 'section')).toBe(true);
  expect(onIt).toBeGreaterThan(-0.02);
});

test('nor through the gate, going straight at somebody beyond it', () => {
  const gate = faces.gate[0]!;
  const z = (gate.low + gate.high) / 2;
  const around: Around = { player: { x: 70, y: 0, z }, barriers: barriers(), noises: [] };
  // Its tall posts are 0.34 m through, and hide whatever reaches into them.
  const bars = { ...gate, low: gate.low + 0.17, high: gate.high - 0.17 };
  const { worst } = run(crowd(10, 73.6, z), around, 20, bars);
  expect(worst.by, worst.doing).toBeLessThan(THROUGH);
});

test('ten get through one doorway once it opens', () => {
  const waiting = run(crowd(10, 47.2, 15), atDoor, 10, door).dead;
  const through = new Set<number>();
  run(waiting, { ...atDoor, barriers: barriers(DOOR) }, 20, door, (walkers) => {
    for (const w of walkers) if (w.x < 45) through.add(w.id);
  });
  expect(through.size).toBe(10);
});

test('a door that shuts pushes those at arm’s length back to it', () => {
  // Stood in the alcove and out to the sides of it, facing it, as they would be with it open.
  const close = [14.4, 15, 15.6].reduce((dead, z) => addWalker(dead, { x: 45.95, y: 0, z }, -Math.PI / 2), createDead(1));
  let dead = run(close, atDoor, 0.5, door).dead;
  for (const w of dead.walkers) expect(Math.abs(w.x - door.middle)).toBeGreaterThanOrEqual(keptOff(door, w.id) - 1e-3);
  dead = run(dead, atDoor, 3, door).dead;
  const { worst } = run(dead, atDoor, 5, door);
  expect(worst.by, worst.doing).toBeLessThan(THROUGH);
});

test.each([
  ['chest', false],
  ['chest', true],
  ['head', false],
  ['left', false],
  ['right', false],
  ['legs', false],
] as const)('one killed right at a door puts nothing through it, shot in the %s (from close by: %s)', (where, near) => {
  let dead = run(crowd(6, 47.2, 15), atDoor, 8, door).dead;
  for (const w of dead.walkers) dead = hitWalker(dead, w.id, 99, where, near);
  const { worst, dead: after } = run(dead, atDoor, 3, door);
  expect(after.walkers.every((w) => w.doing === 'down')).toBe(true);
  expect(worst.by, worst.doing).toBeLessThan(THROUGH);
});
