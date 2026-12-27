// How long the player can keep sprinting. Plain logic, so it can be tested.
import player from '../data/player.json' with { type: 'json' };

export interface Stamina {
  /** From 0, empty, to 1, full. */
  level: number;
  /** Ran dry. No sprinting until enough has come back. */
  spent: boolean;
}

export const FULL_STAMINA: Stamina = { level: 1, spent: false };

// Rounding error from adding up many short frames.
const TINY = 1e-9;

/**
 * Passes some time. sprintSeconds is how much of it was spent sprinting, which
 * is less than asked for if the stamina ran out partway.
 */
export function stepStamina(
  stamina: Stamina,
  wantsSprint: boolean,
  seconds: number,
  /** How long a full bar sprints for. */
  lengthSeconds: number,
): { stamina: Stamina; sprintSeconds: number } {
  let { level, spent } = stamina;
  let sprintSeconds = 0;
  if (wantsSprint && !spent) {
    sprintSeconds = Math.min(seconds, level * lengthSeconds);
    level -= sprintSeconds / lengthSeconds;
    if (level <= TINY) {
      level = 0;
      spent = true;
    }
  }
  level = Math.min(1, level + (seconds - sprintSeconds) / player.staminaRefillSeconds);
  if (level >= 1 - TINY) level = 1;
  if (level >= player.staminaRecoverFraction - TINY) spent = false;
  return { stamina: { level, spent }, sprintSeconds };
}
