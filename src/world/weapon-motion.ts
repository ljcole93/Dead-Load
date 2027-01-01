// How the shotgun, the hands and the head move. Nothing here is drawn, so that
// tests can run it. The gun is a weight on springs: a shot gives it a blow, and
// every change of hold has to get it moving and stop it again. It is stepped at a
// fixed rate, so it looks the same however fast pictures are drawn. It has a
// random of its own that nothing in the simulation reads, and it never touches
// where the player aims: the head's jump is only added to what is seen.
import { Euler, Quaternion, Vector3 } from 'three';
import data from '../data/weapon.json' with { type: 'json' };
import { FINGERS, POSES, type Pose, between, forearmOf, gripOf, held, pushOf, shellIn } from './hands.ts';
import { type Key, type TurnKey, along, turning } from './hand-path.ts';
import { chances } from './weapon-shot.ts';
import type { Walker } from './walker.ts';

/** Moments that others can listen for: sound, and what a shot does, come later. */
export type Moment = 'fired' | 'pumpBack' | 'pumpHome' | 'shellIn';
export type Move = 'raise' | 'hold' | 'fire' | 'loadStart' | 'loadShell' | 'loadEnd';
export const MOVES: Move[] = ['raise', 'hold', 'fire', 'loadStart', 'loadShell', 'loadEnd'];

const RADIANS = Math.PI / 180;
const { recoil, camera, pump, eject, load, carry, arms, weight } = data;
const STEP = 1 / data.rate;

const vector = (v: readonly number[]) => new Vector3(v[0], v[1], v[2]);
const turn = (pitch: number, yaw: number, roll: number) => new Quaternion().setFromEuler(new Euler(pitch * RADIANS, yaw * RADIANS, roll * RADIANS, 'YXZ'));
/** How much of a wrist's bend a hand in the air uses. */
const EASY = 0.75;
const clamp = (x: number, low = 0, high = 1) => Math.min(high, Math.max(low, x));
/** From 0 to 1, gently away and gently there. */
const smooth = (x: number) => clamp(x) ** 3 * (10 - 15 * clamp(x) + 6 * clamp(x) ** 2);
/** From 0 to 1, gathering speed into a stop. */
const intoStop = (x: number) => (2 - clamp(x)) * clamp(x) ** 2;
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
  /** The left wrist, and how that hand is turned. */
  hand: Vector3;
  handTurn: Quaternion;
  /** How far the thumb presses, from 0 to 1. */
  thumb: number;
  /** Whether the left hand is on something: the wood, a shell to take, the catch. It only comes to rest then. */
  touch: boolean;
  /** Which way the left elbow is drawn on, ahead of the wrist. */
  lead: Vector3;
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
  hand: mix(a.hand, b.hand, t),
  lead: mix(a.lead, b.lead, t),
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

const [LEFT, RIGHT, PUSH] = [gripOf('left'), gripOf('right'), pushOf()];

/** The left hand's ways of holding itself through a load: see data.load.fingers. */
const SHAPES: Record<string, Pose> = (() => {
  const { open, relaxed, shell, push } = POSES;
  const grip = POSES.grip.left;
  const thumbed = (pose: Pose, more: number[]): Pose => held({ ...pose, thumb: pose.thumb.map((v, i) => v + more[i]!) });
  return {
    grip,
    leaving: between(grip, open, 0.55),
    open,
    relaxed,
    reaching: between(relaxed, shell, 0.35),
    shell,
    rolling: between(shell, push, 0.55),
    set: thumbed(push, [0, load.press * 0.6, -load.press, -load.press]),
    pressed: thumbed(push, [load.press, 0, 0, 0]),
    slipped: thumbed(between(push, relaxed, 0.45), [load.press, load.press, 0, 0]),
    closing: between(open, grip, 0.55),
  };
})();
const flat = (pose: Pose) => FINGERS.flatMap((name) => pose[name]);
const posed = (v: number[]): Pose => Object.fromEntries(FINGERS.map((name, i) => [name, v.slice(i * 4, i * 4 + 4)])) as Pose;

interface Part {
  move: Move;
  seconds: number;
}

const LENGTHS: Record<Move, number> = { ...data.moves, loadStart: load.startSeconds, loadShell: load.seconds, loadEnd: load.endSeconds };

