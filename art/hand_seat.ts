// Seats a grip in its hand: from the one in src/data/hands.json, moves and turns
// the hand a little and sets its joints until the web, the base of the thumb and
// the middle of each finger lie on the gun and nothing sinks in. It measures on
// the model the game loads, with the same code as tests/unit/hands-moving.test.ts.
//
//   node art/hand_seat.ts <left|right> [seed] [write to, instead of hands.json]
//
// Seeded. A few minutes a hand. It writes that hand's grip back into hands.json.
import { readFileSync, writeFileSync } from 'node:fs';
import { Quaternion, Vector3 } from 'three';
import { FINGERS, type Pose, type Side, joints } from '../src/world/hands.ts';
import { type Frame, createMotion, strain } from '../src/world/weapon-motion.ts';
import { GUARD_REAR, TRIGGER, fingerAt, leaves } from '../tests/unit/hand-landmarks.ts';
import { type Piece, SAMPLES, armsOf, bent, deepest, gaps, gun, inside, main, off, patches, pivot, posed } from '../tests/unit/hand-measure.ts';

const side = process.argv[2] as Side;
const seed = Number(process.argv[3] ?? 1);
const end = side === 'left' ? 'L' : 'R';
const file = new URL('../src/data/hands.json', import.meta.url);
const data = JSON.parse(readFileSync(file, 'utf8'));
const start = data[side].grip as { at: number[]; turn: number[]; pose: Pose };

// --- The gun's distances, worked out where asked for and kept ---------------------

