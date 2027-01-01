import { Vector3 } from 'three';
import { expect, test } from 'vitest';
import data from '../../src/data/weapon.json' with { type: 'json' };
import { type Frame, type Moment, arm, createMotion, playing, shoulder, strain } from '../../src/world/weapon-motion.ts';
import { newHold } from '../../src/world/weapon-life.ts';
import { FINGERS, POSES, gripOf } from '../../src/world/hands.ts';
import { chances, flashAt, lightAt } from '../../src/world/weapon-shot.ts';
import type { Walker } from '../../src/world/walker.ts';

const still: Walker = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };

/** The pictures of so many seconds of ?weapon, at a rate. */
function film(asked: string, seconds: number, rate = 60, walker = (_: number) => still): Frame[] {
  const motion = createMotion(asked);
  return Array.from({ length: Math.round(seconds * rate) }, (_, i) => motion.advance(1 / rate, walker((i + 1) / rate)));
}

/** A shot called for after half a second's rest, and the second that follows it. */
function shotAt(rate: number): Frame[] {
  const motion = createMotion('hold');
  for (let i = 0; i < rate / 2; i++) motion.advance(1 / rate, still);
  motion.fire();
  return Array.from({ length: rate }, () => motion.advance(1 / rate, still));
}

const degrees = (radians: number) => (radians * 180) / Math.PI;
/** How far the muzzle points above level. */
const up = (frame: Frame) => degrees(Math.asin(new Vector3(0, 0, -1).applyQuaternion(frame.gunTurn).y));

test('a shot kicks the same at 30 and at 120 pictures a second', () => {
  const [slow, fast] = [shotAt(30), shotAt(120)];
  slow.forEach((frame, i) => {
    const same = fast[i * 4 + 3]!;
    expect(frame.gun.distanceTo(same.gun), `gun at ${i}`).toBeLessThan(1e-6);
    expect(frame.gunTurn.angleTo(same.gunTurn), `muzzle at ${i}`).toBeLessThan(1e-4);
    expect(frame.camera.distanceTo(same.camera), `head at ${i}`).toBeLessThan(1e-6);
    expect(frame.shake.distanceTo(same.shake), `shake at ${i}`).toBeLessThan(1e-6);
    expect(frame.pump, `pump at ${i}`).toBeCloseTo(same.pump, 6);
  });
});

test('the gun goes back first, then the muzzle climbs, dips past where it was and comes to rest', () => {
  const frames = shotAt(240);
  const rest = frames.at(-1)!;
  const first = shotAt(60)[0]!;
  // All of the blow is in the first picture.
  expect(first.gun.z - rest.gun.z).toBeGreaterThan(0.04);
  const peak = (of: (frame: Frame) => number) => frames.reduce((best, f, i) => (of(f) > of(frames[best]!) ? i : best), 0) / 240;
  const back = peak((f) => f.gun.z);
  const climb = peak(up);
  expect(back).toBeLessThan(0.07);
  expect(climb).toBeGreaterThan(back + 0.04);
  expect(climb).toBeLessThan(0.2);
  expect(Math.max(...frames.map(up)) - up(rest)).toBeGreaterThan(8);
  expect(Math.min(...frames.map(up)) - up(rest)).toBeLessThan(-0.5);
});

test("the head's jolt is over in a quarter of a second, and no shot moves the aim", () => {
  const walker = { x: 1, y: 0, z: 2, yaw: 0.4, pitch: -0.1 };
  const motion = createMotion('hold');
  motion.advance(0.5, walker);
  motion.fire();
  const frames = Array.from({ length: 90 }, () => motion.advance(1 / 60, walker));
  expect(degrees(frames[0]!.camera.x)).toBeGreaterThan(1.5);
  expect(Math.abs(degrees(frames[15]!.camera.x))).toBeLessThan(0.25);
  expect(Math.abs(degrees(frames.at(-1)!.camera.x))).toBeLessThan(0.02);
  expect(walker).toEqual({ x: 1, y: 0, z: 2, yaw: 0.4, pitch: -0.1 });
});

