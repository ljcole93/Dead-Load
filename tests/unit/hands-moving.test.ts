import { readFileSync } from 'node:fs';
import { Quaternion, Vector3 } from 'three';
import { expect, test } from 'vitest';
import hands from '../../src/data/hands.json' with { type: 'json' };
import { FINGERS, type Side, joints, turns } from '../../src/world/hands.ts';
import { type Frame, arm, createMotion, cuff } from '../../src/world/weapon-motion.ts';

// The hands through every movement, a sixtieth of a second at a time: the
// joints, the depth of the glove and sleeve in the gun, the cuffs, and where the
// left hand comes to rest. The model is the one the game loads, bent as the game
// bends it.

const still = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };

function film(asked: string, from: number, seconds: number, call?: 'fire' | 'pump'): Frame[] {
  const motion = createMotion(asked);
  if (from) motion.advance(from, still);
  if (call) motion[call]();
  return Array.from({ length: Math.round(seconds * 60) }, () => motion.advance(1 / 60, still));
}

const MOVIES: [string, Frame[]][] = [
  ['raise', film('raise', 0, 0.7)],
  ['hold', film('hold', 0.5, 0.2)],
  ['fire', film('hold', 0.5, 0.95, 'fire')],
  ['pump', film('hold', 0.5, 0.7, 'pump')],
  ['load', film('load', 0.55, 3.6)],
];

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
const names = doc.skins[0]!.joints.map((n) => doc.nodes[n]!.name);
const binds = rows(doc.skins[0]!.inverseBindMatrices);
const pivot = new Map(names.map((name, i) => [name, new Vector3(-binds[i]![12]!, -binds[i]![13]!, -binds[i]![14]!)]));
const parent = new Map<string, string>();
for (const node of doc.nodes) for (const child of node.children ?? []) parent.set(doc.nodes[child]!.name, node.name);
const points = rows(primitive.attributes.POSITION).map((p) => new Vector3(p[0], p[1], p[2]));
const bonesOf = rows(primitive.attributes.JOINTS_0);
const sharesOf = rows(primitive.attributes.WEIGHTS_0).map((w) => w.map((v) => (v > 1 ? v / 255 : v)));
const flat = rows(primitive.indices).map((r) => r[0]!);
const faces = Array.from({ length: flat.length / 3 }, (_, i) => [flat[i * 3]!, flat[i * 3 + 1]!, flat[i * 3 + 2]!] as const);
const main = points.map((_, i) => names[bonesOf[i]![sharesOf[i]!.indexOf(Math.max(...sharesOf[i]!))]!]!);

// --- The gun, as closed pieces --------------------------------------------------

interface Piece {
  bone: 'gun' | 'pump';
  triangles: [Vector3, Vector3, Vector3][];
  low: Vector3;
  high: Vector3;
}

const gun: Piece[] = (() => {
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
  return [...pieces.values()];
})();

