// Where every bone of the weapon is at each sixtieth of a second of each
// movement, for art/grip_check.py:  node art/grip_frames.ts > frames.json
import { Quaternion, Vector3 } from 'three';
import { type Frame, arm, createMotion, cuff } from '../src/world/weapon-motion.ts';
import data from '../src/data/weapon.json' with { type: 'json' };

const still = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
const pose = (at: Vector3, turned: Quaternion) => [...at.toArray(), ...turned.toArray()];
/** An arm's half, which runs from one point to another, as weapon.ts lays it. */
const lay = (from: Vector3, to: Vector3) => pose(from, new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), to.clone().sub(from).normalize()));

function bones(frame: Frame) {
  const left = arm('left', frame.hand, frame.handTurn, frame.back);
  const right = arm('right', frame.rightWrist, frame.gunTurn, frame.back);
  return {
    move: frame.move,
    gun: pose(frame.gun, frame.gunTurn),
    pump: frame.pump,
    hand: pose(frame.hand, frame.handTurn),
    curl: frame.fingers.curl.toArray(),
    tips: frame.fingers.tips.toArray(),
    thumb: frame.fingers.thumb.toArray(),
    foreL: lay(frame.hand, left.elbow),
    upperL: lay(left.elbow, left.top),
    foreR: lay(frame.rightWrist, right.elbow),
    upperR: lay(right.elbow, right.top),
    cuffL: pose(frame.hand, cuff('left', frame.handTurn, left.elbow.clone().sub(frame.hand))),
    cuffR: pose(frame.rightWrist, cuff('right', frame.gunTurn, right.elbow.clone().sub(frame.rightWrist))),
  };
}

function film(asked: string, from: number, seconds: number, call?: 'fire' | 'pump') {
  const motion = createMotion(asked);
  if (from) motion.advance(from, still);
  if (call) motion[call]();
  return Array.from({ length: Math.round(seconds * 60) }, () => bones(motion.advance(1 / 60, still)));
}

const loading = film('load', 0.6, data.load.startSeconds + data.load.shells * data.load.seconds * (1 + data.load.spread) + data.load.endSeconds);
console.log(
  JSON.stringify({
    raise: film('raise', 0, 0.7),
    hold: film('hold', 0.5, 0.2),
    fire: film('hold', 0.5, 0.95, 'fire'),
    pump: film('hold', 0.5, 0.7, 'pump'),
    loadStart: loading.filter((f) => f.move === 'loadStart'),
    loadShell: loading.filter((f) => f.move === 'loadShell'),
    loadEnd: loading.filter((f) => f.move === 'loadEnd'),
  }),
);
