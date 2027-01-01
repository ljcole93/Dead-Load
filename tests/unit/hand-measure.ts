// The gun and the gloves as the game loads and bends them, and how far one is
// in, or off, the other. For hands-moving.test.ts and art/hand_seat.ts.
import { readFileSync } from 'node:fs';
import { Quaternion, Vector3 } from 'three';
import hands from '../../src/data/hands.json' with { type: 'json' };
import { FINGERS, type Side, joints, turns } from '../../src/world/hands.ts';
import { type Frame, arm, cuff } from '../../src/world/weapon-motion.ts';

// --- The model ----------------------------------------------------------------

interface Gltf {
  nodes: { name: string; children?: number[] }[];
  skins: { joints: number[]; inverseBindMatrices: number }[];
  meshes: { primitives: { attributes: Record<'POSITION' | 'JOINTS_0' | 'WEIGHTS_0', number>; indices: number }[] }[];
  accessors: { bufferView: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean }[];
  bufferViews: { byteOffset?: number; byteStride?: number }[];
}

const KINDS: Record<number, [number, (d: DataView, at: number) => number, number]> = {
  5120: [1, (d, at) => d.getInt8(at), 127],
  5121: [1, (d, at) => d.getUint8(at), 255],
  5123: [2, (d, at) => d.getUint16(at, true), 65535],
  5126: [4, (d, at) => d.getFloat32(at, true), 1],
};
const WIDTHS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

const bytes = readFileSync(new URL('../../src/assets/models/weapon.glb', import.meta.url));
const size = bytes.readUInt32LE(12);
const doc = JSON.parse(bytes.toString('utf8', 20, 20 + size)) as Gltf;
const view_ = new DataView(bytes.buffer, bytes.byteOffset + 28 + size);
function rows(index: number): number[][] {
  const a = doc.accessors[index]!;
  const view = doc.bufferViews[a.bufferView]!;
  const [each, get, most] = KINDS[a.componentType]!;
  const width = WIDTHS[a.type]!;
  const step = view.byteStride ?? width * each;
  const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  return Array.from({ length: a.count }, (_, i) => Array.from({ length: width }, (_, k) => get(view_, start + i * step + k * each) / (a.normalized ? most : 1)));
}

const primitive = doc.meshes[0]!.primitives[0]!;
export const names = doc.skins[0]!.joints.map((n) => doc.nodes[n]!.name);
const binds = rows(doc.skins[0]!.inverseBindMatrices);
export const pivot = new Map(names.map((name, i) => [name, new Vector3(-binds[i]![12]!, -binds[i]![13]!, -binds[i]![14]!)]));
export const parent = new Map<string, string>();
for (const node of doc.nodes) for (const child of node.children ?? []) parent.set(doc.nodes[child]!.name, node.name);
export const points = rows(primitive.attributes.POSITION).map((p) => new Vector3(p[0], p[1], p[2]));
const bonesOf = rows(primitive.attributes.JOINTS_0);
const sharesOf = rows(primitive.attributes.WEIGHTS_0).map((w) => w.map((v) => (v > 1 ? v / 255 : v)));
const flat = rows(primitive.indices).map((r) => r[0]!);
export const faces = Array.from({ length: flat.length / 3 }, (_, i) => [flat[i * 3]!, flat[i * 3 + 1]!, flat[i * 3 + 2]!] as const);
export const main = points.map((_, i) => names[bonesOf[i]![sharesOf[i]!.indexOf(Math.max(...sharesOf[i]!))]!]!);

// --- The gun, as closed pieces --------------------------------------------------

export interface Piece {
  /** The trigger is painted as part of the gun, and moves by itself. */
  bone: 'gun' | 'pump' | 'trigger';
  triangles: [Vector3, Vector3, Vector3][];
  low: Vector3;
  high: Vector3;
}

