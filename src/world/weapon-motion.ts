// How the shotgun, the hands and the head move. Nothing here is drawn, so that
// tests can run it. The gun is a weight on springs: a shot gives it a blow, and
// every change of hold has to get it moving and stop it again. It is stepped at a
// fixed rate, so it looks the same however fast pictures are drawn. It has a
// random of its own that nothing in the simulation reads, and it never touches
// where the player aims: the head's jump is only added to what is seen.
import { Euler, Quaternion, Vector3 } from 'three';
import data from '../data/weapon.json' with { type: 'json' };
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
  /** How the knuckles, the fingers' outer joints and the thumb are turned in the hand. */
  fingers: Fingers;
  rightWrist: Vector3;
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
  handTurn: a.handTurn.clone().slerp(b.handTurn, t),
  thumb: a.thumb + (b.thumb - a.thumb) * t,
  fingers: {
    curl: a.fingers.curl.clone().slerp(b.fingers.curl, t),
    tips: a.fingers.tips.clone().slerp(b.fingers.tips, t),
    thumb: a.fingers.thumb.clone().slerp(b.fingers.thumb, t),
  },
  rightWrist: mix(a.rightWrist, b.rightWrist, t),
  shell: a.shellSeen ? mix(a.shell, b.shell, t) : b.shell,
  shellTurn: a.shellTurn.clone().slerp(b.shellTurn, t),
  spent: a.spentSeen ? mix(a.spent, b.spent, t) : b.spent,
  spentTurn: a.spentSeen ? a.spentTurn.clone().slerp(b.spentTurn, t) : b.spentTurn,
  camera: mix(a.camera, b.camera, t),
  shake: mix(a.shake, b.shake, t),
  back: a.back + (b.back - a.back) * t,
});

export interface Fingers {
  curl: Quaternion;
  tips: Quaternion;
  thumb: Quaternion;
}

/**
 * The left hand's fingers: open is how far they have let go of the wood, ready
 * how far the thumb is set to push a shell, and press how hard it does, each
 * from 0 to 1. All nought is the grip, as the hand is made.
 */
