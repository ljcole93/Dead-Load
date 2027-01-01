import { Vector3 } from 'three';
import { expect, test } from 'vitest';
import hands from '../../src/data/hands.json' with { type: 'json' };
import { FINGERS, POSES, type Pose, type Side, gripOf, joints } from '../../src/world/hands.ts';
import { type Frame, createMotion, drawing } from '../../src/world/weapon-motion.ts';
import { GROUPS, armsOf, bent, deepest, gaps, main, patches, pivot, points, posed } from './hand-measure.ts';
import { GUARD_REAR, TRIGGER, fingerAt, leaves } from './hand-landmarks.ts';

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

/** Each movement by itself, from its first picture to its last. */
const moving = (): [string, Frame[]][] => {
  const parts = new Map<string, Frame[]>();
  const add = (frames: Frame[]) => {
    let last = '';
    let shell = 0;
    for (const frame of frames) {
      if (frame.move !== last) shell++;
      last = frame.move;
      if (frame.move === 'hold') continue;
      const name = `${frame.move} ${shell}`;
      parts.set(name, [...(parts.get(name) ?? []), frame]);
    }
  };
  add(film('', 0, 10.5));
  add(film('lower', 0.6, 0.65));
  add(film('hold', 0.5, 0.95, 'fire'));
  return [...parts];
};

