import { readFileSync } from 'node:fs';
import { Color, ShaderChunk, SpotLight } from 'three';
import { expect, test } from 'vitest';
import house from '../../src/data/boiler-house.json' with { type: 'json' };
import electrical from '../../src/data/electrical-room.json' with { type: 'json' };
import look from '../../src/data/look.json' with { type: 'json' };
import pump from '../../src/data/pump-room.json' with { type: 'json' };
import { inTheWay } from '../../src/world/collision.ts';
import { createLamps, skipUnlit } from '../../src/world/lamps.ts';
import { STATION, VALVE_WIDTH } from '../../src/world/layout.ts';
import { lightParts } from '../../src/world/light.ts';
import { TURN, modelName } from '../../src/world/models.ts';
import { CONTROL_ROOM, HALLS, deckHall, doorRoom, doorstep, hallOf, within } from '../../src/world/rooms.ts';
import { couldShow, inSight } from '../../src/world/sight.ts';
import { skinOver } from '../../src/world/skin.ts';

interface Gltf {
  nodes: { name: string; mesh: number; children?: number[] }[];
  meshes: { primitives: { attributes: { POSITION: number }; indices: number }[] }[];
  accessors: { min: number[]; max: number[]; count: number }[];
  animations?: { name: string }[];
  skins?: { joints: number[] }[];
}

/** The description at the front of a GLB file. */
function read(file: string): Gltf {
  const bytes = readFileSync(new URL(`../../src/assets/models/${file}`, import.meta.url));
  return JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12))) as Gltf;
}

const halls = [
  { name: 'boiler', plan: house, models: read('boiler-house.glb'), machines: 14 },
  { name: 'pump', plan: pump, models: read('pump-room.glb'), machines: 3 },
  { name: 'electrical', plan: electrical, models: read('electrical-room.glb'), machines: 7 },
] as const;

/** The space a model takes up, from its middle. */
function extent(models: Gltf, name: string): { min: number[]; max: number[] } {
  const node = models.nodes.find((n) => n.name === name);
  expect(node, name).toBeDefined();
  const parts = models.meshes[node!.mesh]!.primitives.map((part) => models.accessors[part.attributes.POSITION]!);
  return { min: [0, 1, 2].map((axis) => Math.min(...parts.map((p) => p.min[axis]!))), max: [0, 1, 2].map((axis) => Math.max(...parts.map((p) => p.max[axis]!))) };
}

test.each(halls)('every machine in the $name hall has a model that fits the box it stands in', ({ name, models, machines }) => {
  const own = STATION.EQUIPMENT.filter((e) => hallOf(e) === name);
  expect(own.length).toBeGreaterThanOrEqual(machines);
  for (const e of own) {
    const { min, max } = extent(models, modelName.of(e));
    const size = [(e.maxX - e.minX) / 2, e.top - e.bottom, (e.maxZ - e.minZ) / 2];
    for (const axis of [0, 1, 2]) {
      expect(max[axis]!, e.name).toBeLessThan(size[axis]! + 0.003);
      expect(min[axis]!, e.name).toBeGreaterThan((axis === 1 ? 0 : -size[axis]!) - 0.003);
    }
  }
});

test('the electrical room claims nothing from the control room above it', () => {
  for (const e of STATION.EQUIPMENT.filter((m) => m.bottom >= HALLS.electrical.top)) expect(hallOf(e), e.name).not.toBe('electrical');
  const over = STATION.DECKS.filter((d) => d.top === CONTROL_ROOM.bottom);
  expect(over.map(deckHall).filter((hall) => hall === 'pump').length).toBeGreaterThan(0);
  expect(over.map(deckHall)).not.toContain('electrical');
});

