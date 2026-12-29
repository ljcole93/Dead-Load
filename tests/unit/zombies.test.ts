import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import dead from '../../src/data/zombies.json' with { type: 'json' };
import { inTheWay } from '../../src/world/collision.ts';
import { STATION } from '../../src/world/layout.ts';
import { nearest } from '../../src/world/nearest.ts';
import { HALLS, within } from '../../src/world/rooms.ts';

interface Gltf {
  nodes: { name: string }[];
  meshes: { primitives: { attributes: { POSITION: number; TEXCOORD_0: number }; indices: number }[] }[];
  accessors: { count: number }[];
  animations?: { name: string }[];
  skins?: { joints: number[] }[];
}

/** The description at the front of a GLB file. */
function read(file: string): Gltf {
  const bytes = readFileSync(new URL(`../../src/assets/models/${file}`, import.meta.url));
  return JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12))) as Gltf;
}

const weighs = (file: string) => readFileSync(new URL(`../../src/assets/${file}`, import.meta.url)).length;
const all = [...dead.few, ...dead.crowd];
const triangles = (file: string) => {
  const { meshes, accessors } = read(file);
  return accessors[meshes[0]!.primitives[0]!.indices]!.count / 3;
};

test('the zombies stand clear of everything and have the animations they play', () => {
  const can = read('zombie.glb').animations?.map((a) => a.name);
  for (const z of all) {
    const where = `${z.look} at ${z.x}, ${z.z}`;
    const [x, south] = [z.x * STATION.CELL, z.z * STATION.CELL];
    expect(within(HALLS.boiler, x, z.height + 0.1, south), where).toBe(true);
    const near = STATION.SOLIDS.filter((s) => {
      const away = Math.hypot(Math.max(0, s.minX - x, x - s.maxX), Math.max(0, s.minZ - south, south - s.maxZ));
      return away < 0.3 && inTheWay(s, x, south, z.height);
    });
    expect(near, where).toEqual([]);
    const moves = z.habits.map((h) => h.moves);
    expect(new Set(moves).size, where).toBe(moves.length);
    for (const move of moves) expect(can, where).toContain(move);
  }
});

test('a few stand about, and the crowd makes them twenty, none inside another', () => {
  expect(dead.few.length).toBe(4);
  expect(all.length).toBe(20);
  for (const [i, a] of all.entries()) {
    for (const b of all.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z) * STATION.CELL, `${a.x}, ${a.z} and ${b.x}, ${b.z}`).toBeGreaterThan(0.9);
  }
});

test('no two of the few look alike or do the same thing', () => {
  expect(new Set(dead.few.map((z) => z.look)).size).toBe(dead.few.length);
  expect(new Set(dead.few.map((z) => z.habits[0]!.moves)).size).toBe(dead.few.length);
});

test('the zombies share one body, light enough for a crowd', () => {
  const { meshes, accessors, skins } = read('zombie.glb');
  const [body, ...rest] = meshes.flatMap((m) => m.primitives);
  expect(rest.length).toBe(0);
  expect(triangles('zombie.glb')).toBeLessThanOrEqual(2999);
  expect(accessors[body!.attributes.POSITION]!.count).toBeLessThanOrEqual(1735);
  expect(skins![0]!.joints.length).toBeLessThanOrEqual(20);
  expect(weighs('models/zombie.glb')).toBeLessThanOrEqual(175_000);
  for (const { look } of all) expect(weighs(`textures/zombie-${look}.webp`) + weighs(`textures/zombie-${look}-bumps.webp`), look).toBeLessThanOrEqual(110_000);
});

test('the far body is much lighter and fits the same bones', () => {
  const [near, far] = [read('zombie.glb'), read('zombie-far.glb')];
  const bones = (g: Gltf) => g.skins![0]!.joints.map((j) => g.nodes[j]!.name);
  expect(bones(far)).toEqual(bones(near));
  expect(far.meshes[0]!.primitives.length).toBe(1);
  expect(triangles('zombie-far.glb')).toBeLessThanOrEqual(triangles('zombie.glb') / 3);
  expect(weighs('models/zombie-far.glb')).toBeLessThanOrEqual(35_000);
});

test('a whole crowd in full view stays within the triangle budget', () => {
  // The bodies alone, with a full body and a shadow on each of three lamps for the nearest.
  const cost = dead.full.count * triangles('zombie.glb') + (all.length - dead.full.count) * triangles('zombie-far.glb') + dead.shadows.count * 3 * triangles('zombie-far.glb');
  expect(cost).toBeLessThanOrEqual(26_000);
});

test('only the nearest few are picked, and one already picked holds its place', () => {
  expect(nearest([5, 1, 9, 2], [false, false, false, false], 2, 8, 0.5)).toEqual([false, true, false, true]);
  expect(nearest([9, 1], [false, false], 2, 8, 0.5)).toEqual([false, true]);
  expect(nearest([3, 3.2], [false, true], 1, 8, 0.5)).toEqual([false, true]);
  expect(nearest([Infinity], [true], 1, 8, 0.5)).toEqual([false]);
});