export function fingers(open: number, ready: number, press: number): Fingers {
  const thumb = turn(0, 0, load.open.thumb * open).slerp(turn(load.thumbTurn[0]!, load.thumbTurn[1]!, load.thumbTurn[2]!), ready);
  return { curl: turn(0, 0, -load.open.curl * open), tips: turn(0, 0, -load.open.tips * open), thumb: thumb.premultiply(turn(load.press * press, 0, 0)) };
}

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
    if (part.move === 'loadStart' || part.move === 'loadShell' || (part.move === 'loadEnd' && t < length * 0.35)) pose(load.pose);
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

  function frame(part: Part, t: number): Frame {
    const { at: gun, turned: gunTurn } = gunPose();
    const shaken = shakes();
    const force = camera.shake.strength * camera.strength;
    const onGun = (p: Vector3) => p.clone().applyQuaternion(gunTurn).add(gun);
    const back_ = part.move === 'fire' ? pumped(t) : 0;
    const grip = onGun(vector(arms.wristLeft).add(new Vector3(0, 0, back_)));
    let hand = grip;
    let handTurn = gunTurn.clone();
    let thumb = 0;
    let [open, ready] = [0, 0];
    let shell = new Vector3();
    let shellTurn = gunTurn.clone();
    let shellSeen = false;

    if (part.move === 'loadStart' || part.move === 'loadShell' || part.move === 'loadEnd') {
      const u = t / length;
      const loads = turn(load.handTurn[0]!, load.handTurn[1]!, load.handTurn[2]!);
      const turnedHand = gunTurn.clone().multiply(loads);
      const between = (from: number, to: number) => smooth((u - from) / (to - from));
      /** How the hand is turned with the gun held still in front. */
      const atRest = turn(data.place[3]!, data.place[4]!, data.place[5]!);
      /**
       * The hand's turn: rest is how far it has stopped going round with the gun
       * for how the gun is held at rest, and set how far it is turned to load.
       */
      const turnedBy = (rest: number, set: number) => gunTurn.clone().slerp(atRest, rest).multiply(new Quaternion().slerp(loads, set));
      /** The thumb's end from the wrist, in the hand's own directions. */
      const tip = (press: number) => {
        const pivot = vector(arms.thumb);
        return vector(arms.tip).sub(pivot).applyQuaternion(fingers(1, 1, press).thumb).add(pivot).sub(vector(arms.wristLeft));
      };
      /** Where the wrist is when the thumb's end is at this place on the gun. */
      const holding = (place: Vector3, press = 0) => onGun(place.clone()).sub(tip(press).applyQuaternion(turnedHand));
      const pouch = vector(load.pouch);
      // Clear of the wood, before the hand goes anywhere.
      const off = onGun(vector(arms.wristLeft).add(vector(load.off)));
      if (part.move === 'loadStart') {
        const [clear, clearBy, away, rest, restBy, set, setBy] = load.leave as [number, number, number, number, number, number, number];
        open = between(0, clear);
        ready = between(set, setBy);
        hand = mix(mix(grip, off, between(0.05, clearBy)), pouch, between(away, 1));
        handTurn = turnedBy(between(rest, restBy) * (1 - between(set, setBy)), between(set, setBy));
      } else if (part.move === 'loadEnd') {
        const [shut, near, onto, rest, restBy, held, heldBy] = load.back as [number, number, number, number, number, number, number];
        open = 1 - between(shut, 0.98);
        ready = 1 - between(0, near);
        hand = mix(mix(pouch, off, between(0, near)), grip, between(onto, 0.9));
        // Eased less sharply than the rest, so that the hand never spins.
        const gently = (from: number, to: number) => ((x) => x * x * (3 - 2 * x))(clamp((u - from) / (to - from)));
        handTurn = turnedBy(between(rest, restBy) * (1 - between(held, heldBy)), 1 - gently(rest, heldBy));
      } else {
        [open, ready] = [1, 1];
        handTurn = turnedHand;
        /** Where the shell lies from the thumb's end while it is carried there. */
        const lies = vector(load.shell).applyQuaternion(gunTurn);
        let carried: Vector3 | undefined;
        if (u < load.grab) hand = pouch.clone().add(new Vector3(0, -0.02 * Math.sin((Math.PI * u) / load.grab), 0));
        else if (u < load.below) hand = mix(pouch, holding(vector(load.under)), between(load.grab, load.below));
        else if (u < load.enter) hand = holding(mix(vector(load.under), vector(load.port), between(load.below, load.enter)));
        else if (u < load.click) {
          // Slowly against the spring, and then quickly past the catch.
          const v = clamp((u - load.enter) / (load.pushed - load.enter));
          const gone = v < 0.68 ? 0.55 * smooth(v / 0.68) : 0.55 + 0.45 * intoStop((v - 0.68) / 0.32);
          thumb = smooth(v);
          hand = holding(mix(vector(load.port), vector(load.seated), gone), thumb);
          // The shell runs on ahead of the thumb, up into the tube.
          carried = mix(onGun(vector(load.port).add(vector(load.shell))), onGun(vector(load.shellSeated)), gone);
        } else {
          thumb = 1 - between(load.click, 0.95);
          // Away for the next, by way of under the port, to come clear of the gun.
          // Eased less sharply than the rest: it is the longest quick way the hand goes.
          const gone = clamp((u - load.click) / (1 - load.click));
          const share = gone * gone * (3 - 2 * gone);
          const by = holding(vector(load.under));
          hand = mix(mix(holding(vector(load.seated), 1), by, share), mix(by, pouch, share), share);
        }
        shellSeen = u >= load.grab && u < load.pushed;
        shell = carried ?? tip(thumb).applyQuaternion(turnedHand).add(hand).add(lies);
        // Nose first, and level with the gun once it is at the port.
        shellTurn = gunTurn.clone().multiply(turn(30 * (1 - between(load.below, load.enter)) + 9 * between(load.below, load.enter), 0, 0));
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
      fingers: fingers(open, ready, thumb),
      rightWrist: onGun(vector(arms.wristRight)),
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
  const along = vector(arms.wrist[side].along).normalize().applyQuaternion(turned);
  const behind = vector(arms.wrist[side].back).applyQuaternion(turned);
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
  const straight = vector(data.arms.wrist[side].along).normalize().applyQuaternion(turned);
  return into.setFromUnitVectors(straight, forearm.clone().normalize()).multiply(turned);
}

/**
 * The elbow and shoulder end of an arm whose hand is here and turned so. The
 * hand stays where it is put: the elbow swings, and the shoulder follows, as far
 * as it takes for the wrist to bend no further than a wrist does.
 */
export function arm(side: 'left' | 'right', wrist: Vector3, turned: Quaternion, back: number): { elbow: Vector3; top: Vector3 } {
  const at = shoulder(side, back);
  let way = elbow(at, wrist, vector(arms[side].out)).sub(wrist).normalize();
  const { share, most, along } = strain(side, turned, way);
  if (share > 1) way = along.clone().applyAxisAngle(along.clone().cross(way).normalize(), most);
  const bent = way.multiplyScalar(arms.fore).add(wrist);
  return { elbow: bent, top: at.sub(bent).setLength(arms.upper).add(bent) };
}
