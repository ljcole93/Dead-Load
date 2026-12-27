// Hands-on work. It goes on while the player looks around and stops when they
// walk away.
import valve from '../data/valve.json' with { type: 'json' };
import type { Rect } from './collision.ts';
import { type Body, gapTo } from './reach.ts';

export interface Work {
  /** The nearest the player has been to the job since starting it. */
  nearest: number;
}

export const startWork = (body: Body, job: Rect): Work => ({ nearest: gapTo(body, job) });

/** Undefined once the player has walked away from the job. */
export function keepWorking(work: Work, body: Body, job: Rect): Work | undefined {
  const gap = gapTo(body, job);
  if (gap > work.nearest + valve.walkAwayMetres) return undefined;
  return { nearest: Math.min(work.nearest, gap) };
}
