// What the job panel and the buttons at a job say. Kept apart from how they look,
// so that the tests can read them without a page.
import { type Hands, type Job, jobNow, lookAt, wheelAt, workDone } from '../sim/jobs.ts';
import type { Plant } from '../sim/plant.ts';
import { percent } from './alarmText.ts';

export interface JobText {
  /** The machine, or the job being done to it. */
  title: string;
  words: string;
  /** From 0 to 1, or left out if there is nothing to show on a bar. */
  bar?: number | undefined;
  /** Where on the bar a valve is open enough for full load, as marked on the board. */
  full?: number | undefined;
}

/** `reason` is why the plant has just refused something here. */
export function jobText(place: string, hands: Hands, p: Plant, reason?: string): JobText {
  const job = jobNow(hands);
  if (job && !job.bitByBit) return { title: job.label, words: `${percent(workDone(hands, job))} done`, bar: workDone(hands, job) };
  const wheel = wheelAt(place, p);
  return { title: place, words: reason ?? lookAt(place, p), bar: wheel?.turn, full: wheel?.full };
}

/** A job left partway says how far it got. */
export const jobLabel = (hands: Hands, job: Job): string =>
  workDone(hands, job) > 0 ? `${job.label} (${percent(workDone(hands, job))})` : job.label;
