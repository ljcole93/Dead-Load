import { readFileSync } from 'node:fs';
import { Color, ShaderChunk, SpotLight } from 'three';
import { expect, test } from 'vitest';
import house from '../../src/data/boiler-house.json' with { type: 'json' };
import look from '../../src/data/look.json' with { type: 'json' };
import { inTheWay } from '../../src/world/collision.ts';
import { createLamps, skipUnlit } from '../../src/world/lamps.ts';
import { STATION } from '../../src/world/layout.ts';
import { lightParts } from '../../src/world/light.ts';
import { modelName } from '../../src/world/models.ts';
import { BOILER_HOUSE, doorRoom, redrawn, within } from '../../src/world/rooms.ts';

interface Gltf {
  nodes: { name: string; mesh: number; children?: number[] }[];
  meshes: { primitives: { attributes: { POSITION: number } }[] }[];
  accessors: { min: number[]; max: number[]; count: number }[];
  animations?: { name: string }[];
}

/** The description at the front of a GLB file. */
function read(file: string): Gltf {
  const bytes = readFileSync(new URL(`../../src/assets/models/${file}`, import.meta.url));
  return JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12))) as Gltf;
}

const models = read('boiler-house.glb');
const machines = STATION.EQUIPMENT.filter((e) => redrawn(e));

test('every boiler house machine has a model that fits the box it stands in', () => {
  expect(machines.length).toBeGreaterThan(10);
  for (const e of machines) {
    const node = models.nodes.find((n) => n.name === modelName.of(e));
    expect(node, modelName.of(e)).toBeDefined();
    const size = [(e.maxX - e.minX) / 2, e.top - e.bottom, (e.maxZ - e.minZ) / 2];
    for (const part of models.meshes[node!.mesh]!.primitives) {
      const { min, max } = models.accessors[part.attributes.POSITION]!;
      for (const axis of [0, 1, 2]) {
        expect(max[axis]!, node!.name).toBeLessThan(size[axis]! + 0.003);
        expect(min[axis]!, node!.name).toBeGreaterThan((axis === 1 ? 0 : -size[axis]!) - 0.003);
      }
    }
  }
});

test('every key lamp in the boiler house is one of the lamps on the map', () => {
  for (const zone of house.zones) {
    expect(zone.lamps.length).toBeLessThanOrEqual(look.lamps);
    for (const l of zone.lamps) {
      const near = STATION.LAMPS.some((m) => Math.hypot(m.x - l.x * STATION.CELL, m.y - l.y, m.z - l.z * STATION.CELL) < 0.01);
      expect(near, `${zone.name} ${l.x}, ${l.z}`).toBe(true);
    }
  }
});

test('the lamps can go out on their own and leave the sky’s light', () => {
  const lamp = STATION.LAMPS[0]!;
  const at = { x: lamp.x, y: lamp.y - 2, z: lamp.z };
  const up = { x: 0, y: 1, z: 0 };
  const lit = lightParts([lamp], [])(at, up);
  const out = lightParts([], [])(at, up);
  expect(lit.glow).toBeGreaterThan(0.1);
  expect(lit.toward.y).toBeCloseTo(1);
  expect(out).toMatchObject({ sky: lit.sky, glow: 0 });
});

test('the zombies stand clear of everything and have the animation they play', () => {
  expect(house.zombies.length).toBeGreaterThanOrEqual(3);
  expect(house.zombies.length).toBeLessThanOrEqual(5);
  for (const z of house.zombies) {
    const [x, south] = [z.x * STATION.CELL, z.z * STATION.CELL];
    expect(within(BOILER_HOUSE, x, z.height + 0.1, south), z.model).toBe(true);
    const near = STATION.SOLIDS.filter((s) => {
      const away = Math.hypot(Math.max(0, s.minX - x, x - s.maxX), Math.max(0, s.minZ - south, south - s.maxZ));
      return away < 0.3 && inTheWay(s, x, south, z.height);
    });
    expect(near, z.model).toEqual([]);
    const file = read(`zombie-${z.model}.glb`);
    expect(file.animations?.map((a) => a.name)).toContain(z.moves);
  }
});

test('both dressed rooms have doors, and each belongs to one of them', () => {
  const rooms = STATION.DOORS.map(doorRoom);
  expect(rooms.filter((r) => r === 'boiler').length).toBe(3);
  expect(rooms.filter((r) => r === 'control').length).toBeGreaterThan(0);
});

test('lamps are skipped where they can’t reach, whatever version of Three.js is in use', () => {
  const made = skipUnlit(ShaderChunk.lights_fragment_begin);
  expect(made).toContain('if ( directLight.visible ) RE_Direct( directLight');
  expect(made).toContain('directLight.visible && liveA + liveB > 0.0');
});

test('lamps take turns to redraw their shadows, and none is forgotten', () => {
  const lamps = createLamps([]);
  const aim = { x: 0, y: 0, z: 0 };
  const zone = (minX: number) => ({
    box: { minX, maxX: minX + 5, minZ: 0, maxZ: 5, bottom: 0, top: 5 },
    lamps: Array.from({ length: look.lamps }, (_, i) => ({ x: minX + i, y: 4, z: 1, aim })),
  });
  const room = lamps.room([zone(0), zone(20)], [], new Color());
  const pool = lamps.group.children.filter((thing) => thing instanceof SpotLight);
  /** Plays one frame and says which lamps would redraw, as drawing the picture then clears them. */
  const frame = (x: number, stirred = false) => {
    lamps.follow({ x, y: 1, z: 1 }, 1 / 60, [], stirred);
    const redrawn = pool.filter((lamp) => lamp.shadow.needsUpdate);
    for (const lamp of redrawn) lamp.shadow.needsUpdate = false;
    return redrawn;
  };
  const frames = (count: number, x: number, stirred = false) => Array.from({ length: count }, () => frame(x, stirred));
  const settle = (x: number) => frames(120, x);

  // Walking into another part of the room moves every lamp.
  settle(1);
  const moved = settle(21);
  expect(Math.max(...moved.map((r) => r.length))).toBe(1);
  expect(new Set(moved.flat()).size).toBe(look.lamps);
  expect(room.live.map((live) => live.value)).toEqual([0, 1]);

  // A door slides, then stops.
  const sliding = frames(24, 21, true);
  expect(Math.max(...sliding.map((r) => r.length))).toBe(1);
  expect(new Set(sliding.flat()).size).toBe(look.lamps);
  // The lamp redrawn as the door stopped is up to date. The rest catch up.
  expect(new Set([sliding.at(-1)!, ...frames(look.lamps - 1, 21)].flat()).size).toBe(look.lamps);
  expect(settle(21).flat()).toEqual([]);
});

test('lamps stay dark after moving until their old shadows are gone', () => {
  const lamps = createLamps([]);
  const box = { minX: 0, maxX: 5, minZ: 0, maxZ: 5, bottom: 0, top: 5 };
  const aim = { x: 0, y: 0, z: 0 };
  const room = lamps.room([{ box, lamps: Array.from({ length: look.lamps }, (_, i) => ({ x: i, y: 4, z: 1, aim })) }], [], new Color());
  for (let i = 0; i < look.lamps; i++) {
    lamps.follow({ x: 1, y: 1, z: 1 }, 1 / 60, [], false);
    expect(room.live[0]!.value).toBe(0);
  }
  for (let i = 0; i < 120; i++) lamps.follow({ x: 1, y: 1, z: 1 }, 1 / 60, [], false);
  expect(room.live[0]!.value).toBe(1);
});
