// Turns JUST's movements (art/just_read.ts; "Animated Shotgun" by JUST,
// CC BY 4.0, see docs/ASSETS.md) into our own: src/data/hand-moves.json, for our
// hands on our gun.
//
//   node art/just_fit.ts
//
// Each finger joint takes the angles that best point our segments as theirs
// point. Each wrist is then moved so that the palm closes on our fore-end, our
// stock and our loading port, and what still sinks into the gun is eased out of
// it. Nothing is random.
import { writeFileSync } from 'node:fs';
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import data from '../src/data/hands.json' with { type: 'json' };
import rig from '../src/data/hand-rig.json' with { type: 'json' };
import weapon from '../src/data/weapon.json' with { type: 'json' };
import { FINGERS, POSES, type Finger, type Pose, type Side, gripOf, joints } from '../src/world/hands.ts';
import { type Frame, elbow, shoulder, strain } from '../src/world/weapon-motion.ts';
import { SAMPLES, bent, main, posed } from '../tests/unit/hand-measure.ts';
import { field } from './gun_field.ts';
import { CLIPS, type Pose as Theirs, type Side as Arm, sample } from './just_read.ts';

// Twice their own rate, so that nothing goes into the gun between two pictures.
const RATE = 48;
const NAMES = { raise: 'Take', fire: 'Shoot', loadStart: 'ReloadStart', loadShell: 'Reload', loadEnd: 'ReloadEnd', lower: 'Hide' } as const;
type Move = keyof typeof NAMES;

const SIDES = ['left', 'right'] as const;
const RADIANS = Math.PI / 180;
/** How much of a wrist's bend a hand in the air uses, at most. */
const EASE = 0.9;
const clamp = (x: number, low = 0, high = 1) => Math.min(high, Math.max(low, x));
const smooth = (x: number) => clamp(x) ** 3 * (10 - 15 * clamp(x) + 6 * clamp(x) ** 2);
const vector = (v: readonly number[]) => new Vector3(v[0], v[1], v[2]);
/** Part way from one turn to another by the way their signs say, long or short. */
function round_about(a: Quaternion, b: Quaternion, t: number): Quaternion {
  const angle = Math.acos(clamp(a.dot(b), -1, 1));
  if (angle < 1e-4) return a.clone();
  const [from, to] = [Math.sin((1 - t) * angle) / Math.sin(angle), Math.sin(t * angle) / Math.sin(angle)];
  return new Quaternion(a.x * from + b.x * to, a.y * from + b.y * to, a.z * from + b.z * to, a.w * from + b.w * to).normalize();
}
const basis = (x: Vector3, y: Vector3, z: Vector3) => new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));

// Their gun's own directions: its bones run to its right, with -x up and z back.
const TO_GUN = basis(new Vector3(0, 1, 0), new Vector3(-1, 0, 0), new Vector3(0, 0, 1));

// --- Their hands, said as ours are ------------------------------------------------

/** Which way the back of a hand is, by the same sums on our own rig, so that the sign is right. */
const backOf = (wrist: Vector3, index: Vector3, little: Vector3) => new Vector3().crossVectors(index.clone().sub(wrist), little.clone().sub(wrist));
const SIGN = Object.fromEntries(
  SIDES.map((side) => {
    const of = rig[side].fingers;
    return [side, Math.sign(backOf(new Vector3(), vector(of.index.joints[0]!), vector(of.little.joints[0]!)).y)];
  }),
) as Record<Side, number>;

/** How a hand is turned, in our hands' directions: -z to the knuckles, y out of its back. */
function handOf(side: Side, arm: Arm): Quaternion {
  const knuckles = arm.fingers.slice(1).reduce((sum, f) => sum.add(f[0]!), new Vector3()).divideScalar(4);
  const along = knuckles.sub(arm.wrist).normalize();
  const back = backOf(arm.wrist, arm.fingers[1]![0]!, arm.fingers[4]![0]!).multiplyScalar(SIGN[side]);
  back.addScaledVector(along, -back.dot(along)).normalize();
  const z = along.negate();
  return basis(new Vector3().crossVectors(back, z), back, z);
}

// --- Finger angles ------------------------------------------------------------------

/** The hand on its way: half curled, its fingers together. */
const TRAVELLING = weapon.life.leaving.pose as Pose;
const LIMITS = { thumb: data.limits.thumb, finger: data.limits.finger };
const limitsOf = (name: Finger) => (name === 'thumb' ? LIMITS.thumb : LIMITS.finger);
const directions = (points: Vector3[]) => [0, 1, 2].map((i) => points[i + 1]!.clone().sub(points[i]!).normalize());

