// Turns the grid data into solids to bump into and floors to stand on.
import map from '../data/map.json' with { type: 'json' };
import pipes from '../data/pipes.json' with { type: 'json' };
import type { Ramp, Rect } from './collision.ts';
import type { Doorway } from './doors.ts';

export interface Block extends Rect {
  kind: 'wall' | 'fence' | 'box' | 'pillar' | 'stair' | 'rail' | 'valve' | 'pipe' | 'equipment';
  /** The floor a stair or its rail starts from. Left out, the ground. */
  base?: number;
}

/** A rectangle of grid cells. */
export interface Cells {
  x: number;
  z: number;
  w: number;
  d: number;
}

/** What can stand on a pipe or a duct. */
export type FittingKind = keyof typeof pipes.fittings.kinds;

interface ValveData {
  at: number[];
  faces: string;
  kind?: string;
  /** Given to one that does something, so that a job can be done at it. It turns by hand. */
  name?: string;
}

/** What a map file holds. Lengths are in cells and heights in metres. */
export interface MapData {
  cellMetres: number;
  /** The low corner of the ground, in cells. Left out, 0. */
  x?: number;
  z?: number;
  width: number;
  depth: number;
  wallHeight: number;
  /** A fence round the edge of the ground, with a shut gate in its east side. Left out, plain walls. */
  fence?: { height: number; postMetres: number; gate: { x: number; z: number; length: number } };
  /** Ground with a building's floor on it. */
  concrete?: Cells[];
  /** Roofs, at wall height. A building can be open to the sky. */
  roofs?: Cells[];
  deckThickness: number;
  railHeight: number;
  railThickness: number;
  doorThickness: number;
  doorSeconds: number;
  start: { x: number; z: number; height?: number; facingDegrees: number };
  areas?: (Cells & { name: string; height: number })[];
  walls: (Cells & { bottom?: number; top?: number })[];
  doors: { x: number; z: number; along: string; length: number; bottom: number; top: number; slides: number }[];
  valve: { name?: string; x: number; z: number; faces: string; height: number };
  decks: (Cells & { height: number })[];
  stairs: (Cells & { along: string; from: number; to: number; base?: number })[];
  railings: { x: number; z: number; along: string; length: number; height: number }[];
  blocks: (Cells & { kind: string; bottom?: number; h: number })[];
  /**
   * The plant's machines. `high` marks what nobody needs to put a hand to, and
   * `shape` is only how it is drawn: left out, a box. Light gets in under one on
   * `legs`, which is how high they are. `faces` is where its front is, south
   * if left out, and only turns how it is drawn.
   */
  equipment?: (Cells & { name: string; bottom: number; h: number; shape?: string; high?: boolean; legs?: number; faces?: string })[];
  /**
   * The doors of the switchgear and the motor control center with a motor's
   * breaker behind them, each a part of that machine. `hub` is how high its
   * handle turns, and `handle` its size against the switchgear's usual one.
   */
  breakers?: (Cells & { name: string; bottom: number; h: number; faces: string; hub?: number; handle?: number })[];
  /**
   * Pipes and belts. Points are x, height, z. A belt has four sides. The valves
   * are only for show: each stands on its pipe with its wheel, cover or lever
   * facing one way. The kinds are in src/data/pipes.json. Left out, a gate valve.
   */
  pipes?: { radius: number; sides?: number; carries?: string; points: number[][]; valves?: ValveData[] }[];
  /**
   * Square ducts for air and smoke. `size` is the two sides each starts with,
   * in the order x, height, z, leaving out the way it runs. The valves are dampers.
   */
  ducts?: { size: number[]; carries: string; points: number[][]; valves?: ValveData[] }[];
  /** Where light comes from. x and z are cells, y metres up. One with no wall or roof over it is on a post standing at the height `post`. */
  lamps?: { x: number; z: number; y: number; post?: number }[];
  /**
   * Lamps that the batteries light when the station goes dark. x and z are on the
   * wall behind one, or in the ceiling over one that faces down. One with no wall
   * is on a post standing at the height `post`, which can be on top of a sign's.
   */
  emergencyLamps?: { x: number; z: number; y: number; faces: string; post?: number }[];
  /** Words on a wall, or on a post standing at the height `post`. x and z are cells, y metres up. */
  signs?: { text: string; x: number; z: number; y: number; faces: string; exit?: boolean; post?: number }[];
}

