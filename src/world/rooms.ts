// Which parts of the station the new look dresses. The rest keeps the plain look.
import boilerHouse from '../data/boiler-house.json' with { type: 'json' };
import controlRoom from '../data/control-room.json' with { type: 'json' };
import map from '../data/map.json' with { type: 'json' };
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

const house = map.areas.find((a) => a.name === boilerHouse.area);
if (!house) throw new Error(`No area called ${boilerHouse.area}`);

export const BOILER_HOUSE = box(house, 0, STATION.WALL_HEIGHT);
export const CONTROL_ROOM = box(controlRoom.area, controlRoom.floor, controlRoom.floor + controlRoom.ceiling);

/** True for a point in the box, or as far outside it as the margin. */
export const within = (b: Box, x: number, y: number, z: number, margin = 0) =>
  x > b.minX - margin && x < b.maxX + margin && z > b.minZ - margin && z < b.maxZ + margin && y > b.bottom - margin && y < b.top + margin;

/** True for something whose middle is in the room. */
const holds = (b: Box, r: Rect) => within(b, (r.minX + r.maxX) / 2, b.bottom + 0.1, (r.minZ + r.maxZ) / 2);

/** True for a machine, deck, stair or rail that the new look draws its own version of. */
export const redrawn = (r: Rect, name?: string) =>
  holds(BOILER_HOUSE, r) || (name !== undefined && controlRoom.replaces.includes(name));

/** True for a lamp that hangs in a dressed room. */
export const roomLamp = (at: { x: number; y: number; z: number }) =>
  within(CONTROL_ROOM, at.x, at.y, at.z) || within(BOILER_HOUSE, at.x, at.y, at.z);

/** Pipes that pass over the boiler house are drawn again from end to end. */
export const redrawnPipe = (pipe: { points: readonly { x: number; y: number; z: number }[] }) =>
  pipe.points.some((p) => within(BOILER_HOUSE, p.x, p.y, p.z));

/** Which room a door belongs to, if either. */
export function doorRoom(door: Rect & { bottom: number }): 'control' | 'boiler' | undefined {
  const [x, z] = [(door.minX + door.maxX) / 2, (door.minZ + door.maxZ) / 2];
  if (within(CONTROL_ROOM, x, door.bottom + 0.1, z, 0.6)) return 'control';
  return within(BOILER_HOUSE, x, door.bottom + 0.1, z, 0.6) ? 'boiler' : undefined;
}
