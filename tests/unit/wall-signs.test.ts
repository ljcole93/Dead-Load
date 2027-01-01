import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import doors from '../../src/data/doors.json' with { type: 'json' };
import boiler from '../../src/data/boiler-house.json' with { type: 'json' };
import electrical from '../../src/data/electrical-room.json' with { type: 'json' };
import pump from '../../src/data/pump-room.json' with { type: 'json' };
import turbine from '../../src/data/turbine-hall.json' with { type: 'json' };
import yards from '../../src/data/yards.json' with { type: 'json' };
import { STATION } from '../../src/world/layout.ts';
import { TURN } from '../../src/world/models.ts';
import { signTall } from '../../src/world/signs-paint.ts';
import { FORMWORK, PLATE_CELL, plateLayout } from '../../src/world/textures.ts';
import finishes from '../../src/data/finish.json' with { type: 'json' };

// The rules of src/data/doors.json, for the signs painted straight on a wall:
// next to doors, switches, pipes and whatever else hangs or stands there.
const { gap, edge, signToLamp } = doors.rules;
const { CELL, DOORS, EMERGENCY_LAMPS, EQUIPMENT, LAMPS, PIPES, SIGNS, SOLIDS } = STATION;
/** How far in front of a sign nothing may stand, so that it can be read. */
const CLEAR = 0.3;
const rounding = 1e-4;

interface Box {
  min: number[];
  max: number[];
}
interface WallSign {
  sign?: string;
  words?: string;
  x: number;
  z: number;
  height: number;
  wide: number;
  faces: string;
}
const called = (s: WallSign) => (s.sign ?? s.words)!;

/** A nameplate is as many times wider than tall as its room's list says. */
function tallOf(s: WallSign): number {
  if (s.sign) return s.wide * signTall(s.sign);
  const lists: readonly (readonly (string | readonly (string | number)[])[])[] = [boiler.plates.words, pump.plates.words, turbine.plates.words, yards.plates.words];
  const word = lists.flat().find((w) => (typeof w === 'string' ? w : w[0]) === s.words)!;
  return s.wide / (typeof word === 'string' ? 4 : Number(word[1]));
}

/** True if two boxes are nearer than this every way. */
const near = (a: Box, b: Box, by: number) => [0, 1, 2].every((i) => a.min[i]! < b.max[i]! + by - rounding && b.min[i]! < a.max[i]! + by - rounding);

/** The space a sign takes, out from its wall as far as given. */
function box(s: WallSign, out: number): Box {
  const [wide, tall] = [s.wide, tallOf(s)];
  const turn = TURN[s.faces]!;
  const [x, z] = [s.x * CELL, s.z * CELL];
  const along = [Math.abs(Math.cos(turn)) * (wide / 2), Math.abs(Math.sin(turn)) * (wide / 2)];
  const [dx, dz] = [Math.round(Math.sin(turn)) * out, Math.round(Math.cos(turn)) * out];
  return {
    min: [x - along[0]! + Math.min(0, dx), s.height - tall / 2, z - along[1]! + Math.min(0, dz)],
    max: [x + along[0]! + Math.max(0, dx), s.height + tall / 2, z + along[1]! + Math.max(0, dz)],
  };
}

interface Gltf {
  nodes: { name: string; mesh: number }[];
  meshes: { primitives: { attributes: { POSITION: number } }[] }[];
  accessors: { min: number[]; max: number[] }[];
}

/** What hangs on a room's walls, where it hangs. */
function fixtures(plan: typeof boiler | typeof electrical | typeof pump | typeof turbine | typeof yards, file: string): Box[] {
  const bytes = readFileSync(new URL(`../../src/assets/models/${file}`, import.meta.url));
  const models = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12))) as Gltf;
  return ('fixtures' in plan ? plan.fixtures : []).map((f) => {
    const node = models.nodes.find((n) => n.name === f.model)!;
    const parts = models.meshes[node.mesh]!.primitives.map((p) => models.accessors[p.attributes.POSITION]!);
    const turn = TURN[f.faces]!;
    const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
    const corners = parts.flatMap((p) =>
      [p.min, p.max].flatMap((a) => [p.min, p.max].map((b) => [f.x * CELL + a[0]! * cos + b[2]! * sin, f.z * CELL - a[0]! * sin + b[2]! * cos] as const)),
    );
    return {
      min: [Math.min(...corners.map((c) => c[0])), f.height + Math.min(...parts.map((p) => p.min[1]!)), Math.min(...corners.map((c) => c[1]))],
      max: [Math.max(...corners.map((c) => c[0])), f.height + Math.max(...parts.map((p) => p.max[1]!)), Math.max(...corners.map((c) => c[1]))],
    };
  });
}

