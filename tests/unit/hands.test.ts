import { expect, test } from 'vitest';
import data from '../../src/data/hands.json' with { type: 'json' };
import { FINGERS, POSES, type Pose, type Side, joints } from '../../src/world/hands.ts';

const poses: [string, Side, Pose][] = [
  ['grip', 'left', POSES.grip.left],
  ['open', 'left', POSES.open],
  ['relaxed', 'left', POSES.relaxed],
  ['shell', 'left', POSES.shell],
  ['push', 'left', POSES.push],
  ['grip', 'right', POSES.grip.right],
  ['pull', 'right', POSES.pull],
];

test.each(poses)('in the %s pose every joint of the %s hand is inside what it can do', (_, __, pose) => {
  for (const name of FINGERS) {
    const limits = name === 'thumb' ? data.limits.thumb : data.limits.finger;
    pose[name].forEach((angle, i) => {
      expect(angle, `${name} ${i}`).toBeGreaterThanOrEqual(limits[i]![0]!);
      expect(angle, `${name} ${i}`).toBeLessThanOrEqual(limits[i]![1]!);
    });
  }
});

test('a finger only turns at its joints: each of its lengths is the same in every pose', () => {
  for (const side of ['left', 'right'] as const) {
    const made = FINGERS.map((name) => joints(side, POSES.grip[side], name));
    for (const [pose, of, angles] of poses) {
      if (of !== side) continue;
      FINGERS.forEach((name, f) => {
        const now = joints(side, angles, name);
        // The knuckle is part of the palm, which keeps its shape.
        expect(now[0]!.distanceTo(made[f]![0]!), `${pose} ${side} ${name} knuckle`).toBeLessThan(1e-9);
        for (let i = 0; i < 3; i++) expect(now[i + 1]!.distanceTo(now[i]!), `${pose} ${side} ${name} length ${i}`).toBeCloseTo(made[f]![i + 1]!.distanceTo(made[f]![i]!), 6);
      });
    }
  }
});

test("a finger's end comes towards the palm as it closes", () => {
  for (const side of ['left', 'right'] as const) {
    const straight = Object.fromEntries(FINGERS.map((name) => [name, [0, 0, 0, 0]])) as Pose;
    for (const name of FINGERS.slice(1)) {
      const open = joints(side, straight, name)[3]!;
      const shut = joints(side, { ...straight, [name]: [40, 50, 30, 0] }, name)[3]!;
      // The palm faces down the hand's own y.
      expect(shut.y, `${side} ${name}`).toBeLessThan(open.y - 0.02);
    }
  }
});
