import room from '../data/room.json' with { type: 'json' };
import type { Rect } from './collision.ts';

export interface Block extends Rect {
  kind: string;
  height: number;
}

export const CELL = room.cellMetres;

function block(kind: string, x: number, z: number, w: number, d: number, h: number): Block {
  return { kind, minX: x * CELL, minZ: z * CELL, maxX: (x + w) * CELL, maxZ: (z + d) * CELL, height: h };
}

export const ROOM_WIDTH = room.width * CELL;
export const ROOM_DEPTH = room.depth * CELL;

/** Everything solid: four walls just outside the floor, then the blocks. */
export const SOLIDS: readonly Block[] = [
  block('wall', -1, -1, room.width + 2, 1, room.wallHeight),
  block('wall', -1, room.depth, room.width + 2, 1, room.wallHeight),
  block('wall', -1, 0, 1, room.depth, room.wallHeight),
  block('wall', room.width, 0, 1, room.depth, room.wallHeight),
  ...room.blocks.map((b) => block(b.kind, b.x, b.z, b.w, b.d, b.h)),
];

/** The middle of the starting cell. */
export const START = {
  x: (room.start.x + 0.5) * CELL,
  z: (room.start.z + 0.5) * CELL,
  yaw: (room.start.facingDegrees * Math.PI) / 180,
};
