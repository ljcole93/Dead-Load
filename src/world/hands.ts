// The hands as skeletons: a pose is a set of joint angles, and this is where it
// puts each joint. The same sums as art/hand_rig.py, which fits the grips.
// Nothing here is drawn, so that tests can run it.
import { Quaternion, Vector3 } from 'three';
import data from '../data/hands.json' with { type: 'json' };
import rig from '../data/hand-rig.json' with { type: 'json' };

export type Side = 'left' | 'right';
export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'little'] as const;
export type Finger = (typeof FINGERS)[number];
/** Degrees. See src/data/hands.json for what each number is. */
export type Pose = Record<Finger, number[]>;

const RADIANS = Math.PI / 180;
const vector = (v: readonly number[]) => new Vector3(v[0], v[1], v[2]);
const about = (axis: number[], degrees: number) => new Quaternion().setFromAxisAngle(vector(axis).normalize(), degrees * RADIANS);

interface Rigged {
  joints: number[][];
  rest: number[];
}
interface Thumb extends Rigged {
  swing: number[];
  lift: number[];
  own: number[];
  twist: number;
  bend: number[][];
}
interface Long extends Rigged {
  bend: number[];
  side: number[];
}
const fingerOf = (side: Side, name: Finger) => rig[side].fingers[name] as Rigged;

/** Each of a finger's three joints' own turn, from MakeHuman's hand at rest. */
export function turns(side: Side, name: Finger, angles: number[]): Quaternion[] {
  if (name === 'thumb') {
    const thumb = rig[side].fingers.thumb as Thumb;
    const [swing, lift, mcp, ip] = angles as [number, number, number, number];
    const root = about(thumb.swing, swing).multiply(about(thumb.lift, lift)).multiply(about(thumb.own, thumb.twist * swing));
    return [root, about(thumb.bend[0]!, mcp - thumb.rest[0]!), about(thumb.bend[1]!, ip - thumb.rest[1]!)];
  }
  const finger = rig[side].fingers[name] as Long;
  const [knuckle, middle, end, aside] = angles as [number, number, number, number];
  return [
    about(finger.side, aside).multiply(about(finger.bend, knuckle - finger.rest[0]!)),
    about(finger.bend, middle - finger.rest[1]!),
    about(finger.bend, end - finger.rest[2]!),
  ];
}

/** A finger's three joints and its end, from the wrist, in the hand's own directions. */
export function joints(side: Side, pose: Pose, name: Finger): Vector3[] {
  const points = fingerOf(side, name).joints.map(vector);
  const own = turns(side, name, pose[name]);
  const turned = new Quaternion();
  const out = [points[0]!.clone()];
  for (let i = 0; i < 3; i++) {
    turned.multiply(own[i]!);
    out.push(points[i + 1]!.clone().sub(points[i]!).applyQuaternion(turned).add(out[i]!));
  }
  return out;
}

/** Part way from one pose to another. */
export function between(a: Pose, b: Pose, t: number): Pose {
  return Object.fromEntries(FINGERS.map((name) => [name, a[name].map((v, i) => v + (b[name][i]! - v) * t)])) as Pose;
}

/** Each angle kept within what the joint can do. */
export function held(pose: Pose): Pose {
  return Object.fromEntries(
    FINGERS.map((name) => {
      const limits = name === 'thumb' ? data.limits.thumb : data.limits.finger;
      return [name, pose[name].map((v, i) => Math.min(limits[i]![1]!, Math.max(limits[i]![0]!, v)))];
    }),
  ) as Pose;
}

/** Where the wrist is on the gun, and how the hand is turned, when it holds it. */
export function gripOf(side: Side): { at: Vector3; turn: Quaternion } {
  const { at, turn } = data[side].grip;
  return { at: vector(at), turn: new Quaternion(turn[0], turn[1], turn[2], turn[3]).normalize() };
}

const placed = ({ at, turn }: { at: number[]; turn: number[] }) => ({ at: vector(at), turn: new Quaternion(turn[0], turn[1], turn[2], turn[3]).normalize() });

/** Where the left wrist is on the gun, and how turned, as its thumb starts a shell up the tube. */
export const pushOf = () => placed(data.poses.push.hand);

/** Where a shell lies in the left hand: held in the fingers, or with the thumb behind it. */
export const shellIn = (how: 'shell' | 'push') => placed(data.poses[how].shell);

/** The way the forearm runs from a straight wrist, in the hand's own directions. */
export const forearmOf = (side: Side) => vector(rig[side].forearm).normalize();

export const POSES = {
  grip: { left: data.left.grip.pose as Pose, right: data.right.grip.pose as Pose },
  open: data.poses.open as Pose,
  relaxed: data.poses.relaxed as Pose,
  shell: data.poses.shell.pose as Pose,
  push: data.poses.push.pose as Pose,
  pull: data.right.pull as Pose,
};