/** The angles that point our segments most nearly as theirs point, staying near those before. */
function fitFinger(side: Side, name: Finger, want: Vector3[], from: number[]): number[] {
  const limits = limitsOf(name);
  const pose = { ...POSES.open };
  const cost = (angles: number[]) => {
    pose[name] = angles;
    const got = directions(joints(side, pose, name));
    return got.reduce((sum, d, i) => sum + d.distanceToSquared(want[i]!), 0) + angles.reduce((sum, a, i) => sum + ((a - from[i]!) / 400) ** 2, 0);
  };
  let best = from.map((a, i) => clamp(a, limits[i]![0]!, limits[i]![1]!));
  let low = cost(best);
  for (let step = 16; step > 0.1; step /= 2) {
    for (let moved = true; moved; ) {
      moved = false;
      for (let i = 0; i < 4; i++)
        for (const way of [1, -1]) {
          const next = [...best];
          next[i] = clamp(next[i]! + way * step, limits[i]![0]!, limits[i]![1]!);
          const now = cost(next);
          if (now < low - 1e-9) [best, low, moved] = [next, now, true];
        }
    }
  }
  return best;
}

function fitHand(side: Side, arm: Arm, from: Pose): Pose {
  const back = handOf(side, arm).invert();
  return Object.fromEntries(
    FINGERS.map((name, f) => {
      const want = directions(arm.fingers[f]!).map((d) => d.applyQuaternion(back));
      return [name, fitFinger(side, name, want, from[name])];
    }),
  ) as Pose;
}

// --- The gun ------------------------------------------------------------------------

const [body, wood] = [field('gun'), field('pump')];
const still = (left: { at: Vector3; turn: Quaternion }, right: { at: Vector3; turn: Quaternion }, fingers: { left: Pose; right: Pose }, pump: number): Frame =>
  ({
    gun: new Vector3(),
    gunTurn: new Quaternion(),
    pump,
    trigger: 0,
    hand: left.at,
    handTurn: left.turn,
    rightWrist: right.at,
    rightTurn: right.turn,
    fingers,
    back: 0,
    lead: new Vector3(),
    give: 0,
    rightGive: 0,
    rightLead: new Vector3(),
  }) as unknown as Frame;

/** How far a sample of a glove is from the gun, in metres. */
function clear(bones: ReturnType<typeof posed>, { face, share }: (typeof SAMPLES)[number]): { far: number; at: Vector3; pump: Vector3 } {
  const at = new Vector3();
  face.forEach((i, k) => at.addScaledVector(bent(i, bones), share[k]!));
  const pumped = at.clone().setZ(at.z - (bones.get('pump')!.at.z - PUMP_Z));
  return { far: Math.min(body(at), wood(pumped)), at, pump: pumped };
}
const GRIPS = { left: gripOf('left'), right: gripOf('right') };
const PUMP_Z = posed(still(GRIPS.left, GRIPS.right, POSES.grip, 0)).get('pump')!.at.z;

// --- Each movement --------------------------------------------------------------------

const round = (v: number, places = 2) => Number(v.toFixed(places));
const gunOf = (p: Theirs) => p.base.turn.clone().multiply(TO_GUN);
/** A point and a turn as their gun has them. */
const onGun = (p: Theirs, at: Vector3, turn: Quaternion) => {
  const back = gunOf(p).invert();
  return { at: at.clone().sub(p.base.at).applyQuaternion(back), turn: back.multiply(turn) };
};

const idle = sample('Shoot', 0);
const idleLeft = onGun(idle, idle.left.wrist, handOf('left', idle.left));
const idleRight = onGun(idle, idle.right.wrist, handOf('right', idle.right));
const idlePump = onGun(idle, idle.pump, new Quaternion()).at.z;
const idleFit = { left: fitHand('left', idle.left, POSES.grip.left), right: fitHand('right', idle.right, POSES.grip.right) };
/** How far their pump goes: the fore-end's way back is this. */
const stroke = Math.max(...Array.from({ length: 26 }, (_, i) => onGun(sample('Shoot', i / 24), sample('Shoot', i / 24).pump, new Quaternion()).at.z - idlePump));

// What moves their hand onto our fore-end, and onto our port.
const holdBy = { at: GRIPS.left.at.clone().sub(idleLeft.at), turn: GRIPS.left.turn.clone().multiply(idleLeft.turn.clone().invert()) };
const inserted = sample('Reload', 10 / 24);
const theirSeat = onGun(inserted, inserted.shell.at, new Quaternion()).at;
const portBy = vector(weapon.load.shellSeated).sub(theirSeat);
console.log('onto the fore-end', holdBy.at.toArray().map((v) => round(v, 3)), 'onto the port', portBy.toArray().map((v) => round(v, 3)), 'pump', stroke);

/** The way an elbow stands off the line from its shoulder to its wrist. */
function pole(arm: Arm): Vector3 {
  const line = arm.wrist.clone().sub(arm.shoulder).normalize();
  const out = arm.elbow.clone().sub(arm.shoulder);
  return out.addScaledVector(line, -out.dot(line)).normalize();
}

