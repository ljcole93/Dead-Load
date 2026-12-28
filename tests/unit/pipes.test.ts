import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import pipes from '../../src/data/pipes.json' with { type: 'json' };
import { STATION, wayAt } from '../../src/world/layout.ts';

const { DUCTS, EQUIPMENT, PIPES, SOLIDS, VALVE } = STATION;
const { kinds } = pipes.fittings;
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

test('steam goes from the drum through the superheater inside the boiler, to the turbine and on to the condenser', () => {
  expect(piped('Steam drum', 'steam')).toContain('Boiler');
  expect(piped('Steam drum', 'steam')).not.toContain('Turbine');
  expect(piped('Boiler', 'steam')).toContain('Turbine');
  expect(piped('Turbine', 'steam')).toContain('Condenser');
});

/** The pipes that join both of these, which can each be part of a machine's name. */
const between = (a: string, b: string) =>
  runs.filter((p) => {
    const [from, to] = [joins(p, p.points[0]!), joins(p, p.points.at(-1)!)];
    const has = (list: string[], name: string) => list.some((n) => n.includes(name));
    return (has(from, a) && has(to, b)) || (has(from, b) && has(to, a));
  });
const kindsOn = (list: typeof runs) => list.flatMap((p) => p.valves.map((v) => v.kind));

test('nothing can shut a safety valve off, or trap steam in the superheater', () => {
  const outlets = runs.filter((p) => /Safety|Relief/.test(joins(p, p.points[0]!).join()));
  expect(outlets).toHaveLength(4);
  for (const pipe of outlets) {
    expect(pipe.valves).toEqual([]);
    // Up and out over the roof, or into a stub of the same size that is.
    const end = pipe.points.at(-1)!;
    expect(end.y > 11.5 || runs.some((p) => p !== pipe && p.points[0]!.x === end.x && p.points[0]!.y === end.y && p.points[0]!.z === end.z && p.points.at(-1)!.y > 11.5)).toBe(true);
  }
  // Every safety valve stands straight on what it guards.
  expect(between('Steam drum', 'Boiler').flatMap((p) => p.valves)).toEqual([]);
  const main = runs.find((p) => joins(p, p.points[0]!).includes('Boiler') && joins(p, p.points.at(-1)!).includes('Turbine'))!;
  const guard = runs.find((p) => wayAt(main.points, p.points[0]!) && joins(p, p.points.at(-1)!).includes('Safety valves'))!;
  expect(guard.valves).toEqual([]);
  // It joins the main pipe before the stop valve.
  const legs = (at: Spot) => main.points.findIndex((to, i) => i > 0 && wayAt([main.points[i - 1]!, to], at));
  expect(legs(guard.points[0]!)).toBeLessThanOrEqual(legs(main.valves[0]!));
});

test('both boiler drains go through two valves in a row to the blowdown tank, which can always vent', () => {
  const drains = runs.filter((p) => p.carries === 'water' && joins(p, p.points[0]!).includes('Boiler') && p.valves.length > 0);
  expect(drains.map((p) => p.valves.map((v) => v.kind))).toEqual([['gate', 'gate'], ['gate', 'gate']]);
  expect(piped('Boiler', 'water')).toContain('Blowdown tank');
  const vent = runs.find((p) => p.carries === 'steam' && joins(p, p.points[0]!).includes('Blowdown tank') && p.points.at(-1)!.y > 11.5)!;
  expect(vent.valves).toEqual([]);
});

test('the drum’s gauges, blowdown and water treatment have the valves they need', () => {
  expect(kindsOn(between('Steam drum', 'Level gauge'))).toEqual(Array(6).fill('cock'));
  expect(between('Steam drum', 'Sight glass')).toHaveLength(2);
  expect(kindsOn(between('Steam drum', 'Blowdown tank'))).toEqual(['gate', 'metering']);
  expect(kindsOn(between('Steam drum', 'Chemical'))).toEqual(['check', 'gate']);
});

test('each feed pump sends some water back past an automatic valve and a limiter, from before its check valve', () => {
  const returns = between('pipe', 'Deaerator').filter((p) => p.valves.some((v) => v.kind === 'limiter'));
  expect(returns.map((p) => p.valves.map((v) => v.kind))).toEqual([['automatic', 'limiter'], ['automatic', 'limiter']]);
  for (const back of returns) {
    const out = runs.find((p) => p !== back && wayAt(p.points, back.points[0]!))!;
    expect(back.points[0]!.y).toBeLessThan(out.valves.find((v) => v.kind === 'check')!.y);
  }
});

test('air goes from its fan to the boiler, and smoke by way of the dust collector up the stack', () => {
  const ends = DUCTS.map((d) => [d.points[0]!, d.points.at(-1)!].map((at) => EQUIPMENT.find((e) => nearTo(e, at, 0.1))?.name));
  expect(ends).toEqual([['Air fan', 'Boiler'], ['Boiler', 'Dust collector'], ['Dust collector', 'Exhaust fan'], ['Exhaust fan', 'Stack']]);
  expect(DUCTS.map((d) => d.valves.map((v) => v.kind))).toEqual([['damper'], ['damper'], [], []]);
});