const rooms = [
  { name: 'boiler house', plan: boiler, models: 'boiler-house.glb' },
  { name: 'electrical room', plan: electrical, models: 'electrical-room.glb' },
  { name: 'pump room', plan: pump, models: 'pump-room.glb' },
  { name: 'turbine hall', plan: turbine, models: 'turbine-hall.glb' },
  { name: 'yards', plan: yards, models: 'yards.glb' },
] as const;
/** Every sign and plate a room hangs on its walls. */
const walled = (plan: (typeof rooms)[number]['plan']): WallSign[] => [...plan.wallSigns, ...('wallPlates' in plan ? plan.wallPlates : [])];
const all = rooms.flatMap(({ plan }) => walled(plan));

/** Everything a sign could be too near, and how near that is. */
function faults(s: WallSign, hung: readonly Box[]): string[] {
  const found: string[] = [];
  const flat = box(s, 0);
  const front = box(s, CLEAR);
  const turn = TURN[s.faces]!;
  const [sin, cos] = [Math.round(Math.sin(turn)), Math.round(Math.cos(turn))];

  // All of it, and the edge round it, is on bare wall.
  const onWall = SOLIDS.some((w) => {
    if (w.kind !== 'wall') return false;
    const [bottom, top] = [w.bottom ?? 0, w.top ?? STATION.WALL_HEIGHT];
    const face = sin > 0 ? w.maxX : sin < 0 ? w.minX : cos > 0 ? w.maxZ : w.minZ;
    const [at, from, to, lo, hi] = sin ? [s.x * CELL, w.minZ, w.maxZ, flat.min[2]!, flat.max[2]!] : [s.z * CELL, w.minX, w.maxX, flat.min[0]!, flat.max[0]!];
    return Math.abs(face - at) < rounding && lo - edge >= from - rounding && hi + edge <= to + rounding && flat.min[1]! - edge >= bottom && flat.max[1]! + edge <= top;
  });
  if (!onWall) found.push('is not on a wall');

  for (const d of DOORS) {
    const doorway = { min: [d.minX, d.bottom, d.minZ], max: [d.maxX, d.top ?? d.bottom + 2.3, d.maxZ] };
    // The leaf is in the middle of the wall, so the doorway reaches to both faces of it.
    const along = d.maxX - d.minX > d.maxZ - d.minZ ? 2 : 0;
    doorway.min[along]! -= CELL / 2;
    doorway.max[along]! += CELL / 2;
    if (near(flat, doorway, edge)) found.push('is by a doorway');
  }
  for (const other of all) if (other !== s && near(flat, box(other, 0), gap)) found.push(`is too near the ${called(other)} sign`);
  if (hung.some((f) => near(front, f, gap))) found.push('is too near something on the wall');
  for (const e of EQUIPMENT) {
    if (near(front, { min: [e.minX, e.bottom, e.minZ], max: [e.maxX, e.top, e.maxZ] }, gap)) found.push(`is behind the ${e.name}`);
  }
  for (const pipe of PIPES) {
    pipe.points.slice(1).forEach((b, i) => {
      const a = pipe.points[i]!;
      const run = {
        min: [Math.min(a.x, b.x) - pipe.radius, Math.min(a.y, b.y) - pipe.radius, Math.min(a.z, b.z) - pipe.radius],
        max: [Math.max(a.x, b.x) + pipe.radius, Math.max(a.y, b.y) + pipe.radius, Math.max(a.z, b.z) + pipe.radius],
      };
      if (near(front, run, gap)) found.push('is behind a pipe');
    });
  }
  // The boards with a room's name, 0.45 m tall, are wider than any door.
  for (const board of SIGNS) {
    const there = { min: [board.x - 1.2, board.y - 0.225, board.z - 1.2], max: [board.x + 1.2, board.y + 0.225, board.z + 1.2] };
    if (near(flat, there, gap)) found.push(`is too near the ${board.text} board`);
  }
  for (const lamp of [...LAMPS, ...EMERGENCY_LAMPS]) {
    const at = { min: [lamp.x, lamp.y, lamp.z], max: [lamp.x, lamp.y, lamp.z] };
    // A quarter of a metre for the lamp itself.
    if (near(flat, at, signToLamp + 0.25)) found.push('is too near a lamp');
  }
  return found;
}