export const gun: Piece[] = (() => {
  const key = (i: number) => `${main[i]} ${points[i]!.toArray().map((v) => Math.round(v * 20000))}`;
  const root = new Map<string, string>();
  const find = (k: string): string => {
    const up = root.get(k) ?? k;
    if (up === k) return k;
    const top = find(up);
    root.set(k, top);
    return top;
  };
  const mine = faces.filter((f) => main[f[0]] === 'gun' || main[f[0]] === 'pump');
  for (const [a, b, c] of mine) for (const other of [b, c]) root.set(find(key(other)), find(key(a)));
  const pieces = new Map<string, Piece>();
  for (const f of mine) {
    const at = find(key(f[0]));
    const piece = pieces.get(at) ?? { bone: main[f[0]] as 'gun' | 'pump', triangles: [], low: new Vector3(9, 9, 9), high: new Vector3(-9, -9, -9) };
    const corners = f.map((i) => points[i]!) as [Vector3, Vector3, Vector3];
    piece.triangles.push(corners);
    for (const p of corners) {
      piece.low.min(p);
      piece.high.max(p);
    }
    pieces.set(at, piece);
  }
  // The trigger: the one small piece inside the guard's bow.
  for (const piece of pieces.values()) if (piece.triangles.length === 20 && piece.low.z < -0.06 && piece.high.y < -0.03) piece.bone = 'trigger';
  return [...pieces.values()];
})();

/** Whether a ray from a point crosses a piece an odd number of times. Two ways must agree, past any open edge. */
export function inside(piece: Piece, p: Vector3): boolean {
  const e1 = new Vector3();
  const e2 = new Vector3();
  const h = new Vector3();
  const s = new Vector3();
  const q = new Vector3();
  const way = new Vector3();
  return [
    [0.5377, 0.7071, 0.4597],
    [-0.6133, -0.3529, 0.7071],
  ].every(([x, y, z]) => {
    way.set(x!, y!, z!);
    const square = way.lengthSq();
    let crossed = 0;
    for (const { a, b, c, mid, round } of facesOf(piece)) {
      // A ray that misses the ball round a triangle misses the triangle.
      const along = way.dot(s.subVectors(mid, p));
      if (s.lengthSq() - (along * along) / square > round * round * 1.001) continue;
      e1.subVectors(b, a);
      e2.subVectors(c, a);
      h.crossVectors(way, e2);
      const det = e1.dot(h);
      if (Math.abs(det) < 1e-12) continue;
      s.subVectors(p, a);
      const u = s.dot(h) / det;
      if (u < 0 || u > 1) continue;
      q.crossVectors(s, e1);
      const v = way.dot(q) / det;
      if (v >= 0 && u + v <= 1 && e2.dot(q) / det > 0) crossed++;
    }
    return crossed % 2 === 1;
  });
}

interface Face {
  a: Vector3;
  b: Vector3;
  c: Vector3;
  normal: Vector3;
  /** Each side: where it starts, the way along it, its length squared, and the way in from it. */
  sides: { from: Vector3; along: Vector3; square: number; inward: Vector3 }[];
  /** A ball round the triangle. */
  mid: Vector3;
  round: number;
}
const FACES = new Map<Piece, Face[]>();
/** What off() would otherwise work out again at every point: once for each piece. */
function facesOf(piece: Piece): Face[] {
  let found = FACES.get(piece);
  if (!found) {
    found = piece.triangles.map(([a, b, c]) => {
      const normal = new Vector3().crossVectors(new Vector3().subVectors(b, a), new Vector3().subVectors(c, a)).normalize();
      const sides = [
        [a, b],
        [b, c],
        [c, a],
      ].map(([from, to]) => {
        const along = new Vector3().subVectors(to!, from!);
        return { from: from!, along, square: along.lengthSq(), inward: new Vector3().crossVectors(normal, along) };
      });
      const mid = new Vector3().add(a).add(b).add(c).divideScalar(3);
      return { a, b, c, normal, sides, mid, round: Math.max(mid.distanceTo(a), mid.distanceTo(b), mid.distanceTo(c)) };
    });
    FACES.set(piece, found);
  }
  return found;
}