/** Whether a ray from a point crosses a piece an odd number of times. Two ways must agree, past any open edge. */
function inside(piece: Piece, p: Vector3): boolean {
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
    let crossed = 0;
    for (const [a, b, c] of piece.triangles) {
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

/** How far a point is from a piece's surface. */
function off(piece: Piece, p: Vector3): number {
  let best = Infinity;
  const near = new Vector3();
  const ab = new Vector3();
  const ac = new Vector3();
  const n = new Vector3();
  for (const [a, b, c] of piece.triangles) {
    n.crossVectors(ab.subVectors(b, a), ac.subVectors(c, a)).normalize();
    near.copy(p).addScaledVector(n, -n.dot(near.subVectors(p, a)));
    const within = [
      [a, b],
      [b, c],
      [c, a],
    ].every(([from, to]) => new Vector3().crossVectors(new Vector3().subVectors(to!, from!), new Vector3().subVectors(near, from!)).dot(n) >= 0);
    if (within) best = Math.min(best, near.distanceTo(p));
    else
      for (const [from, to] of [
        [a, b],
        [b, c],
        [c, a],
      ]) {
        const edge = new Vector3().subVectors(to!, from!);
        const t = Math.max(0, Math.min(1, new Vector3().subVectors(p, from!).dot(edge) / edge.lengthSq()));
        best = Math.min(best, p.distanceTo(edge.multiplyScalar(t).add(from!)));
      }
  }
  return best;
}

// --- Gloves and sleeves, bent ---------------------------------------------------

const GROUPS = ['left glove', 'right glove', 'left sleeve', 'right sleeve'] as const;
type Group = (typeof GROUPS)[number];
const groupOf = (bone: string): Group | undefined => {
  if (/^(fore|upper)[LR]$/.test(bone)) return bone.endsWith('L') ? 'left sleeve' : 'right sleeve';
  if (/^(hand|cuff)L$|^(thumb|index|middle|ring|little)L\d$/.test(bone)) return 'left glove';
  if (/^(hand|cuff)R$|^(thumb|index|middle|ring|little)R\d$/.test(bone)) return 'right glove';
  return undefined;
};

/** Points over the gloves and sleeves, no further apart than 6 mm: corners and shares of each. */
const SAMPLES = (() => {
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

interface Bone {
  turn: Quaternion;
  at: Vector3;
}

const armsOf = (frame: Frame) => ({
  L: arm('left', frame.hand, frame.handTurn, frame.back, frame.lead),
  R: arm('right', frame.rightWrist, frame.rightTurn, frame.back),
});

/** Where every bone is in one picture, as weapon.ts puts them. */
function posed(frame: Frame): Map<string, Bone> {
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

const bent = (i: number, bones: Map<string, Bone>) => {
  const sum = new Vector3();
  sharesOf[i]!.forEach((share, k) => {
    if (share <= 0) return;
    const name = names[bonesOf[i]![k]!]!;
    const bone = bones.get(name)!;
    sum.addScaledVector(points[i]!.clone().sub(pivot.get(name)!).applyQuaternion(bone.turn).add(bone.at), share);
  });
  return sum;
};

const USED = [...new Set(SAMPLES.flatMap((s) => [...s.face]))];

/** The deepest each glove and sleeve goes into the gun, in millimetres, and when. */
function deepest(frames: Frame[]) {
  const worst = Object.fromEntries(GROUPS.map((g) => [g, { deep: 0, when: 0, what: '' }])) as Record<Group, { deep: number; when: number; what: string }>;
  const sample = new Vector3();
  const local = new Vector3();
  frames.forEach((frame, n) => {
    const bones = posed(frame);
    const back = frame.gunTurn.clone().invert();
    // Each corner in the gun's own directions, where the gun's points are as the model has them.
    const corners = new Map(USED.map((i) => [i, bent(i, bones).sub(frame.gun).applyQuaternion(back).add(pivot.get('gun')!)]));
    for (const { group, face, share } of SAMPLES) {
      sample.set(0, 0, 0);
      face.forEach((i, k) => sample.addScaledVector(corners.get(i)!, share[k]!));
      for (const piece of gun) {
        local.copy(sample);
        if (piece.bone === 'pump') local.z -= frame.pump;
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

// --- The tests ------------------------------------------------------------------

test.each(MOVIES)('in %s every joint stays inside what it can do, and every finger its own length', (_, frames) => {
  const made = (side: Side) => FINGERS.map((name) => joints(side, hands[side].grip.pose, name));
  const rest = { left: made('left'), right: made('right') };
  frames.forEach((frame, n) => {
    for (const side of ['left', 'right'] as const) {
      FINGERS.forEach((name, f) => {
        const limits = name === 'thumb' ? hands.limits.thumb : hands.limits.finger;
        frame.fingers[side][name].forEach((angle, i) => {
          expect(angle, `${side} ${name} ${i} at ${n}`).toBeGreaterThanOrEqual(limits[i]![0]! - 1e-9);
          expect(angle, `${side} ${name} ${i} at ${n}`).toBeLessThanOrEqual(limits[i]![1]! + 1e-9);
        });
        const now = joints(side, frame.fingers[side], name);
        expect(now[0]!.distanceTo(rest[side][f]![0]!)).toBeLessThan(1e-9);
        for (let i = 0; i < 3; i++) expect(now[i + 1]!.distanceTo(now[i]!), `${side} ${name} length ${i} at ${n}`).toBeCloseTo(rest[side][f]![i + 1]!.distanceTo(rest[side][f]![i]!), 6);
      });
    }
  });
});

test.each(MOVIES)('in %s no glove or sleeve goes deeper than 2 mm into the gun', (_, frames) => {
  const worst = deepest(frames);
  const found = GROUPS.map((g) => `${g} ${worst[g].deep.toFixed(1)} mm at ${worst[g].when.toFixed(2)} s (${worst[g].what})`).join(', ');
  for (const group of GROUPS) expect(worst[group].deep, found).toBeLessThan(2);
}, 60_000);

test.each(MOVIES)('in %s neither cuff opens: the knit meets its glove and ends inside the sleeve', (_, frames) => {
  for (const end of ['L', 'R'] as const) {
    // The knit's inner edge shares its corners with the glove, so only its far end can show a gap.
    const knit = points.flatMap((_, i) => (main[i] === `cuff${end}` ? [i] : []));
    expect(knit.length).toBeGreaterThan(5);
    frames.forEach((frame, n) => {
      const bones = posed(frame);
      const wrist = bones.get(`hand${end}`)!.at;
      const way = armsOf(frame)[end].elbow.clone().sub(wrist).normalize();
      for (const i of knit) {
        const from = bent(i, bones).sub(wrist);
        const up = from.dot(way);
        // The sleeve's mouth is 42 mm up the forearm and 34 mm round.
        expect(up, `cuff${end} up the sleeve at ${n}`).toBeGreaterThan(0.042);
        expect(from.addScaledVector(way, -up).length(), `cuff${end} inside the sleeve at ${n}`).toBeLessThan(0.034);
      }
    });
  }
});

test('loading, the left hand only comes to rest where it touches something', () => {
  const frames = MOVIES.find(([name]) => name === 'load')![1];
  frames.slice(1).forEach((b, i) => {
    const a = frames[i]!;
    if (!b.move.startsWith('load') || b.touch || a.touch) return;
    expect(a.hand.distanceTo(b.hand) * 60, `${b.move} at ${i}`).toBeGreaterThan(0.05);
  });
});