interface Spot {
  x: number;
  y: number;
  z: number;
}

/** Which way a run of pipe is going where it passes through a point, or nothing if it doesn't. */
export function wayAt(points: readonly Spot[], at: Spot): Spot | undefined {
  for (const [i, to] of points.slice(1).entries()) {
    const from = points[i]!;
    const [x, y, z] = [to.x - from.x, to.y - from.y, to.z - from.z];
    const long = Math.hypot(x, y, z);
    const part = ((at.x - from.x) * x + (at.y - from.y) * y + (at.z - from.z) * z) / long ** 2;
    if (part < 0 || part > 1) continue;
    if (Math.hypot(from.x + x * part - at.x, from.y + y * part - at.y, from.z + z * part - at.z) < 0.01) return { x: x / long, y: y / long, z: z / long };
  }
  return undefined;
}

const AXES = ['x', 'y', 'z'] as const;

/** The four edges of a duct at each of its points, mitred where it turns. */
export function ductRings(points: readonly Spot[], size: readonly number[]): Spot[][] {
  const ways = points.slice(1).map((to, i) => {
    const from = points[i]!;
    const long = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    return { x: (to.x - from.x) / long, y: (to.y - from.y) / long, z: (to.z - from.z) / long };
  });
  const dot = (a: Spot, b: Spot) => a.x * b.x + a.y * b.y + a.z * b.z;
  const [a, b] = AXES.filter((axis) => Math.abs(ways[0]![axis]) < 0.5);
  // Round the outside, so that each edge has its neighbors on both sides.
  let edges = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]): Spot => ({ x: 0, y: 0, z: 0, [a!]: (u! * size[0]!) / 2, [b!]: (v! * size[1]!) / 2 }));
  return points.map((at, i) => {
    const [before, after] = [ways[i - 1], ways[i]];
    if (before && after) {
      const both = { x: before.x + after.x, y: before.y + after.y, z: before.z + after.z };
      edges = edges.map((e) => {
        const flat = dot(e, before);
        const back = { x: e.x - before.x * flat, y: e.y - before.y * flat, z: e.z - before.z * flat };
        const on = -dot(back, both) / dot(before, both);
        return { x: back.x + before.x * on, y: back.y + before.y * on, z: back.z + before.z * on };
      });
    } else if (before) {
      edges = edges.map((e) => {
        const flat = dot(e, before);
        return { x: e.x - before.x * flat, y: e.y - before.y * flat, z: e.z - before.z * flat };
      });
    }
    return edges.map((e) => ({ x: at.x + e.x, y: at.y + e.y, z: at.z + e.z }));
  });
}

const FACES = { north: { x: 0, z: -1 }, south: { x: 0, z: 1 }, east: { x: 1, z: 0 }, west: { x: -1, z: 0 } };
// How far the valve stands out from its wall, and how wide its wheel is.
export const VALVE_DEPTH = 0.4;
export const VALVE_WIDTH = 0.6;