const near = new Vector3();
const from_ = new Vector3();
/**
 * How far a point is from a piece's surface. Where that is more than `under`, any
 * number not less than `under` may come back.
 */
export function off(piece: Piece, p: Vector3, under = Infinity): number {
  let best = under;
  for (const { a, normal, sides, mid, round } of facesOf(piece)) {
    const reach = best + round;
    if (reach < Infinity && p.distanceToSquared(mid) >= reach * reach) continue;
    const height = normal.dot(from_.subVectors(p, a));
    // No nearer to a triangle than to the plane it lies in.
    if (Math.abs(height) >= best) continue;
    near.copy(p).addScaledVector(normal, -height);
    if (sides.every((side) => side.inward.dot(from_.subVectors(near, side.from)) >= 0)) best = Math.abs(height);
    else
      for (const side of sides) {
        const t = Math.max(0, Math.min(1, from_.subVectors(p, side.from).dot(side.along) / side.square));
        best = Math.min(best, from_.copy(side.along).multiplyScalar(t).add(side.from).distanceTo(p));
      }
  }
  return best;
}

// --- Gloves and sleeves, bent ---------------------------------------------------

export const GROUPS = ['left glove', 'right glove', 'left sleeve', 'right sleeve'] as const;
export type Group = (typeof GROUPS)[number];
export const groupOf = (bone: string): Group | undefined => {
  if (/^(fore|upper)[LR]$/.test(bone)) return bone.endsWith('L') ? 'left sleeve' : 'right sleeve';
  if (/^(hand|cuff)L$|^(thumb|index|middle|ring|little)L\d$/.test(bone)) return 'left glove';
  if (/^(hand|cuff)R$|^(thumb|index|middle|ring|little)R\d$/.test(bone)) return 'right glove';
  return undefined;
};

/** Points over the gloves and sleeves, no further apart than 6 mm: corners and shares of each. */
export const SAMPLES = (() => {
  const out: { group: Group; face: readonly [number, number, number]; share: [number, number, number] }[] = [];
  for (const face of faces) {
    const group = groupOf(main[face[0]]!);
    if (!group || face.some((i) => groupOf(main[i]!) !== group)) continue;
    const [a, b, c] = face.map((i) => points[i]!) as [Vector3, Vector3, Vector3];
    const steps = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.006));
    for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps - i; j++) out.push({ group, face, share: [i / steps, j / steps, 1 - (i + j) / steps] });
  }
  return out;
})();

export interface Bone {
  turn: Quaternion;
  at: Vector3;
}

export const armsOf = (frame: Frame) => ({
  L: arm('left', frame.hand, frame.handTurn, frame.back, frame.lead, frame.give, frame.trail),
  R: arm('right', frame.rightWrist, frame.rightTurn, frame.back, frame.rightLead, frame.rightGive, frame.rightTrail),
});

const POSED = new WeakMap<Frame, Map<string, Bone>>();
const CORNERS = new WeakMap<Frame, Map<number, Vector3>>();

/** Where every bone is in one picture, as weapon.ts puts them. Worked out once for each picture. */
export function posed(frame: Frame): Map<string, Bone> {
  let found = POSED.get(frame);
  if (!found) POSED.set(frame, (found = bonesIn(frame)));
  return found;
}

/**
 * Each corner of the gloves and sleeves in one picture, in the gun's own
 * directions, where the gun's points are as the model has them. Once each.
 */
function cornersOf(frame: Frame): (i: number) => Vector3 {
  const bones = posed(frame);
  const back = frame.gunTurn.clone().invert();
  let found = CORNERS.get(frame);
  if (!found) CORNERS.set(frame, (found = new Map()));
  const corners = found;
  return (i) => corners.get(i) ?? corners.set(i, bent(i, bones).sub(frame.gun).applyQuaternion(back).add(pivot.get('gun')!)).get(i)!;
}

