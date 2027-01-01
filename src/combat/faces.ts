// The faces that nothing of one of the dead may pass: a shut door's, a standing
// section's and the gate's. A body is stopped well short of one, at arm's length, so
// that its hands land on it. Walls are a metre thick and hide their own arms.
import data from '../data/combat.json' with { type: 'json' };
import looks from '../data/zombies.json' with { type: 'json' };
import { type Rect, inTheWay } from '../world/collision.ts';
import { STATION } from '../world/layout.ts';
import type { Barrier, Barriers, Ground } from './ground.ts';

const rules = data.face;

/** A face as seen from above: the middle of what it belongs to, and how far it stands out to each side of that. */
export interface Face {
  /** The way through it. */
  axis: 'x' | 'z';
  middle: number;
  half: number;
  /** How far along it goes. */
  low: number;
  high: number;
  /** How far past its ends one has to keep off it as well. */
  aside: number;
  rect: Rect;
}

export interface Faces {
  /** The gate, which is always shut and can't be broken. */
  gate: readonly Face[];
  door: readonly Face[];
  section: readonly Face[];
}

export function facesOf(ground: Ground): Faces {
  const thin = (r: Rect) => r.maxX - r.minX < r.maxZ - r.minZ;
  const face = (rect: Rect, middle: number, half: number, aside: number): Face =>
    thin(rect)
      ? { axis: 'x', middle, half, aside, low: rect.minZ, high: rect.maxZ, rect }
      : { axis: 'z', middle, half, aside, low: rect.minX, high: rect.maxX, rect };
  return {
    // Its bars stand along the line of the fence.
    gate: ground.gate.map((r) => face(r, r.minX, rules.gateMetres, 0)),
    door: ground.doors.map((r) => {
      const [from, to] = thin(r) ? [r.minX, r.maxX] : [r.minZ, r.maxZ];
      return face(r, (from + to) / 2, (to - from) / 2 + rules.bandMetres, rules.asideMetres);
    }),
    // The fence is drawn along the edge of its ground, which is the side of the
    // solid that is nearer the middle.
    section: ground.sections.map((r) => {
      const [from, to] = thin(r) ? [r.minX, r.maxX] : [r.minZ, r.maxZ];
      const { minX, maxX, minZ, maxZ } = STATION.BOUNDS;
      const center = thin(r) ? (minX + maxX) / 2 : (minZ + maxZ) / 2;
      // A section has the next one beside it, and beside a gap there is the gap to get through.
      return face(r, Math.abs(from - center) < Math.abs(to - center) ? from : to, rules.wireMetres, 0);
    }),
  };
}

/** How big one is, across, as a part of the model. The same body that is drawn. */
export const sizeOf = (id: number): number => {
  const { tall, wide } = looks.bodies[id % looks.bodies.length]!;
  return (wide * tall) / rules.modelMetres;
};

/** How far from the middle of a face one has to keep, given what it is doing. */
export const keptOff = (face: Face, id: number, reaching = false): number =>
  face.half + sizeOf(id) * (reaching ? rules.reachArmMetres : rules.armMetres);

export interface At {
  x: number;
  y: number;
  z: number;
}

export const across = (face: Face, at: At): number => (face.axis === 'x' ? at.x : at.z);
export const along = (face: Face, at: At): number => (face.axis === 'x' ? at.z : at.x);
export const onLevel = (face: Face, at: At): boolean => inTheWay(face.rect, at.x, at.z, at.y);

/** Whether one here has to keep off it. */
const beside = (face: Face, at: At): boolean =>
  onLevel(face, at) && along(face, at) > face.low - face.aside && along(face, at) < face.high + face.aside;

export const faceOf = (faces: Faces, on: Barrier): Face => faces[on.kind][on.index]!;

/** The faces that are up just now. */
export const upFaces = (faces: Faces, barriers: Barriers): Face[] => [
  ...faces.gate,
  ...faces.door.filter((_, i) => barriers.doors[i]),
  ...faces.section.filter((_, i) => barriers.sections[i]),
];

/**
 * Stops a step from taking a body nearer than arm's length to a face. One that
 * is already nearer, come from the side or with a door shut on it, is let go no
 * nearer still.
 */
export function holdOff(up: readonly Face[], id: number, from: At, to: At): At {
  let held = to;
  for (const face of up) {
    if (!beside(face, held)) continue;
    const was = across(face, from) - face.middle;
    const side = Math.sign(was) || 1;
    const least = Math.min(keptOff(face, id), Math.abs(was));
    if ((across(face, held) - face.middle) * side < least) held = { ...held, [face.axis]: face.middle + side * least };
  }
  return held;
}

/** The way, and how far, out to arm's length for one that is nearer to a face than that. */
export function crowded(up: readonly Face[], id: number, at: At, reaching = false): { x: number; z: number } {
  const out = { x: 0, z: 0 };
  for (const face of up) {
    if (!beside(face, at)) continue;
    const from = across(face, at) - face.middle;
    const short = keptOff(face, id, reaching) - Math.abs(from);
    if (short > 0) out[face.axis] += (Math.sign(from) || 1) * short;
  }
  return out;
}

/** Whether a fall from here could carry a body into a door, open or not, or into a standing section. */
export function cramped(faces: Faces, barriers: Barriers, at: At): boolean {
  const near = (face: Face) =>
    onLevel(face, at) &&
    Math.abs(across(face, at) - face.middle) < rules.fallMetres &&
    along(face, at) > face.low - rules.fallAsideMetres &&
    along(face, at) < face.high + rules.fallAsideMetres;
  return faces.gate.some(near) || faces.door.some(near) || faces.section.some((face, i) => barriers.sections[i] && near(face));
}
