// Hands-on work. It goes on while the player looks around and stops when they
// walk away.
import jobs from '../data/jobs.json' with { type: 'json' };
import type { Rect } from './collision.ts';
import { STATION } from './layout.ts';
import { type Body, gapTo } from './reach.ts';

/** Everything on the map with this name, as there are three drum gauges alike. */
export function workplaces(name: string): Rect[] {
  const found = [STATION.VALVE, ...STATION.HAND_VALVES, ...STATION.BREAKERS, ...STATION.EQUIPMENT].filter((place) => place.name === name);
  if (found.length === 0) throw new Error(`Nothing on the map is called ${name}`);
  return found;
}

/** Where on the map a job is done, by the name of its machine or valve. */
export const workplace = (name: string): Rect => workplaces(name)[0]!;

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
