// Where every bone of the weapon is, for art/grip_check.py and the pictures of
// the hands: at each sixtieth of a second of each movement, or in each pose.
//   node art/grip_frames.ts > frames.json
//   node art/grip_frames.ts poses > poses.json
import { Quaternion, Vector3 } from 'three';
import { secondsOf } from '../src/world/hand-moves.ts';
import { FINGERS, POSES, type Pose, type Side, gripOf, turns } from '../src/world/hands.ts';
import { type Frame, arm, createMotion, cuff } from '../src/world/weapon-motion.ts';
import data from '../src/data/weapon.json' with { type: 'json' };
import hands from '../src/data/hands.json' with { type: 'json' };

const still = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
const pose = (at: Vector3, turned: Quaternion) => [...at.toArray(), ...turned.toArray()];
/** An arm's half, which runs from one point to another, as weapon.ts lays it. */
const lay = (from: Vector3, to: Vector3) => pose(from, new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), to.clone().sub(from).normalize()));

/** Each finger joint's turn, under the names the model gives its bones. */
function joints(side: Side, of: Pose) {
  const end = side === 'left' ? 'L' : 'R';
  return Object.fromEntries(FINGERS.flatMap((name) => turns(side, name, of[name]).map((turned, i) => [`${name}${end}${i + 1}`, turned.toArray()])));
}

function bones(frame: Frame) {
  const left = arm('left', frame.hand, frame.handTurn, frame.back, frame.lead, frame.give, frame.trail);
  const right = arm('right', frame.rightWrist, frame.rightTurn, frame.back, frame.rightLead, frame.rightGive, frame.rightTrail);
  return {
    move: frame.move,
    gun: pose(frame.gun, frame.gunTurn),
    pump: frame.pump,
    handL: pose(frame.hand, frame.handTurn),
    handR: pose(frame.rightWrist, frame.rightTurn),
    ...joints('left', frame.fingers.left),
    ...joints('right', frame.fingers.right),
    foreL: lay(frame.hand, left.elbow),
    upperL: lay(left.elbow, left.top),
    foreR: lay(frame.rightWrist, right.elbow),
    upperR: lay(right.elbow, right.top),
    cuffL: pose(frame.hand, cuff('left', frame.handTurn, left.elbow.clone().sub(frame.hand))),
    cuffR: pose(frame.rightWrist, cuff('right', frame.rightTurn, right.elbow.clone().sub(frame.rightWrist))),
    ...(frame.shellSeen ? { shell: pose(frame.shell, frame.shellTurn) } : {}),
  };
}

function film(asked: string, from: number, seconds: number, call?: 'fire' | 'pump') {
  const motion = createMotion(asked);
  if (from) motion.advance(from, still);
  if (call) motion[call]();
  return Array.from({ length: Math.round(seconds * 60) }, () => bones(motion.advance(1 / 60, still)));
}

/**
 * The hands held still in each pose, each where the player would see it: on the
 * fore-end, just off it, at the port with a shell, and hanging.
 */
function posed() {
  const rest = createMotion('hold').advance(0, still);
  const loading = createMotion('load');
  loading.advance(0.6 + secondsOf('loadStart') + data.load.click, still);
  const at = loading.advance(0, still);
  const on = (frame: Frame, v: Vector3) => v.clone().applyQuaternion(frame.gunTurn).add(frame.gun);
  const grip = gripOf('left');
  const one = (frame: Frame, of: Pose, where: { at: Vector3; turn: Quaternion }, shell?: { at: number[]; turn: number[] }) => {
    const hand = on(frame, where.at);
    const handTurn = frame.gunTurn.clone().multiply(where.turn);
    const shown = shell && {
      shellSeen: true,
      shell: new Vector3(...(shell.at as [number, number, number])).applyQuaternion(handTurn).add(hand),
      shellTurn: handTurn.clone().multiply(new Quaternion(...(shell.turn as [number, number, number, number]))),
    };
    const made = { ...frame, lead: new Vector3(), rightLead: new Vector3(), fingers: { left: of, right: POSES.grip.right }, hand, handTurn, shellSeen: false, ...shown };
    return { ...bones(made), ...(shell ? { shell: pose(made.shell, made.shellTurn) } : {}) };
  };
  const moved = (from: { at: Vector3; turn: Quaternion }, x: number, y: number, z: number) => ({ at: from.at.clone().add(new Vector3(x, y, z)), turn: from.turn });
  const hand = hands.poses.push.hand;
  const push = { at: new Vector3(...(hand.at as [number, number, number])), turn: new Quaternion(...(hand.turn as [number, number, number, number])) };
  return {
    grip: one(rest, POSES.grip.left, grip),
    open: one(rest, POSES.open, moved(grip, -0.03, -0.045, 0.02)),
    shell: one(at, POSES.shell, moved(push, -0.02, -0.06, 0.02), hands.poses.shell.shell),
    push: one(at, POSES.push, push, hands.poses.push.shell),
    relaxed: one(rest, POSES.relaxed, moved(grip, -0.05, -0.08, 0.05)),
    pull: one(rest, POSES.grip.left, grip),
  };
}

if (process.argv[2] === 'poses') console.log(JSON.stringify(posed()));
else {
  const loading = film('load', 0.6, secondsOf('loadStart') + data.load.shells * secondsOf('loadShell') * (1 + data.load.spread) + secondsOf('loadEnd'));
  console.log(
    JSON.stringify({
      raise: film('raise', 0, 0.7),
      lower: film('lower', 0.6, secondsOf('lower')),
      hold: film('hold', 0.5, 0.2),
      fire: film('hold', 0.5, 0.95, 'fire'),
      pump: film('hold', 0.5, 0.7, 'pump'),
      loadStart: loading.filter((f) => f.move === 'loadStart'),
      loadShell: loading.filter((f) => f.move === 'loadShell'),
      loadEnd: loading.filter((f) => f.move === 'loadEnd'),
    }),
  );
}
