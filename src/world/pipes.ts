// What both looks share when they draw pipes and the valves on them.
import { BufferGeometry, Color, Float32BufferAttribute, Matrix4, Quaternion, Vector3 } from 'three';
import pipes from '../data/pipes.json' with { type: 'json' };

interface Spot {
  x: number;
  y: number;
  z: number;
}

/** Stands something made round an upright pipe, facing east, on any pipe and facing any way. */
export function fitted(at: Spot, along: Spot, faces: Spot, size = 1): Matrix4 {
  const [front, up] = [new Vector3(faces.x, faces.y, faces.z), new Vector3(along.x, along.y, along.z)];
  return new Matrix4().makeBasis(front, up, front.clone().cross(up)).scale(new Vector3(size, size, size)).setPosition(at.x, at.y, at.z);
}

/** The color of a pipe, by what is inside it. */
export const pipeColor = (carries: string): Color => new Color(pipes.colors[carries as keyof typeof pipes.colors] ?? pipes.colors.air);

/** Enough sides to look round, and no more. */
export const pipeSides = (radius: number): number => (radius > 0.5 ? 20 : radius > 0.12 ? 14 : radius > 0.055 ? 10 : 8);

/**
 * A round pipe, bent smoothly at its corners. Each length is a shape of its own,
 * ending with the bend that leads to the next, and is cut across every so many
 * metres for the light. The ends are left open, as each goes into something.
 */
export function pipeLengths(points: readonly Spot[], radius: number, sides: number, metres: number): BufferGeometry[] {
  const spots = points.map((p) => new Vector3(p.x, p.y, p.z));
  const legs = spots.slice(1).map((to, i) => ({ long: to.distanceTo(spots[i]!), way: to.clone().sub(spots[i]!).normalize() }));
  /** How far before and after a corner its bend begins and ends. */
  const bends = legs.slice(1).map((leg, i) => Math.min(radius * 1.8, leg.long / 2, legs[i]!.long / 2));
  const steps = radius > 0.12 ? 3 : 2;
  const out = Math.abs(legs[0]!.way.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0).cross(legs[0]!.way).normalize();
  let facing = legs[0]!.way;
  return legs.map(({ long, way }, i) => {
    const position: number[] = [];
    const normal: number[] = [];
    const index: number[] = [];
    const ring = (at: Vector3, toward: Vector3) => {
      // Turned with the pipe, so that it never twists.
      out.applyQuaternion(new Quaternion().setFromUnitVectors(facing, toward));
      facing = toward;
      const across = toward.clone().cross(out);
      const first = position.length / 3;
      for (let s = 0; s <= sides; s++) {
        const turn = (s / sides) * Math.PI * 2;
        const n = out.clone().multiplyScalar(Math.cos(turn)).addScaledVector(across, Math.sin(turn));
        position.push(at.x + n.x * radius, at.y + n.y * radius, at.z + n.z * radius);
        normal.push(n.x, n.y, n.z);
        if (first > 0 && s < sides) {
          const [a, b] = [first + s, first + s - sides - 1];
          index.push(b, b + 1, a, b + 1, a + 1, a);
        }
      }
    };
    const [from, corner, next] = [spots[i]!, spots[i + 1]!, legs[i + 1]];
    const [begin, end] = [bends[i - 1] ?? 0, long - (bends[i] ?? 0)];
    const cuts = Math.max(1, Math.round((end - begin) / metres));
    for (let c = 0; c <= cuts; c++) ring(from.clone().addScaledVector(way, begin + ((end - begin) * c) / cuts), way);
    for (let s = 1; next && s <= steps; s++) {
      const part = s / steps;
      const bend = bends[i]!;
      ring(corner.clone().addScaledVector(way, -bend * (1 - part) ** 2).addScaledVector(next.way, bend * part ** 2), way.clone().lerp(next.way, part).normalize());
    }
    const shape = new BufferGeometry();
    shape.setAttribute('position', new Float32BufferAttribute(position, 3));
    shape.setAttribute('normal', new Float32BufferAttribute(normal, 3));
    shape.setAttribute('uv', new Float32BufferAttribute(new Float32Array((position.length / 3) * 2), 2));
    return shape.setIndex(index);
  });
}
