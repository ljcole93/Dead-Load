// Flat gray shapes built straight from the map. The floor plan is made of them,
// and so is the little that the game itself shows and no room draws.
import { BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, InstancedBufferAttribute, InstancedMesh, type Material, Matrix4, PlaneGeometry } from 'three';
import light from '../data/light.json' with { type: 'json' };
import { type Rect, topAt } from './collision.ts';
import { STATION } from './layout.ts';

export const COLORS: Record<string, number> = { wall: 0x6f757a, pillar: 0x8d9397, box: 0xa7abae, deck: 0x7b8185, stair: 0x8a9094, rail: 0xc2c6c8, door: 0x5d7885, roof: 0x53585c, fence: 0x8c9296, gate: 0xb0a58c, wheel: 0xd5d9db, chained: 0x3f4447, equipment: 0x9a9fa3, steel: 0x7e868c };
export const FLOOR = 0x4a4e52;
export const LINES = 0x2b2f33;
export const SKY = 0x0b1020;
/** The lamp itself glows. It is warm white, as amber and red are for alarms. */
export const BULB = 0xfff3dc;
/** A lamp's own size. */
export const BULB_SIZE = [0.35, 0.15, 0.35] as const;
// How far a railing's posts stand out past its rails. Faces in the same place
// flicker as the player moves.
const POST_PROUD = 0.015;
const { CELL, RAIL_THICKNESS } = STATION;

/** How many pieces to cut a length into, so that light can vary along it. */
export const parts = (metres: number) => Math.max(1, Math.ceil(metres / light.surfaceMetres - 0.01));

/** A box filling a rectangle between two heights. */
export function slab(r: Rect, bottom: number, top: number): BoxGeometry {
  const [w, h, d] = [r.maxX - r.minX, top - bottom, r.maxZ - r.minZ];
  const shape = new BoxGeometry(w, h, d, parts(w), parts(h), parts(d));
  shape.translate((r.minX + r.maxX) / 2, (bottom + top) / 2, (r.minZ + r.maxZ) / 2);
  return shape;
}

/** A flat rectangle, cut into patches small enough to show pools of light. */
export function flats(r: Rect, y: number): BufferGeometry[] {
  const size = light.chunkMetres;
  const made: BufferGeometry[] = [];
  for (let x = r.minX; x < r.maxX; x += size) {
    for (let z = r.minZ; z < r.maxZ; z += size) {
      const [w, d] = [Math.min(size, r.maxX - x), Math.min(size, r.maxZ - z)];
      made.push(new PlaneGeometry(w, d, parts(w), parts(d)).rotateX(-Math.PI / 2).translate(x + w / 2, y, z + d / 2));
    }
  }
  return made;
}

/** Where an upright square post stands. */
export interface Post {
  x: number;
  z: number;
  bottom: number;
  top: number;
  thick: number;
}

/** A top rail and a middle rail on posts, open enough to see through. */
export function railing(rail: Rect & { base?: number }, uprights: Post[]): BufferGeometry[] {
  const t = RAIL_THICKNESS;
  const along = rail.maxX - rail.minX > rail.maxZ - rail.minZ ? 'x' : 'z';
  const [min, max] = along === 'x' ? [rail.minX, rail.maxX] : [rail.minZ, rail.maxZ];
  const length = max - min;
  const x = (rail.minX + rail.maxX) / 2;
  const z = (rail.minZ + rail.maxZ) / 2;
  const rise = rail.ramp ? rail.ramp.to - rail.ramp.from : 0;
  const slope = Math.atan2(rise, length);
  const reach = Math.hypot(length, rise);
  // A stair rail stands as high above its stairs as a landing rail does.
  const tall = rail.ramp ? Math.min(rail.ramp.from, rail.ramp.to) - (rail.base ?? 0) : (rail.top ?? 0) - (rail.bottom ?? 0);
  const posts = Math.ceil(length / CELL) + 1;
  for (let i = 0; i < posts; i++) {
    const at = min + (length * i) / (posts - 1);
    const [px, pz] = along === 'x' ? [at, z] : [x, at];
    const top = topAt(rail, px, pz) + POST_PROUD;
    // Rails that meet share a post.
    const shared = uprights.some((p) => Math.hypot(p.x - px, p.z - pz) < t / 2 && Math.abs(p.top - top) < t / 2);
    if (!shared) uprights.push({ x: px, z: pz, bottom: top - POST_PROUD - tall, top, thick: t + POST_PROUD * 2 });
  }
  return [0, tall / 2].map((drop) => {
    const bar =
      along === 'x'
        ? new BoxGeometry(reach, t, t, parts(reach)).rotateZ(slope)
        : new BoxGeometry(t, t, reach, 1, 1, parts(reach)).rotateX(-slope);
    return bar.translate(x, topAt(rail, x, z) - drop - t / 2, z);
  });
}

/** Posts are all one shape, stretched one by one. Each has a color, and the light on it if there is any to work out. */
export function standing(posts: readonly Post[], color: Color, material: Material, lit?: (post: Post) => readonly number[]): InstancedMesh {
  const shape = new BoxGeometry(1, 1, 1);
  if (lit) shape.setAttribute('lit', new InstancedBufferAttribute(new Float32Array(posts.flatMap((p) => lit(p))), 3));
  const mesh = new InstancedMesh(shape, material, posts.length);
  const size = new Matrix4();
  posts.forEach(({ x, z, bottom, top, thick }, i) => {
    mesh.setMatrixAt(i, size.makeScale(thick, top - bottom, thick).setPosition(x, (bottom + top) / 2, z));
    mesh.setColorAt(i, color);
  });
  return mesh;
}

/** Gives every corner of a shape one color. */
export function colored(shape: BufferGeometry, color: Color): BufferGeometry {
  const count = shape.getAttribute('position').count;
  return shape.setAttribute('color', new Float32BufferAttribute(Array.from({ length: count }, () => [color.r, color.g, color.b]).flat(), 3));
}