export function buildLayout(map: MapData) {
  const CELL = map.cellMetres;
  const west = map.x ?? 0;
  const north = map.z ?? 0;

  function rect({ x, z, w, d }: Cells): Rect {
    return { minX: x * CELL, minZ: z * CELL, maxX: (x + w) * CELL, maxZ: (z + d) * CELL };
  }

  /** A thin strip along a cell edge. */
  function strip(x: number, z: number, along: 'x' | 'z', length: number): Rect {
    const half = map.railThickness / 2;
    return along === 'x'
      ? { minX: x * CELL, maxX: (x + length) * CELL, minZ: z * CELL - half, maxZ: z * CELL + half }
      : { minX: x * CELL - half, maxX: x * CELL + half, minZ: z * CELL, maxZ: (z + length) * CELL };
  }

  const DECKS: readonly Rect[] = map.decks.map((d) => ({ ...rect(d), top: d.height }));

  /** A stair off the ground is open underneath, as thick as a landing. */
  const lift = (base?: number) => (base === undefined ? {} : { base, bottom: base - map.deckThickness });

  const STAIRS: readonly (Rect & { ramp: Ramp; base?: number })[] = map.stairs.map((s) => ({
    ...rect(s),
    ...lift(s.base),
    ramp: { along: s.along as Ramp['along'], from: s.from, to: s.to },
  }));

  /** Each door stands across the middle of its cell. */
  const DOORS: readonly Doorway[] = map.doors.map((d) => {
    const half = map.doorThickness / 2;
    const alongZ = d.along === 'z';
    const across = ((alongZ ? d.x : d.z) + 0.5) * CELL;
    const start = (alongZ ? d.z : d.x) * CELL;
    const end = start + d.length * CELL;
    const travel = d.slides * d.length * CELL;
    return {
      ...(alongZ
        ? { minX: across - half, maxX: across + half, minZ: start, maxZ: end }
        : { minX: start, maxX: end, minZ: across - half, maxZ: across + half }),
      bottom: d.bottom,
      top: d.top,
      slide: alongZ ? { x: 0, z: travel } : { x: travel, z: 0 },
    };
  });

  function fitting(v: ValveData, points: readonly Spot[], usual: FittingKind) {
    const at = { x: v.at[0]! * CELL, y: v.at[1]!, z: v.at[2]! * CELL };
    const faces = v.faces === 'up' ? { x: 0, y: 1, z: 0 } : { ...FACES[v.faces as keyof typeof FACES], y: 0 };
    return { ...at, name: v.name, along: wayAt(points, at), faces, kind: (v.kind ?? usual) as FittingKind };
  }

  const PIPES = (map.pipes ?? []).map((p) => {
    const points = p.points.map(([x, y, z]) => ({ x: x! * CELL, y: y!, z: z! * CELL }));
    return {
      radius: p.radius,
      belt: p.sides === 4,
      carries: p.carries ?? '',
      points,
      // A valve grows with its pipe, down to the smallest that can still be seen.
      valves: (p.valves ?? []).map((v) => ({ ...fitting(v, points, 'gate'), size: Math.max(p.radius, pipes.fittings.smallest) / pipes.fittings.pipe })),
    };
  });

  const DUCTS = (map.ducts ?? []).map((d) => {
    const points = d.points.map(([x, y, z]) => ({ x: x! * CELL, y: y!, z: z! * CELL }));
    const rings = ductRings(points, d.size);
    return {
      carries: d.carries,
      points,
      rings,
      valves: (d.valves ?? []).map((v) => {
        const made = fitting(v, points, 'damper');
        // It works a flap inside from the side of the duct that it faces.
        const leg = points.slice(1).findIndex((to, i) => wayAt([points[i]!, to], made));
        const side = Math.max(...(rings[leg] ?? []).flatMap((e) => AXES.map((axis) => (e[axis] - points[leg]![axis]) * made.faces[axis])));
        return { ...made, x: made.x + made.faces.x * side, y: made.y + made.faces.y * side, z: made.z + made.faces.z * side, size: 1 };
      }),
    };
  });

  /** Straight lengths of pipe and duct, and the valves on them. Belts and sloping pipes are only drawn. */
  const PIPEWORK: Block[] = [
    ...PIPES.filter((p) => !p.belt).flatMap(pipeLegs),
    ...DUCTS.flatMap(({ rings }) =>
      rings.slice(1).map((to, i): Block => {
        const [x, y, z] = AXES.map((axis) => [...rings[i]!, ...to].map((e) => e[axis])) as [number[], number[], number[]];
        return { kind: 'pipe', minX: Math.min(...x), maxX: Math.max(...x), minZ: Math.min(...z), maxZ: Math.max(...z), bottom: Math.min(...y), top: Math.max(...y) };
      }),
    ),
    ...[...PIPES, ...DUCTS].flatMap((p) => p.valves).map(valveBox),
  ];

  function pipeLegs(p: (typeof PIPES)[number]): Block[] {
    return p.points.slice(1).flatMap((to, i): Block[] => {
      const from = p.points[i]!;
      if ([to.x - from.x, to.y - from.y, to.z - from.z].filter((d) => Math.abs(d) > 1e-6).length > 1) return [];
      const [x, y, z] = [[from.x, to.x], [from.y, to.y], [from.z, to.z]] as const;
      const r = p.radius;
      return [{ kind: 'pipe', minX: Math.min(...x) - r, maxX: Math.max(...x) + r, minZ: Math.min(...z) - r, maxZ: Math.max(...z) + r, bottom: Math.min(...y) - r, top: Math.max(...y) + r }];
    });
  }

  function valveBox(v: (typeof PIPES)[number]['valves'][number]): Block {
    const { half, wide, out, rim } = pipes.fittings.kinds[v.kind];
    const [x, y, z] = AXES.map((axis) => {
      const [on, toward] = [Math.abs(v.along?.[axis] ?? 0), v.faces[axis]];
      // The body lies along the pipe, and the wheel stands in front of it.
      const side = Math.max(on * half + (1 - on) * wide, toward ? 0 : rim);
      return [v[axis] - v.size * (toward < 0 ? out : side), v[axis] + v.size * (toward > 0 ? out : side)];
    }) as [number[], number[], number[]];
    return { kind: 'pipe', minX: x[0]!, maxX: x[1]!, minZ: z[0]!, maxZ: z[1]!, bottom: y[0]!, top: y[1]! };
  }

  /** The valve stands on one side of its cell, with its wheel facing the other. */
  const VALVE = (() => {
    const { name, x, z, faces, height } = map.valve;
    const out = FACES[faces as keyof typeof FACES];
    const middle = { x: (x + 0.5) * CELL, z: (z + 0.5) * CELL };
    const at = { x: middle.x - (out.x * (CELL - VALVE_DEPTH)) / 2, z: middle.z - (out.z * (CELL - VALVE_DEPTH)) / 2 };
    const half = { x: (out.x ? VALVE_DEPTH : VALVE_WIDTH) / 2, z: (out.z ? VALVE_DEPTH : VALVE_WIDTH) / 2 };
    const behind = VALVE_DEPTH / 2 - 0.1;
    const pipe = { x: at.x - out.x * behind, z: at.z - out.z * behind };
    return {
      name,
      minX: at.x - half.x,
      maxX: at.x + half.x,
      minZ: at.z - half.z,
      maxZ: at.z + half.z,
      top: height + VALVE_WIDTH / 2,
      height,
      out,
      at,
      /** The middle of the pipe behind the valve and which way it runs, and the middle of the wheel in front. */
      pipe,
      along: PIPES.map((p) => wayAt(p.points, { ...pipe, y: height })).find(Boolean) ?? { x: 0, y: 1, z: 0 },
      hub: { x: at.x + out.x * (behind + 0.05), z: at.z + out.z * (behind + 0.05) },
    };
  })();

  /** The valves on pipes that do something. Each can be put a hand to from the floor. */
  const HAND_VALVES = PIPES.flatMap((p) => p.valves).flatMap((v) =>
    v.name === undefined ? [] : [{ name: v.name, minX: v.x - 0.2, maxX: v.x + 0.35, minZ: v.z - 0.25, maxZ: v.z + 0.25, bottom: 0, top: v.y + 0.3 }],
  );

  /** The edges of the ground. */
  const BOUNDS: Rect = rect({ x: west, z: north, w: map.width, d: map.depth });

  /** Everywhere feet can be: the ground, the landings and the stairs. */
  const FLOORS: readonly Rect[] = [
    { ...BOUNDS, top: 0 },
    ...DECKS,
    // Only the top of a stair is a floor, however far down it is solid.
    ...STAIRS,
  ];

  const outer: Cells[] = [
    { x: west - 1, z: north - 1, w: map.width + 2, d: 1 },
    { x: west - 1, z: north + map.depth, w: map.width + 2, d: 1 },
    { x: west - 1, z: north, w: 1, d: map.depth },
    { x: west + map.width, z: north, w: 1, d: map.depth },
  ];

  /** A rail along each long side of a stairway, sloping with it. */
  const stairRails: Block[] = map.stairs.flatMap((s) => {
    const along = s.along as Ramp['along'];
    const ramp = { along, from: s.from + map.railHeight, to: s.to + map.railHeight };
    const sides =
      along === 'z'
        ? [strip(s.x, s.z, 'z', s.d), strip(s.x + s.w, s.z, 'z', s.d)]
        : [strip(s.x, s.z, 'x', s.w), strip(s.x, s.z + s.d, 'x', s.w)];
    return sides.map((side) => ({ ...side, ...lift(s.base), kind: 'rail' as const, ramp }));
  });

  /** A hand can be put to each, but the cabinet it is on is what is drawn and walked into. */
  const BREAKERS = (map.breakers ?? []).map((b) => ({ ...rect(b), name: b.name, bottom: b.bottom, top: b.h, faces: b.faces as keyof typeof FACES, hub: b.hub ?? 1.1, handle: b.handle ?? 1 }));

  const EQUIPMENT = (map.equipment ?? []).map((e) => ({
    ...rect(e),
    name: e.name,
    bottom: e.bottom,
    top: e.h,
    shape: e.shape ?? 'box',
    high: e.high ?? false,
    legs: e.legs ?? 0,
    faces: (e.faces ?? 'south') as keyof typeof FACES,
  }));

  /** Everything that can be walked into. */
  const SOLIDS: readonly Block[] = [
    ...outer.map((w) => ({
      ...rect(w),
      kind: map.fence ? ('fence' as const) : ('wall' as const),
      top: map.fence?.height ?? map.wallHeight,
    })),
    ...map.walls.map((w) => ({
      ...rect(w),
      kind: 'wall' as const,
      top: w.top ?? map.wallHeight,
      ...(w.bottom === undefined ? {} : { bottom: w.bottom }),
    })),
    ...map.blocks.map((b) => ({
      ...rect(b),
      kind: b.kind as Block['kind'],
      top: b.h,
      ...(b.bottom === undefined ? {} : { bottom: b.bottom }),
    })),
    // Stairs are solid underneath, so they can only be walked onto from an end.
    ...STAIRS.map((s) => ({ ...s, kind: 'stair' as const })),
    ...stairRails,
    { ...VALVE, kind: 'valve' as const },
    ...EQUIPMENT.map((e) => ({ ...e, kind: 'equipment' as const })),
    ...PIPEWORK,
    ...map.railings.map((r) => ({
      ...strip(r.x, r.z, r.along as 'x' | 'z', r.length),
      kind: 'rail' as const,
      bottom: r.height,
      top: r.height + map.railHeight,
    })),
  ];

  const SIGNS = (map.signs ?? []).map((s) => ({
    text: s.text,
    x: s.x * CELL,
    y: s.y,
    z: s.z * CELL,
    out: FACES[s.faces as keyof typeof FACES],
    exit: s.exit ?? false,
    post: s.post,
  }));

  const LAMPS = (map.lamps ?? []).map((l) => ({ x: l.x * CELL, y: l.y, z: l.z * CELL, post: l.post }));

  const EMERGENCY_LAMPS = (map.emergencyLamps ?? []).map((l) => ({
    x: l.x * CELL,
    y: l.y,
    z: l.z * CELL,
    out: l.faces === 'down' ? { x: 0, y: -1, z: 0 } : { ...FACES[l.faces as keyof typeof FACES], y: 0 },
    post: l.post,
  }));

  /** The middle of the starting cell. */
  const START = {
    x: (map.start.x + 0.5) * CELL,
    y: map.start.height ?? 0,
    z: (map.start.z + 0.5) * CELL,
    yaw: (map.start.facingDegrees * Math.PI) / 180,
  };

  return {
    CELL,
    BOUNDS,
    CONCRETE: (map.concrete ?? []).map(rect),
    ROOFS: (map.roofs ?? []).map(rect),
    FENCE: map.fence && {
      height: map.fence.height,
      postMetres: map.fence.postMetres,
      gate: {
        x: map.fence.gate.x * CELL,
        minZ: map.fence.gate.z * CELL,
        maxZ: (map.fence.gate.z + map.fence.gate.length) * CELL,
      },
    },
    WALL_HEIGHT: map.wallHeight,
    DECK_THICKNESS: map.deckThickness,
    RAIL_THICKNESS: map.railThickness,
    DOOR_SECONDS: map.doorSeconds,
    DECKS,
    STAIRS,
    DOORS,
    EQUIPMENT,
    PIPES,
    DUCTS,
    SIGNS,
    LAMPS,
    EMERGENCY_LAMPS,
    VALVE,
    HAND_VALVES,
    BREAKERS,
    FLOORS,
    SOLIDS,
    START,
  };
}

/** The power station the game is played in. */
export const STATION = buildLayout(map);
