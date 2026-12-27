// Where the player stands and looks. No screen code, so it can be tested.
import player from '../data/player.json' with { type: 'json' };
import { type Rect, slide } from './collision.ts';

export interface Walker {
  x: number;
  z: number;
  /** Radians. 0 faces toward negative z and a positive turn is to the left. */
  yaw: number;
  /** Radians. Positive looks up. */
  pitch: number;
}

/** Movement stick, each from -1 to 1. */
export interface Stick {
  right: number;
  forward: number;
}

const RADIANS_PER_PIXEL = (player.lookDegreesPerPixel * Math.PI) / 180;
const PITCH_LIMIT = (player.pitchLimitDegrees * Math.PI) / 180;

/** Turns a thumb's drag from where it landed into a stick position. */
export function stickFrom(dxPixels: number, dyPixels: number): Stick {
  const length = Math.hypot(dxPixels, dyPixels);
  const pushed = Math.min(1, length / player.stickRadiusPixels);
  if (pushed <= player.stickDeadZone) return { right: 0, forward: 0 };
  // Speed grows from zero at the edge of the dead zone, so there is no jump.
  const scale = (pushed - player.stickDeadZone) / (1 - player.stickDeadZone) / length;
  return { right: dxPixels * scale, forward: -dyPixels * scale };
}

export function look(walker: Walker, dxPixels: number, dyPixels: number, speed: number): Walker {
  const perPixel = RADIANS_PER_PIXEL * speed;
  const pitch = walker.pitch - dyPixels * perPixel;
  return {
    ...walker,
    yaw: walker.yaw - dxPixels * perPixel,
    pitch: Math.min(PITCH_LIMIT, Math.max(-PITCH_LIMIT, pitch)),
  };
}

export function walk(
  walker: Walker,
  stick: Stick,
  speed: number,
  seconds: number,
  solids: readonly Rect[],
): Walker {
  const distance = speed * seconds;
  const sin = Math.sin(walker.yaw);
  const cos = Math.cos(walker.yaw);
  const dx = (stick.right * cos - stick.forward * sin) * distance;
  const dz = (-stick.right * sin - stick.forward * cos) * distance;
  return { ...walker, ...slide(walker, dx, dz, player.radius, solids) };
}
