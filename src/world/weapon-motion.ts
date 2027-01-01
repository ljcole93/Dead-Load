// How the shotgun, the hands and the head move. Nothing here is drawn, so that
// tests can run it. The hands' movements, and the gun's with them, are data
// (hand-moves.ts); the kick, the weight and the head are worked out here. The gun is a weight on springs: a shot gives it a blow, and
// every change of hold has to get it moving and stop it again. It is stepped at a
// fixed rate, so it looks the same however fast pictures are drawn. It has a
// random of its own that nothing in the simulation reads, and it never touches
// where the player aims: the head's jump is only added to what is seen.
import { Euler, Quaternion, Vector3 } from 'three';
import data from '../data/weapon.json' with { type: 'json' };
import { type Clip, pumpTimes, read, secondsOf, turnAt, vectorAt } from './hand-moves.ts';
import { FINGERS, type Finger, POSES, type Pose, between, forearmOf, gripOf, held, shellIn } from './hands.ts';
import { bump, fingersIn, lengthOf, lifted, newHold, shifts, timeIn, timeOf, track, unlifted } from './weapon-life.ts';
import { chances } from './weapon-shot.ts';
import type { Walker } from './walker.ts';

/** Moments that others can listen for: sound, and what a shot does, come later. */
export type Moment = 'fired' | 'pumpBack' | 'pumpHome' | 'shellIn';
export type Move = 'hold' | Clip;
export const MOVES: Move[] = ['raise', 'hold', 'fire', 'loadStart', 'loadShell', 'loadEnd', 'lower'];

const RADIANS = Math.PI / 180;
const { recoil, camera, pump, eject, load, carry, arms, weight, trigger, life } = data;
const STEP = 1 / data.rate;

const vector = (v: readonly number[]) => new Vector3(v[0], v[1], v[2]);
const turn = (pitch: number, yaw: number, roll: number) => new Quaternion().setFromEuler(new Euler(pitch * RADIANS, yaw * RADIANS, roll * RADIANS, 'YXZ'));
const clamp = (x: number, low = 0, high = 1) => Math.min(high, Math.max(low, x));
/** From 0 to 1, gently away and gently there. */
const smooth = (x: number) => clamp(x) ** 3 * (10 - 15 * clamp(x) + 6 * clamp(x) ** 2);
const mix = (a: Vector3, b: Vector3, t: number) => a.clone().lerp(b, t);

/** A thing on a spring. */
class Spring {
  at = 0;
  speed = 0;
  readonly stiffness: number;
  readonly damping: number;
  constructor(stiffness: number, damping: number, at = 0) {
    this.stiffness = stiffness;
    this.damping = damping;
    this.at = at;
  }
  /** push is how hard anything else drives it, for each unit of its weight. */
  step(to = 0, push = 0, damping = this.damping): void {
    const k = this.stiffness;
    this.speed += (push + k * k * (to - this.at) - 2 * damping * k * this.speed) * STEP;
    this.at += this.speed * STEP;
  }
}

/** Everything seen at one moment, from the eyes. */
export interface Frame {
  gun: Vector3;
  gunTurn: Quaternion;
  /** How far back the fore-end is. */
  pump: number;
  /** How far the left hand is on the way to its other hold on the wood, from 0 to 1. */
  regrip: number;
  /** How far back the trigger is drawn. */
  trigger: number;
  /** The left wrist, and how that hand is turned. */
  hand: Vector3;
  handTurn: Quaternion;
  /** How far the thumb presses, from 0 to 1. */
  thumb: number;
  /** Whether the left hand is on something: the wood, a shell to take, the catch. It only comes to rest then. */
  touch: boolean;
  /** Which way each elbow is drawn, from where it hangs at rest. */
  lead: Vector3;
  rightLead: Vector3;
  /** How far each wrist gives back, in radians: the hand stays, and its forearm swings. */
  give: number;
  rightGive: number;
  /** How far each elbow is behind its hand, or ahead of it, in metres. */
  trail: Vector3;
  rightTrail: Vector3;
  /** The angle of every joint of both hands. */
  fingers: { left: Pose; right: Pose };
  rightWrist: Vector3;
  rightTurn: Quaternion;
  shell: Vector3;
  shellTurn: Quaternion;
  shellSeen: boolean;
  spent: Vector3;
  spentTurn: Quaternion;
  spentSeen: boolean;
  /** What the head's jump and shake add to the view: pitch, yaw and roll in radians. */
  camera: Vector3;
  /** How far the shake puts the eyes from where they are, in metres: right, up and back. */
  shake: Vector3;
  /** The shoulders' way back with the gun. */
  back: number;
  /** Which shot was fired last, from 1, and how long ago. Nought if none yet. */
  shot: number;
  age: number;
  move: Move;
}

