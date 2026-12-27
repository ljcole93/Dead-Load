import night from '../data/night.json' with { type: 'json' };
import { nextRandom } from './rng.ts';

export interface World {
  tick: number;
  rng: number;
  /** Wind, 0 to 1. Only drives the look of the yard for now. */
  wind: number;
}

export const TICKS_PER_SECOND = night.ticksPerSecond;
export const NIGHT_TICKS = night.nightSeconds * night.ticksPerSecond;

export function createWorld(seed: number): World {
  return { tick: 0, rng: seed | 0, wind: 0.5 };
}

export function isDawn(world: World): boolean {
  return world.tick >= NIGHT_TICKS;
}

/** Advances the world by exactly one tick. Does nothing after dawn. */
export function step(world: World): World {
  if (isDawn(world)) return world;
  const roll = nextRandom(world.rng);
  const wind = Math.min(1, Math.max(0, world.wind + (roll.value - 0.5) * 0.04));
  return { tick: world.tick + 1, rng: roll.state, wind };
}

/** Station clock as HH:MM. The night runs from 18:00 to 06:00. */
export function clockText(world: World): string {
  const hours =
    night.startHour + (night.endHour - night.startHour) * (world.tick / NIGHT_TICKS);
  const minutes = Math.floor(hours * 60 + 1e-6);
  const hh = Math.floor(minutes / 60) % 24;
  const mm = minutes % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