test('no pipe runs through another, a duct or a machine that it doesn’t join', () => {
  type Span = readonly [number, number];
  type Space = readonly [Span, Span, Span];
  const span = (values: number[], more = 0): Span => [Math.min(...values) - more, Math.max(...values) + more];
  const around = (spots: Spot[], more = 0): Space => [span(spots.map((s) => s.x), more), span(spots.map((s) => s.y), more), span(spots.map((s) => s.z), more)];
  const meet = (a: Space, b: Space) => a.every((s, i) => s[0] < b[i]![1] - 1e-6 && s[1] > b[i]![0] + 1e-6);
  const legs = (p: (typeof runs)[number]) => p.points.slice(1).map((to, i) => around([p.points[i]!, to], p.radius));
  const ends = (p: (typeof runs)[number]) => [p.points[0]!, p.points.at(-1)!];
  const where = (p: (typeof runs)[number]) => `${p.carries} pipe from ${JSON.stringify(p.points[0])}`;
  const ducts = DUCTS.flatMap((d) => d.rings.slice(1).map((to, i) => around([...d.rings[i]!, ...to])));
  for (const [i, pipe] of runs.entries()) {
    for (const other of runs.slice(i + 1)) {
      if (ends(pipe).some((e) => wayAt(other.points, e)) || ends(other).some((e) => wayAt(pipe.points, e))) continue;
      expect(legs(pipe).some((a) => legs(other).some((b) => meet(a, b))), `${where(pipe)} and ${where(other)}`).toBe(false);
    }
    expect(legs(pipe).some((a) => ducts.some((b) => meet(a, b))), `${where(pipe)} and a duct`).toBe(false);
    // The isolation valve is a machine that stands on its pipe.
    for (const e of EQUIPMENT.filter((m) => m.name !== 'Steam isolation valve' && !ends(pipe).some((at) => nearTo(m, at, pipe.radius + 0.05)))) {
      const space: Space = [[e.minX, e.maxX], [e.bottom, e.top], [e.minZ, e.maxZ]];
      expect(legs(pipe).some((a) => meet(a, space)), `${where(pipe)} and ${e.name}`).toBe(false);
    }
  }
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
  const others = SOLIDS.filter((s) => s.kind !== 'pipe' && s.kind !== 'valve' && s.kind !== 'rail');
  const valves = [...runs, ...DUCTS].flatMap((p) => p.valves);
  // A round machine leaves room in the corners of its box for the valves on its own pipes.
  const round = (pipe: (typeof runs)[number] | undefined) =>
    pipe ? EQUIPMENT.filter((e) => e.shape !== 'box' && [pipe.points[0]!, pipe.points.at(-1)!].some((end) => nearTo(e, end, pipe.radius + 0.05))) : [];
  for (const v of valves) {
    const joined = round(runs.find((p) => p.valves.includes(v))).map((e) => e.name);
    const where = `${v.kind} at ${v.x}, ${v.y}, ${v.z}`;
    const { half } = kinds[v.kind];
    // The middle of the wheel, and the ends of the body.
    const out = v.size * kinds[v.kind].out;
    const wheel = { x: v.x + v.faces.x * out, y: v.y + v.faces.y * out, z: v.z + v.faces.z * out };
    const ends = [-half, half].map((d) => ({ x: v.x + v.along!.x * d * v.size, y: v.y + v.along!.y * d * v.size, z: v.z + v.along!.z * d * v.size }));
    for (const at of [wheel, ...ends]) {
      const inside = others.filter((s) => at.x > s.minX && at.x < s.maxX && at.z > s.minZ && at.z < s.maxZ && at.y > (s.bottom ?? -Infinity) && at.y < (s.top ?? Infinity) && !('name' in s && joined.includes(String(s.name))));
      expect(inside, where).toEqual([]);
    }
    for (const other of valves.filter((o) => o !== v)) {
      expect(Math.hypot(v.x - other.x, v.y - other.y, v.z - other.z), where).toBeGreaterThan(half * v.size + kinds[other.kind].half * other.size);
    }
  }
});

test('the valve models keep to the sizes the walls of the game give them', () => {
  const bytes = readFileSync(new URL('../../src/assets/models/fittings.glb', import.meta.url));
  const file = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12))) as {
    nodes: { name: string; mesh: number }[];
    meshes: { primitives: { attributes: { POSITION: number } }[] }[];
    accessors: { min: number[]; max: number[] }[];
  };
  for (const { model: name, half, wide, out: front, rim } of Object.values(kinds)) {
    const [up, side] = [Math.max(half, rim), Math.max(wide, rim)];
    const node = file.nodes.find((n) => n.name === name)!;
    const parts = file.meshes[node.mesh]!.primitives.map((p) => file.accessors[p.attributes.POSITION]!);
    expect(Math.max(...parts.map((p) => p.max[0]!)), name).toBeLessThan(front + 0.003);
    expect(Math.max(...parts.flatMap((p) => [p.max[1]!, -p.min[1]!])), name).toBeLessThan(up + 0.003);
    expect(Math.max(...parts.flatMap((p) => [p.max[2]!, -p.min[2]!])), name).toBeLessThan(side + 0.003);
  }
});