const blend = (a: Frame, b: Frame, t: number): Frame => ({
  ...b,
  gun: mix(a.gun, b.gun, t),
  gunTurn: a.gunTurn.clone().slerp(b.gunTurn, t),
  pump: a.pump + (b.pump - a.pump) * t,
  trigger: a.trigger + (b.trigger - a.trigger) * t,
  regrip: a.regrip + (b.regrip - a.regrip) * t,
  hand: mix(a.hand, b.hand, t),
  lead: mix(a.lead, b.lead, t),
  rightLead: mix(a.rightLead, b.rightLead, t),
  give: a.give + (b.give - a.give) * t,
  rightGive: a.rightGive + (b.rightGive - a.rightGive) * t,
  trail: mix(a.trail, b.trail, t),
  rightTrail: mix(a.rightTrail, b.rightTrail, t),
  handTurn: a.handTurn.clone().slerp(b.handTurn, t),
  thumb: a.thumb + (b.thumb - a.thumb) * t,
  fingers: { left: between(a.fingers.left, b.fingers.left, t), right: between(a.fingers.right, b.fingers.right, t) },
  rightWrist: mix(a.rightWrist, b.rightWrist, t),
  rightTurn: a.rightTurn.clone().slerp(b.rightTurn, t),
  shell: a.shellSeen ? mix(a.shell, b.shell, t) : b.shell,
  shellTurn: a.shellTurn.clone().slerp(b.shellTurn, t),
  spent: a.spentSeen ? mix(a.spent, b.spent, t) : b.spent,
  spentTurn: a.spentSeen ? a.spentTurn.clone().slerp(b.spentTurn, t) : b.spentTurn,
  camera: mix(a.camera, b.camera, t),
  shake: mix(a.shake, b.shake, t),
  back: a.back + (b.back - a.back) * t,
});

const [LEFT, RIGHT] = [gripOf('left'), gripOf('right')];
/** When each pump starts back, stops there and is home again, as it is played. */
const pumpsOf = (clip: 'fire' | 'raise') => {
  const { from, back, home } = pumpTimes(clip);
  return { from: timeOf(clip, from), back: timeOf(clip, back), home: timeOf(clip, home) };
};
const PUMPS = { fire: pumpsOf('fire'), raise: pumpsOf('raise') };

const posed = (v: number[]): Pose => Object.fromEntries(FINGERS.map((name, i) => [name, v.slice(i * 4, i * 4 + 4)])) as Pose;

/** The forefinger and the trigger so far along the way from resting to drawn, from 0 to 1. */
export const drawing = (share: number): { index: number[]; back: number } => ({ index: between(POSES.grip.right, POSES.pull, share).index, back: trigger.travel * share });

interface Part {
  move: Move;
  seconds: number;
}

const LENGTHS = Object.fromEntries(MOVES.map((move) => [move, move === 'hold' ? data.moves.hold : lengthOf(move)])) as Record<Move, number>;

/** What is asked for, over and over: see playing. */
function sequence(name: string): Part[] {
  const part = (move: Move): Part => ({ move, seconds: LENGTHS[move] });
  const loading = [part('loadStart'), ...Array.from({ length: load.shells }, () => part('loadShell')), part('loadEnd')];
  if (name === 'raise') return [part('raise'), part('hold')];
  if (name === 'hold') return [part('hold')];
  if (name === 'fire') return [{ move: 'hold', seconds: 0.6 }, part('fire')];
  // Two shots, the second as soon as the pump is home and the gun is back.
  if (name === 'double') return [{ move: 'hold', seconds: 0.6 }, part('fire'), part('fire'), { move: 'hold', seconds: 0.5 }];
  if (name === 'lower') return [{ move: 'hold', seconds: 0.6 }, part('lower'), part('raise')];
  if (name === 'load' || name.startsWith('load')) return [{ move: 'hold', seconds: 0.6 }, ...loading, { move: 'hold', seconds: 0.6 }];
  return [part('raise'), part('hold'), part('fire'), { move: 'hold', seconds: 0.5 }, part('fire'), { move: 'hold', seconds: 0.7 }, ...loading, { move: 'hold', seconds: 0.6 }, part('lower')];
}

export interface Motion {
  /** Goes on by so long, with the player as given, and says what is now seen. */
  advance(seconds: number, walker: Walker): Frame;
  /** A shot now, and the pump that follows it. Whatever was being done is dropped. */
  fire(): void;
  /** Works the pump now, with no shot. */
  pump(): void;
  /** Keeps everything still for so long, on top of any stillness left, and then goes on from there. */
  hold(seconds: number): void;
  /** Calls back at each moment, as it happens. */
  listen(heard: (moment: Moment) => void): void;
}

/**
 * What ?weapon asks for: nothing more plays everything, and raise, hold (to walk
 * about with it), fire, load or lower play that over and over.
 */