interface Sample {
  t: number;
  /** The gun's move from where it is held, and turn, from the eyes. */
  gun: { at: Vector3; turn: Quaternion };
  pump: number;
  /** How much of the left hand is on the fore-end, and goes with it. */
  held: number;
  left: { at: Vector3; turn: Quaternion };
  right: { at: Vector3; turn: Quaternion };
  fingers: { left: Pose; right: Pose };
  elbows: { left: Vector3; right: Vector3 };
  shell?: { at: Vector3; turn: Quaternion };
}

const add = (pose: Pose, by: Pose, less: Pose, share: number): Pose =>
  Object.fromEntries(
    FINGERS.map((name) => {
      const limits = limitsOf(name);
      return [name, pose[name].map((v, i) => clamp(v + (by[name][i]! - less[name][i]!) * share, limits[i]![0]!, limits[i]![1]!))];
    }),
  ) as Pose;

function read(move: Move): Sample[] {
  const clip = NAMES[move];
  const count = Math.round(CLIPS[clip]! * RATE) + 1;
  let from = { left: idleFit.left, right: idleFit.right };
  return Array.from({ length: count }, (_, n) => {
    const t = n / RATE;
    const p = sample(clip, t);
    // Only the rack is taken: elsewhere their fore-end stirs a hair, which ours does not.
    const pump = move === 'raise' || move === 'fire' ? clamp((onGun(p, p.pump, new Quaternion()).at.z - idlePump) / stroke) : 0;
    const theirs = onGun(p, p.left.wrist, handOf('left', p.left));
    // On the fore-end, by how near their wrist is to where it holds it.
    const off = theirs.at.clone().sub(idleLeft.at).setZ(theirs.at.z - idleLeft.at.z - pump * stroke).length();
    // Raising, shooting and lowering, their left hand never leaves the fore-end.
    const near = 1 - smooth((off - 0.004) / 0.11);
    const held = move === 'raise' || move === 'fire' || move === 'lower' || near > 0.9999 ? 1 : near;
    const left = {
      at: theirs.at.clone().add(portBy.clone().lerp(holdBy.at, held)),
      turn: new Quaternion().slerp(holdBy.turn, held).multiply(theirs.turn),
    };
    left.at.z -= pump * stroke * held;
    // Held, it is our own grip exactly, and goes with our fore-end.
    if (held === 1) [left.at, left.turn] = [GRIPS.left.at.clone(), GRIPS.left.turn.clone()];
    from = { left: fitHand('left', p.left, from.left), right: fitHand('right', p.right, from.right) };
    const fingers = {
      left: held === 1 ? POSES.grip.left : add(from.left, POSES.grip.left, idleFit.left, held),
      // The right hand stays on the stock as theirs does; only what their fingers do is taken.
      right: add(POSES.grip.right, from.right, idleFit.right, 1),
    };
    // The forefinger is ours, by the trigger.
    fingers.right.index = POSES.grip.right.index;
    const way = gunOf(p).multiply(gunOf(idle).invert());
    return {
      t,
      gun: { at: p.base.at.clone().sub(idle.base.at), turn: way },
      pump,
      held,
      left,
      right: GRIPS.right,
      fingers,
      elbows: { left: pole(p.left).sub(pole(idle.left)), right: pole(p.right).sub(pole(idle.right)) },
    };
  });
}

// --- Out of the gun ---------------------------------------------------------------------

const GLOVES = { left: SAMPLES.filter((s) => s.group === 'left glove'), right: SAMPLES.filter((s) => s.group === 'right glove') };
const ON_FINGER = new Map(FINGERS.map((name) => [name, GLOVES.left.filter((s) => new RegExp(`^${name}L\\d`).test(main[s.face[0]]!))]));
/** No deeper than this, in metres. */
const MOST = 0.001;

const pumpAt = (s: Sample) => s.pump * weapon.pump.travel;
const frameOf = (s: Sample, move: Vector3, fingers: Pose) =>
  still({ at: s.left.at.clone().add(new Vector3(0, 0, pumpAt(s) * s.held)).add(move), turn: s.left.turn }, s.right, { left: fingers, right: s.fingers.right }, pumpAt(s));

function sunk(s: Sample, move: Vector3, fingers: Pose, of = GLOVES.left): { deep: number; out: Vector3; sum: number } {
  const bones = posed(frameOf(s, move, fingers));
  let deep = 0;
  let sum = 0;
  const out = new Vector3();
  const E = 0.002;
  for (const one of of) {
    const { far, at, pump } = clear(bones, one);
    if (far >= -MOST) continue;
    const over = -MOST - far;
    sum += over * over;
    const [d, p] = body(at) < wood(pump) ? [body, at] : [wood, pump];
    const slope = new Vector3(
      d(p.clone().setX(p.x + E)) - d(p.clone().setX(p.x - E)),
      d(p.clone().setY(p.y + E)) - d(p.clone().setY(p.y - E)),
      d(p.clone().setZ(p.z + E)) - d(p.clone().setZ(p.z - E)),
    ).normalize();
    out.addScaledVector(slope, over);
    deep = Math.max(deep, over);
  }
  return { deep, sum, out: deep > 0 ? out.normalize().multiplyScalar(deep) : out };
}

