// The movements filmed for the hand tests, a sixtieth of a second at a time.
import { type Frame, createMotion } from '../../src/world/weapon-motion.ts';

export const still = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };

export function film(asked: string, from: number, seconds: number, call?: 'fire' | 'pump'): Frame[] {
  const motion = createMotion(asked);
  if (from) motion.advance(from, still);
  if (call) motion[call]();
  return Array.from({ length: Math.round(seconds * 60) }, () => motion.advance(1 / 60, still));
}

/** Each movement by itself, from its first picture to its last. */
let filmed: [string, Frame[]][] | undefined;
export const moving = (): [string, Frame[]][] => (filmed ??= apart());
const apart = (): [string, Frame[]][] => {
  const parts = new Map<string, Frame[]>();
  const add = (frames: Frame[]) => {
    let last = '';
    let shell = 0;
    for (const frame of frames) {
      if (frame.move !== last) shell++;
      last = frame.move;
      if (frame.move === 'hold') continue;
      const name = `${frame.move} ${shell}`;
      parts.set(name, [...(parts.get(name) ?? []), frame]);
    }
  };
  add(film('', 0, 10.5));
  add(film('lower', 0.6, 0.65));
  add(film('hold', 0.5, 0.95, 'fire'));
  return [...parts];
};