export function createMotion(asked = ''): Motion {
  const parts = sequence(asked);
  /** Which part is playing, how long it has, and how often it has come round. */
  let index = 0;
  let within = 0;
  let loaded = 0;
  let length = parts[0]!.seconds;
  /** A shot or a pump asked for from outside, waiting for the next step, and the one playing. */
  let asking: 'fire' | 'pump' | undefined;
  let called: Part | undefined;

  const hold = Array.from({ length: 6 }, () => new Spring(weight.stiffness, weight.damping));
  const back = new Spring(recoil.shoulder.stiffness, recoil.shoulder.damping);
  const rise = new Spring(recoil.muzzle.stiffness, recoil.muzzle.damping);
  const [slew, twist] = [new Spring(recoil.twist.stiffness, recoil.twist.damping), new Spring(recoil.twist.stiffness, recoil.twist.damping)];
  const [headUp, headAside, headRoll] = [0, 1, 2].map(() => new Spring(camera.stiffness, camera.damping)) as [Spring, Spring, Spring];
  // Slow to get going and to stop, as a heavy thing is.
  const [lagYaw, lagPitch, lagRoll] = [new Spring(9.5, 0.62), new Spring(9.5, 0.62), new Spring(7.5, 0.6)];
  const [going, sprinting] = [new Spring(5.5, 0.9), new Spring(8, 0.75)];
  /** Where a movement was cut off, which the next one starts from. */
  let cut: { from: Frame; time: number } | undefined;
  /** When in its movement a called pump began. */
  let began = 0;

  /** The left hand's hold on the wood: where it is wanted, and how far it is on the way, from 0 to 1. */
  let wanted = false;
  let far = 0;
  /** How much longer it keeps the new hold that a shot gave it. */
  let stays = Infinity;
  const shifting = shifts();
  let shift = shifting(0);

  let steps = 0;
  /** How much longer everything is kept still. */
  let stopped = 0;
  const heard: ((moment: Moment) => void)[] = [];
  const say = (moment: Moment) => heard.forEach((each) => each(moment));
  let clock = 0;
  let shot = 0;
  let age = 0;
  /** Where this shot goes off the middle, and its strength. */
  let leans = [0, 0, 1];
  let pace = 0;
  let before: Walker | undefined;
  const player = { speed: 0, yaw: 0, pitch: 0 };
  /** The empty shell in flight: where and how it started, and how long ago. */
  let spent: { from: Vector3; speed: Vector3; turn: Quaternion; spin: Vector3; flown: number } | undefined;

  /** The gun's own part in a movement: how far from where it is held, and turned, and how far lowered. */
  const moving_ = (part: Part, t: number) => {
    const none = { at: new Vector3(), turn: new Quaternion(), lowered: 0 };
    if (part.move === 'hold') return none;
    const clip = part.move;
    const u = timeIn(clip, (t / part.seconds) * lengthOf(clip));
    // A shot's kick is our own: theirs is only taken from the pump on.
    const share = clip === 'fire' ? smooth((t - Math.max(PUMPS.fire.from - 0.2, began)) / 0.18) : 1;
    return {
      at: vectorAt(clip, 'gunAt', u).multiplyScalar(share),
      turn: none.turn.slerp(turnAt(clip, 'gunTurn', u), share),
      // Out of sight at the start of raising, and at the end of lowering.
      lowered: clip === 'raise' ? 1 - smooth(t / (part.seconds * 0.7)) : clip === 'lower' ? smooth((t / part.seconds - 0.25) / 0.75) : 0,
    };
  };

  const gunPose = (part: Part, t: number) => {
    const theirs = moving_(part, t);
    const [x, y, z, pitch, yaw, roll] = data.place.map((v, i) => v + hold[i]!.at + carry.lowered[i]! * theirs.lowered) as [number, number, number, number, number, number];
    const breath = (clock / carry.breath) * Math.PI * 2;
    const moving = going.at;
    const at = new Vector3(
      x + Math.sin(pace * Math.PI * 2) * carry.bobAcross * moving,
      y + Math.sin(breath) * carry.rise - Math.abs(Math.sin(pace * Math.PI * 2)) * carry.bobUp * moving * 2 + carry.bobUp * moving,
      z,
    );
    const turned = turn(
      pitch + Math.sin(breath + 0.7) * carry.nod + lagPitch.at,
      yaw + Math.sin(breath / 2) * carry.drift + lagYaw.at,
      roll + Math.sin(pace * Math.PI * 2) * carry.bobRoll * moving + lagRoll.at + canted(part),
    );
    // Canted, it swings about a line under the hands, as wrists turn it.
    at.add(new Vector3(Math.sin(canted(part) * RADIANS) * life.idle.under, 0, 0));
    at.add(theirs.at);
    turned.premultiply(theirs.turn);
    // The body's own part: into the shoulder and out, and what a free hand leaves the other to carry.
    if (part.move !== 'hold') {
      const clip = part.move;
      const into = (t / part.seconds) * lengthOf(clip);
      at.add(new Vector3(0, track(clip, 'gunUp', into), track(clip, 'gunBack', into)));
      turned.multiply(turn(track(clip, 'gunPitch', into), track(clip, 'gunYaw', into), track(clip, 'gunRoll', into)));
      // Hanging in one hand: no two times quite alike.
      const hangs = track(clip, 'sag', into);
      if (hangs) {
        const next = chances(loaded + 400);
        const some = () => 1 + (next() - 0.5) * 2 * load.sag.vary;
        const way = loaded % 2 ? 1 : -1;
        at.y -= load.sag.drop * some() * hangs;
        turned.multiply(turn(load.sag.pitch * some() * hangs, way * load.sag.yaw * some() * hangs, way * load.sag.roll * some() * hangs));
      }
    }
    // The blow moves it back along its barrel, and turns it about the butt.
    const kicked = new Quaternion().setFromEuler(new Euler(rise.at, slew.at, twist.at, 'YXZ'));
    const pivot = vector(recoil.pivot);
    at.add(pivot.clone().sub(pivot.clone().applyQuaternion(kicked)).applyQuaternion(turned));
    at.add(new Vector3(0, 0, back.at).applyQuaternion(turned));
    return { at, turned: turned.multiply(kicked) };
  };

  const canted = (part: Part) => (part.move === 'hold' && shift.kind === 'cant' ? shift.way * life.idle.cant * bump(shift.age, life.idle.canting) : 0);

  /** How far back the fore-end is, in metres. */
  const pumped = (part: Part, t: number) => (part.move === 'hold' ? 0 : pump.travel * read(part.move, 'pump', timeIn(part.move, (t / part.seconds) * lengthOf(part.move)), true)[0]!);
  /** Where the gun has been of late, which the forearms follow. */
  const been: Vector3[] = [];

  const passed = (t: number, at: number) => t <= at && t + STEP > at;

  /** A tug on the gun: metres a second back, and radians a second muzzle up. */
  const tug = ([push, lift]: number[]) => {
    back.speed += push!;
    rise.speed += lift!;
  };

  let now: Frame;

  function step(): void {
    steps++;
    clock = steps * STEP;
    if (asking) {
      const doing = called ?? parts[index]!;
      if (doing.move !== 'hold' && doing.move !== 'fire') cut = { from: now, time: clock };
      called = { move: 'fire', seconds: LENGTHS.fire };
      // The pump alone starts where the hand takes hold of it, past the shot.
      [within, length] = [asking === 'fire' ? 0 : PUMPS.fire.from - 0.07, LENGTHS.fire];
      began = within;
      asking = undefined;
    }
    const part = called ?? parts[index]!;
    const t = within;
    age += STEP;

    if (part.move === 'fire') {
      if (t === 0) {
        shot++;
        age = 0;
        const next = chances(shot + 40);
        const off = () => (next() - 0.5) * 2;
        leans = [off(), off(), 1 + off() * recoil.spread];
        // The blow is all there at once, so that the very first picture has it.
        back.at += recoil.snap.back * leans[2]!;
        rise.at += recoil.snap.rise * RADIANS * leans[2]!;
        headUp.at += camera.snap * RADIANS * camera.strength;
        back.speed += (recoil.impulse * leans[2]!) / recoil.mass;
        say('fired');
      }
    }

    const pumps = part.move === 'fire' ? PUMPS.fire : part.move === 'raise' ? PUMPS.raise : undefined;
    if (pumps) {
      if (passed(t, pumps.from)) tug(pump.tugs.pull);
      // Each stop is hard enough to be seen in the gun and felt in the head.
      if (passed(t, pumps.back)) {
        tug(pump.tugs.back);
        say('pumpBack');
        headUp.speed += camera.stops[0]! * RADIANS * camera.strength;
      }
      if (passed(t, pumps.home)) {
        tug(pump.tugs.shut);
        say('pumpHome');
        headUp.speed += camera.stops[1]! * RADIANS * camera.strength;
      }
    }

    // Where the gun is wanted, beside what a movement does with it.
    const want = [0, 0, 0, 0, 0, 0];
    const pose = (p: number[], share = 1) => p.forEach((v, i) => (want[i]! += v * share));
    player.speed > carry.sprintSpeed && (part.move === 'hold' || part.move === 'raise') ? sprinting.step(1) : sprinting.step(0);
    pose(carry.sprint, sprinting.at);
    hold.forEach((spring, i) => spring.step(want[i]));

    // The shoulder's push, which also lifts the muzzle and throws the head back.
    const shoulder = recoil.mass * (back.stiffness ** 2 * back.at + 2 * back.damping * back.stiffness * back.speed);
    back.step(0, 0, back.speed < 0 ? recoil.shoulder.return : recoil.shoulder.damping);
    let lift = shoulder * recoil.rise;

    if (part.move === 'loadShell' && passed(t, length * (timeOf('loadShell', load.click) / LENGTHS.loadShell))) {
      tug([-0.35, -0.5]);
      say('shellIn');
    }

    rise.step(0, lift / recoil.inertia, rise.speed < 0 && rise.at > 0 ? recoil.muzzle.return : recoil.muzzle.damping);
    slew.step(0, (shoulder * recoil.side * leans[0]!) / recoil.twistInertia);
    twist.step(0, (shoulder * recoil.side * (0.5 + leans[1]!)) / recoil.twistInertia);
    // Only a shot's blow moves the head: not the pump's tugs.
    const jolt = part.move === 'fire' && t < PUMPS.fire.from ? Math.max(0, shoulder) * camera.strength : 0;
    headUp.step(0, jolt * camera.kick);
    headAside.step(0, jolt * camera.roll * leans[0]!);
    headRoll.step(0, jolt * camera.roll * leans[1]!);

    // Carrying it.
    pace += (player.speed * STEP) / carry.stride;
    going.step(clamp(player.speed / carry.walkSpeed, 0, 1.6));
    const most = (v: number) => clamp(v, -carry.most, carry.most);
    lagYaw.step(most(-player.yaw * carry.lag));
    lagPitch.step(most(-player.pitch * carry.lag));
    lagRoll.step(most(player.yaw * carry.roll));

    regrip(part, t);
    now = frame({ ...part, seconds: length }, t);
    if (cut) {
      // Eased over from where the last movement was left, so that nothing jumps.
      const share = smooth((clock - cut.time) / 0.18);
      if (share < 1) now = blend(cut.from, now, share);
      else cut = undefined;
    }

    // On to what comes next.
    within += STEP;
    if (within >= length - 1e-9) {
      within = 0;
      if (called) {
        if (parts[index]!.move !== 'hold') cut = { from: now, time: clock };
        began = 0;
        // Back to what was being played, from its start.
        called = undefined;
        length = parts[index]!.seconds;
        return;
      }
      index = (index + 1) % parts.length;
      length = parts[index]!.seconds;
      if (parts[index]!.move === 'loadShell') length *= 1 + (chances(++loaded + 90)() - 0.5) * 2 * load.spread;
    }
  }

  /** The left hand changes its hold, only ever while the fore-end is at rest. */
  function regrip(part: Part, t: number): void {
    const { out, back: home, after, keeps } = life.newHold;
    const idle = shift.is;
    shift = shifting(clock);
    if (part.move === 'fire') {
      // Back to its first hold after the blow and before the pull, and on to the other after the push.
      if (passed(t, life.newHold.homeward)) wanted = false;
      if (passed(t, PUMPS.fire.home + after)) [wanted, stays] = [true, keeps];
    } else if (part.move !== 'hold') wanted = false;
    else if (shift.is !== idle && shift.kind === 'hold') [wanted, stays] = [!wanted, Infinity];
    if (pumped(part, t) > 0.0005) return;
    if (wanted && (stays -= STEP) <= 0) wanted = false;
    far = clamp(far + (wanted ? STEP / out : -STEP / home));
  }

  /** This shot's shakes: how far each of the six is off now, from -1 to 1. */
  const shakes = (): number[] => {
    const { seconds, lead, rate } = camera.shake;
    if (shot === 0 || age >= seconds) return [0, 0, 0, 0, 0, 0];
    const dying = (1 - age / seconds) ** 2;
    const next = chances(shot + 130);
    return Array.from({ length: 6 }, () => {
      const [way, size, quick] = [next() < 0.5 ? -1 : 1, 0.6 + next() * 0.4, 0.75 + next() * 0.5];
      return way * size * dying * Math.cos(Math.PI * 2 * rate * quick * Math.max(0, age - lead));
    });
  };

  /** The forefinger draws the trigger as the shot goes, and lets it back. */
  const drawn = (part: Part, t: number) => (part.move !== 'fire' || began > 0 ? 0 : smooth((t + 0.015) / 0.095) * (1 - smooth((t - 0.13) / 0.18)));

  function frame(part: Part, t: number): Frame {
    const { at: gun, turned: gunTurn } = gunPose(part, t);
    const shaken = shakes();
    const force = camera.shake.strength * camera.strength;
    const onGun = (p: Vector3) => p.clone().applyQuaternion(gunTurn).add(gun);
    const back_ = pumped(part, t);
    let hand = onGun(LEFT.at.clone().add(new Vector3(0, 0, back_)));
    let handTurn = gunTurn.clone().multiply(LEFT.turn);
    let thumb = 0;
    let left: Pose = POSES.grip.left;
    let right: Pose = POSES.grip.right;
    let touch = true;
    const [lead, rightLead] = [new Vector3(), new Vector3()];
    let shell = new Vector3();
    let shellTurn = gunTurn.clone();
    let shellSeen = false;

    let [give, rightGive] = [0, 0];
    const view = new Vector3();
    // The elbows follow the gun a moment late.
    been.push(gun.clone());
    if (been.length > Math.round(life.elbow.follow * data.rate) + 1) been.shift();
    const trail = been[0]!.clone().sub(gun);
    const rightTrail = trail.clone();
    let lifts = unlifted();
    const onWood = LEFT.at.clone();
    const woodTurn = LEFT.turn.clone();

    if (part.move !== 'hold') {
      const clip = part.move;
      /** How far into the movement as it is played, and into its own time in hand-moves.json. */
      const into = (t / part.seconds) * lengthOf(clip);
      const u = timeIn(clip, into);
      const holds = read(clip, 'held', u, true)[0]!;
      const loads = clip.startsWith('load');
      const at = vectorAt(clip, 'leftAt', u);
      at.z += back_ * holds;
      at.y -= track(clip, 'handDown', into);
      handTurn = gunTurn.clone().multiply(turnAt(clip, 'leftTurn', u));
      // Fingers come last, a moment after the wrist.
      // Not at the port, where they must be where the gun is at that moment.
      const late = clip === 'loadShell' ? u : timeIn(clip, into - life.fingersLast * (1 - holds) ** 3);
      // Taken over a short while, so that no finger snaps as it leaves the wood or comes to it.
      const over = [-3, -2, -1, 0, 1, 2, 3].map((k) => read(clip, 'leftFingers', Math.max(0, late + (clip === 'loadShell' ? 0 : k * 0.008)), true));
      left = holds === 1 ? POSES.grip.left : held(posed(over[0]!.map((_, i) => over.reduce((sum, each) => sum + each[i]!, 0) / over.length)));
      right = held(posed(read(clip, 'rightFingers', late, true)));
      // The shell gone, the forefinger and thumb fold: after the push, and on the way back.
      const folds =
        clip === 'loadShell' ? smooth((u - load.click) / life.fold.seconds) * (1 - smooth((u - secondsOf(clip) + life.fold.open) / (life.fold.open - 0.02)))
        : clip === 'loadEnd' ? smooth(into / life.fold.seconds) * (1 - smooth((into - 0.04) / life.fold.back))
        : 0;
      if (folds > 0) for (const name of ['thumb', 'index'] as const) left = { ...left, [name]: left[name].map((v, i) => v + (life.fold.pose[name][i]! - v) * folds) };
      lead.copy(vectorAt(clip, 'leftElbow', u));
      rightLead.copy(vectorAt(clip, 'rightElbow', u));
      // A hand on its way somewhere is led by its elbow.
      if (holds > 0) {
        const [was, turned] = [at.clone(), turnAt(clip, 'leftTurn', u)];
        const moved = turned.clone();
        newHold(was, moved, far);
        at.lerp(was, holds);
        handTurn = gunTurn.clone().multiply(turned.slerp(moved, holds));
      }
      if (loads) trail.add(vectorAt(clip, 'leftAt', timeIn(clip, into + life.elbow.lead)).sub(vectorAt(clip, 'leftAt', u)).applyQuaternion(gunTurn));
      lifts = fingersIn(clip, into, clip === 'loadShell' ? loaded : 0);
      give = track(clip, 'giveLeft', into) * RADIANS;
      rightGive = track(clip, 'giveRight', into) * RADIANS;
      view.set(track(clip, 'viewPitch', into), track(clip, 'viewYaw', into), 0).multiplyScalar(RADIANS);
      touch = holds > 0.999;
      // No two shells go the same way: off on the way to the port and back from it, and true at both ends.
      const stray = new Vector3();
      if (clip === 'loadShell') {
        const next = chances(loaded + 200);
        const some = () => (next() - 0.5) * 2;
        const share = u / secondsOf(clip);
        for (const [from, to, twists] of [[0, 0.3, 0.18], [0.62, 1, 0.82]] as const) {
          const bump = share > from && share < to ? Math.sin((Math.PI * (share - from)) / (to - from)) ** 2 : 0;
          const [off, twisted] = [new Vector3(some(), some(), some()), turn(some() * load.vary[1]!, some() * load.vary[1]!, some() * load.vary[1]!)];
          // The wrist only turns while the hand is well clear, near the pouch.
          const clear = from === 0 ? share < twists : share > twists;
          if (clear) handTurn.multiply(new Quaternion().slerp(twisted, Math.sin((Math.PI * (from === 0 ? share : 1 - share)) / (from === 0 ? twists : 1 - twists)) ** 2));
          // Only ever further from the gun, which is above it and to its right.
          if (bump) stray.set(-Math.abs(off.x), -Math.abs(off.y), off.z).multiplyScalar(load.vary[0]! * bump);
        }
        shell = onGun(vectorAt(clip, 'shellAt', u).add(stray));
        const seating = turnAt(clip, 'shellTurn', u);
        // Held, it lies in the hand as ours does there; it comes true to the tube as it goes in.
        shellTurn = handTurn.clone().multiply(shellIn('shell').turn).slerp(gunTurn.clone().multiply(seating), smooth((u - 0.17) / 0.17));
        shellSeen = u < load.click;
        thumb = smooth((u - 0.2) / 0.16) * (1 - smooth((u - load.click) / 0.1));
        touch = u < 0.08 || u > secondsOf(clip) - 0.08 || (u > 0.17 && u < load.click + 0.04);
      }
      hand = onGun(at.add(stray));
    }
    if (part.move === 'hold') {
      newHold(onWood, woodTurn, far);
      onWood.z += back_;
      hand = onGun(onWood);
      handTurn = gunTurn.clone().multiply(woodTurn);
      if (shift.kind === 'thumb') lifts.right.thumb = life.idle.thumb * bump(shift.age, life.idle.thumbing);
    }
    // The fingers loosen as the hand goes, and close on the wood again.
    const going_ = Math.sin(Math.PI * far) ** 2;
    for (const [name, degrees] of Object.entries(life.newHold.fingers)) lifts.left[name as Finger] = Math.max(lifts.left[name as Finger], degrees * going_);
    trail.clampLength(0, life.elbow.most);
    rightTrail.clampLength(0, life.elbow.most);
    const pulled = drawing(drawn(part, t));
    left = lifted('left', left, lifts.left);
    right = lifted('right', { ...right, index: pulled.index }, lifts.right);
    const breath = life.breathing.degrees * RADIANS * Math.sin((Math.PI * 2 * clock) / life.breathing.seconds);
    give += breath;
    rightGive += breath;

    // The empty shell flies on its own once it is out.
    if (spent) spent.flown += STEP;
    if (part.move === 'fire' && passed(t, PUMPS.fire.from + (PUMPS.fire.back - PUMPS.fire.from) * eject.at)) {
      const next = chances(shot + 70);
      const vary = () => 0.85 + next() * 0.3;
      spent = {
        from: onGun(vector(eject.port)),
        speed: new Vector3(eject.velocity[0]! * vary(), eject.velocity[1]! * vary(), eject.velocity[2]! * vary()).applyQuaternion(gunTurn),
        turn: gunTurn.clone(),
        spin: new Vector3(eject.spin[0]! * vary(), eject.spin[1]! * vary(), eject.spin[2]! * vary()),
        flown: 0,
      };
    }
    const flown = spent?.flown ?? 0;
    const flying = spent !== undefined && flown < eject.seen;
    return {
      gun,
      gunTurn,
      pump: back_,
      trigger: pulled.back,
      regrip: far,
      hand,
      handTurn,
      thumb,
      touch,
      lead,
      rightLead,
      give,
      rightGive,
      trail,
      rightTrail,
      fingers: { left, right },
      rightWrist: onGun(RIGHT.at.clone()),
      rightTurn: gunTurn.clone().multiply(RIGHT.turn),
      shell,
      shellTurn,
      shellSeen,
      spent: flying ? spent!.from.clone().addScaledVector(spent!.speed, flown).add(new Vector3(0, (-eject.gravity / 2) * flown * flown, 0)) : new Vector3(),
      spentTurn: flying ? spent!.turn.clone().multiply(new Quaternion().setFromAxisAngle(spent!.spin.clone().normalize(), spent!.spin.length() * flown)) : new Quaternion(),
      spentSeen: flying,
      camera: new Vector3(headUp.at, headAside.at, headRoll.at).add(view).add(vector(camera.shake.angle.map((most, i) => most * shaken[i]! * force * RADIANS))),
      shake: vector(camera.shake.place.map((most, i) => most * shaken[i + 3]! * force)),
      back: back.at,
      shot,
      age,
      move: part.move,
    };
  }

  step();
  let previous = now!;
  let time = 0;
  return {
    fire: () => void (asking = 'fire'),
    pump: () => void (asking = 'pump'),
    hold: (seconds) => void (stopped += seconds),
    listen: (listener) => void heard.push(listener),
    advance(seconds, walker) {
      if (before && seconds > 0) {
        const gone = Math.hypot(walker.x - before.x, walker.z - before.z) / seconds;
        // Being set down somewhere else is not walking there.
        player.speed = gone > 12 ? 0 : gone;
        const turned = Math.atan2(Math.sin(walker.yaw - before.yaw), Math.cos(walker.yaw - before.yaw));
        player.yaw = gone > 12 ? 0 : turned / seconds / RADIANS;
        player.pitch = gone > 12 ? 0 : (walker.pitch - before.pitch) / seconds / RADIANS;
      }
      before = { ...walker };
      const kept = Math.min(stopped, seconds);
      stopped -= kept;
      time += seconds - kept;
      const want = time * data.rate + 1;
      while (steps < want - 1e-6) {
        previous = now;
        step();
      }
      return blend(previous, now, clamp(1 - (steps - want)));
    },
  };
}

