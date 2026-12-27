// Where the player stands and looks. No screen code, so it can be tested.
import player from '../data/player.json' with { type: 'json' };
import { type Rect, slide } from './collision.ts';
import { type Stamina, stepStamina } from './stamina.ts';

export interface Walker {
  x: number;
  /** Height of the feet above the ground. */
  y: number;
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
const SPRINT_CONE = (player.sprintConeDegrees * Math.PI) / 180;

/** Turns a thumb's drag from where it landed into a stick position. */
export function stickFrom(dxPixels: number, dyPixels: number): Stick {
  const length = Math.hypot(dxPixels, dyPixels);
  const pushed = Math.min(1, length / player.stickRadiusPixels);
  if (pushed <= player.stickDeadZone) return { right: 0, forward: 0 };
  // Speed grows from zero at the edge of the dead zone, so there is no jump.
  const scale = (pushed - player.stickDeadZone) / (1 - player.stickDeadZone) / length;
  return { right: dxPixels * scale, forward: -dyPixels * scale };
}

/**
 * Whether a thumb's drag asks for a sprint: pushed past the edge of the stick,
 * mostly forward. It takes a longer push to start than to keep going, so the
 * pace doesn't flicker at the boundary.
 */
export function sprintFrom(dxPixels: number, dyPixels: number, sprinting: boolean): boolean {
  const push = sprinting ? player.sprintStopPush : player.sprintStartPush;
  const offForward = Math.abs(Math.atan2(dxPixels, -dyPixels));
  return Math.hypot(dxPixels, dyPixels) > push * player.stickRadiusPixels && offForward <= SPRINT_CONE;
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
  floors: readonly Rect[] = [],
): Walker {
  const distance = speed * seconds;
  const sin = Math.sin(walker.yaw);
  const cos = Math.cos(walker.yaw);
  const dx = (stick.right * cos - stick.forward * sin) * distance;
  const dz = (-stick.right * sin - stick.forward * cos) * distance;
  return { ...walker, ...slide(walker, dx, dz, player.radius, solids, floors) };
}

/** One frame on foot: sprints while the stamina lasts and walks the rest. */
export function move(
  walker: Walker,
  stamina: Stamina,
  input: { stick: Stick; sprint: boolean },
  settings: { walkSpeed: number; sprintSpeed: number; staminaSeconds: number },
  seconds: number,
  solids: readonly Rect[],
  floors: readonly Rect[] = [],
): { walker: Walker; stamina: Stamina } {
  const step = stepStamina(stamina, input.sprint, seconds, settings.staminaSeconds);
  const sprinted = walk(walker, input.stick, settings.sprintSpeed, step.sprintSeconds, solids, floors);
  const walked = walk(sprinted, input.stick, settings.walkSpeed, seconds - step.sprintSeconds, solids, floors);
  return { walker: walked, stamina: step.stamina };
}
