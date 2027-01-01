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

const walls = SOLIDS.filter((s) => s.kind === 'wall');
/** Past the outside walls of the building. */
const outdoors = (at: Spot) => at.x < Math.min(...walls.map((w) => w.minX)) || at.x > Math.max(...walls.map((w) => w.maxX)) || at.z < Math.min(...walls.map((w) => w.minZ)) || at.z > Math.max(...walls.map((w) => w.maxZ));

test('both ends of every pipe go into a machine, another pipe, the ground or the open air', () => {
  for (const pipe of runs) {
    for (const end of [pipe.points[0]!, pipe.points.at(-1)!]) {
      // Over the roof, or well above anybody's head outside.
      const vents = end.y >= 11 || (outdoors(end) && end.y > 3.6);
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
  for (const pump of ['Condensate pump A', 'Condensate pump B']) {
    expect(piped('Condenser', 'water')).toContain(pump);
    expect([...piped(pump, 'water')]).toEqual(expect.arrayContaining(['Deaerator', 'Condenser']));
  }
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
/** The main steam pipe from the boiler to the turbine, joined up where it is cut at the turbine hall's wall. */
const mainSteam = (() => {
  const second = runs.find((p) => joins(p, p.points.at(-1)!).includes('Turbine') && p.valves.length > 1)!;
  const first = runs.find((p) => p !== second && JSON.stringify(p.points.at(-1)) === JSON.stringify(second.points[0]))!;
  return { ...second, points: [...first.points, ...second.points.slice(1)], valves: [...first.valves, ...second.valves] };
})();
const kindsOn = (list: typeof runs) => list.flatMap((p) => p.valves.map((v) => v.kind));

test('nothing can shut a safety valve off, or trap steam in the superheater', () => {
  const outlets = runs.filter((p) => /Safety|Relief/.test(joins(p, p.points[0]!).join()));
  expect(outlets).toHaveLength(5);
  for (const pipe of outlets) {
    expect(pipe.valves).toEqual([]);
    // Up and out over the roof, or into a stub of the same size that is.
    const end = pipe.points.at(-1)!;
    expect(end.y > 11.5 || runs.some((p) => p !== pipe && p.points[0]!.x === end.x && p.points[0]!.y === end.y && p.points[0]!.z === end.z && p.points.at(-1)!.y > 11.5)).toBe(true);
  }
  // Every safety valve stands straight on what it guards.
  expect(between('Steam drum', 'Boiler').flatMap((p) => p.valves)).toEqual([]);
  const main = mainSteam;
  expect(joins(main, main.points[0]!)).toContain('Boiler');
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
  expect(ends).toEqual([['Primary air fan', 'Boiler'], ['Boiler', 'Dust collector'], ['Dust collector', 'ID fan'], ['ID fan', 'Stack'],
    // The secondary air and its riser, the gas taken back and what blows it on into the primary air, and the bed drain.
    ['Secondary air fan', 'Boiler'], [undefined, 'Boiler'], [undefined, 'FGR fan'], ['FGR fan', undefined], ['Boiler', 'Ash hopper']]);
  expect(DUCTS.map((d) => d.valves.map((v) => v.kind))).toEqual([['damper'], ['damper'], [], [], [], [], [], [], []]);
});

/** Every kind of fitting on the pipes that a pipe from one machine reaches, before any other machine. */
const fittingsFrom = (name: string, carries: string) => {
  const reached = piped(name, carries);
  return kindsOn(runs.filter((_, i) => reached.has(`pipe ${i}`)));
};

test('steam enters the turbine through a trip valve and a speed valve, and drains and seals what it should', () => {
  const main = mainSteam;
  expect(main.valves.map((v) => v.kind)).toEqual(['gate', 'automatic', 'automatic']);
  // The isolation valve stands before both, and a small pipe goes round it for warming up.
  const isolation = EQUIPMENT.find((e) => e.name === 'Steam isolation valve')!;
  const along = (at: Spot) => {
    const leg = main.points.findIndex((to, i) => i > 0 && wayAt([main.points[i - 1]!, to], at));
    const from = main.points[leg - 1]!;
    return leg * 100 + Math.hypot(at.x - from.x, at.y - from.y, at.z - from.z);
  };
  const branches = runs.filter((p) => p.radius < main.radius && wayAt(main.points, p.points[0]!) && !EQUIPMENT.some((e) => e.name === 'Safety valves' && nearTo(e, p.points.at(-1)!, 0.2)));
  const round = branches.find((p) => wayAt(main.points, p.points.at(-1)!))!;
  expect(round.valves).toHaveLength(1);
  // Its body is round the part of the pipe that comes down to it.
  const down = main.points.find((p) => p.x > isolation.minX && p.x < isolation.maxX && p.z > isolation.minZ && p.z < isolation.maxZ)!;
  const valve = along({ ...down, y: isolation.top - 0.4 });
  expect(along(round.points[0]!)).toBeLessThan(valve);
  expect(along(round.points.at(-1)!)).toBeGreaterThan(valve);
  expect(along(round.points.at(-1)!)).toBeLessThan(along(main.valves[1]!));
  const drain = branches.find((p) => p.valves.some((v) => v.kind === 'trap'))!;
  expect(drain.valves.map((v) => v.kind)).toEqual(['gate', 'trap']);
  expect(joins(drain, drain.points.at(-1)!)).toContain('Condenser');
  const seal = branches.find((p) => p !== round && joins(p, p.points.at(-1)!).includes('Turbine'))!;
  expect(seal.valves.map((v) => v.kind)).toEqual(['automatic']);
});

test('steam bled from the turbine heats the tank above the pump room, and can’t come back', () => {
  const bled = runs.find((p) => joins(p, p.points[0]!).includes('Turbine') && p.valves.some((v) => v.kind === 'check'))!;
  expect(bled.valves.map((v) => v.kind)).toEqual(['check', 'gate']);
  const on = runs.find((p) => p !== bled && wayAt(p.points, bled.points.at(-1)!))!;
  const heating = runs.find((p) => p !== on && wayAt(p.points, on.points.at(-1)!))!;
  expect(joins(heating, heating.points.at(-1)!)).toContain('Deaerator');
});

test('each condensate pump can be shut off on both sides, and the way to the tank and back is automatic', () => {
  for (const pump of ['Condensate pump A', 'Condensate pump B']) {
    expect(kindsOn(between('Condenser', pump)), pump).toEqual(['gate']);
    const out = runs.find((p) => joins(p, p.points[0]!).includes(pump) && p.points.at(-1)!.y > 2)!;
    expect(out.valves.slice(0, 2).map((v) => v.kind), pump).toEqual(['check', 'gate']);
  }
  const main = runs.find((p) => joins(p, p.points[0]!).includes('Condensate pump A') && p.valves.length > 2)!;
  expect(main.valves.slice(2).map((v) => v.kind)).toEqual(['gate', 'automatic', 'gate']);
  const back = runs.find((p) => wayAt(main.points, p.points[0]!) && joins(p, p.points.at(-1)!).includes('Condenser'))!;
  expect(back.valves.map((v) => v.kind)).toEqual(['automatic']);
  expect(kindsOn(between('Makeup water pump', 'Condenser'))).toEqual(['check', 'automatic']);
  expect(between('Makeup water tank', 'Makeup water pump')).toHaveLength(1);
});

test('cooling water also serves the oil cooler and the generator, and is let out far from where it is taken in', () => {
  expect(fittingsFrom('Oil cooler', 'cooling water').sort()).toEqual(['gate', 'gate', 'gate', 'gate']);
  expect([...piped('Oil cooler', 'cooling water')]).toEqual(expect.arrayContaining(['Generator', 'Condenser']));
  const pumped = ['Circulating water pump A', 'Circulating water pump B'].map((name) => runs.find((p) => joins(p, p.points[0]!).includes(name) && p.points.at(-1)!.y === 0)!);
  expect(pumped.map((p) => p.valves.map((v) => v.kind))).toEqual([['check', 'gate'], ['check', 'gate']]);
  const [intake, outfall] = ['Cooling water intake', 'Warm water outfall'].map((name) => EQUIPMENT.find((e) => e.name === name)!);
  // It comes back up out of the ground there.
  expect(runs.find((p) => joins(p, p.points.at(-1)!).includes('Warm water outfall'))!.points[0]!.y).toBe(0);
  expect(intake!.minZ - outfall!.maxZ).toBeGreaterThan(15);
});

test('oil goes through its cooler to three bearings, and nothing can stop it draining back', () => {
  expect(fittingsFrom('Main oil pump', 'oil')).toEqual(['check', 'gate', 'check', 'gate']);
  expect(piped('Main oil pump', 'oil')).toContain('Oil cooler');
  const bearings = (name: string) => {
    const reached = piped(name, 'oil');
    return runs.filter((_, i) => reached.has(`pipe ${i}`)).flatMap((p) => [p.points[0]!, p.points.at(-1)!].flatMap((end) => EQUIPMENT.filter((e) => ['Turbine', 'Generator'].includes(e.name) && nearTo(e, end, 0.05))));
  };
  expect(bearings('Oil cooler')).toHaveLength(3);
  const back = runs.filter((p) => p.carries === 'oil' && p.radius > 0.06);
  expect(back).toHaveLength(3);
  expect(back.flatMap((p) => p.valves)).toEqual([]);
  expect(back.some((p) => joins(p, p.points.at(-1)!).includes('Lube oil tank'))).toBe(true);
});

test('the condenser’s relief valve and the air pump both blow out of doors', () => {
  const outside = (p: (typeof runs)[number]) => p.points.at(-1)!.x > 46 && p.points.at(-1)!.y > 11;
  const condenser = EQUIPMENT.find((e) => e.name === 'Condenser')!;
  const relief = EQUIPMENT.find((e) => e.name === 'Relief valve' && e.bottom === condenser.top && e.minX > condenser.minX && e.maxX < condenser.maxX)!;
  const blown = runs.find((p) => nearTo(relief, p.points[0]!, 0.05))!;
  expect(outside(blown)).toBe(true);
  expect(blown.valves).toEqual([]);
  expect(kindsOn(between('Condenser', 'Vacuum pump'))).toEqual(['gate', 'check']);
  expect(outside(runs.find((p) => joins(p, p.points[0]!).includes('Vacuum pump') && p.points.at(-1)!.y > 11)!)).toBe(true);
});

test('the backup generator’s exhaust goes out through the wall and up past the roof', () => {
  const reached = [...piped('Backup generator', 'smoke')].filter((name) => name.startsWith('pipe'));
  const ends = reached.map((name) => runs[Number(name.slice(5))]!.points.at(-1)!);
  const top = ends.find((end) => end.y >= 11)!;
  expect(top).toBeDefined();
  expect(outdoors(top)).toBe(true);
});

test('the backup generator’s fuel comes from its tank through a valve, and what it doesn’t burn goes back', () => {
  const lines = between('Fuel day tank', 'Backup generator');
  expect(lines.map((p) => p.valves.length).sort()).toEqual([0, 1]);
  // The tank is filled from outside, and breathes there with nothing to shut it.
  const reached = [...piped('Fuel day tank', 'oil')];
  expect(reached).toEqual(expect.arrayContaining(['Backup generator', 'Fuel fill box']));
  expect(reached).not.toContain('Lube oil tank');
  const pipes = reached.filter((name) => name.startsWith('pipe')).map((name) => runs[Number(name.slice(5))]!);
  expect(pipes.filter((p) => outdoors(p.points.at(-1)!) && p.points.at(-1)!.y > 3.6).length).toBe(1);
  // The valve to the engine is the only one on its own side of the tank.
  const engine = [...lines, ...pipes.filter((p) => joins(p, p.points.at(-1)!).includes('Fuel fill box') || outdoors(p.points.at(-1)!))];
  expect(new Set(engine).size).toBeGreaterThanOrEqual(4);
  expect([...new Set(engine)].flatMap((p) => p.valves).length).toBe(1);
});

test('the burners’ oil comes from the same tank through the pump, by a hand valve there and two at each burner', () => {
  const suction = between('Fuel day tank', 'pipe').find((p) => p.valves.length === 1 && p.points.at(-1)!.x === 15.5)!;
  expect(suction.valves.map((v) => v.kind)).toEqual(['gate']);
  expect([...piped('Fuel day tank', 'oil')]).toContain('Oil pump');
  expect([...piped('Oil pump', 'oil')]).toEqual(expect.arrayContaining(['Burner A', 'Burner B']));
  const feed = (burner: string) => runs.find((p) => p.carries === 'oil' && joins(p, p.points.at(-1)!).includes(burner))!;
  for (const burner of ['Burner A', 'Burner B']) expect(feed(burner).valves.map((v) => v.kind), burner).toEqual(['gate', 'cock']);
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
