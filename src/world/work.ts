// Hands-on work. It goes on while the player looks around and stops when they
// walk away.
import jobs from '../data/jobs.json' with { type: 'json' };
import type { Rect } from './collision.ts';
import { STATION } from './layout.ts';
import { type Body, gapTo } from './reach.ts';

/** Where on the map a job is done, by the name of its machine or valve. */
export function workplace(name: string): Rect {
  const at = [STATION.VALVE, ...STATION.EQUIPMENT].find((place) => place.name === name);
  if (!at) throw new Error(`Nothing on the map is called ${name}`);
  return at;
}

export interface Work {
  /** The nearest the player has been to the job since starting it. */
  nearest: number;
}

export const startWork = (body: Body, job: Rect): Work => ({ nearest: gapTo(body, job) });

/** Undefined once the player has walked away from the job. */
export function keepWorking(work: Work, body: Body, job: Rect): Work | undefined {
  const gap = gapTo(body, job);
  if (gap > work.nearest + jobs.walkAwayMetres) return undefined;
  return { nearest: Math.min(work.nearest, gap) };
}
