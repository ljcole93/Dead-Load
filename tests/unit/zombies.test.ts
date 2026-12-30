import { readFileSync } from 'node:fs';
import { SkinnedMesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { expect, test } from 'vitest';
import combat from '../../src/data/combat.json' with { type: 'json' };
import dead from '../../src/data/zombies.json' with { type: 'json' };
import { createDead, createSiege, hitWalker } from '../../src/combat/dead.ts';
import { buildGrid } from '../../src/combat/grid.ts';
import { GAPS, MOST, barriersFor, gather, inTheDoorway, inWalls, withCount } from '../../src/combat/horde.ts';
import player from '../../src/data/player.json' with { type: 'json' };
import { slide } from '../../src/world/collision.ts';
import { SHUT } from '../../src/world/doors.ts';
import { fenceSections } from '../../src/world/fence-sections.ts';
import { STATION } from '../../src/world/layout.ts';
import { DISTANT, FULL, LIGHT, NONE, type Tier, fewer, pick, shapeOf } from '../../src/world/detail.ts';
import { type States, movementOf, playsOnce } from '../../src/world/movements.ts';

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
const triangles = (file: string) => {
  const { meshes, accessors } = read(file);
  return accessors[meshes[0]!.primitives[0]!.indices]!.count / 3;
};

const siege = createSiege(buildGrid());
const doorsShut = STATION.DOORS.map(() => SHUT);

test('as many come as are asked for, from outside the fence, none inside another or anything else', () => {
  expect(MOST).toBe(20);
  expect(dead.bodies.length).toBe(MOST);
  const all = withCount(siege, createDead(1), 25);
  expect(all.walkers.length).toBe(MOST);
  const { BOUNDS } = STATION;
  for (const [i, a] of all.walkers.entries()) {
    expect(a.id).toBe(i);
    expect(a.x < BOUNDS.minX - 0.3 || a.x > BOUNDS.maxX + 0.3, `${a.x}, ${a.z}`).toBe(true);
    for (const b of all.walkers.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(2 * combat.way.radius);
  }
  expect(Math.max(...inWalls(siege, all, barriersFor(siege, doorsShut)))).toBeLessThan(1e-6);
  expect(withCount(siege, all, 3).walkers).toEqual(all.walkers.slice(0, 3));
});

test('the sections that are down are one on each side, and the rest of the fence stands', () => {
  const { sections } = fenceSections();
  const down = barriersFor(siege, doorsShut).sections.flatMap((up, i) => (up ? [] : [sections[i]!.x]));
  expect(down.length).toBe(GAPS.length);
  expect(down.sort((a, b) => a - b)).toEqual([STATION.BOUNDS.minX, STATION.BOUNDS.maxX]);
});

test('the player can not walk out where a section is down', () => {
  const { sections } = fenceSections();
  for (const i of GAPS) {
    const { x, z } = sections[i]!;
    const out = x === STATION.BOUNDS.minX ? -1 : 1;
    let body = { x: x - out * 2, y: 0, z };
    for (let step = 0; step < 100; step++) body = slide(body, out * 0.1, 0, player.radius, STATION.SOLIDS, STATION.FLOORS);
    expect((body.x - x) * out, `section ${i}`).toBeLessThan(0);
  }
});

test('a door is in their way until it is all the way open, and can not be shut on one', () => {
  expect(barriersFor(siege, [{ open: true, amount: 0.9 }, { open: true, amount: 1 }, { open: false, amount: 1 }]).doors).toEqual([true, false, true]);
  const door = STATION.DOORS[1]!;
  const one = withCount(siege, createDead(1), 1);
  const standing = { ...one.walkers[0]!, x: (door.minX + door.maxX) / 2, y: door.bottom, z: (door.minZ + door.maxZ) / 2 };
  expect(inTheDoorway([standing], door)).toBe(true);
  expect(inTheDoorway([{ ...standing, doing: 'down' }], door)).toBe(false);
  expect(inTheDoorway(one.walkers, door)).toBe(false);
});

test('for counting the cost they can all be stood in one view, none inside anything', () => {
  const eye = { x: 43.5, y: 0, z: 4.6 };
  const all = gather(siege, withCount(siege, createDead(1), MOST), eye, (145 * Math.PI) / 180, barriersFor(siege, doorsShut));
  expect(all.walkers.every((w) => Math.hypot(w.x - eye.x, w.z - eye.z) < 26)).toBe(true);
  expect(Math.max(...inWalls(siege, all, barriersFor(siege, doorsShut)))).toBeLessThan(1e-6);
});

test('the zombies share one body, light enough for a crowd', () => {
  const { meshes, accessors, skins } = read('zombie.glb');
  const [body, ...rest] = meshes.flatMap((m) => m.primitives);
  expect(rest.length).toBe(0);
  expect(triangles('zombie.glb')).toBeLessThanOrEqual(2999);
  expect(accessors[body!.attributes.POSITION]!.count).toBeLessThanOrEqual(1735);
  expect(skins![0]!.joints.length).toBeLessThanOrEqual(20);
  expect(weighs('models/zombie.glb')).toBeLessThanOrEqual(260_000);
  for (const { look } of dead.bodies) expect(weighs(`textures/zombie-${look}.webp`) + weighs(`textures/zombie-${look}-bumps.webp`), look).toBeLessThanOrEqual(110_000);
});

test('the far body is much lighter and fits the same bones', () => {
  const [near, far] = [read('zombie.glb'), read('zombie-far.glb')];
  const bones = (g: Gltf) => g.skins![0]!.joints.map((j) => g.nodes[j]!.name);
  expect(bones(far)).toEqual(bones(near));
  expect(far.meshes[0]!.primitives.length).toBe(1);
  expect(triangles('zombie-far.glb')).toBeLessThanOrEqual(triangles('zombie.glb') / 3);
  expect(weighs('models/zombie-far.glb')).toBeLessThanOrEqual(35_000);
});

const lightBody = async () => {
  const bytes = readFileSync(new URL('../../src/assets/models/zombie-far.glb', import.meta.url));
  const model = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  return shapeOf((model.scene.getObjectsByProperty('isSkinnedMesh', true)[0] as SkinnedMesh).geometry);
};
const light = await lightBody();
const distant = fewer(light);

test('the distant body has far fewer triangles, and the height and reach of the light one', () => {
  expect(distant.index.length / 3).toBeLessThan(light.index.length / 3 / 2);
  for (const axis of [0, 1]) {
    const span = (of: typeof light) => {
      const all = of.position.filter((_, i) => i % 3 === axis);
      return Math.max(...all) - Math.min(...all);
    };
    expect(span(distant)).toBeGreaterThan(span(light) * 0.9);
  }
  // Every one of its points still hangs on the bones.
  expect(distant.bone.length).toBe((distant.position.length / 3) * 4);
});

const cost = [0, distant.index.length / 3, triangles('zombie-far.glb'), triangles('zombie.glb')] as const;
const rules = { cost, ...dead.detail };
const spent = (tiers: readonly Tier[]) => tiers.reduce<number>((sum, t) => sum + cost[t], 0);

test('all that can be seen are drawn, the nearest best, within the triangles allowed', () => {
  const none: Tier[] = Array(20).fill(NONE);
  // All twenty close by, which is the most there can be to draw.
  const away = Array.from({ length: 20 }, (_, i) => 2 + i * 0.3);
  for (const { triangles: allowed, full } of [dead.detail.roomy, dead.detail.boiler, dead.detail.tight]) {
    const tiers = pick(away, none, { triangles: allowed, full }, rules);
    expect(tiers.every((t) => t !== NONE)).toBe(true);
    expect(tiers[0]).toBeGreaterThanOrEqual(LIGHT);
    if (allowed === dead.detail.roomy.triangles) expect(tiers[0]).toBe(FULL);
    expect(tiers.filter((t) => t === FULL).length).toBeLessThanOrEqual(full);
    // The close ones don't get the distant body while there are triangles for a better one.
    expect(tiers.filter((_, i) => away[i]! <= dead.detail.closeWithin).every((t) => t >= LIGHT)).toBe(true);
    expect(spent(tiers)).toBeLessThanOrEqual(allowed);
    // Nearer is never drawn worse than further.
    for (let i = 1; i < tiers.length; i++) expect(tiers[i]!).toBeLessThanOrEqual(tiers[i - 1]!);
  }
  expect(pick([Infinity, 30, 12, 3], none.slice(0, 4), dead.detail.roomy, rules)).toEqual([NONE, DISTANT, LIGHT, FULL]);
});

test('one that has a better body keeps it against one that is hardly nearer', () => {
  const one = { triangles: cost[FULL] + cost[DISTANT], full: 1 };
  expect(pick([6, 6.2], [DISTANT, FULL], one, { ...rules, lightWithin: 0 })).toEqual([DISTANT, FULL]);
  expect(pick([6, 7.2], [DISTANT, FULL], one, { ...rules, lightWithin: 0 })).toEqual([FULL, DISTANT]);
});

test('a state can name one movement, one for where the shot landed, or hold the end of another', () => {
  const states: States = {
    ...(dead.states as unknown as States),
    once: ['FallHead', 'FallLegs'],
    fall: { movement: [{ movement: 'FallHead', where: 'head' }, { movement: 'FallLegs', where: 'legs' }], into: 0.1 },
    down: { holds: 'fall', into: 0 },
  };
  expect(movementOf('walk', 'chest', states)).toBe('Walk');
  expect(movementOf('fall', 'legs', states)).toBe('FallLegs');
  // None for that place, so the first.
  expect(movementOf('fall', 'left', states)).toBe('FallHead');
  expect(movementOf('down', 'legs', states)).toBe('FallLegs');
  // A killing shot from close by throws it back, wherever it landed.
  expect(movementOf('fall', 'head', undefined, true)).toBe('FallBack');
  expect(movementOf('down', 'left', undefined, true)).toBe('FallBack');
  expect(movementOf('hit', 'left', undefined, true)).toBe('HitLeft');
  expect(movementOf('fall', 'left')).toBe('FallLeft');
  expect(playsOnce('down', 'FallLegs', states)).toBe(true);
  expect(playsOnce('walk', 'Walk', states)).toBe(false);
});

test('a shot is remembered by where it landed', () => {
  const one = withCount(siege, createDead(1), 1);
  expect(hitWalker(one, 0).walkers[0]!.struck).toBe('chest');
  expect(hitWalker(one, 0, 1, 'left').walkers[0]!).toMatchObject({ struck: 'left', doing: 'hit' });
  expect(hitWalker(one, 0, 2, 'head').walkers[0]!).toMatchObject({ struck: 'head', doing: 'fall' });
});