/** What of a concrete wall's seams and tie holes a sign lies across. The yards' walls are sheet steel. */
function marks(s: WallSign): string[] {
  const panel = finishes.panelMetres;
  const metres = (pixels: number) => (pixels / FORMWORK.size) * panel;
  const flat = box(s, 0);
  const axis = Math.round(Math.sin(TURN[s.faces]!)) ? 2 : 0;
  const along: [number, number] = [flat.min[axis]!, flat.max[axis]!];
  const up: [number, number] = [flat.min[1]!, flat.max[1]!];
  /** True if a mark repeated every panel comes within the gap of a stretch. */
  const crosses = ([lo, hi]: [number, number], from: number, to: number) =>
    Math.floor((hi + gap - from) / panel) >= Math.ceil((lo - gap - to) / panel);
  const found: string[] = [];
  if (crosses(along, 0, metres(FORMWORK.seam))) found.push('lies across a wall seam');
  // The picture's top is the top of each panel, so its seam is just under it.
  if (crosses(up, -metres(FORMWORK.seam), 0)) found.push('lies across a pour line');
  const r = metres(FORMWORK.hole);
  for (const x of FORMWORK.across) {
    for (const y of FORMWORK.down) {
      const [a, h] = [metres(x), panel - metres(y)];
      if (crosses(along, a - r, a + r) && crosses(up, h - r, h + r)) found.push('covers a tie hole');
    }
  }
  return found;
}

test.each(rooms.filter((room) => room.name !== 'yards'))('the wall signs of the $name are clear of the concrete’s seams and tie holes', ({ plan }) => {
  for (const s of walled(plan)) expect(marks(s), `${called(s)} at ${s.x}, ${s.z}`).toEqual([]);
});

const everyPlate = [boiler, electrical, pump, turbine, yards]
  .flatMap((plan): readonly (string | readonly (string | number)[])[] => plan.plates.words)
  .map((w) => (typeof w === 'string' ? [w, 4] : w) as [words: string, shape: number, rivets?: string]);
/** A letter taken to be 0.58 as wide as it is high. */
const measure = (line: string, size: number) => line.length * size * 0.58;

test('every plate keeps its lines clear of its edges', () => {
  expect(everyPlate.length).toBeGreaterThan(100);
  for (const [words, shape, rivets] of everyPlate) {
    const { sizes, middles, wide } = plateLayout(words.split('|'), shape, shape >= 2 && rivets !== 'no rivets', measure);
    // 6% of the height above the top line and below the bottom one.
    expect(middles[0]! - sizes[0]! / 2, words).toBeGreaterThanOrEqual(0.06 * PLATE_CELL.tall);
    expect(middles.at(-1)! + sizes.at(-1)! / 2, words).toBeLessThanOrEqual(0.94 * PLATE_CELL.tall);
    // No line runs into the one under it, and a twentieth of the width is clear at each end.
    sizes.slice(1).forEach((size, i) => expect(middles[i + 1]! - size / 2, words).toBeGreaterThanOrEqual(middles[i]! + sizes[i]! / 2));
    expect(wide, words).toBeLessThanOrEqual(0.9 * PLATE_CELL.tall * shape + rounding);
    words.split('|').forEach((line, i) => expect(measure(line, sizes[i]!), words).toBeLessThanOrEqual(wide + rounding));
  }
});

test('a plate of three lines is tall enough for them', () => {
  for (const [words, shape] of everyPlate) if (words.split('|').length === 3) expect(shape, words).toBeLessThanOrEqual(3);
});

test('on every plate that says its source, that line is never larger than the name or tag', () => {
  const sourced = everyPlate.filter(([words]) => /(Fed|Supply) from /.test(words));
  expect(sourced.length).toBeGreaterThan(20);
  for (const [words, shape, rivets] of sourced) {
    const { sizes } = plateLayout(words.split('|'), shape, shape >= 2 && rivets !== 'no rivets', measure);
    for (const other of sizes.slice(0, -1)) expect(sizes.at(-1), words).toBeLessThanOrEqual(other);
  }
});

test.each(rooms)('the wall signs of the $name keep clear of everything', ({ plan, models }) => {
  const hung = fixtures(plan, models);
  const listed = [...plan.plates.signs, ...plan.plates.words.map((w) => (typeof w === 'string' ? w : w[0]))];
  for (const s of walled(plan)) {
    expect(listed, called(s)).toContain(called(s));
    expect(faults(s, hung), `${called(s)} at ${s.x}, ${s.z}`).toEqual([]);
  }
});

test('the wall sign rules find a clash', () => {
  const at = (x: number, z: number, height: number): WallSign => ({ sign: 'Battery acid', x, z, height, wide: 0.3, faces: 'north' });
  expect(faults(at(21, 30, 3.1), [])).toContain('is behind a pipe');
  expect(faults(at(23.1, 14, 1.6), [])).toContain('is by a doorway');
  expect(faults(at(20, 29.5, 1.6), [])).toContain('is not on a wall');
});

test('each electrical room door has its two signs outside it', () => {
  // The north door from the pump room, and the east one from the turbine hall.
  for (const plan of [pump, turbine]) expect(plan.wallSigns.map((s) => s.sign).slice(0, 2)).toEqual(['High voltage', 'Authorized only']);
});