/** Where the gun is held, without its springs. */
const PLACE = { at: vector(weapon.place), turn: new Quaternion().setFromEuler(new Euler(weapon.place[3]! * RADIANS, weapon.place[4]! * RADIANS, weapon.place[5]! * RADIANS, 'YXZ')) };

/** Turns a free hand no further than lets our arm come to it from where it hangs, with the wrist short of its end. */
function comfortable(samples: Sample[]): void {
  for (const s of samples) {
    if (s.held === 1) continue;
    const turn = s.gun.turn.clone().multiply(PLACE.turn);
    const wrist = s.left.at.clone().applyQuaternion(turn).add(PLACE.at).add(s.gun.at);
    const out = vector(weapon.arms.left.out).add(s.elbows.left);
    const way = elbow(shoulder('left', 0), wrist, out).sub(wrist).normalize();
    const hand = turn.clone().multiply(s.left.turn);
    const { share, along } = strain('left', hand, way);
    if (share <= EASE) continue;
    const eased = new Quaternion().setFromUnitVectors(along, way).slerp(new Quaternion(), EASE / share).multiply(hand);
    s.left.turn = turn.invert().multiply(eased).slerp(s.left.turn, s.held);
  }
}

/** A list made gentle over time: each picture takes from its neighbours by a bell curve. */
function gentle(values: number[], wide: number): number[] {
  const reach = Math.ceil(wide * 3);
  return values.map((_, n) => {
    let [sum, all] = [0, 0];
    for (let k = -reach; k <= reach; k++) {
      const weight = Math.exp(-((k / wide) ** 2) / 2);
      sum += values[clamp(n + k, 0, values.length - 1)]! * weight;
      all += weight;
    }
    return sum / all;
  });
}
/** Which ways a hand may come away from the gun: down, to the left, or back. */
const WAYS = [new Vector3(-0.3, -1, 0), new Vector3(-1, -0.6, 0), new Vector3(0, -1, 0.5), new Vector3(-1, 0, 0), new Vector3(0, -1, -0.5), new Vector3(-0.6, -1, 0.6)].map((w) => w.normalize());
const STEPS = 0.003;

/** Eases the left hand out of the gun: fingers open first, then the wrist comes away, both smoothly over time. */
function ease(samples: Sample[]): void {
  // How much of each picture is free to be moved: none where it holds our fore-end.
  const free = samples.map((s) => (s.held === 1 ? 0 : 1));
  const raw = samples.map((s) => s.fingers.left);
  const opened = (n: number, name: Finger, share: number) => {
    const limits = limitsOf(name);
    return raw[n]![name].map((v, i) => clamp(v + (POSES.open[name][i]! - v) * share, limits[i]![0]!, limits[i]![1]!));
  };
  const fingers = samples.map((_, n) => raw[n]!);
  for (const name of FINGERS) {
    const of = ON_FINGER.get(name)!;
    const needs = samples.map((s, n) => {
      if (!free[n]) return 0;
      let [best, low] = [0, Infinity];
      for (const share of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
        const now = sunk(s, new Vector3(), { ...raw[n]!, [name]: opened(n, name, share) }, of).sum;
        if (now < low - 1e-9) [best, low] = [share, now];
      }
      return best;
    });
    gentle(needs.map((_, n) => Math.max(...needs.slice(Math.max(0, n - 3), n + 4))), 2).forEach((share, n) => {
      if (free[n]) fingers[n] = { ...fingers[n]!, [name]: opened(n, name, share * free[n]!) };
    });
  }
  const moves = samples.map(() => new Vector3());
  for (let round_ = 0; round_ < 8; round_++) {
    const more = samples.map((s, n) => {
      if (!free[n]) return new Vector3();
      // The shortest way clear from where it now is.
      for (let far = 0; far < 0.07; far += STEPS)
        for (const way of WAYS) {
          const move = moves[n]!.clone().addScaledVector(way, far);
          if (sunk(s, move, fingers[n]!).deep <= 0) return move.sub(moves[n]!);
        }
      return new Vector3();
    });
    // Shared with the pictures either side, so that the hand goes round rather than jumps.
    const columns = [0, 1, 2].map((k) => gentle(more.map((m) => m.getComponent(k)), round_ < 5 ? 1.8 : 0.8));
    moves.forEach((move, n) => move.add(new Vector3(columns[0]![n], columns[1]![n], columns[2]![n]).multiplyScalar((round_ < 5 ? 1.5 : 1) * free[n]!)));
  }
  samples.forEach((s, n) => {
    if (!free[n]) return;
    s.fingers.left = fingers[n]!;
    s.left.at = s.left.at.clone().add(moves[n]!);
  });
  console.log('  came away by up to', round(Math.max(...moves.map((m) => m.length())) * 1000), 'mm; still in by up to', samples.map((s) => round(sunk(s, new Vector3(), s.fingers.left).deep * 1000 + MOST * 1000, 1)).join(' '));
}

