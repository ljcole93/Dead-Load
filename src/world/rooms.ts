// Which parts of the station are indoors, room by room, and which are out of doors.
import boilerHouse from '../data/boiler-house.json' with { type: 'json' };
import controlRoom from '../data/control-room.json' with { type: 'json' };
import electricalRoom from '../data/electrical-room.json' with { type: 'json' };
import look from '../data/look.json' with { type: 'json' };
import map from '../data/map.json' with { type: 'json' };
import pumpRoom from '../data/pump-room.json' with { type: 'json' };
import turbineHall from '../data/turbine-hall.json' with { type: 'json' };
import yards from '../data/yards.json' with { type: 'json' };
import type { Rect } from './collision.ts';
import { STATION } from './layout.ts';

const { CELL } = STATION;

export interface Box {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  bottom: number;
  top: number;
}

function box({ x, z, w, d }: { x: number; z: number; w: number; d: number }, bottom: number, top: number): Box {
  return { minX: x * CELL, maxX: (x + w) * CELL, minZ: z * CELL, maxZ: (z + d) * CELL, bottom, top };
}

/** A named area on the map, from the ground to its ceiling. */
function hall(name: string, top = STATION.WALL_HEIGHT): Box {
  const area = map.areas.find((a) => a.name === name);
  if (!area) throw new Error(`No area called ${name}`);
  return box(area, 0, top);
}

/** The station's buildings, from the outside of one wall to the outside of the other. */
export const BUILDING: Box = box(yards.building, 0, yards.building.top);

/** True for a point out of doors. */
export const outdoors = (x: number, z: number): boolean => x < BUILDING.minX || x > BUILDING.maxX || z < BUILDING.minZ || z > BUILDING.maxZ;

/** The big rooms, which are all built the same way. */
export const HALLS = {
  boiler: hall(boilerHouse.area),
  pump: hall(pumpRoom.area),
  electrical: hall(electricalRoom.area, electricalRoom.top),
  turbine: hall(turbineHall.area),
};
export type HallName = keyof typeof HALLS;
const NAMES = Object.keys(HALLS) as HallName[];
export const CONTROL_ROOM = box(controlRoom.area, controlRoom.floor, controlRoom.floor + controlRoom.ceiling);

/** True for a point in the box, or as far outside it as the margin. */
export const within = (b: Box, x: number, y: number, z: number, margin = 0) =>
  x > b.minX - margin && x < b.maxX + margin && z > b.minZ - margin && z < b.maxZ + margin && y > b.bottom - margin && y < b.top + margin;

/** The hall a point is in, or near enough to if there is a margin. */
export const hallAt = (x: number, y: number, z: number, margin = 0): HallName | undefined => NAMES.find((n) => within(HALLS[n], x, y, z, margin));

/** The hall that something stands in, by its middle and its foot. */
export const hallOf = (r: Rect, foot = r.bottom ?? 0): HallName | undefined => hallAt((r.minX + r.maxX) / 2, foot + 0.1, (r.minZ + r.maxZ) / 2);

/** The hall that a deck is a floor in, and not only the ceiling of. */
export const deckHall = (deck: Rect): HallName | undefined => hallOf(deck, deck.top);

/** The hall that draws a pipe from end to end: the first that any of it passes through. */
export const pipeHall = (pipe: { points: readonly { x: number; y: number; z: number }[] }): HallName | undefined =>
  NAMES.find((n) => pipe.points.some((p) => within(HALLS[n], p.x, p.y, p.z)));

/** True for a machine, stair or rail that the new look draws its own version of. */
export const redrawn = (r: Rect, name?: string) => hallOf(r) !== undefined || (name !== undefined && controlRoom.replaces.includes(name));

/** True for a lamp that hangs in a dressed room. */
export const roomLamp = (at: { x: number; y: number; z: number }) => within(CONTROL_ROOM, at.x, at.y, at.z) || hallAt(at.x, at.y, at.z) !== undefined;

/** Which dressed room a door belongs to, if any. One between two belongs to the first. */
export function doorRoom(door: Rect & { bottom: number }): 'control' | HallName | undefined {
  const [x, z] = [(door.minX + door.maxX) / 2, (door.minZ + door.maxZ) / 2];
  if (within(CONTROL_ROOM, x, door.bottom + 0.1, z, 0.6)) return 'control';
  return hallAt(x, door.bottom + 0.1, z, 0.6);
}

/** The steel sill in a doorway, from a room as far as the leaf. With the door shut that is all the floor there is to see. */
export function doorstep(door: Rect & { bottom: number }, room: Box): Box | undefined {
  const [x, z] = [(door.minX + door.maxX) / 2, (door.minZ + door.maxZ) / 2];
  // A door on the floor above can be just as near.
  if (door.bottom >= room.top) return undefined;
  // One inside the room, such as the safe room's, has the room's own floor under it.
  if (!within(room, x, door.bottom + 0.1, z, 0.6) || within(room, x, door.bottom + 0.1, z)) return undefined;
  const { minX, maxX, minZ, maxZ, bottom } = door;
  const top = bottom + look.sillMetres;
  if (maxX - minX < maxZ - minZ) return { minX: Math.min(x, room.maxX), maxX: Math.max(x, room.minX), minZ, maxZ, bottom, top };
  return { minX, maxX, minZ: Math.min(z, room.maxZ), maxZ: Math.max(z, room.minZ), bottom, top };
}