function bonesIn(frame: Frame): Map<string, Bone> {
  const out = new Map<string, Bone>();
  const arms = armsOf(frame);
  const forward = new Vector3(0, 0, 1);
  const lay = (from: Vector3, to: Vector3) => ({ at: from, turn: new Quaternion().setFromUnitVectors(forward, to.clone().sub(from).normalize()) });
  out.set('gun', { at: frame.gun, turn: frame.gunTurn });
  out.set('pump', {
    at: pivot.get('pump')!.clone().sub(pivot.get('gun')!).add(new Vector3(0, 0, frame.pump)).applyQuaternion(frame.gunTurn).add(frame.gun),
    turn: frame.gunTurn,
  });
  for (const [end, side, wrist, turned] of [
    ['L', 'left', frame.hand, frame.handTurn],
    ['R', 'right', frame.rightWrist, frame.rightTurn],
  ] as const) {
    out.set(`hand${end}`, { at: wrist, turn: turned });
    for (const name of FINGERS) {
      let up = `hand${end}`;
      turns(side, name, frame.fingers[side][name]).forEach((own, i) => {
        const bone = `${name}${end}${i + 1}`;
        const above = out.get(up)!;
        out.set(bone, { at: pivot.get(bone)!.clone().sub(pivot.get(up)!).applyQuaternion(above.turn).add(above.at), turn: above.turn.clone().multiply(own) });
        up = bone;
      });
    }
    out.set(`fore${end}`, lay(wrist, arms[end].elbow));
    out.set(`upper${end}`, lay(arms[end].elbow, arms[end].top));
    out.set(`cuff${end}`, { at: wrist, turn: cuff(side, turned, arms[end].elbow.clone().sub(wrist)) });
  }
  return out;
}

export const bent = (i: number, bones: Map<string, Bone>) => {
  const sum = new Vector3();
  sharesOf[i]!.forEach((share, k) => {
    if (share <= 0) return;
    const name = names[bonesOf[i]![k]!]!;
    const bone = bones.get(name)!;
    sum.addScaledVector(points[i]!.clone().sub(pivot.get(name)!).applyQuaternion(bone.turn).add(bone.at), share);
  });
  return sum;
};

/** The deepest each glove and sleeve goes into the gun, in millimetres, and when. */
export function deepest(frames: Frame[]) {
  const worst = Object.fromEntries(GROUPS.map((g) => [g, { deep: 0, when: 0, what: '' }])) as Record<Group, { deep: number; when: number; what: string }>;
  const sample = new Vector3();
  const local = new Vector3();
  frames.forEach((frame, n) => {
    const corner = cornersOf(frame);
    for (const { group, face, share } of SAMPLES) {
      sample.set(0, 0, 0);
      face.forEach((i, k) => sample.addScaledVector(corner(i), share[k]!));
      for (const piece of gun) {
        local.copy(sample);
        if (piece.bone === 'pump') local.z -= frame.pump;
        if (piece.bone === 'trigger') local.z -= frame.trigger;
        const { low, high } = piece;
        if (local.x <= low.x || local.y <= low.y || local.z <= low.z || local.x >= high.x || local.y >= high.y || local.z >= high.z) continue;
        const most = Math.min(local.x - low.x, local.y - low.y, local.z - low.z, high.x - local.x, high.y - local.y, high.z - local.z) * 1000;
        // No deeper in a piece than in the box round it.
        if (most <= worst[group].deep || !inside(piece, local)) continue;
        const deep = off(piece, local) * 1000;
        if (deep > worst[group].deep) worst[group] = { deep, when: n / 60, what: `${main[face[0]]} at ${local.toArray().map((v) => v.toFixed(3))}` };
      }
    }
  });
  return worst;
}

