// Turns the grid data into solids to bump into and floors to stand on.
import map from '../data/map.json' with { type: 'json' };
import type { Ramp, Rect } from './collision.ts';
import type { Doorway } from './doors.ts';

export interface Block extends Rect {
  kind: 'wall' | 'box' | 'pillar' | 'stair' | 'rail' | 'valve';
}

interface Area {
  x: number;
  z: number;
  w: number;
  d: number;
}

export const CELL = map.cellMetres;
export const WALL_HEIGHT = map.wallHeight;
export const DECK_THICKNESS = map.deckThickness;
export const RAIL_THICKNESS = map.railThickness;

function rect({ x, z, w, d }: Area): Rect {
  return { minX: x * CELL, minZ: z * CELL, maxX: (x + w) * CELL, maxZ: (z + d) * CELL };
}

/** A thin strip along a cell edge. */
function strip(x: number, z: number, along: 'x' | 'z', length: number): Rect {
  const half = map.railThickness / 2;
  return along === 'x'
    ? { minX: x * CELL, maxX: (x + length) * CELL, minZ: z * CELL - half, maxZ: z * CELL + half }
    : { minX: x * CELL - half, maxX: x * CELL + half, minZ: z * CELL, maxZ: (z + length) * CELL };
}

export const DOOR_SECONDS = map.doorSeconds;
export const ROOM_WIDTH = map.width * CELL;
export const ROOM_DEPTH = map.depth * CELL;

export const DECKS: readonly Rect[] = map.decks.map((d) => ({ ...rect(d), top: d.height }));

export const STAIRS: readonly (Rect & { ramp: Ramp })[] = map.stairs.map((s) => ({
  ...rect(s),
  ramp: { along: s.along as Ramp['along'], from: s.from, to: s.to },
}));

/** Each door stands across the middle of its cell. */
export const DOORS: readonly Doorway[] = map.doors.map((d) => {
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

const FACES = { north: { x: 0, z: -1 }, south: { x: 0, z: 1 }, east: { x: 1, z: 0 }, west: { x: -1, z: 0 } };
// How far the valve stands out from its wall, and how wide its wheel is.
export const VALVE_DEPTH = 0.4;
export const VALVE_WIDTH = 0.6;

/** The valve stands on one side of its cell, with its wheel facing the other. */
export const VALVE = (() => {
  const { x, z, faces, height } = map.valve;
  const out = FACES[faces as keyof typeof FACES];
  const middle = { x: (x + 0.5) * CELL, z: (z + 0.5) * CELL };
  const at = { x: middle.x - (out.x * (CELL - VALVE_DEPTH)) / 2, z: middle.z - (out.z * (CELL - VALVE_DEPTH)) / 2 };
  const half = { x: (out.x ? VALVE_DEPTH : VALVE_WIDTH) / 2, z: (out.z ? VALVE_DEPTH : VALVE_WIDTH) / 2 };
  return {
    minX: at.x - half.x,
    maxX: at.x + half.x,
    minZ: at.z - half.z,
    maxZ: at.z + half.z,
    top: height + VALVE_WIDTH / 2,
    height,
    out,
    at,
  };
})();

/** Everywhere feet can be: the ground, the landings and the stairs. */
export const FLOORS: readonly Rect[] = [
  { minX: 0, minZ: 0, maxX: ROOM_WIDTH, maxZ: ROOM_DEPTH, top: 0 },
  ...DECKS,
  ...STAIRS,
];

const outer: Area[] = [
  { x: -1, z: -1, w: map.width + 2, d: 1 },
  { x: -1, z: map.depth, w: map.width + 2, d: 1 },
  { x: -1, z: 0, w: 1, d: map.depth },
  { x: map.width, z: 0, w: 1, d: map.depth },
];

/** A rail along each long side of a stairway, sloping with it. */
const stairRails: Block[] = map.stairs.flatMap((s) => {
  const along = s.along as Ramp['along'];
  const ramp = { along, from: s.from + map.railHeight, to: s.to + map.railHeight };
  const sides =
    along === 'z'
      ? [strip(s.x, s.z, 'z', s.d), strip(s.x + s.w, s.z, 'z', s.d)]
      : [strip(s.x, s.z, 'x', s.w), strip(s.x, s.z + s.d, 'x', s.w)];
  return sides.map((side) => ({ ...side, kind: 'rail' as const, ramp }));
});

/** Everything that can be walked into. */
export const SOLIDS: readonly Block[] = [
  ...outer.map((w) => ({ ...rect(w), kind: 'wall' as const, top: map.wallHeight })),
  ...map.walls.map((w) => ({
    ...rect(w),
    kind: 'wall' as const,
    top: w.top ?? map.wallHeight,
    ...(w.bottom === undefined ? {} : { bottom: w.bottom }),
  })),
  ...map.blocks.map((b) => ({ ...rect(b), kind: b.kind as Block['kind'], top: b.h })),
  // Stairs are solid underneath, so they can only be walked onto from an end.
  ...STAIRS.map((s) => ({ ...s, kind: 'stair' as const })),
  ...stairRails,
  { ...VALVE, kind: 'valve' as const },
  ...map.railings.map((r) => ({
    ...strip(r.x, r.z, r.along as 'x' | 'z', r.length),
    kind: 'rail' as const,
    bottom: r.height,
    top: r.height + map.railHeight,
  })),
];

/** The middle of the starting cell, on the ground. */
export const START = {
  x: (map.start.x + 0.5) * CELL,
  y: 0,
  z: (map.start.z + 0.5) * CELL,
  yaw: (map.start.facingDegrees * Math.PI) / 180,
};
