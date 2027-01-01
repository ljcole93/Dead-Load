// Where a right hand holding a shotgun's stock belongs, by things that can be
// seen: for hands-moving.test.ts and art/hand_seat.ts.
import { Vector3 } from 'three';
import { type Pose, joints } from '../../src/world/hands.ts';
import { type Frame, arm } from '../../src/world/weapon-motion.ts';

/** The rear end of the trigger guard, and the front face of the trigger: see art/weapon.py. */
export const GUARD_REAR = -0.034;
export const TRIGGER = new Vector3(0, -0.05, -0.0752);

/** The points of a finger in the gun's own directions, for a hand so placed. */
export function fingerAt(name: 'thumb' | 'index' | 'middle' | 'ring' | 'little', pose: Pose, at: Vector3, turn: import('three').Quaternion): Vector3[] {
  return joints('right', pose, name).map((p) => p.applyQuaternion(turn).add(at));
}

/**
 * Where the right forearm leaves a phone's view from the eyes, 55 degrees high and
 * 1280 by 590: across and up, each from -1 to 1. Undefined if it never does.
 */
export function leaves(frame: Frame): { across: number; up: number } | undefined {
  const { elbow } = arm('right', frame.rightWrist, frame.rightTurn, frame.back);
  const tall = Math.tan((55 / 2) * (Math.PI / 180));
  const seen = (p: Vector3) => ({ across: p.x / (-p.z * tall * (1280 / 590)), up: p.y / (-p.z * tall) });
  for (let i = 0; i <= 200; i++) {
    const p = frame.rightWrist.clone().lerp(elbow, i / 200);
    if (p.z > -0.02) return undefined;
    const at = seen(p);
    if (Math.abs(at.across) >= 1 || Math.abs(at.up) >= 1) return at;
  }
  return undefined;
}