// --- Seated in what it holds ------------------------------------------------------

/** The parts of a glove that must lie on what it holds: the samples of each, told by the model as made. */
export function patches(end: 'L' | 'R', side: Side) {
  const wrist = pivot.get(`hand${end}`)!;
  const web = joints(side, hands[side].grip.pose, 'thumb')[1]!.clone().add(joints(side, hands[side].grip.pose, 'index')[0]!).multiplyScalar(0.5);
  const fingers = side === 'left' ? FINGERS.slice(1) : (['middle', 'ring', 'little'] as const);
  const rest = (s: (typeof SAMPLES)[number]) => s.face.reduce((sum, i, k) => sum.addScaledVector(points[i]!, s.share[k]!), new Vector3()).sub(wrist);
  const of = (test: (bone: string, at: Vector3) => boolean) => SAMPLES.filter((s) => test(main[s.face[0]]!, rest(s)));
  return {
    web: of((bone, at) => (bone === `hand${end}` || bone === `thumb${end}1`) && at.distanceTo(web) < 0.02),
    'base of the thumb': of((bone) => bone === `thumb${end}1`),
    // A finger round a stock presses with its end pad: its middle or its end,
    // whichever is nearer. The index round the fore-end still lies by its middle.
    ...Object.fromEntries(fingers.map((name) => [`${name} finger`, of((bone) => bone === `${name}${end}2` || (side === 'right' && bone === `${name}${end}3`))])),
    ...(side === 'right' ? { "thumb's end": of((bone) => bone === `thumb${end}3`) } : { thumb: of((bone) => bone === `thumb${end}2` || bone === `thumb${end}3`) }),
  };
}

/** How far the nearest point of each patch stands off the gun, in millimetres: less than nothing inside it. */
export function gaps(frame: Frame, of: ReturnType<typeof patches>): Record<string, number> {
  const corner = cornersOf(frame);
  const sample = new Vector3();
  const local = new Vector3();
  const boxes = gun.map((piece) => ({ piece, squared: 0, local: new Vector3() }));
  return Object.fromEntries(
    Object.entries(of).map(([name, list]) => {
      let nearest = 30;
      for (const { face, share } of list) {
        sample.set(0, 0, 0);
        face.forEach((i, k) => sample.addScaledVector(corner(i), share[k]!));
        // The pieces whose boxes are nearest first: most of the rest then need no look.
        for (const box of boxes) {
          local.copy(sample);
          if (box.piece.bone === 'pump') local.z -= frame.pump;
          if (box.piece.bone === 'trigger') local.z -= frame.trigger;
          box.local.copy(local);
          const { low, high } = box.piece;
          box.squared = local.x < low.x || local.y < low.y || local.z < low.z || local.x > high.x || local.y > high.y || local.z > high.z ? local.distanceToSquared(from_.copy(local).clamp(low, high)) : 0;
        }
        for (const { piece, squared, local: at } of [...boxes].sort((a, b) => a.squared - b.squared)) {
          const reach = Math.max(0, nearest) / 1000;
          if (squared > reach * reach) break;
          const { low, high } = piece;
          // A ray can be fooled by an open piece from outside the box round it.
          const within = at.x > low.x && at.y > low.y && at.z > low.z && at.x < high.x && at.y < high.y && at.z < high.z;
          // Once in, only a piece whose box holds it deeper can put it deeper.
          if (nearest < 0 && !(within && Math.min(at.x - low.x, at.y - low.y, at.z - low.z, high.x - at.x, high.y - at.y, high.z - at.z) * 1000 > -nearest)) continue;
          if (within && inside(piece, at)) nearest = Math.min(nearest, -off(piece, at) * 1000);
          else if (nearest > 0) nearest = Math.min(nearest, off(piece, at, nearest / 1000) * 1000);
        }
      }
      return [name, nearest];
    }),
  );
}