/** Takes each finger that is in the gun out of it, moving it no more than it takes, and gently over time. */
function unsink(samples: Sample[], curls = false): void {
  for (const name of FINGERS) {
    const of = ON_FINGER.get(name)!;
    const limits = limitsOf(name);
    // Two ways out of the wood: opening, and drawing back and aside.
    const ways = [POSES.open[name], [limits[0]![0]!, POSES.open[name][1]!, POSES.open[name][2]!, limits[3]![1]!]];
    // At the port a finger may also have to curl under the gun, not open.
    if (curls && name !== 'thumb') ways.push([80, 95, 55, POSES.open[name][3]!], [20, 100, 70, limits[3]![1]!]);
    const moved = (s: Sample, way: number, share: number) => s.fingers.left[name].map((v, i) => clamp(v + (ways[way]![i]! - v) * share, limits[i]![0]!, limits[i]![1]!));
    const needs = samples.map((s) => {
      let [way, share, low] = [0, 0, Infinity];
      if (s.held < 0.9995)
        for (let w = 0; w < ways.length; w++)
          for (const part of [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1]) {
            const now = sunk(s, new Vector3(), { ...s.fingers.left, [name]: moved(s, w, part) }, of).sum;
            // At the port, the way that moves it least of those as good.
            if (now < low - 1e-9 || (curls && now <= low + 1e-9 && part < share)) [way, share, low] = [w, part, now];
          }
      return { way, share };
    });
    const shares = ways.map((_, w) => {
      const own = needs.map((n) => (n.way === w ? n.share : 0));
      return gentle(own.map((_, n) => Math.max(...own.slice(Math.max(0, n - 5), n + 6))), 2.8);
    });
    samples.forEach((s, n) => {
      // The ends are shared with the movements either side, and where the hand has hold the game shows the grip itself.
      if (n === 0 || n === samples.length - 1) return;
      // And none at the ends, which are shared: it comes on from there.
      const near = smooth((1 - s.held) / 0.12) * smooth(Math.min(n, samples.length - 1 - n) / 6);
      for (let w = 0; w < ways.length; w++) s.fingers.left = { ...s.fingers.left, [name]: moved(s, w, shares[w]![n]! * near) };
    });
  }
}

/** Takes the corners out of the file's movements: theirs turn sharply from picture to picture. */
function smoothOut(samples: Sample[]): void {
  const apply = (get: (s: Sample) => number[], set: (s: Sample, v: number[]) => void) => {
    const rows = samples.map(get);
    const columns = rows[0]!.map((_, k) => gentle(rows.map((r) => r[k]!), 1.2));
    samples.forEach((s, n) => {
      if (s.held < 1 && n > 0 && n < samples.length - 1) set(s, columns.map((c) => c[n]!));
    });
  };
  apply((s) => s.left.at.toArray(), (s, v) => (s.left.at = vector(v)));
  // A turn and its negative are the same turn, but not the same to average.
  samples.forEach((s, n) => {
    const q = s.left.turn;
    if (n && samples[n - 1]!.left.turn.dot(q) < 0) s.left.turn = new Quaternion(-q.x, -q.y, -q.z, -q.w);
  });
  apply((s) => s.left.turn.toArray() as number[], (s, v) => (s.left.turn = new Quaternion(v[0], v[1], v[2], v[3]).normalize()));
  apply(
    (s) => FINGERS.flatMap((name) => s.fingers.left[name]),
    (s, v) => (s.fingers.left = Object.fromEntries(FINGERS.map((name, i) => [name, v.slice(i * 4, i * 4 + 4)])) as Pose),
  );
}

// --- The shell --------------------------------------------------------------------------

/** Between the thumb's end and the forefinger, from the wrist, in the hand's own directions. */
const pinch = (side: Side, pose: Pose) => joints(side, pose, 'thumb')[3]!.add(joints(side, pose, 'index')[2]!).multiplyScalar(0.5);

/** Where the shell is in each picture of a load: in the hand as theirs is, then on into our tube. */
function shells(samples: Sample[]): void {
  let last = new Quaternion();
  samples.forEach((s, n) => {
    const p = sample('Reload', s.t);
    const hand = onGun(p, p.left.wrist, handOf('left', p.left));
    const shell = onGun(p, p.shell.at, p.shell.turn.clone().multiply(TO_GUN));
    // Theirs loses its turn where it is shrunk to nothing, as it goes in.
    if (p.shell.size > 10) last = shell.turn;
    const into = smooth((s.t - 0.17) / 0.17);
    const theirPinch = p.left.fingers[0]![3]!.clone().add(p.left.fingers[1]![2]!).multiplyScalar(0.5);
    const rel = shell.at.clone().sub(hand.at).applyQuaternion(hand.turn.clone().invert());
    const theirs = onGun(p, theirPinch, new Quaternion()).at.sub(hand.at).applyQuaternion(hand.turn.clone().invert());
    // The same from our fingers as theirs is from theirs.
    rel.sub(theirs).multiplyScalar(0.7).add(pinch('left', s.fingers.left));
    const inHand = rel.applyQuaternion(s.left.turn).add(s.left.at);
    // Gone from the hand: on into the tube, as far as theirs goes, ending seated.
    const seated = (s.t >= 10 / 24 ? vector(weapon.load.shellSeated) : shell.at.clone().add(portBy));
    s.shell = { at: inHand.lerp(seated, into), turn: last.clone() };
  });
}