const CELL = 0.0025;
const FAR = 0.045;
/** Signed metres from one of the gun's two parts, less than nothing inside it. */
function field(bone: 'gun' | 'pump') {
  const pieces = gun.filter((p: Piece) => p.bone === bone);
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
const [body, wood] = [field('gun'), field('pump')];

// --- The pictures it must be right in ---------------------------------------------

const still = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
function at(asked: string, seconds: number): Frame {
  const motion = createMotion(asked);
  return motion.advance(seconds, still);
}
// Raising, held, the shot, the pump back, and turned to load.
const BASE = [at('raise', 0.14), at('hold', 0.5), at('fire', 0.62), at('fire', 0.99), at('load', 1.05), at('load', 3.21)];

// --- One try ----------------------------------------------------------------------

const RADIANS = Math.PI / 180;
const limits = data.limits as { thumb: number[][]; finger: number[][] };
const clip = (v: number, [low, high]: number[]) => Math.min(high!, Math.max(low!, v));
const holding = side === 'left' ? FINGERS.slice(1) : (['middle', 'ring', 'little'] as const);
const turn0 = new Quaternion(...(start.turn as [number, number, number, number])).normalize();
const at0 = new Vector3(...(start.at as [number, number, number]));
const webOf = (pose: Pose) => joints(side, pose, 'thumb')[1]!.clone().add(joints(side, pose, 'index')[0]!).multiplyScalar(0.5);
const web0 = webOf(start.pose).applyQuaternion(turn0).add(at0);
/** Where the web of the right hand belongs: the top right of the stock's wrist, as measured. */
const SEAT = new Vector3(0.016, -0.006, 0.055);
// With RESEAT set, it begins there, however the hand was turned.
if (side === 'right' && process.env.RESEAT) {
  const move = SEAT.clone().sub(web0);
  at0.add(move);
  web0.add(move);
}

/** Where in x the holding fingers' turns to the side begin. */
const ASIDE = 10 + 3 * holding.length + (side === 'right' ? 3 : 0);
/** x: the move and turn, the thumb's four, each holding finger's three, the right forefinger's, and the sides. */
function grip(given: number[]) {
  const x = [...given];
  // The right hand stays within 2 cm of where it began, and never much further forward.
  if (side === 'right') {
    for (const i of [0, 1]) x[i] = clip(x[i]!, [-0.022, 0.022]);
    x[2] = clip(x[2]!, [-0.01, 0.018]);
    for (const i of [3, 4, 5]) x[i] = clip(x[i]!, [-22, 22]);
  }
  const spun = new Vector3(x[3], x[4], x[5]).multiplyScalar(RADIANS);
  const rolled = new Quaternion().setFromAxisAngle(spun.clone().normalize(), spun.length());
  // Turned about the web, then moved.
  const where = at0.clone().sub(web0).applyQuaternion(rolled).add(web0).add(new Vector3(x[0], x[1], x[2]));
  const turned = rolled.multiply(turn0);
  const pose = { thumb: [0, 1, 2, 3].map((k) => clip(x[6 + k]!, limits.thumb[k]!)) } as Pose;
  // A hand round something bends most at the middle joint: no more than 65 at
  // the knuckle, the middle at least as much as the knuckle, the end about half
  // the middle or more, and each finger within 20 of its neighbour. However the
  // search tries, it cannot have another shape.
  let next: number[] | undefined;
  holding.forEach((name, f) => {
    const near = (v: number, i: number, low: number, high: number) => clip(v, next ? [Math.max(low, next[i]! - 20), Math.max(low, Math.min(high, next[i]! + 20))] : [low, high]);
    const knuckle = near(x[10 + 3 * f]!, 0, 10, 65);
    const middle = near(x[11 + 3 * f]!, 1, knuckle, 78);
    const end = near(x[12 + 3 * f]!, 2, middle * 0.5, 70);
    pose[name] = (next = [knuckle, middle, end, clip(x[ASIDE + f]!, [-10, 10])]);
  });
  // The forefinger alone: barely bent at the knuckle, most at the middle joint.
  if (side === 'right') {
    const knuckle = clip(x[19]!, [0, 30]);
    const middle = clip(x[20]!, [Math.max(25, knuckle), 100]);
    pose.index = [knuckle, middle, clip(x[21]!, [middle * 0.25, Math.min(70, middle * 0.85)]), clip(x[ASIDE + 3] ?? start.pose.index[3]!, [-15, 15])];
    // The thumb at ease: no angle over two thirds of what it can do.
    pose.thumb = pose.thumb.map((v, k) => clip(v, [limits.thumb[k]![0]! * 0.67, limits.thumb[k]![1]! * 0.67]));
    for (const name of holding) pose[name][3] = clip(pose[name][3]!, [-4.9, 4.9]);
  }
  return { at: where, turn: turned, pose: Object.fromEntries(FINGERS.map((n) => [n, pose[n]])) as Pose };
}

function held(frame: Frame, of: ReturnType<typeof grip>, pull: boolean): Frame {
  const wrist = of.at.clone().add(new Vector3(0, 0, side === 'left' ? frame.pump : 0)).applyQuaternion(frame.gunTurn).add(frame.gun);
  const turned = frame.gunTurn.clone().multiply(of.turn);
  const pose = pull ? { ...of.pose, index: [of.pose.index[0]!, of.pose.index[1]! + 6, of.pose.index[2]! + 8, of.pose.index[3]!] } : of.pose;
  return side === 'left' ? { ...frame, hand: wrist, handTurn: turned, fingers: { ...frame.fingers, left: pose } } : { ...frame, rightWrist: wrist, rightTurn: turned, fingers: { ...frame.fingers, right: pose } };
}

// Every fourth sample of this hand and arm is enough to steer by.
const mine = SAMPLES.filter((s) => s.group.startsWith(side));
const steer = mine.filter((_, i) => i % 3 === 0);
const PATCHES = Object.values(patches(end, side)) as (typeof SAMPLES)[];
const made = SAMPLES.filter((s) => s.group === 'right glove');
const PAD = made.filter((s) => main[s.face[0]] === 'indexR3');
const FIRST = made.filter((s) => main[s.face[0]] === 'middleR1');
/** The middle finger behind the guard and under the stock, the thumb over the top, the pad on the trigger, the arm low. */
function landmarks(of: ReturnType<typeof grip>): number {
  const frame = held(BASE[1]!, of, false);
  const middle = fingerAt('middle', of.pose, of.at, of.turn);
  const z = (middle[0]!.z + middle[1]!.z) / 2;
  let mark = (Math.max(0, GUARD_REAR + 0.012 - z) + Math.max(0, z - GUARD_REAR - 0.03)) * 2000;
  const bones = posed(frame);
  const back = frame.gunTurn.clone().invert();
  const least = (list: typeof SAMPLES, to: (p: Vector3) => number) => {
    let near = 0.06;
    for (const { face, share } of list) {
      const p = new Vector3();
      face.forEach((i, k) => p.addScaledVector(bent(i, bones), share[k]!));
      near = Math.min(near, to(p.sub(frame.gun).applyQuaternion(back).add(pivot.get('gun')!)));
    }
    return near;
  };
  // Every third sample of each is enough.
  const pad = least(PAD.filter((_, i) => i % 2 === 0), (p) => p.distanceTo(TRIGGER));
  mark += Math.max(0, pad - 0.0035) * 2500;
  const under = least(FIRST.filter((_, i) => i % 3 === 0), (p) => body(p));
  mark += Math.max(0, under - 0.002) * 3000;
  const thumb = fingerAt('thumb', of.pose, of.at, of.turn)[3]!;
  mark += (Math.max(0, thumb.x + 0.004) + Math.max(0, -0.022 - thumb.y)) * 600;
  const out = leaves(frame);
  if (!out) mark += 20;
  else if (out.up > -1) mark += Math.max(0, 1 - out.across) * 100 + Math.max(0, out.up + 0.55) * 100;
  return mark;
}

function score(x: number[], say = false): number {
  const of = grip(x);
  let mark = 0;
  let deepest = 0;
  const gaps: number[] = [];
  BASE.forEach((base, n) => {
    const frame = held(base, of, side === 'right' && n === 2);
    const bones = posed(frame);
    const back = frame.gunTurn.clone().invert();
    const corners = new Map<number, Vector3>();
    const corner = (i: number) => corners.get(i) ?? corners.set(i, bent(i, bones).sub(frame.gun).applyQuaternion(back).add(pivot.get('gun')!)).get(i)!;
    const sample = new Vector3();
    const far = ({ face, share }: (typeof SAMPLES)[number]) => {
      sample.set(0, 0, 0);
      face.forEach((i, k) => sample.addScaledVector(corner(i), share[k]!));
      const onBody = body(sample);
      sample.z -= frame.pump;
      return Math.min(onBody, wood(sample)) * 1000;
    };
    let worst = 0;
    let sunk = 0;
    for (const s of say ? mine : steer) {
      const d = far(s);
      if (d < -1) {
        sunk += -1 - d;
        worst = Math.max(worst, -d);
      }
    }
    mark += sunk * 0.04 + Math.max(0, worst - 1.1) * (side === 'right' ? 80 : 14);
    deepest = Math.max(deepest, worst);
    if (n === 1 || n === 3)
      PATCHES.forEach((list, p) => {
        const gap = list.reduce((least, s) => Math.min(least, far(s)), 45);
        if (n === 1) gaps[p] = gap;
        // The little finger alone may stand off a little more, if nothing else will do.
        const slack = p === PATCHES.length - 1 ? 2.5 : 0;
        const loose = side === 'right' && p === 1 ? 6.5 : slack;
        mark += (Math.max(0, gap - 1.5 - loose) * 4 + Math.max(0, gap - 2.3 - loose) * 40) * 0.6;
      });
    const arms = armsOf(frame);
    const wrist = side === 'left' ? arms.L : arms.R;
    const [turned, hand] = side === 'left' ? [frame.handTurn, frame.hand] : [frame.rightTurn, frame.rightWrist];
    const { share } = strain(side, turned, wrist.elbow.clone().sub(hand).normalize());
    mark += Math.max(0, share - (side === 'right' ? Number(process.env.SHARE ?? 0.55) : 0.9)) * 40;
  });
  holding.forEach((name) => {
    const tip = joints(side, of.pose, name)[3]!.clone().applyQuaternion(of.turn).add(of.at);
    mark += Math.max(0, side === 'right' ? tip.x - 0.004 : 0.012 - tip.x) * 120;
  });
  const thumb = joints(side, of.pose, 'thumb')[3]!.clone().applyQuaternion(of.turn).add(of.at);
  if (side === 'right') {
    mark += landmarks(of);
  } else mark += Math.max(0, thumb.x + 0.012) * 200 + Math.max(0, -0.475 - of.at.z) * 200;
  // Of two as good, the one nearer where it was.
  mark += (Math.abs(x[0]!) + Math.abs(x[1]!) + Math.abs(x[2]!)) * 30;
  if (say) console.log('gaps mm', gaps.map((g) => g.toFixed(1)).join(' '), 'deepest', deepest.toFixed(1), 'mark', mark.toFixed(1));
  return mark;
}

// --- The search: tries about the best so far, drawing in as they agree -------------

let state = seed * 2654435761;
const chance = () => (state = (Math.imul(state ^ (state >>> 15), 2246822519) + 374761393) >>> 0) / 4294967296;
const normal = () => Math.sqrt(-2 * Math.log(chance() + 1e-12)) * Math.cos(2 * Math.PI * chance());

const x0 = [0, 0, 0, 0, 0, 0, ...start.pose.thumb, ...holding.flatMap((n) => start.pose[n].slice(0, 3)), ...(side === 'right' ? start.pose.index.slice(0, 3) : []), ...holding.map((n) => start.pose[n][3]!), ...(side === 'right' ? [start.pose.index[3]!] : [])];
const spread = [0.006, 0.006, 0.007, 8, 8, 8, 6, 6, 8, 10, ...[0, 1, 2, 3].slice(0, holding.length).flatMap(() => [8, 10, 8]), ...(side === 'right' ? [8, 10, 8] : []), ...holding.map(() => 4), ...(side === 'right' ? [5] : [])];

let best = { x: x0, mark: score(x0, true) };
// First many very different ones: the best of them may be nowhere near the start.
for (let n = 0; n < (side === 'right' ? 100 : 500); n++) {
  const x = x0.map((m, i) => m + normal() * spread[i]! * (side === 'right' ? 1 : 2.5));
  const mark = score(x);
  if (mark < best.mark) best = { x, mark };
}
for (const [rounds, share] of [
  [30, 1],
  [25, 0.35],
] as const) {
  let mean = best.x;
  let wide = spread.map((s) => s * share);
  for (let r = 0; r < rounds; r++) {
    const tried = Array.from({ length: 40 }, () => mean.map((m, i) => m + normal() * wide[i]!)).map((x) => ({ x, mark: score(x) }));
    tried.sort((a, b) => a.mark - b.mark);
    if (tried[0]!.mark < best.mark) best = tried[0]!;
    const chosen = tried.slice(0, 10);
    mean = mean.map((_, i) => chosen.reduce((sum, c) => sum + c.x[i]!, 0) / chosen.length);
    wide = wide.map((_, i) => Math.sqrt(chosen.reduce((sum, c) => sum + (c.x[i]! - mean[i]!) ** 2, 0) / chosen.length) * 1.1 + spread[i]! * share * 0.05);
  }
  console.log('mark', best.mark.toFixed(1));
}
// Last, by small steps measured as the test measures, not by the kept distances.
function exact(x: number[], say = false): number {
  const of = grip(x);
  const frames = BASE.map((base, n) => held(base, of, side === 'right' && n === 2));
  const stood = Object.values(gaps(frames[1]!, patches(end, side)));
  let mark = score(x) * 0.02 + (side === 'right' ? landmarks(of) : 0);
  stood.forEach((gap, p) => {
    const slack = p === stood.length - 1 ? 2.5 : side === 'right' && p === 1 ? 6.5 : 0;
    mark += Math.max(0, gap - 2.6 - slack) * 30 + Math.max(0, -1.6 - gap) * 30;
  });
  const inMost = Object.values(deepest(frames));
  const deep = inMost.map((d) => d.deep);
  if (say) console.log('in most:', inMost[1]!.what, inMost[3]!.what);
  mark += deep.reduce((sum, d) => sum + Math.max(0, d - 1.7) * (side === 'right' ? 150 : 30), 0);
  if (say) console.log('exact gaps mm', stood.map((g) => g.toFixed(1)).join(' '), 'deepest', deep.map((d) => d.toFixed(1)).join(' '), 'mark', mark.toFixed(1));
  return mark;
}
let polished = { x: best.x, mark: exact(best.x, true) };
const until = Date.now() + 1000 * Number(process.env.POLISH ?? 200);
for (let n = 0; Date.now() < until; n++) {
  const share = n % 3 === 0 ? 0.3 : 0.1;
  // One to three things at a time.
  const x = [...polished.x];
  for (let k = 0; k <= n % 3; k++) {
    const i = Math.floor(chance() * x.length);
    x[i] = x[i]! + normal() * spread[i]! * share * 2;
  }
  const mark = exact(x);
  if (mark < polished.mark) polished = { x, mark };
}
exact(polished.x, true);
best = polished;

const found = grip(best.x);
const round = (v: number, places: number) => Number(v.toFixed(places));
const tidy = (pose: Pose) => Object.fromEntries(FINGERS.map((n) => [n, pose[n].map((v) => round(v, 1))]));
const fresh = JSON.parse(readFileSync(file, 'utf8'));
fresh[side].grip = { at: found.at.toArray().map((v) => round(v, 4)), turn: found.turn.toArray().map((v) => round(v, 5)), pose: tidy(found.pose) };
if (side === 'right') {
  const [a, b, c, d] = fresh.right.grip.pose.index as number[];
  fresh.right.pull = { ...fresh.right.grip.pose, index: [a, round(b! + 6, 1), round(c! + 8, 1), d] };
}
// Each list of numbers on one line, as the file is kept.
const text = JSON.stringify(fresh, null, 2).replace(/\[[\s\d.,eE+-]*\]/g, (list) => JSON.stringify(JSON.parse(list)).replaceAll(',', ', '));
writeFileSync(process.argv[4] ?? file, `${text}\n`);