test('a shot shakes the view hardest in its first picture, and leaves it exactly where it was', () => {
  for (const rate of [30, 60]) {
    const frames = shotAt(rate);
    const far = frames.map((f) => f.shake.length());
    expect(far[0]).toBeGreaterThan(0.008);
    expect(far[0]).toBe(Math.max(...far));
    for (const frame of frames.slice(Math.ceil(data.camera.shake.seconds * rate) + 1)) expect(frame.shake.length()).toBe(0);
    expect(Math.abs(frames.at(-1)!.camera.x) + Math.abs(frames.at(-1)!.camera.z)).toBeLessThan(1e-4);
  }
  const peak = Math.max(...shotAt(240).map((f) => degrees(f.camera.x)));
  expect(peak).toBeGreaterThan(3);
  expect(peak).toBeLessThan(4.2);
});

test('no two shots are quite the same, and the same shot is every time', () => {
  const two = (): Frame[] => {
    const motion = createMotion('hold');
    return [0, 1].map(() => {
      motion.advance(2, still);
      motion.fire();
      return motion.advance(0.1, still);
    });
  };
  const [a, b] = two();
  expect(a!.gunTurn.angleTo(b!.gunTurn)).toBeGreaterThan(0.002);
  expect(two()[1]!.gunTurn.toArray()).toEqual(b!.gunTurn.toArray());
  expect(a!.shake.distanceTo(b!.shake)).toBeGreaterThan(0.0005);
});

test('the pump can be worked from outside with no shot', () => {
  const motion = createMotion('hold');
  motion.advance(0.5, still);
  motion.pump();
  const frames = Array.from({ length: 60 }, () => motion.advance(1 / 60, still));
  expect(Math.max(...frames.map((f) => f.pump))).toBeCloseTo(data.pump.travel, 3);
  expect(frames.at(-1)!.shot).toBe(0);
});

test('others hear each moment once, in order', () => {
  const motion = createMotion('hold');
  const heard: Moment[] = [];
  motion.listen((moment) => heard.push(moment));
  motion.advance(0.5, still);
  motion.fire();
  motion.advance(1, still);
  expect(heard).toEqual(['fired', 'pumpBack', 'pumpHome']);
  const loading = createMotion('load');
  let shells = 0;
  loading.listen((moment) => void (shells += moment === 'shellIn' ? 1 : 0));
  loading.advance(4.1, still);
  expect(shells).toBe(data.load.shells);
});

test('held for a moment, the gun stops dead and then goes on as if it had not', () => {
  const [plain, held] = [createMotion('hold'), createMotion('hold')];
  for (const motion of [plain, held]) {
    motion.advance(0.5, still);
    motion.fire();
    motion.advance(0.1, still);
  }
  const before = held.advance(0, still);
  held.hold(0.05);
  expect(held.advance(0.05, still).gun.toArray()).toEqual(before.gun.toArray());
  expect(held.advance(0.1, still).gun.distanceTo(plain.advance(0.1, still).gun)).toBeLessThan(1e-9);
});

const grip = gripOf('left');

/** Every movement, a sixtieth of a second at a time: all of ?weapon, and a shot and the pump called for. */
function everything(): Frame[][] {
  const called = (name: 'fire' | 'pump') => {
    const motion = createMotion('hold');
    motion.advance(0.5, still);
    motion[name]();
    return Array.from({ length: 60 }, () => motion.advance(1 / 60, still));
  };
  return [film('', 9.5), called('fire'), called('pump'), film('load', 4.5)];
}

const loading = (frame: Frame) => frame.move === 'loadStart' || frame.move === 'loadShell' || frame.move === 'loadEnd';
/** The arms of one picture, as weapon.ts lays them. */
const arms = (frame: Frame) =>
  (
    [
      ['left', frame.hand, frame.handTurn],
      ['right', frame.rightWrist, frame.rightTurn],
    ] as const
  ).map(([side, wrist, turned]) => ({ side, wrist, turned, ...arm(side, wrist, turned, frame.back, side === 'left' ? frame.lead : frame.rightLead, side === 'left' ? frame.give : frame.rightGive, side === 'left' ? frame.trail : frame.rightTrail) }));