/** A list of [time, numbers], read between its turns, which it eases into and out of. */
function keyed(keys: [number, number[]][], t: number): number[] {
  const next = keys.findIndex(([at]) => at > t);
  if (next === 0) return keys[0]![1];
  if (next < 0) return keys.at(-1)![1];
  const [[a, from], [b, to]] = [keys[next - 1]!, keys[next]!];
  const share = smooth((t - a) / (b - a));
  return from.map((v, i) => v + (to[i]! - v) * share);
}

/** The shell pushed home by our own thumb: see load.port in src/data/weapon.json. */
function atPort(samples: Sample[]): void {
  const port = weapon.load.port;
  const poses = port.poses as Record<string, Pose>;
  const posed = (keys: unknown) => (keys as [number, string][]).map(([t, name]): [number, number[]] => [t, FINGERS.flatMap((f) => poses[name]![f])]);
  // The fingers that are seen, and those the wrist is placed by, which are
  // slower to fold: the wrist does not chase a thumb that has done its work.
  const [fingers, steer] = [posed(port.at), posed(port.steer)];
  const share = (keys: number[][], t: number) => keyed(keys.map(([at, v]): [number, number[]] => [at!, [v!]]), t)[0]!;
  const places = (keys: unknown, t: number) => vector(keyed(keys as [number, number[]][], t));
  for (const s of samples) {
    const much = share(port.fingers, s.t);
    const theirs = s.fingers.left;
    const posedAt = (keys: [number, number[]][]) => {
      const ours = keyed(keys, s.t);
      return Object.fromEntries(FINGERS.map((name, f) => [name, theirs[name].map((v, i) => v + (ours[f * 4 + i]! - v) * much)])) as Pose;
    };
    s.fingers.left = posedAt(steer);
    const tip = (name: Finger) => joints('left', s.fingers.left, name)[3]!.applyQuaternion(s.left.turn).add(s.left.at);
    // The hand goes so that the thumb's end is where it should be.
    const moved = places(port.thumb, s.t).sub(tip('thumb')).multiplyScalar(share(port.hand, s.t));
    s.left.at = s.left.at.clone().add(moved);
    s.fingers.left = posedAt(fingers);
    // The shell is between the thumb and the first two fingers, and then goes on into the tube.
    const pinched = tip('index').add(tip('middle')).multiplyScalar(0.5).add(tip('thumb')).multiplyScalar(0.5);
    const held = s.shell!.at.clone().lerp(pinched, much);
    s.shell!.at = held.lerp(places(port.path, s.t), share(port.shell, s.t));
  }
}

