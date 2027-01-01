// How far anything is from the gun the game loads, less than nothing inside it:
// for art/hand_seat.ts and art/just_fit.ts.
import { Vector3 } from 'three';
import { type Piece, gun, inside, off } from '../tests/unit/hand-measure.ts';

// --- The gun's distances, worked out where asked for and kept ---------------------

const CELL = 0.0025;
const FAR = 0.045;
/** Signed metres from one of the gun's two parts, less than nothing inside it. */
export function field(bone: 'gun' | 'pump') {
  const pieces = gun.filter((p: Piece) => p.bone === bone || (bone === 'gun' && p.bone === 'trigger'));
  const kept = new Map<number, number>();
  const exact = (p: Vector3) => {
    let nearest = FAR;
    for (const piece of pieces) {
      const { low, high } = piece;
      if (p.x < low.x - nearest || p.y < low.y - nearest || p.z < low.z - nearest || p.x > high.x + nearest || p.y > high.y + nearest || p.z > high.z + nearest) continue;
      const far = off(piece, p);
      const within = p.x > low.x && p.y > low.y && p.z > low.z && p.x < high.x && p.y < high.y && p.z < high.z && inside(piece, p);
      if (within) nearest = Math.min(nearest, -far);
      else nearest = Math.min(nearest, far);
    }
    return nearest;
  };
  const corner = new Vector3();
  const node = (i: number, j: number, k: number) => {
    const key = ((i + 512) * 1024 + (j + 512)) * 1024 + (k + 512);
    let found = kept.get(key);
    if (found === undefined) kept.set(key, (found = exact(corner.set(i * CELL, j * CELL, k * CELL))));
    return found;
  };
  const low = new Vector3(9, 9, 9);
  const high = new Vector3(-9, -9, -9);
  for (const p of pieces) {
    low.min(p.low);
    high.max(p.high);
  }
  low.subScalar(FAR);
  high.addScalar(FAR);
  return (p: Vector3) => {
    if (p.x < low.x || p.y < low.y || p.z < low.z || p.x > high.x || p.y > high.y || p.z > high.z) return FAR;
    const [x, y, z] = [p.x / CELL, p.y / CELL, p.z / CELL];
    const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
    const [u, v, w] = [x - i, y - j, z - k];
    let sum = 0;
    for (let c = 0; c < 8; c++) sum += node(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2)) * (c & 1 ? u : 1 - u) * (c & 2 ? v : 1 - v) * (c & 4 ? w : 1 - w);
    return sum;
  };
}
