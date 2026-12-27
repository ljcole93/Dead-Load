// A hand-worked valve. The simulation holds where it stands. Whoever is at the
// wheel only starts and stops it.
import night from '../data/night.json' with { type: 'json' };
import valve from '../data/valve.json' with { type: 'json' };

/** Ticks of work to take it from shut to open. */
export const TURN_TICKS = valve.turnSeconds * night.ticksPerSecond;

export interface Valve {
  /** From 0, shut, to TURN_TICKS, open. Whole ticks, so nothing drifts. */
  ticks: number;
  /** Which way the next or current turn goes. It changes only at an end. */
  opening: boolean;
  turning: boolean;
}

export const SHUT_VALVE: Valve = { ticks: 0, opening: true, turning: false };

/** From 0, shut, to 1, open. */
export const valvePosition = (v: Valve): number => v.ticks / TURN_TICKS;

export const startTurning = (v: Valve): Valve => ({ ...v, turning: true });

export const stopTurning = (v: Valve): Valve => ({ ...v, turning: false });

/** Advances the valve by exactly one tick. */
export function stepValve(v: Valve): Valve {
  if (!v.turning) return v;
  const ticks = v.ticks + (v.opening ? 1 : -1);
  const atEnd = ticks <= 0 || ticks >= TURN_TICKS;
  return { ticks, opening: atEnd ? !v.opening : v.opening, turning: !atEnd };
}