/**
 * What ?weapon asks for, as createMotion takes it, or with a moment as
 * fire:0.04, held that many seconds into its first fire, raise or load.
 */
export function playing(asked: string): Motion {
  const [name = '', moment] = asked.split(':');
  const motion = createMotion(name);
  if (moment === undefined) return motion;
  const parts = sequence(name);
  const starts = parts.findIndex((p) => p.move === name || (name === 'load' && p.move === 'loadStart'));
  const before = parts.slice(0, Math.max(0, starts)).reduce((sum, p) => sum + p.seconds, 0);
  let held: Frame | undefined;
  return { ...motion, advance: (_, walker) => (held ??= motion.advance(before + Number(moment), walker)) };
}

/** Where the elbow is between a shoulder and a wrist, pushed out towards one side. */
export function elbow(shoulder: Vector3, wrist: Vector3, out: Vector3): Vector3 {
  const along = wrist.clone().sub(shoulder);
  const { fore, upper } = arms;
  const far = clamp(along.length(), Math.abs(upper - fore) + 0.001, upper + fore - 0.001);
  along.normalize();
  const reach = (upper * upper - fore * fore + far * far) / (2 * far);
  const aside = out.clone().addScaledVector(along, -out.dot(along)).normalize();
  return shoulder.clone().addScaledVector(along, reach).addScaledVector(aside, Math.sqrt(Math.max(0, upper * upper - reach * reach)));
}

