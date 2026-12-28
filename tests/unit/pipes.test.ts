import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import pipes from '../../src/data/pipes.json' with { type: 'json' };
import { STATION, wayAt } from '../../src/world/layout.ts';

const { EQUIPMENT, PIPES, SOLIDS, VALVE } = STATION;
type Spot = { x: number; y: number; z: number };
const runs = PIPES.filter((p) => !p.belt);

const nearTo = (e: (typeof EQUIPMENT)[number], at: Spot, reach: number) =>
  Math.hypot(Math.max(0, e.minX - at.x, at.x - e.maxX), Math.max(0, e.bottom - at.y, at.y - e.top), Math.max(0, e.minZ - at.z, at.z - e.maxZ)) < reach;

/** The machines and the other pipes that a pipe joins at its ends. */
function joins(pipe: (typeof runs)[number], end: Spot): string[] {
  // Machines are round inside their boxes, and a pipe reaches through its own thickness.
  const machines = EQUIPMENT.filter((e) => nearTo(e, end, pipe.radius + 0.05)).map((e) => e.name);
  return [...machines, ...runs.filter((other) => other !== pipe && wayAt(other.points, end)).map((other) => `pipe ${runs.indexOf(other)}`)];
}

test('both ends of every pipe go into a machine, another pipe, the ground or the open air', () => {
  for (const pipe of runs) {
    for (const end of [pipe.points[0]!, pipe.points.at(-1)!]) {
      const vents = end.y >= 11;
      const met = end.y <= 0 || vents || joins(pipe, end).length > 0;
      expect(met, `${pipe.carries} pipe at ${end.x}, ${end.y}, ${end.z}`).toBe(true);
    }
  }
});

/** Everything that can be reached along pipes from one machine, without passing through another machine. */
function piped(from: string, carries: string): Set<string> {
  const links = new Map<string, Set<string>>();
  const link = (a: string, b: string) => links.set(a, (links.get(a) ?? new Set()).add(b));
  for (const [i, pipe] of runs.entries()) {
    if (pipe.carries !== carries) continue;
    for (const end of [pipe.points[0]!, pipe.points.at(-1)!]) {
      for (const other of joins(pipe, end)) {
        link(`pipe ${i}`, other);
        link(other, `pipe ${i}`);
      }
    }
  }
  const found = new Set([from]);
  for (const name of found) {
    if (name !== from && !name.startsWith('pipe')) continue;
    for (const next of links.get(name) ?? []) found.add(next);
  }
  return found;
}

test('water goes round the whole plant in pipes, and through the valve that is turned', () => {
  const { pipe, height } = VALVE;
  const valve = `pipe ${runs.findIndex((p) => wayAt(p.points, { ...pipe, y: height }))}`;
  for (const pump of ['Feed pump A', 'Feed pump B']) {
    expect([...piped(pump, 'water')]).toEqual(expect.arrayContaining([valve, 'Steam drum', 'Deaerator']));
  }
  expect(piped('Condenser', 'water')).toContain('Condensate pump');
  expect(piped('Condensate pump', 'water')).toContain('Deaerator');
});

test('steam goes from the drum to the turbine and on to the condenser', () => {
  expect(piped('Steam drum', 'steam')).toContain('Turbine');
  expect(piped('Turbine', 'steam')).toContain('Condenser');
});

test('every valve stands on its pipe with its wheel square to it', () => {
  const valves = runs.flatMap((p) => p.valves);
  expect(valves.length).toBeGreaterThanOrEqual(20);
  for (const v of valves) {
    const where = `valve at ${v.x}, ${v.y}, ${v.z}`;
    expect(v.along, where).toBeDefined();
    expect(v.along!.x * v.faces.x + v.along!.y * v.faces.y + v.along!.z * v.faces.z, where).toBeCloseTo(0);
  }
});

test('no valve is buried in a wall, a floor, a machine or another valve', () => {
  const { half, rim } = pipes.valve;
  const others = SOLIDS.filter((s) => s.kind !== 'pipe' && s.kind !== 'valve' && s.kind !== 'rail');
  const valves = runs.flatMap((p) => p.valves);
  for (const v of valves) {
    const where = `valve at ${v.x}, ${v.y}, ${v.z}`;
    // The middle of the wheel, and the ends of the body.
    const out = v.size * (v.check ? pipes.valve.cover : pipes.valve.out);
    const wheel = { x: v.x + v.faces.x * out, y: v.y + v.faces.y * out, z: v.z + v.faces.z * out };
    const ends = [-half, half].map((d) => ({ x: v.x + v.along!.x * d * v.size, y: v.y + v.along!.y * d * v.size, z: v.z + v.along!.z * d * v.size }));
    for (const at of [wheel, ...ends]) {
      const inside = others.filter((s) => at.x > s.minX && at.x < s.maxX && at.z > s.minZ && at.z < s.maxZ && at.y > (s.bottom ?? -Infinity) && at.y < (s.top ?? Infinity));
      expect(inside, where).toEqual([]);
    }
    for (const other of valves.filter((o) => o !== v)) {
      expect(Math.hypot(v.x - other.x, v.y - other.y, v.z - other.z), where).toBeGreaterThan(half * (v.size + other.size));
    }
  }
  expect(rim).toBeLessThan(half);
});

test('the valve models keep to the sizes the walls of the game give them', () => {
  const bytes = readFileSync(new URL('../../src/assets/models/fittings.glb', import.meta.url));
  const file = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12))) as {
    nodes: { name: string; mesh: number }[];
    meshes: { primitives: { attributes: { POSITION: number } }[] }[];
    accessors: { min: number[]; max: number[] }[];
  };
  const { half, wide, out, cover, rim } = pipes.valve;
  const most = { 'Gate valve': [out, half, Math.max(rim, wide)], 'Check valve': [cover, half, wide] };
  for (const [name, [front, up, side]] of Object.entries(most) as [string, [number, number, number]][]) {
    const node = file.nodes.find((n) => n.name === name)!;
    const parts = file.meshes[node.mesh]!.primitives.map((p) => file.accessors[p.attributes.POSITION]!);
    expect(Math.max(...parts.map((p) => p.max[0]!)), name).toBeLessThan(front + 0.003);
    expect(Math.max(...parts.flatMap((p) => [p.max[1]!, -p.min[1]!])), name).toBeLessThan(up + 0.003);
    expect(Math.max(...parts.flatMap((p) => [p.max[2]!, -p.min[2]!])), name).toBeLessThan(side + 0.003);
  }
});