test('the left hand stays on the fore-end whenever it holds it, rolling and sliding no more than a hand does', () => {
  for (const frames of everything()) {
    frames.forEach((frame, i) => {
      // Loading, it has hold at the very start of the first movement and the very end of the last.
      if (loading(frame)) return;
      // The hold it has: its first, or so far on the way to the other, slid and rolled on the wood.
      const [at, turned] = [grip.at.clone(), grip.turn.clone()];
      newHold(at, turned, frame.regrip);
      const on = at.add(new Vector3(0, 0, frame.pump)).applyQuaternion(frame.gunTurn).add(frame.gun);
      // 6 mm off the wood to move, and 5 mm along it.
      expect(frame.hand.distanceTo(on), `${frame.move} place at ${i}`).toBeLessThan(0.012);
      expect(degrees(frame.handTurn.angleTo(frame.gunTurn.clone().multiply(turned))), `${frame.move} turn at ${i}`).toBeLessThan(6.5);
      // Its fingers lift and close again, and never press further than the grip does.
      for (const name of FINGERS)
        frame.fingers.left[name].forEach((angle, k) => {
          // The thumb's first and a long finger's last are the way across, which is not a bend.
          const held = POSES.grip.left[name][k]!;
          if (name !== 'thumb' && k === 3) expect(angle).toBeCloseTo(held, 6);
          else {
            expect(angle, `${frame.move} ${name} ${k} at ${i}`).toBeLessThan(held + 1e-6);
            expect(angle, `${frame.move} ${name} ${k} at ${i}`).toBeGreaterThan(held - 30);
          }
        });
    });
  }
});

test('the left hand changes its hold only while the fore-end is at rest, and slides 1.5 to 2.5 cm', () => {
  for (const frames of [...everything(), film('double', 3), film('hold', 25)]) {
    frames.slice(1).forEach((b, i) => {
      if (Math.min(frames[i]!.pump, b.pump) > 0.001) expect(Math.abs(b.regrip - frames[i]!.regrip), `${b.move} at ${i}`).toBeLessThan(1e-9);
    });
  }
  const [at, turned] = [grip.at.clone(), grip.turn.clone()];
  newHold(at, turned, 1);
  expect(Math.abs(at.z - grip.at.z)).toBeGreaterThan(0.015);
  expect(Math.abs(at.z - grip.at.z)).toBeLessThan(0.025);
  expect(degrees(turned.angleTo(grip.turn))).toBeGreaterThan(6);
  expect(degrees(turned.angleTo(grip.turn))).toBeLessThan(11);
});

test('neither wrist bends further than a wrist does', () => {
  for (const frames of everything()) {
    frames.forEach((frame, i) => {
      for (const { side, wrist, turned, elbow } of arms(frame)) {
        expect(strain(side, turned, elbow.clone().sub(wrist).normalize()).share, `${side} in ${frame.move} at ${i}`).toBeLessThan(1.001);
      }
    });
  }
});