test('what hangs on the electrical room’s walls has its back to one, clear of the doors and too shallow to walk into', () => {
  const { CELL, DOORS, SOLIDS } = STATION;
  for (const f of electrical.fixtures) {
    const { min, max } = extent(halls[2].models, f.model);
    if (f.height + min[1]! > 2) continue;
    const turn = TURN[f.faces]!;
    const [x, z] = [f.x * CELL, f.z * CELL];
    /** A point so far along the wall and out from it. */
    const at = (along: number, out: number) => ({ x: x + Math.cos(turn) * along + Math.sin(turn) * out, z: z - Math.sin(turn) * along + Math.cos(turn) * out });
    expect(max[2]!, f.model).toBeLessThan(0.27);
    expect(min[2]!, f.model).toBeGreaterThan(-0.003);
    for (const along of [min[0]!, max[0]!]) {
      const [behind, front] = [at(along, -0.05), at(along, max[2]!)];
      const wall = SOLIDS.some((s) => s.kind === 'wall' && (s.bottom ?? 0) <= f.height && behind.x > s.minX && behind.x < s.maxX && behind.z > s.minZ && behind.z < s.maxZ);
      expect(wall, `${f.model} at ${f.x}, ${f.z}`).toBe(true);
      expect(within(HALLS.electrical, front.x, f.height, front.z), f.model).toBe(true);
      const door = DOORS.find((d) => d.bottom < f.height + 2 && Math.hypot(Math.max(0, d.minX - front.x, front.x - d.maxX), Math.max(0, d.minZ - front.z, front.z - d.maxZ)) < 0.6);
      expect(door, f.model).toBeUndefined();
    }
  }
});

test('the names on the electrical room’s cabinets are of things the station has', () => {
  const { dials, signs, words } = electrical.plates;
  // One picture holds them all, and has room for four gauges and four signs.
  expect(dials.length).toBeLessThanOrEqual(4);
  expect(signs.length).toBeLessThanOrEqual(4);
  expect(new Set(words).size).toBe(words.length);
  const machines = [...STATION.EQUIPMENT.map((e) => e.name), ...electrical.fixtures.map((f) => f.model)];
  const named = words.filter((word) => /(pump|fan|feeder|conveyor|hopper|collector|crane|transformer|generator|breaker|charger|panel|switch)( [AB])?$/i.test(word));
  expect(named.length).toBeGreaterThan(20);
  // Part of the motor cabinets, and the fan beside its louvre.
  const within = { 'Main switch': 'Motor cabinets', 'Room fan': 'Fan and louvre', 'Chemical pump': 'Chemical tank and pump' } as Record<string, string>;
  for (const word of named) expect(machines, word).toContain(within[word] ?? word);
});

test('the electrical room has an extinguisher by each door and an eye wash near the batteries', () => {
  const { CELL, DOORS, EQUIPMENT } = STATION;
  const placed = (model: string) => electrical.fixtures.filter((f) => f.model === model).map((f) => ({ x: f.x * CELL, z: f.z * CELL }));
  const away = (at: { x: number; z: number }, r: { minX: number; maxX: number; minZ: number; maxZ: number }) =>
    Math.hypot(Math.max(0, r.minX - at.x, at.x - r.maxX), Math.max(0, r.minZ - at.z, at.z - r.maxZ));
  const doors = DOORS.filter((d) => doorstep(d, HALLS.electrical));
  expect(doors.length).toBe(2);
  for (const d of doors) expect(Math.min(...placed('Fire extinguisher').map((at) => away(at, d)))).toBeLessThan(1.5);
  const batteries = EQUIPMENT.find((e) => e.name === 'Batteries')!;
  expect(Math.min(...placed('Eye wash').map((at) => away(at, batteries)))).toBeLessThan(2);
  // The gas they give off goes out right above them.
  expect(Math.min(...placed('Fan and louvre').map((at) => away(at, batteries)))).toBeLessThan(0.1);
});

test('the valve wheel is no wider than the space the map gives the valve', () => {
  const { min, max } = extent(halls[1].models, 'Valve wheel');
  for (const axis of [0, 1]) expect(Math.max(max[axis]!, -min[axis]!)).toBeLessThanOrEqual(VALVE_WIDTH / 2);
});