/** A shoulder, from the eyes, when the gun is that far back. */
export const shoulder = (side: 'left' | 'right', back: number) => vector(arms[side].shoulder).add(new Vector3(0, 0, back * arms[side].gives));

const { bend, aside } = arms.wrist;

/** How far a forearm that runs this way bends the wrist of a hand turned so, as a share of as far as it goes. */
export function strain(side: 'left' | 'right', turned: Quaternion, forearm: Vector3): { share: number; most: number; along: Vector3 } {
  const along = forearmOf(side).applyQuaternion(turned);
  const behind = new Vector3(0, 1, 0).applyQuaternion(turned);
  behind.addScaledVector(along, -behind.dot(along)).normalize();
  // How far it may go towards where the forearm is: more forward and back than sideways.
  const out = forearm.clone().addScaledVector(along, -forearm.dot(along)).normalize();
  const flat = out.dot(behind);
  const most = RADIANS / Math.sqrt((flat / bend) ** 2 + (1 - flat * flat) / aside ** 2);
  return { share: along.angleTo(forearm) / most, most, along };
}

/**
 * How the end of a glove's knit cuff is turned: with the hand, then bent at the
 * wrist to run the forearm's way, so that the cuff never twists against the glove.
 */
export function cuff(side: 'left' | 'right', turned: Quaternion, forearm: Vector3, into = new Quaternion()): Quaternion {
  const straight = forearmOf(side).applyQuaternion(turned);
  return into.setFromUnitVectors(straight, forearm.clone().normalize()).multiply(turned);
}

/**
 * The elbow and shoulder end of an arm whose hand is here and turned so. The
 * hand stays where it is put: the elbow swings, and the shoulder follows, as far
 * as it takes for the wrist to bend no further than a wrist does.
 */
export function arm(side: 'left' | 'right', wrist: Vector3, turned: Quaternion, back: number, lead?: Vector3, give = 0, trail?: Vector3): { elbow: Vector3; top: Vector3 } {
  const at = shoulder(side, back);
  const out = vector(arms[side].out);
  if (lead) out.add(lead);
  let way = elbow(at, wrist, out).sub(wrist).normalize();
  if (trail) way.multiplyScalar(arms.fore).add(trail).normalize();
  // A wrist that gives back leaves its forearm on the palm's side.
  if (give) {
    const palm = new Vector3(0, -1, 0).applyQuaternion(turned);
    way.applyAxisAngle(way.clone().cross(palm).normalize(), give);
  }
  const { share, most, along } = strain(side, turned, way);
  if (share > 1) way = along.clone().applyAxisAngle(along.clone().cross(way).normalize(), most);
  const bent = way.multiplyScalar(arms.fore).add(wrist);
  return { elbow: bent, top: at.sub(bent).setLength(arms.upper).add(bent) };
}