test('nothing jumps from one picture to the next, but for the blow of a shot', () => {
  for (const frames of everything()) {
    frames.slice(1).forEach((b, i) => {
      const a = frames[i]!;
      const where = `${b.move} at ${i}`;
      // Metres a second. A hand going for a shell is quick.
      // The second picture of a shot is still the blow.
      const blow = b.move === 'fire' && b.age < 0.05;
      const most = blow ? 9 : 5;
      for (const name of ['gun', 'hand', 'rightWrist'] as const) expect(a[name].distanceTo(b[name]) * 60, `${name}, ${where}`).toBeLessThan(most);
      arms(b).forEach((arm, n) => {
        const was = arms(a)[n]!;
        expect(was.elbow.distanceTo(arm.elbow) * 60, `${arm.side} elbow, ${where}`).toBeLessThan(most);
        expect(was.top.distanceTo(arm.top) * 60, `${arm.side} shoulder, ${where}`).toBeLessThan(most);
      });
      expect(degrees(a.gunTurn.angleTo(b.gunTurn)) * 60, `turn, ${where}`).toBeLessThan(600);
      expect(degrees(a.handTurn.angleTo(b.handTurn)) * 60, `hand's turn, ${where}`).toBeLessThan(900);
      for (const side of ['left', 'right'] as const)
        for (const name of FINGERS) b.fingers[side][name].forEach((v, n) => expect(Math.abs(v - a.fingers[side][name][n]!) * 60, `${side} ${name} ${n}, ${where}`).toBeLessThan(600));
      expect(Math.abs(a.pump - b.pump) * 60).toBeLessThan(2);
    });
  }
});

test('both arms stay bent, with the elbows below the view and the shoulders near their place', () => {
  const tall = Math.tan((data.fieldOfView * Math.PI) / 360);
  for (const frames of everything()) {
    frames.forEach((frame, i) => {
      for (const { side, wrist, elbow, top } of arms(frame)) {
        const where = `${side} in ${frame.move} at ${i}`;
        const angle = degrees(top.clone().sub(elbow).angleTo(wrist.clone().sub(elbow)));
        expect(angle, where).toBeGreaterThan(30);
        // An arm reaching out may be all but straight, but never folded back on itself.
        expect(angle, where).toBeLessThan(179);
        expect(top.distanceTo(shoulder(side, frame.back)), where).toBeLessThan(0.25);
        // Behind the eyes is out of sight too.
        if (elbow.z < -0.05) expect(elbow.y / (-elbow.z * tall), where).toBeLessThan(-0.95);
      }
    });
  }
});

test('walking bobs the gun, turning makes it trail and sprinting lowers it', () => {
  const rest = film('hold', 2).at(-1)!;
  const walking = film('hold', 2, 60, (t) => ({ ...still, z: -3 * t }));
  const heights = walking.slice(30).map((f) => f.gun.y);
  expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.01);
  // Turning left, the muzzle is left behind to the right.
  const turning = film('hold', 1, 60, (t) => ({ ...still, yaw: 2 * t })).at(-1)!;
  expect(new Vector3(0, 0, -1).applyQuaternion(turning.gunTurn).x).toBeGreaterThan(new Vector3(0, 0, -1).applyQuaternion(rest.gunTurn).x + 0.05);
  const sprinting = film('hold', 1, 60, (t) => ({ ...still, z: -5 * t })).at(-1)!;
  expect(up(sprinting)).toBeLessThan(up(rest) - 10);
});

test('a shell is only seen in the hand while loading, and thrown out while firing', () => {
  const frames = film('', 9);
  expect([...new Set(frames.filter((f) => f.shellSeen).map((f) => f.move))]).toEqual(['loadShell']);
  expect([...new Set(frames.filter((f) => f.spentSeen).map((f) => f.move))]).toContain('fire');
  expect(frames.some((f) => f.thumb > 0.8)).toBe(true);
});

test('the address holds a movement at a moment', () => {
  const motion = playing('fire:0.04');
  const first = motion.advance(0.1, still);
  expect(first.move).toBe('fire');
  expect(first.age).toBeCloseTo(0.04, 2);
  expect(motion.advance(5, still)).toEqual(first);
});

test('a flash is gone in under a tenth of a second, and no two are alike', () => {
  expect(flashAt(0)).toBe(1);
  expect(flashAt(2 / 30)).toBe(0);
  expect(lightAt(0)).toBe(1);
  expect(lightAt(0.1)).toBe(0);
  const draws = (shot: number) => Array.from({ length: 6 }, chances(shot));
  expect(draws(1)).toEqual(draws(1));
  expect(draws(1)).not.toEqual(draws(2));
});