const movements = Object.fromEntries(
  (Object.keys(NAMES) as Move[]).map((move) => {
    const samples = read(move);
    console.log(move, NAMES[move], samples.length);
    comfortable(samples);
    smoothOut(samples);
    ease(samples);
    // No joint is flicked: what easing asked of one picture is shared with those beside it.
    for (const name of FINGERS)
      for (let k = 0; k < 4; k++) {
        const column = gentle(samples.map((s) => s.fingers.left[name][k]!), 1.6);
        samples.forEach((s, n) => {
          if (s.held < 1 && n > 0 && n < samples.length - 1) s.fingers.left = { ...s.fingers.left, [name]: s.fingers.left[name].map((v, i) => (i === k ? column[n]! : v)) };
        });
      }
    // Off the fore-end the fingers open first, and then the hand comes away; back on to it, the other way round.
    if (move === 'loadStart' || move === 'loadEnd') {
      const edge = move === 'loadStart' ? 0 : samples.find((s) => s.held === 1)!.t;
      // Going round from the grip's turn the same way in every picture: the
      // shortest way changes side half way, and the hand would flip.
      let way: Quaternion | undefined;
      for (const s of move === 'loadStart' ? samples : [...samples].reverse()) {
        const u = move === 'loadStart' ? s.t : edge - s.t;
        if (u <= 0) continue;
        const { curl, apart, order } = weapon.life.leaving;
        // The wrist leaves after the fingers have begun to, and is on the wood
        // before they close.
        const uw = Math.max(0, u - apart * (order.length - 1));
        const gone = smooth((uw - 0.02) / 0.27);
        s.left.at = GRIPS.left.at.clone().lerp(s.left.at, gone).add(new Vector3(-0.015, -0.043, 0).multiplyScalar(smooth(uw / 0.11) * (1 - smooth((uw - 0.13) / 0.22))));
        const theirTurn = s.left.turn.clone();
        if (theirTurn.dot(way ?? GRIPS.left.turn) < 0) theirTurn.set(-theirTurn.x, -theirTurn.y, -theirTurn.z, -theirTurn.w);
        way = theirTurn;
        // The palm stays to the gun until the hand is well clear of it.
        // On the way back it keeps nearer the grip's turn, until close to the pouch.
        const far = edge - apart * (order.length - 1);
        s.left.turn = round_about(GRIPS.left.turn, theirTurn, move === 'loadStart' ? smooth((uw - 0.14) / 0.3) : 0.35 * smooth((uw - 0.03) / (far - 0.04)) + 0.65 * smooth((uw - far + 0.12) / 0.12));
        // On the way down the palm would be held up to the eyes: rolled about
        // the fingers until it faces on and away.
        const held_ = s.gun.turn.clone().multiply(PLACE.turn);
        const seen = held_.clone().multiply(s.left.turn);
        const [palm, along] = [new Vector3(0, -1, 0).applyQuaternion(seen), new Vector3(0, 0, -1).applyQuaternion(seen)];
        // Going, the palm faces on and away; coming back, over to the gun.
        const to = move === 'loadStart' ? new Vector3(0, 0.35, -1) : new Vector3(1, 0.6, -0.2);
        const want = to.addScaledVector(along, -to.dot(along)).normalize();
        const angle = Math.atan2(palm.clone().cross(want).dot(along), palm.dot(want));
        // Gone again before the movement's other end, which is shared with the next.
        const rolled = move === 'loadStart' ? 0.85 * smooth(uw / 0.19) * (1 - smooth((uw - 0.2) / 0.31)) : 0.9 * smooth(uw / 0.12) * (1 - smooth((uw - far + 0.14) / 0.14));
        s.left.turn = held_.invert().multiply(new Quaternion().setFromAxisAngle(along, angle * rolled)).multiply(seen);
        // Half curled and together as it goes and as it comes, and one finger
        // after another: the little finger lets go first, and closes first.
        // Theirs are not taken here: spread and flat, on ours they are a star.
        s.fingers.left = Object.fromEntries(
          FINGERS.map((name) => {
            const place = order.indexOf(name);
            const own = u - apart * (move === 'loadStart' ? place : order.length - 1 - place);
            const curled = add(POSES.grip.left, TRAVELLING, POSES.grip.left, smooth((own - 0.03) / 0.2) * curl)[name];
            // A little open only by the wood, to come round it.
            const by = smooth(gone / 0.06) * (1 - smooth((gone - 0.08) / 0.3));
            // Coming back, the fingers are together: less to one side than going.
            return [name, curled.map((v, i) => (i === 3 && name !== 'thumb' ? v * (move === 'loadEnd' ? 1 - 0.7 * smooth(gone / 0.3) : 1) : v + (POSES.open[name][i]! - v) * 0.35 * by))];
          }),
        ) as Pose;
        s.held = 1 - Math.max(0.0005, smooth(uw / 0.19));
      }
    }
    // The fingers' way back on to the wood is made gentle, once more.
    if (move === 'loadStart' || move === 'loadEnd')
      for (const name of FINGERS)
        for (let k = 0; k < 3; k++) {
          const column = gentle(samples.map((s) => s.fingers.left[name][k]!), 1.4);
          samples.forEach((s, n) => {
            // Only near the wood: out at the pouch a load's movements join each other.
            if (n > 0 && n < samples.length - 1 && s.held > 0 && s.held < 0.9995) s.fingers.left = { ...s.fingers.left, [name]: s.fingers.left[name].map((v, i) => (i === k ? column[n]! : v)) };
          });
        }
    // The right hand's fingers stay with the stock: as much of theirs as sinks no further into it.
    for (const s of samples) {
      const theirs = s.fingers.right;
      for (const share of [0]) {
        s.fingers.right = add(POSES.grip.right, theirs, POSES.grip.right, share);
        s.fingers.right.index = POSES.grip.right.index;
        if (sunk(s, new Vector3(), s.fingers.left, GLOVES.right).deep <= 0.0004) break;
      }
    }
    return [move, samples];
  }),
) as Record<Move, Sample[]>;

// Each movement of a load begins where the one before it ends, whatever was eased.
const round_ = movements.loadShell;
const join = (to: Sample, from: Sample) => Object.assign(to, { left: from.left, fingers: from.fingers });
join(round_.at(-1)!, round_[0]!);
join(movements.loadStart.at(-1)!, round_[0]!);
join(movements.loadEnd[0]!, round_[0]!);
// And their fingers come to it over a while, not in one picture.
for (const [samples, end] of [
  [movements.loadStart, movements.loadStart.at(-1)!.t],
  [movements.loadEnd, 0],
] as const)
  for (const s of samples) {
    // Coming back they close up at once: the shell's fingers are spread for a shell.
    const near = 1 - smooth(Math.abs(s.t - end) / (samples === movements.loadEnd ? 0.1 : 0.22));
    if (near <= 0) continue;
    const theirs = s.fingers.left;
    s.fingers.left = Object.fromEntries(FINGERS.map((name) => [name, theirs[name].map((v, i) => v + (round_[0]!.fingers.left[name][i]! - v) * near)])) as Pose;
  }