test.each(halls)('every key lamp in the $name hall is one of the lamps on the map', ({ plan }) => {
  // The light that is kept in the surfaces has room for two zones.
  expect(plan.zones.length).toBeLessThanOrEqual(2);
  for (const zone of plan.zones) {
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

test('the zombies stand clear of everything and have the animations they play', () => {
  const can = read('zombie.glb').animations?.map((a) => a.name);
  expect(house.zombies.length).toBeGreaterThanOrEqual(3);
  expect(house.zombies.length).toBeLessThanOrEqual(5);
  for (const z of house.zombies) {
    const [x, south] = [z.x * STATION.CELL, z.z * STATION.CELL];
    expect(within(HALLS.boiler, x, z.height + 0.1, south), z.look).toBe(true);
    const near = STATION.SOLIDS.filter((s) => {
      const away = Math.hypot(Math.max(0, s.minX - x, x - s.maxX), Math.max(0, s.minZ - south, south - s.maxZ));
      return away < 0.3 && inTheWay(s, x, south, z.height);
    });
    expect(near, z.look).toEqual([]);
    const moves = z.habits.map((h) => h.moves);
    expect(new Set(moves).size, z.look).toBe(moves.length);
    for (const move of moves) expect(can, z.look).toContain(move);
  }
});

test('no two zombies look alike or do the same thing', () => {
  expect(new Set(house.zombies.map((z) => z.look)).size).toBe(house.zombies.length);
  expect(new Set(house.zombies.map((z) => z.habits[0]!.moves)).size).toBe(house.zombies.length);
});

test('the zombies share one body, light enough for a crowd', () => {
  const { meshes, accessors, skins } = read('zombie.glb');
  const [body, ...rest] = meshes.flatMap((m) => m.primitives);
  expect(rest.length).toBe(0);
  expect(accessors[body!.indices]!.count / 3).toBeLessThanOrEqual(2999);
  expect(accessors[body!.attributes.POSITION]!.count).toBeLessThanOrEqual(1735);
  expect(skins![0]!.joints.length).toBeLessThanOrEqual(20);
  const weighs = (file: string) => readFileSync(new URL(`../../src/assets/${file}`, import.meta.url)).length;
  expect(weighs('models/zombie.glb')).toBeLessThanOrEqual(130_000);
  for (const { look: name } of house.zombies) {
    expect(weighs(`textures/zombie-${name}.webp`) + weighs(`textures/zombie-${name}-bumps.webp`), name).toBeLessThanOrEqual(110_000);
  }
});

test('the drains in the pump room floor keep clear of the borders painted round its machines', () => {
  const reach = pump.marking.away;
  for (const drain of pump.drains) {
    const [w, d] = drain.along === 'x' ? [drain.length, 0.3] : [0.3, drain.length];
    const at = drain.along === 'x' ? { x: drain.x, z: drain.z - d / 2 } : { x: drain.x - w / 2, z: drain.z };
    for (const e of STATION.EQUIPMENT.filter((m) => hallOf(m) === 'pump' && m.bottom === 0)) {
      const apart = at.x > e.maxX + reach || at.x + w < e.minX - reach || at.z > e.maxZ + reach || at.z + d < e.minZ - reach;
      expect(apart, e.name).toBe(true);
    }
  }
});

test('every dressed room has doors, and each belongs to one of them', () => {
  const rooms = STATION.DOORS.map(doorRoom);
  expect(rooms.filter((r) => r === 'boiler').length).toBe(3);
  expect(rooms.filter((r) => r === 'pump').length).toBe(2);
  expect(rooms.filter((r) => r === 'electrical').length).toBe(1);
  expect(rooms.filter((r) => r === 'control').length).toBeGreaterThan(0);
});

test('every doorway of a dressed room has a sill that reaches from the room to the leaf', () => {
  for (const [room, count] of [[HALLS.boiler, 3], [HALLS.pump, 5], [HALLS.electrical, 2], [CONTROL_ROOM, 2]] as const) {
    const sills = STATION.DOORS.flatMap((d) => {
      const sill = doorstep(d, room);
      return sill ? [{ sill, d }] : [];
    });
    expect(sills.length).toBe(count);
    for (const { sill, d } of sills) {
      // Half the wall one way and the whole doorway the other.
      expect((sill.maxX - sill.minX) * (sill.maxZ - sill.minZ)).toBeCloseTo((STATION.CELL / 2) * Math.max(d.maxX - d.minX, d.maxZ - d.minZ));
      expect(sill.bottom).toBe(d.bottom);
    }
  }
});

test('no new surface in a dressed room is level with the plain one under it, which would flicker', () => {
  for (const room of [CONTROL_ROOM, ...Object.values(HALLS)]) {
    let covered = 0;
    for (const solid of STATION.SOLIDS.filter((s) => s.kind === 'wall' || s.kind === 'box')) {
      const old = { ...solid, bottom: solid.bottom ?? 0, top: solid.top ?? STATION.WALL_HEIGHT };
      const skin = skinOver(solid, room);
      if (skin.maxX <= skin.minX || skin.maxZ <= skin.minZ || skin.top <= skin.bottom) continue;
      covered++;
      for (const side of ['minX', 'minZ', 'bottom'] as const) expect(skin[side] === room[side] || skin[side] < old[side] - 0.004, `${side} of ${JSON.stringify(old)}`).toBe(true);
      for (const side of ['maxX', 'maxZ', 'top'] as const) expect(skin[side] === room[side] || skin[side] > old[side] + 0.004, `${side} of ${JSON.stringify(old)}`).toBe(true);
    }
    expect(covered).toBeGreaterThan(3);
  }
});

test('only rooms past an open door can be seen', () => {
  const middle = (hall: 'boiler' | 'pump') => ({ x: (HALLS[hall].minX + HALLS[hall].maxX) / 2, y: 0, z: 10 * STATION.CELL });
  /** What can be seen from a place with some of the doors open. */
  const seen = (at: { x: number; y: number; z: number }, open: (i: number) => boolean) =>
    [...inSight(at, STATION.DOORS.map((_, i) => ({ open: open(i), amount: open(i) ? 0.1 : 0 })))].sort();
  expect(seen(middle('pump'), () => false)).toEqual(['pump']);
  expect(seen(middle('boiler'), () => false)).toEqual(['boiler']);
  // The electrical room is shut in under the control room, and its two doors lead to other rooms.
  const { minX, maxX, minZ, maxZ } = HALLS.electrical;
  const below = { x: (minX + maxX) / 2, y: 0, z: (minZ + maxZ) / 2 };
  expect(seen(below, () => false)).toEqual(['electrical']);
  expect(seen(below, (i) => STATION.DOORS[i]!.minZ > 24 * STATION.CELL)).toEqual(['Turbine hall', 'control', 'electrical']);
  // Just inside the pump room, on its walkway to the control room.
  const upstairs = STATION.DOORS.findIndex((d) => doorRoom(d) === 'control' && d.minZ < 15 * STATION.CELL);
  expect(seen(middle('pump'), (i) => i === upstairs)).toEqual(['Turbine hall', 'control', 'pump']);
  // The windows of the control room are always there.
  const { START } = STATION;
  expect(seen(START, () => false)).toEqual(['Turbine hall', 'control']);
  // The doors between the boiler house and the pump room show neither to somebody shut out of both.
  const shared = STATION.DOORS.map((d) => doorRoom(d) === 'boiler' && Math.abs(d.minX - HALLS.pump.minX) < STATION.CELL);
  expect(shared.filter(Boolean).length).toBe(2);
  expect(seen(START, (i) => shared[i]!)).toEqual(['Turbine hall', 'control']);
  expect(seen(middle('pump'), (i) => shared[i]!)).toEqual(['boiler', 'pump']);
  expect(seen(middle('pump'), () => true)).toEqual(expect.arrayContaining(['Turbine hall', 'boiler', 'control', 'open', 'pump']));
});

test('shut in the pump room, nothing of the plain look is drawn but its signs', () => {
  const box = (x: number, top = 3) => ({ min: { x, y: 0, z: 5 }, max: { x: x + 1, y: top, z: 6 } });
  const [inside, away, yard, stack] = [box(20), box(40), box(-8), box(-8, STATION.WALL_HEIGHT + 5)];
  const pumpOnly = new Set(['pump']);
  expect(couldShow(pumpOnly, inside, false)).toBe(false);
  expect(couldShow(pumpOnly, inside, true)).toBe(true);
  expect(couldShow(pumpOnly, away, true)).toBe(false);
  // Over the walls of the boiler house, which has no roof, show only the tallest things in the yard.
  expect(couldShow(new Set(['boiler']), stack, false)).toBe(true);
  expect(couldShow(new Set(['boiler']), yard, false)).toBe(false);
  // From the yards show the yards and the outsides of the walls, but nothing indoors.
  const wall = { min: { x: 28, y: 0, z: -1 }, max: { x: 46, y: STATION.WALL_HEIGHT, z: 6 } };
  expect(couldShow(new Set(['open']), yard, false)).toBe(true);
  expect(couldShow(new Set(['open']), wall, false)).toBe(true);
  expect(couldShow(new Set(['open']), away, false)).toBe(false);
  // A room not yet dressed needs all that is in it, and its walls.
  expect(couldShow(new Set(['pump', 'Turbine hall']), away, false)).toBe(true);
  expect(couldShow(new Set(['pump', 'Turbine hall']), wall, false)).toBe(true);
  expect(couldShow(new Set(['boiler']), away, false)).toBe(false);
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