// Two stiff hands bolted to a gun is what this is against.
test('in every movement neither hand has all its fingers still for more than a third of a second', () => {
  const window = 20;
  const all = [...moving(), ['pump', film('hold', 0.5, 0.7, 'pump').filter((frame) => frame.move !== 'hold')] as [string, Frame[]]];
  expect(new Set(all.map(([name]) => name.split(' ')[0]))).toEqual(new Set(['raise', 'fire', 'pump', 'loadStart', 'loadShell', 'loadEnd', 'lower']));
  for (const [name, frames] of all)
    for (const side of ['left', 'right'] as const)
      for (let from = 0; from + window < frames.length; from++) {
        const pictures = frames.slice(from, from + window + 1).map((frame) => FINGERS.flatMap((finger) => frame.fingers[side][finger]));
        const most = Math.max(...pictures[0]!.map((_, k) => Math.max(...pictures.map((p) => p[k]!)) - Math.min(...pictures.map((p) => p[k]!))));
        expect(most, `${side} in ${name}, from picture ${from}`).toBeGreaterThanOrEqual(1);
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

test('through the whole load the wrist is never flung, jerked or lifted after the click', () => {
  const motion = createMotion('load');
  const walker = { x: 0, z: 0, yaw: 0, pitch: 0 } as Parameters<typeof motion.advance>[1];
  let clicked = -1;
  let n = 0;
  motion.listen((moment) => void (moment === 'shellIn' && (clicked = n)));
  let before: Frame | undefined;
  let speed = 0;
  for (; n < 270; n++) {
    const frame = motion.advance(n ? 1 / 60 : 0, walker);
    if (before) {
      const now = frame.hand.distanceTo(before.hand) * 60;
      // JUST's hand is quicker to and from the pouch than the old path was.
      expect(now, `speed at ${n} in ${frame.move}`).toBeLessThanOrEqual(4.2);
      if (!frame.touch && !before.touch) expect(Math.abs(now - speed) * 60, `change of speed at ${n} in ${frame.move}`).toBeLessThanOrEqual(60);
      // From the click to the pouch, never up. The frame after it is still on the gun.
      if (clicked >= 0 && n > clicked + 1 && frame.move === 'loadShell' && before.move === 'loadShell' && !frame.touch)
        expect(frame.hand.y - before.hand.y, `rising at ${n}`).toBeLessThan(0.0005);
      speed = now;
    }
    // Down at the pouch, the next shell begins.
    if (frame.move !== 'loadShell' || frame.hand.y < -0.3) clicked = -1;
    before = frame;
  }
});

/**
 * The re-grips: when, which hand, which of its fingers, and how much further off
 * the gun those may be then, in millimetres. Seconds into a movement.
 */
const REGRIPS: [move: string, from: number, to: number, side: Side, fingers: string[], more: number][] = [
  ['raise', 0, 0.68, 'left', ['little', 'ring', 'middle', 'index', 'thumb'], 25], // closing as it comes up
  ['raise', 0, 0.68, 'right', ['little', 'ring', 'middle', 'thumb'], 25],
  ['fire', 0, 0.15, 'left', ['little', 'ring', 'middle'], 20], // the clench
  ['fire', 0, 0.15, 'right', ['little', 'ring', 'middle'], 20],
  ['fire', 0.13, 0.46, 'left', ['little', 'ring', 'middle'], 22], // the new hold before the pull
  ['fire', 0.36, 0.8, 'right', ['index'], 22], // off the trigger while the fore-end works
  ['fire', 0.55, 0.83, 'left', ['little', 'ring', 'thumb'], 18], // settling
  ['fire', 0.55, 0.85, 'right', ['little', 'ring'], 18],
  ['lower', 0.12, 0.7, 'left', ['little', 'ring', 'middle'], 18], // letting go
  ['lower', 0.12, 0.7, 'right', ['little', 'ring', 'middle', 'thumb'], 18],
  ['loadStart', 0, 0.2, 'left', ['little', 'ring', 'index'], 8], // peeling off the wood
  ['loadStart', 0.08, 0.4, 'right', ['little', 'ring'], 16],
  ['loadStart', 0.36, 0.69, 'right', ['middle', 'thumb'], 16],
  ['loadShell', 0.1, 0.38, 'right', ['little', 'ring'], 16],
  ['loadShell', 0.34, 0.6, 'right', ['thumb'], 16],
  ['loadShell', 0.52, 0.8, 'right', ['ring', 'middle'], 18],
  ['loadEnd', 0.1, 0.4, 'right', ['little', 'ring'], 16],
  ['loadEnd', 0.4, 0.69, 'right', ['middle', 'thumb'], 16],
  ['loadEnd', 0.56, 0.78, 'left', ['little', 'ring', 'thumb'], 16], // settling back on the wood
];

/**
 * How much further off the gun than the grip a part of a hand may be. Every part
 * at the blow of a shot and on the way up, where nothing is meant to be tight;
 * otherwise only the fingers that are taking a new hold.
 */
function loose(move: string, t: number, side: Side, part: string): number {
  const blow = (move === 'fire' && t < 0.35) || (move === 'raise' && t < 0.45) ? 6 : 0;
  const finger = part.split(' ')[0]!.replace(/'s$/, '');
  return Math.max(blow, ...REGRIPS.filter(([m, from, to, s, fingers]) => m === move && s === side && t >= from && t <= to && fingers.includes(finger)).map((r) => r[5]));
}

/**
 * How far into its own shell a picture of the shells is. One begins as the next
 * shell comes into sight, and they are not all as long: as if each took 0.8 s.
 */
function intoShell(frames: Frame[], n: number): number {
  const starts = frames.flatMap((frame, i) => (i === 0 || (frame.shellSeen && !frames[i - 1]!.shellSeen) ? [i] : []));
  const from = starts.filter((i) => i <= n).at(-1)!;
  const to = starts.find((i) => i > n) ?? frames.length;
  return ((n - from) / (to - from)) * 0.8;
}

test.each([
  ['L', 'left'],
  ['R', 'right'],
] as const)('wherever the %s hand is meant to hold the gun, its web, thumb and fingers lie on it', (end, side) => {
  const of = patches(end, side);
  const at = gripOf(side).at;
  const measured = new Set<string>();
  const worst: Record<string, [number, string]> = {};
  for (const [name, frames] of [...moving(), ['hold', film('hold', 0.5, 0.5)] as [string, Frame[]]])
    frames.forEach((frame, n) => {
      // The right hand never lets go. The left does to load, and is not holding until it is back.
      const on = at.clone().add(new Vector3(0, 0, frame.pump)).applyQuaternion(frame.gunTurn).add(frame.gun);
      if (side === 'left' && frame.move.startsWith('load') && frame.hand.distanceTo(on) > 0.001) return;
      const t = frame.move === 'loadShell' ? intoShell(frames, n) : n / 60;
      measured.add(frame.move);
      for (const [part, gap] of Object.entries(gaps(frame, of))) {
        // The little finger alone may stand off further: a wrong shape would be worse.
        const limit = (part.startsWith('little') ? 6 : side === 'right' && part.startsWith('base') ? 10 : 3) + loose(frame.move, t, side, part);
        const over = Math.max(gap - limit, -2 - gap);
        if (over > (worst[part]?.[0] ?? 0)) worst[part] = [over, `${part} ${gap.toFixed(1)} mm, allowed ${limit}, in ${name} picture ${n}`];
      }
    });
  for (const move of ['raise', 'hold', 'fire', 'lower']) expect(measured).toContain(move);
  expect(Object.values(worst).map(([, said]) => said)).toEqual([]);
}, 300_000);

test('the right hand is placed by what can be seen: the middle finger, the thumb, the forefinger, the arm', () => {
  const frame = film('hold', 0.5, 0.1)[0]!;
  const { at, turn } = gripOf('right');
  const pose = hands.right.grip.pose as Pose;
  // The middle finger's first segment is behind the trigger guard.
  const middle = fingerAt('middle', pose, at, turn);
  expect((middle[0]!.z + middle[1]!.z) / 2).toBeGreaterThan(GUARD_REAR);
  // No angle of the thumb over two thirds of what it can do.
  pose.thumb.forEach((angle, i) => {
    expect(angle).toBeGreaterThanOrEqual(hands.limits.thumb[i]![0]! * 0.67 - 0.1);
    expect(angle).toBeLessThanOrEqual(hands.limits.thumb[i]![1]! * 0.67 + 0.1);
  });
  // The forefinger draws: at rest its pad is just ahead of the trigger, drawn it
  // is on the trigger's face, and both its outer joints bend to get there.
  const [knuckle, second, end] = pose.index as [number, number, number];
  expect(knuckle).toBeGreaterThanOrEqual(0);
  expect(knuckle).toBeLessThanOrEqual(30);
  expect(second).toBeGreaterThan(Math.max(knuckle, end));
  // At rest, and drawn with the trigger: the joints bend and the trigger goes back under the pad.
  for (const share of [0, 1]) {
    const { index, back: gone } = drawing(share);
    const drawn = { ...frame, fingers: { ...frame.fingers, right: { ...frame.fingers.right, index } } };
    const bones = posed(drawn);
    const back = drawn.gunTurn.clone().invert();
    const face = TRIGGER.clone().setZ(TRIGGER.z + gone);
    const pad = points.flatMap((_, i) => (main[i] === 'indexR3' ? [bent(i, bones).sub(drawn.gun).applyQuaternion(back).add(pivot.get('gun')!).distanceTo(face)] : []));
    expect(Math.min(...pad) * 1000).toBeLessThan(5);
  }
  expect(drawing(1).back).toBeGreaterThan(0.004);
  drawing(1).index.forEach((angle, i) => expect(angle).toBeCloseTo(POSES.pull.index![i]!, 9));
  expect(drawing(1).index[2]! - drawing(0).index[2]!).toBeGreaterThan(12);
  // The forearm leaves the view at the bottom, or low on the right.
  const out = leaves(frame)!;
  expect(out.up <= -0.99 || (out.across >= 0.99 && out.up <= -0.5), `leaves at ${out.across.toFixed(2)}, ${out.up.toFixed(2)}`).toBe(true);
});

// A touch at the right places is not enough: a flat hand folded at the knuckles
// can do that too.
test.each([
  ['left', FINGERS.slice(1)],
  ['right', FINGERS.slice(2)],
] as const)('the %s hand is round what it holds, bent most at the middle joints', (side, wrapping) => {
  const pose = hands[side].grip.pose as Pose;
  wrapping.forEach((name, i) => {
    const [knuckle, middle, end] = pose[name] as [number, number, number];
    expect(knuckle, `${name} knuckle`).toBeLessThanOrEqual(65);
    expect(middle, `${name} middle`).toBeGreaterThanOrEqual(knuckle);
    expect(end, `${name} end`).toBeGreaterThanOrEqual(middle * 0.45);
    const next = wrapping[i + 1];
    if (next) for (let j = 0; j < 3; j++) expect(Math.abs(pose[name][j]! - pose[next][j]!), `${name} beside ${next}, joint ${j}`).toBeLessThanOrEqual(20.05);
  });
});
