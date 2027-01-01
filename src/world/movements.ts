// Which movement shows what one of the dead is doing, as `states` in
// zombies.json has it. A state can name one movement, or a list of them by
// where a shot landed and how near it was fired from, or `holds` the last pose
// of another state.
import data from '../data/zombies.json' with { type: 'json' };
import type { Doing, Where } from '../combat/dead.ts';

export interface State {
  movement?: string | { movement: string; where: string; strength?: 'far' | 'near' }[];
  holds?: Doing;
  /** What is done instead where there isn't room to go any way but down. */
  cramped?: string;
  into: number;
  once?: boolean;
}

export type States = Record<Doing, State> & { once: string[] };

export function movementOf(doing: Doing, struck: Where, states = data.states as unknown as States, near = false, cramped = false): string {
  const { movement, holds, cramped: instead } = states[doing];
  if (holds) return movementOf(holds, struck, states, near, cramped);
  if (cramped && instead) return instead;
  if (typeof movement === 'string') return movement;
  // One for a shot from close by wins wherever it landed.
  const thrown = near ? movement!.find((m) => m.strength === 'near') : undefined;
  return (thrown ?? movement!.find((m) => m.where === struck) ?? movement![0]!).movement;
}

/** Whether it is done one time and then holds its last pose. */
export function playsOnce(doing: Doing, movement: string, states = data.states as unknown as States): boolean {
  const state = states[doing];
  return state.once === true || state.holds !== undefined || states.once.includes(movement);
}
