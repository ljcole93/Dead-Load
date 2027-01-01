// What the rooms, the yards and the floor plan share when they draw pipes and the valves on them.
import { BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, Matrix4, Quaternion, Vector3 } from 'three';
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

/** The color of a pipe or duct, by what is inside it. */
export const pipeColor = (carries: string): Color => new Color(pipes.colors[carries as keyof typeof pipes.colors] ?? pipes.colors.air);

/** Enough sides to look round, and no more. */
export const pipeSides = (radius: number): number => (radius > 0.5 ? 20 : radius > 0.12 ? 14 : radius > 0.055 ? 10 : radius > 0.02 ? 8 : 5);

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

interface Duct {
  points: readonly Spot[];
  /** The four edges at each point. */
  rings: readonly (readonly Spot[])[];
}

/** The way each straight length of a duct runs, and the edges at its two ends. */
function ductLegs({ points, rings }: Duct) {
  const spots = (list: readonly Spot[]) => list.map((p) => new Vector3(p.x, p.y, p.z));
  const middles = spots(points);
  return middles.slice(1).map((to, i) => ({ from: middles[i]!, way: to.clone().sub(middles[i]!).normalize(), near: spots(rings[i]!), far: spots(rings[i + 1]!) }));
}

/** A square duct. Each length is a shape of its own, cut across every so many metres for the light. */
export function ductLengths(duct: Duct, metres: number): BufferGeometry[] {
  return ductLegs(duct).map(({ from, way, near, far }) => {
    const cuts = Math.max(1, Math.round(near[0]!.distanceTo(far[0]!) / metres));
    const position: number[] = [];
    const normal: number[] = [];
    const index: number[] = [];
    near.forEach((a, k) => {
      const [b, c, d] = [near[(k + 1) % 4]!, far[(k + 1) % 4]!, far[k]!];
      const out = a.clone().add(b).multiplyScalar(0.5).sub(from);
      out.addScaledVector(way, -out.dot(way)).normalize();
      const outward = b.clone().sub(a).cross(d.clone().sub(a)).dot(out) > 0;
      const first = position.length / 3;
      for (let i = 0; i <= cuts; i++) {
        for (const at of [a.clone().lerp(d, i / cuts), b.clone().lerp(c, i / cuts)]) {
          position.push(at.x, at.y, at.z);
          normal.push(out.x, out.y, out.z);
        }
        if (i === cuts) continue;
        const [p, q, r, s] = [0, 1, 3, 2].map((n) => first + i * 2 + n) as [number, number, number, number];
        index.push(...(outward ? [p, q, r, p, r, s] : [p, r, q, p, s, r]));
      }
    });
    const shape = new BufferGeometry();
    shape.setAttribute('position', new Float32BufferAttribute(position, 3));
    shape.setAttribute('normal', new Float32BufferAttribute(normal, 3));
    shape.setAttribute('uv', new Float32BufferAttribute(new Float32Array((position.length / 3) * 2), 2));
    return shape.setIndex(index);
  });
}

/** The ribs that stiffen a duct: one at each end of a straight length, and more between them. */
export function ductRibs(duct: Duct, every: number, proud: number, thick: number): BufferGeometry[] {
  return ductLegs(duct).flatMap(({ from, way, near, far }) => {
    const along = (at: Vector3) => at.clone().sub(from).dot(way);
    const [begin, end] = [Math.max(...near.map(along)) + thick, Math.min(...far.map(along)) - thick];
    if (end <= begin) return [];
    const wide = (axis: 'x' | 'y' | 'z') => (Math.abs(way[axis]) > 0.5 ? thick : 2 * (Math.max(...near.map((e) => Math.abs(e[axis] - from[axis]))) + proud));
    const between = Math.max(1, Math.round((end - begin) / every));
    return Array.from({ length: between + 1 }, (_, i) => {
      const at = from.clone().addScaledVector(way, begin + ((end - begin) * i) / between);
      return new BoxGeometry(wide('x'), wide('y'), wide('z')).translate(at.x, at.y, at.z);
    });
  });
}