/** What is asked for, over and over: see playing. */
function sequence(name: string): Part[] {
  const part = (move: Move): Part => ({ move, seconds: LENGTHS[move] });
  const loading = [part('loadStart'), ...Array.from({ length: load.shells }, () => part('loadShell')), part('loadEnd')];
  if (name === 'raise') return [part('raise'), part('hold')];
  if (name === 'hold') return [part('hold')];
  if (name === 'fire') return [{ move: 'hold', seconds: 0.6 }, part('fire')];
  if (name === 'load' || name.startsWith('load')) return [{ move: 'hold', seconds: 0.6 }, ...loading, { move: 'hold', seconds: 0.6 }];
  return [part('raise'), part('hold'), part('fire'), { move: 'hold', seconds: 0.5 }, part('fire'), { move: 'hold', seconds: 0.7 }, ...loading];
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
 * about with it), fire or load play that over and over.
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

  const hold = Array.from({ length: 6 }, (_, i) => new Spring(weight.stiffness, weight.damping, parts[0]!.move === 'raise' ? carry.lowered[i]! : 0));
  const back = new Spring(recoil.shoulder.stiffness, recoil.shoulder.damping);
  const rise = new Spring(recoil.muzzle.stiffness, recoil.muzzle.damping);
  const [slew, twist] = [new Spring(recoil.twist.stiffness, recoil.twist.damping), new Spring(recoil.twist.stiffness, recoil.twist.damping)];
  const [headUp, headAside, headRoll] = [0, 1, 2].map(() => new Spring(camera.stiffness, camera.damping)) as [Spring, Spring, Spring];
  // Slow to get going and to stop, as a heavy thing is.
  const [lagYaw, lagPitch, lagRoll] = [new Spring(9.5, 0.62), new Spring(9.5, 0.62), new Spring(7.5, 0.6)];
  const [going, sprinting] = [new Spring(5.5, 0.9), new Spring(8, 0.75)];
  const sag = new Spring(14, 0.55);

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

  const gunPose = () => {
    const [x, y, z, pitch, yaw, roll] = data.place.map((v, i) => v + hold[i]!.at) as [number, number, number, number, number, number];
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
      roll + Math.sin(pace * Math.PI * 2) * carry.bobRoll * moving + lagRoll.at,
    );
    // The blow moves it back along its barrel, and turns it about the butt.
    const kicked = new Quaternion().setFromEuler(new Euler(rise.at, slew.at, twist.at, 'YXZ'));
    const pivot = vector(recoil.pivot);
    at.add(pivot.clone().sub(pivot.clone().applyQuaternion(kicked)).applyQuaternion(turned));
    at.add(new Vector3(0, 0, back.at).applyQuaternion(turned));
    return { at, turned: turned.multiply(kicked) };
  };

  /** How far back the fore-end is, a time after the shot. */
  const pumped = (t: number) => {
    const shut = pump.from + pump.back + pump.wait;
    return pump.travel * (t < shut ? intoStop((t - pump.from) / pump.back) : 1 - intoStop((t - shut) / pump.forward));
  };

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
      called = { move: 'fire', seconds: LENGTHS.fire };
      // The pump alone starts where the hand takes hold of it, past the shot.
      [within, length] = [asking === 'fire' ? 0 : pump.from - 0.07, LENGTHS.fire];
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
      if (passed(t, pump.from)) tug(pump.tugs.pull);
      // Each stop is hard enough to be seen in the gun and felt in the head.
      if (passed(t, pump.from + pump.back)) {
        tug(pump.tugs.back);
        say('pumpBack');
        headUp.speed += camera.stops[0]! * RADIANS * camera.strength;
      }
      if (passed(t, pump.from + pump.back + pump.wait + pump.forward)) {
        tug(pump.tugs.shut);
        say('pumpHome');
        headUp.speed += camera.stops[1]! * RADIANS * camera.strength;
      }
    }

    // Where the hands want the gun.
    const want = [0, 0, 0, 0, 0, 0];
    const pose = (p: number[], share = 1) => p.forEach((v, i) => (want[i]! += v * share));
    if (part.move === 'fire' && t > pump.from - 0.07 && t < pump.from + pump.back + pump.wait + pump.forward * 0.6) pose(pump.pose);
    if ((part.move === 'loadStart' && t > length * 0.22) || part.move === 'loadShell' || (part.move === 'loadEnd' && t < length * 0.35)) pose(load.pose);
    // The gun sags as the left hand leaves it, and is late coming back.
    const off = part.move === 'loadShell' || (part.move === 'loadStart' && t > length * 0.3) || (part.move === 'loadEnd' && t < length * 0.75);
    sag.step(off ? 1 : 0);
    want[1]! -= load.sag[0]! * sag.at;
    want[3]! -= load.sag[1]! * sag.at;
    player.speed > carry.sprintSpeed && (part.move === 'hold' || part.move === 'raise') ? sprinting.step(1) : sprinting.step(0);
    pose(carry.sprint, sprinting.at);
    hold.forEach((spring, i) => spring.step(want[i]));

    // The shoulder's push, which also lifts the muzzle and throws the head back.
    const shoulder = recoil.mass * (back.stiffness ** 2 * back.at + 2 * back.damping * back.stiffness * back.speed);
    back.step(0, 0, back.speed < 0 ? recoil.shoulder.return : recoil.shoulder.damping);
    let lift = shoulder * recoil.rise;
    let twisting = 0;

    // A shell is pushed against the tube's spring, which rocks the gun.
    const pushing = part.move === 'loadShell' ? (t / length - load.enter) / (load.pushed - load.enter) : -1;
    if (pushing > 0 && pushing <= 1) {
      const force = load.push * (0.35 + 0.65 * pushing) * smooth(pushing * 4);
      lift += force * load.lever;
      twisting += force * recoil.side;
    }
    if (part.move === 'loadShell' && passed(t, length * load.click)) {
      tug([-0.35, -0.5]);
      say('shellIn');
    }

    rise.step(0, lift / recoil.inertia, rise.speed < 0 && rise.at > 0 ? recoil.muzzle.return : recoil.muzzle.damping);
    slew.step(0, (shoulder * recoil.side * leans[0]!) / recoil.twistInertia);
    twist.step(0, (shoulder * recoil.side * (0.5 + leans[1]!) + twisting) / recoil.twistInertia);
    // Only a shot's blow moves the head: not the pump's tugs.
    const jolt = part.move === 'fire' && t < pump.from ? Math.max(0, shoulder) * camera.strength : 0;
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

    now = frame(part, t);

    // On to what comes next.
    within += STEP;
    if (within >= length - 1e-9) {
      within = 0;
      if (called) {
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

  /** The right hand: its forefinger draws the trigger as the shot goes, and lets it back. */
  const trigger = (part: Part, t: number): Pose => {
    if (part.move !== 'fire') return POSES.grip.right;
    return between(POSES.grip.right, POSES.pull, smooth((t + 0.02) / 0.055) * (1 - smooth((t - 0.1) / 0.14)));
  };

  function frame(part: Part, t: number): Frame {
    const { at: gun, turned: gunTurn } = gunPose();
    const shaken = shakes();
    const force = camera.shake.strength * camera.strength;
    const onGun = (p: Vector3) => p.clone().applyQuaternion(gunTurn).add(gun);
    const back_ = part.move === 'fire' ? pumped(t) : 0;
    const grip = onGun(LEFT.at.clone().add(new Vector3(0, 0, back_)));
    let hand = grip;
    let handTurn = gunTurn.clone().multiply(LEFT.turn);
    let thumb = 0;
    let left: Pose = POSES.grip.left;
    let touch = true;
    const lead = new Vector3();
    let shell = new Vector3();
    let shellTurn = gunTurn.clone();
    let shellSeen = false;

    // As the pump comes back the left elbow drops past the ribs: it does not swing out.
    if (part.move === 'fire') lead.copy(vector(arms.left.pumping)).multiplyScalar(back_ / pump.travel);

    if (part.move === 'loadStart' || part.move === 'loadShell' || part.move === 'loadEnd') {
      const u = t / length;
      const { paths, grab, enter, pushed, click } = load;
      /** No two shells quite the same: how far this one's way is off. */
      const next = chances(loaded + 200);
      const some = () => (next() - 0.5) * 2;
      const stray = [0, 1].map(() => new Vector3(some(), some(), some()).multiplyScalar(paths.vary[0]!));
      const twisted = [0, 1].map(() => turn(some() * paths.vary[1]!, some() * paths.vary[1]!, some() * paths.vary[1]!));
      const pouch = vector(load.pouch);
      const dipped = pouch.clone().add(new Vector3(0.004, -0.018, -0.006));
      /** How the hand is turned with the gun held still in front, and there to push. */
      const atRest = turn(data.place[3]!, data.place[4]!, data.place[5]!);
      const pushTurn = gunTurn.clone().multiply(PUSH.turn);
      const resting = atRest.clone().multiply(PUSH.turn);
      const roll = (share: number) => new Quaternion().setFromAxisAngle(forearmOf('left'), paths.roll * share * RADIANS);
      const pushAt = (share: number) => onGun(PUSH.at.clone().addScaledVector(vector(paths.seated), share));
      // Below as the player sees it, whichever way the gun has rolled.
      const off = onGun(LEFT.at.clone()).add(vector(paths.off));
      const far = onGun(LEFT.at.clone()).add(vector(paths.far));
      const clear = onGun(LEFT.at.clone().add(vector(paths.clear)));
      const by = (from: number[], stray_: Vector3) => onGun(PUSH.at.clone().add(vector(from)).add(stray_));

      /** Turned as asked, but no further than lets the arm come to it from where it hangs, with the wrist at ease. */
      const eased = (turned: Quaternion, wrist: Vector3) => {
        const way = elbow(shoulder('left', back.at), wrist, vector(arms.left.out)).sub(wrist).normalize();
        const { share, along: runs } = strain('left', turned, way);
        if (share <= EASY) return turned;
        return new Quaternion().setFromUnitVectors(runs, way).slerp(new Quaternion(), EASY / share).multiply(turned);
      };

      const where: Key[] = [];
      const turns: TurnKey[] = [];
      const shapes: Key[] = [];
      const go = (at: number, to: Vector3, stop = false) => where.push({ t: at, v: to.toArray(), stop });
      const face = (at: number, to: Quaternion, stop = false) => turns.push({ t: at, turn: to, stop });
      const shape = (at: number, name: string, stop = false) => shapes.push({ t: at, v: flat(SHAPES[name]!), stop });

      if (part.move === 'loadStart') {
        go(0, grip, true);
        go(0.3, clear);
        go(0.55, off);
        go(1, pouch, true);
        face(0, gunTurn.clone().multiply(LEFT.turn), true);
        face(0.3, gunTurn.clone().multiply(LEFT.turn));
        face(0.72, eased(gunTurn.clone().multiply(LEFT.turn).slerp(resting, 0.35), off));
        face(1, eased(resting.clone().multiply(roll(1)), pouch), true);
        // The fingers last: still opening when the wrist has gone.
        shape(0, 'grip', true);
        shape(0.2, 'leaving');
        shape(0.46, 'open');
        shape(0.78, 'relaxed');
        shape(1, 'reaching');
        touch = u < 0.12;
      } else if (part.move === 'loadEnd') {
        go(0, pouch, true);
        go(0.34, far.clone().add(stray[0]!));
        go(0.55, off);
        go(0.72, clear);
        go(0.88, grip, true);
        go(1, grip, true);
        face(0, eased(resting.clone().multiply(roll(1)), pouch), true);
        face(0.3, eased(gunTurn.clone().multiply(LEFT.turn).slerp(resting, 0.25), off));
        face(0.74, gunTurn.clone().multiply(LEFT.turn));
        face(0.9, gunTurn.clone().multiply(LEFT.turn), true);
        face(1, gunTurn.clone().multiply(LEFT.turn), true);
        shape(0, 'reaching');
        shape(0.24, 'relaxed');
        shape(0.55, 'open');
        shape(0.82, 'closing');
        shape(0.97, 'grip', true);
        shape(1, 'grip', true);
        touch = u >= 0.87;
      } else {
        go(0, pouch, true);
        go(grab, dipped);
        go(enter * 0.66, by(paths.under, stray[0]!));
        go(enter * 0.88, by(paths.near, stray[0]!.clone().multiplyScalar(0.2)));
        go(enter, pushAt(0));
        go((enter + pushed) / 2, pushAt(0.45));
        go(pushed, pushAt(1), true);
        go(click, pushAt(1), true);
        // Out again down and to the left as the player sees it, never up.
        const out = (from: number[], stray_: Vector3) => onGun(PUSH.at.clone()).add(vector(from)).add(stray_);
        go(click + 0.3 * (1 - click), out(paths.leave, stray[1]!.clone().multiplyScalar(0.2)));
        go(click + 0.66 * (1 - click), out(paths.away, stray[1]!.clone().multiply(new Vector3(1, 0.5, 1))));
        go(1, pouch, true);
        const down = eased(resting.clone().multiply(roll(1)), pouch);
        face(0, down, true);
        face(grab + 0.03, down.clone().multiply(twisted[0]!));
        face(enter * 0.7, eased(pushTurn.clone().multiply(roll(0.6)).multiply(twisted[1]!), by(paths.under, stray[0]!)));
        face(enter + 0.02, pushTurn);
        face(pushed, pushTurn, true);
        face(click + 0.66 * (1 - click), eased(pushTurn.clone().slerp(resting, 0.5).multiply(roll(0.4)), onGun(PUSH.at.clone()).add(vector(paths.away))));
        face(1, down, true);
        shape(0, 'reaching');
        shape(grab + 0.04, 'shell');
        shape(enter * 0.55, 'shell');
        shape(enter * 0.8, 'rolling');
        shape(enter, 'set');
        shape(pushed, 'pressed', true);
        shape(click, 'pressed');
        shape(click + 0.5 * (1 - click), 'slipped');
        shape(1, 'reaching');
        touch = u <= grab || (u >= pushed - 0.03 && u <= click + 0.02);
      }
      hand = new Vector3(...(along(where, u) as [number, number, number]));
      handTurn = turning(turns, u);
      left = held(posed(along(shapes, u, true)));
      // The elbow goes first: it is drawn towards where the wrist will be.
      const ahead = new Vector3(...(along(where, u + 0.07 / length) as [number, number, number]));
      lead.copy(ahead.sub(hand)).multiplyScalar(paths.lead).clampLength(0, 0.3);

      if (part.move === 'loadShell') {
        const press = clamp((u - enter) / (pushed - enter));
        thumb = u < click ? smooth(press) : 1 - smooth((u - click) / 0.12);
        const [held_, set] = [shellIn('shell'), shellIn('push')];
        // Rolled round in the fingers on the way, from between them to the front of the thumb.
        const rolled = smooth((u - enter * 0.5) / (enter * 0.5));
        const lies = mix(held_.at, set.at, rolled);
        const turned = held_.turn.clone().slerp(set.turn, rolled);
        shell = lies.applyQuaternion(handTurn).add(hand);
        shellTurn = handTurn.clone().multiply(turned);
        if (u > enter) {
          // Now it goes on ahead of the thumb, up into the tube.
          const port = set.at.clone().applyQuaternion(PUSH.turn).add(PUSH.at);
          const gone = press < 0.68 ? 0.55 * smooth(press / 0.68) : 0.55 + 0.45 * intoStop((press - 0.68) / 0.32);
          const settle = smooth((u - enter) / 0.05);
          shell = mix(shell, onGun(mix(port, vector(load.shellSeated), gone)), settle);
          shellTurn.slerp(gunTurn.clone().multiply(turn(9, 0, 0)), smooth(press));
        }
        shellSeen = u >= grab && u < pushed;
      }
    }

    // The empty shell flies on its own once it is out.
    if (spent) spent.flown += STEP;
    if (part.move === 'fire' && passed(t, pump.from + pump.back * eject.at)) {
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
      hand,
      handTurn,
      thumb,
      touch,
      lead,
      fingers: { left, right: trigger(part, t) },
      rightWrist: onGun(RIGHT.at.clone()),
      rightTurn: gunTurn.clone().multiply(RIGHT.turn),
      shell,
      shellTurn,
      shellSeen,
      spent: flying ? spent!.from.clone().addScaledVector(spent!.speed, flown).add(new Vector3(0, (-eject.gravity / 2) * flown * flown, 0)) : new Vector3(),
      spentTurn: flying ? spent!.turn.clone().multiply(new Quaternion().setFromAxisAngle(spent!.spin.clone().normalize(), spent!.spin.length() * flown)) : new Quaternion(),
      spentSeen: flying,
      camera: new Vector3(headUp.at, headAside.at, headRoll.at).add(vector(camera.shake.angle.map((most, i) => most * shaken[i]! * force * RADIANS))),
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
export function arm(side: 'left' | 'right', wrist: Vector3, turned: Quaternion, back: number, lead?: Vector3): { elbow: Vector3; top: Vector3 } {
  const at = shoulder(side, back);
  const out = vector(arms[side].out);
  if (lead) out.add(lead);
  let way = elbow(at, wrist, out).sub(wrist).normalize();
  const { share, most, along } = strain(side, turned, way);
  if (share > 1) way = along.clone().applyAxisAngle(along.clone().cross(way).normalize(), most);
  const bent = way.multiplyScalar(arms.fore).add(wrist);
  return { elbow: bent, top: at.sub(bent).setLength(arms.upper).add(bent) };
}
