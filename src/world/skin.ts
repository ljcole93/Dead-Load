// How the new look lays its own surfaces over the plain walls. Two surfaces in
// the same place flicker, so every new one has to stand clear of the old.
import type { Rect } from './collision.ts';
import { STATION } from './layout.ts';
import type { Box } from './rooms.ts';

/** How far a new surface stands proud of the old one under it. */
export const SKIN = 0.006;

/** Brings a surface a hair nearer the eye, so that what it is laid over never shows through it. */
export const ahead = (by: number) => ({ polygonOffset: true, polygonOffsetFactor: -by, polygonOffsetUnits: -by });

/** The skin over a wall or block: proud of it on every side, underneath too, and cut off where the room ends. */
export function skinOver(solid: Rect, room: Box): Box {
  return {
    minX: Math.max(room.minX, solid.minX - SKIN),
    maxX: Math.min(room.maxX, solid.maxX + SKIN),
    minZ: Math.max(room.minZ, solid.minZ - SKIN),
    maxZ: Math.min(room.maxZ, solid.maxZ + SKIN),
    bottom: Math.max(room.bottom, (solid.bottom ?? 0) - SKIN),
    top: Math.min(room.top, (solid.top ?? STATION.WALL_HEIGHT) + SKIN),
  };
}