// Whenever the hand is on its way, it hangs half curled with its fingers
// together: theirs are spread wide there, which on ours is a star. Only a shell
// is held between the thumb and the forefinger.
const { travel } = weapon.life.leaving;
for (const move of ['loadStart', 'loadShell', 'loadEnd'] as const)
  for (const s of movements[move]) {
    const theirs = s.fingers.left;
    // From the pouch to the port and until the catch has it, the shell is in them.
    const holding = move === 'loadShell' ? smooth(s.t / 0.14) * (1 - smooth((s.t - weapon.load.click) / 0.1)) : 0;
    // At the port the fingers are as they were eased there, clear of the gun.
    const port = move === 'loadShell' ? smooth((s.t - 0.02) / 0.22) * (1 - smooth((s.t - weapon.load.click) / 0.16)) : 0;
    s.fingers.left = Object.fromEntries(
      FINGERS.map((name, f) => {
        // One after another, from the little finger.
        const clear = clamp((0.75 - s.held - (4 - f) * 0.02) / 0.65);
        const much = travel * smooth(clear) * (1 - (name === 'thumb' || name === 'index' ? 0.8 : 0.25) * holding) * (1 - port);
        const angles = theirs[name].map((v, i) => v + (TRAVELLING[name][i]! - v) * much);
        return [name, angles];
      }),
    ) as Pose;
  }
// Whatever that has put into the gun, its fingers open out of, gently.
for (const move of ['loadStart', 'loadShell', 'loadEnd'] as const) {
  const samples = movements[move];
  for (const name of FINGERS) {
    const columns = [0, 1, 2, 3].map((k) => gentle(samples.map((s) => s.fingers.left[name][k]!), 1.8));
    samples.forEach((s, n) => {
      if (n > 0 && n < samples.length - 1 && s.held < 0.9995) s.fingers.left = { ...s.fingers.left, [name]: columns.map((c) => c[n]!) };
    });
    // And they come to the grip as the hand does, with no step at the end.
    for (const s of samples) {
      const off = smooth((1 - s.held) / 0.6);
      if (off < 1) s.fingers.left = { ...s.fingers.left, [name]: s.fingers.left[name].map((v, i) => POSES.grip.left[name][i]! + (v - POSES.grip.left[name][i]!) * off) };
    }
  }
  unsink(samples);
}
shells(movements.loadShell);
atPort(movements.loadShell);
unsink(movements.loadShell, true);

// --- Written down -------------------------------------------------------------------------

const at = (v: Vector3) => [round(v.x, 5), round(v.y, 5), round(v.z, 5)];
/** A turn, on the same side as the one before, so that it goes the short way. */
function turns(all: Quaternion[]): number[][] {
  let before = new Quaternion();
  return all.map((q) => {
    const same = before.dot(q) < 0 ? new Quaternion(-q.x, -q.y, -q.z, -q.w) : q;
    before = same;
    return same.toArray().map((x) => round(x, 5));
  });
}
const flat = (pose: Pose) => FINGERS.flatMap((name) => pose[name].map((v) => round(v, 1)));

const out = {
  about:
    'Made by art/just_fit.ts: do not edit. The movements of "Animated Shotgun" by JUST (@teenjust500), sketchfab.com, CC BY 4.0, https://creativecommons.org/licenses/by/4.0/, changed: only the movements are used, fitted to this game\'s own hands and shotgun. Each movement is rate pictures a second. gun is its move from where it is held and its turn, from the eyes; pump how far back the fore-end is, from 0 to 1; left the left wrist and hand on the gun, which also goes with the fore-end by held; elbows how each elbow stands off differently from at rest; fingers are joint angles as in hands.json; shell is the shell being loaded, on the gun.',
  rate: RATE,
  moves: Object.fromEntries(
    Object.entries(movements).map(([move, s]) => [
      move,
      {
        seconds: round(CLIPS[NAMES[move as Move]]!, 4),
        gunAt: s.map((x) => at(x.gun.at)),
        gunTurn: turns(s.map((x) => x.gun.turn)),
        pump: s.map((x) => round(x.pump, 3)),
        held: s.map((x) => round(x.held, 3)),
        leftAt: s.map((x) => at(x.left.at)),
        leftTurn: turns(s.map((x) => x.left.turn)),
        leftFingers: s.map((x) => flat(x.fingers.left)),
        rightFingers: s.map((x) => flat(x.fingers.right)),
        leftElbow: s.map((x) => at(x.elbows.left)),
        rightElbow: s.map((x) => at(x.elbows.right)),
        ...(s[0]!.shell ? { shellAt: s.map((x) => at(x.shell!.at)), shellTurn: turns(s.map((x) => x.shell!.turn)) } : {}),
      },
    ]),
  ),
};
writeFileSync(new URL('../src/data/hand-moves.json', import.meta.url), `${JSON.stringify(out)}\n`);
