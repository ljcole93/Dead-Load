// How the new look lays its own surfaces over the plain walls. Two surfaces in
// the same place flicker, so every new one has to stand clear of the old.
import type { BufferGeometry } from 'three';
import type { Rect } from './collision.ts';
import { STATION } from './layout.ts';
import type { Box } from './rooms.ts';

/** How far a new surface stands proud of the old one under it. */
export const SKIN = 0.006;

/** Brings a surface a hair nearer the eye, so that what it is laid over never shows through it. */
export const ahead = (by: number) => ({ polygonOffset: true, polygonOffsetFactor: -by, polygonOffsetUnits: -by });

/** A room and the near half of the walls round it, so that a skin runs on into doorways and windows. The room next door does the other half. */
export function reach(room: Box): Box {
  const half = STATION.CELL / 2;
  return { ...room, minX: room.minX - half, maxX: room.maxX + half, minZ: room.minZ - half, maxZ: room.maxZ + half };
}

/** Takes away the sides of a skin where it was cut off in the middle of a wall, as nobody sees those. */
export function trimmed<T extends BufferGeometry>(shape: T, cutAt: Box): T {
  const [at, normal, index] = [shape.getAttribute('position'), shape.getAttribute('normal'), shape.index!];
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-4;
  const keep: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const c = corners[0]!;
    const [x, z] = [normal.getX(c), normal.getZ(c)];
    if ((Math.abs(x) > 0.5 && near(at.getX(c), x < 0 ? cutAt.minX : cutAt.maxX)) || (Math.abs(z) > 0.5 && near(at.getZ(c), z < 0 ? cutAt.minZ : cutAt.maxZ))) continue;
    keep.push(...corners);
  }
  shape.setIndex(keep);
  return shape;
}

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
