// Which body each of the dead is drawn with, given how far off each is and how
// many triangles they may cost between them.

/** None, for one that can't be seen, then the distant body, the light one and the full one. */
export const NONE = 0;
export const DISTANT = 1;
export const LIGHT = 2;
export const FULL = 3;
export type Tier = typeof NONE | typeof DISTANT | typeof LIGHT | typeof FULL;

export interface Allowance {
  /** Triangles for all the bodies together. */
  triangles: number;
  /** The most that get the full body. */
  full: number;
}

export interface Rules {
  /** The triangles in each body, in the order of the tiers. */
  cost: readonly [number, number, number, number];
  fullWithin: number;
  lightWithin: number;
  slack: number;
}

/**
 * A tier for each, given how far off it is, or Infinity for one out of sight.
 * Every one that can be seen is drawn. The nearest are given better bodies while
 * the allowance lasts, and one that had a better body counts as `slack` nearer,
 * so that two at about the same distance don't take turns.
 */
export function pick(away: readonly number[], before: readonly Tier[], allowed: Allowance, rules: Rules): Tier[] {
  const { cost } = rules;
  const counted = away.map((far, i) => far - ((before[i] ?? NONE) > DISTANT ? rules.slack : 0));
  const order = counted
    .map((_, i) => i)
    .filter((i) => away[i] !== Infinity)
    .sort((a, b) => counted[a]! - counted[b]!);
  const tiers: Tier[] = away.map((far) => (far === Infinity ? NONE : DISTANT));
  let left = allowed.triangles - order.length * cost[DISTANT];
  let full = 0;
  for (const i of order) {
    if (full >= allowed.full || counted[i]! > rules.fullWithin || left < cost[FULL] - cost[DISTANT]) break;
    tiers[i] = FULL;
    left -= cost[FULL] - cost[DISTANT];
    full++;
  }
  for (const i of order) {
    if (tiers[i] === FULL) continue;
    if (counted[i]! > rules.lightWithin || left < cost[LIGHT] - cost[DISTANT]) break;
    tiers[i] = LIGHT;
    left -= cost[LIGHT] - cost[DISTANT];
  }
  return tiers;
}
