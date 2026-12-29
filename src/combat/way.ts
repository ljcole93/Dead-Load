// Finding the way. For one goal, every spot on the grid is given the spot to go
// to next, so that any number of the dead can follow it for the price of one.
// A shut door or a standing section is not a wall: the way goes through it at a
// price, and whoever follows is told that it is next to be broken.
//
// A way is worked out from the state and is not part of it. It is worked out a
// part at a time, so it can be a few ticks old. What it gives for a goal and a
// set of barriers is always the same.
import data from '../data/combat.json' with { type: 'json' };
import type { Barrier, Barriers } from './ground.ts';
import { type Grid, type Spot, SPACING, STEPS } from './grid.ts';

const { tight, doorMetres, sectionMetres, spotsPerTick } = data.way;

// Prices are whole numbers: ten to a step along the grid.
const STRAIGHT = 10;
const ACROSS = 14;
const PER_METRE = STRAIGHT / SPACING;
const DOOR = Math.round(doorMetres * PER_METRE);
const SECTION = Math.round(sectionMetres * PER_METRE);
/** More than the dearest single step, which can touch two sections at their post. */
const RING = Math.ceil(ACROSS * (1 + tight)) + 2 * Math.max(DOOR, SECTION) + 1;
const NEVER = 0x7fffffff;
/** How many spots ahead a body may head straight for. */
const AHEAD = 5;

interface Field {
  cost: Int32Array;
  next: Int32Array;
  goal: Spot;
}

/** The working-out for one goal. */
export function createWay(grid: Grid) {
  const field = (): Field => ({
    cost: new Int32Array(grid.spots.length).fill(NEVER),
    next: new Int32Array(grid.spots.length).fill(-1),
    goal: { x: 0, y: 0, z: 0 },
  });
  return {
    grid,
    /** The last one finished, which is the one followed. */
    ready: field(),
    readyFor: undefined as string | undefined,
    making: field(),
    makingFor: undefined as string | undefined,
    barriers: { doors: [], sections: [] } as Barriers,
    /** Spots waiting, by price, and how many. */
    ring: Array.from({ length: RING }, (): number[] => []),
    waiting: 0,
    price: 0,
  };
}

export type Way = ReturnType<typeof createWay>;

const bits = (up: readonly boolean[]) => up.map(Number).join('');

/**
 * One tick's share of the working-out. A new one is started when the goal has
 * moved to another spot or a door or section has changed, and one under way is
 * finished first, so a goal that keeps moving is still followed. Returns how
 * many spots it settled.
 */
export function workOnWay(way: Way, goal: Spot, barriers: Barriers, budget = spotsPerTick): number {
  const { grid, ring } = way;
  if (way.makingFor === undefined) {
    const at = grid.spotFor(goal, barriers);
    if (at === undefined) return 0;
    const wanted = `${at} ${bits(barriers.doors)} ${bits(barriers.sections)}`;
    if (wanted === way.readyFor) {
      way.ready.goal = { ...goal };
      return 0;
    }
    way.makingFor = wanted;
    way.barriers = { doors: [...barriers.doors], sections: [...barriers.sections] };
    way.making.goal = { ...goal };
    way.making.cost.fill(NEVER);
    way.making.next.fill(-1);
    way.making.cost[at] = 0;
    way.price = 0;
    way.waiting = 1;
    ring[0]!.push(at);
  }

  const { cost, next } = way.making;
  const { links, roomy, marks, crossed } = grid;
  let settled = 0;
  while (way.waiting > 0 && settled < budget) {
    const bucket = ring[way.price % RING]!;
    const to = bucket.pop();
    if (to === undefined) {
      way.price++;
      continue;
    }
    way.waiting--;
    if (cost[to] !== way.price) continue;
    settled++;
    // Outward from the goal: what it costs to come to `to` from each neighbor.
    for (let k = 0; k < STEPS.length; k++) {
      const from = links[to * STEPS.length + k]!;
      if (from < 0) continue;
      let price = k < 4 ? STRAIGHT : ACROSS;
      if (!roomy[to]) price = Math.round(price * (1 + tight));
      // A door or section is paid for once, by the step that first runs into it.
      const met = crossed[to * STEPS.length + k];
      if (met) {
        for (const barrier of met) {
          if (marks[from]?.includes(barrier) || !grid.up(barrier, way.barriers)) continue;
          price += barrier < grid.ground.doors.length ? DOOR : SECTION;
        }
      }
      const total = way.price + price;
      if (total >= cost[from]!) continue;
      cost[from] = total;
      next[from] = to;
      ring[total % RING]!.push(from);
      way.waiting++;
    }
  }

  if (way.waiting === 0) {
    [way.ready, way.making] = [way.making, way.ready];
    [way.readyFor, way.makingFor] = [way.makingFor, undefined];
  }
  return settled;
}

export interface Heading {
  /** Where to head for, in a straight line. */
  x: number;
  z: number;
  /** The first door or section that is up along the way, if there is one. */
  breaks?: Barrier;
}

/**
 * Which way to go from a place, or nothing until the first working-out is done
 * or if the goal can't be got to. The barriers are the ones up now, which can
 * be newer than the way.
 */
export function follow(way: Way, from: Spot, barriers: Barriers): Heading | undefined {
  if (way.readyFor === undefined) return undefined;
  const { grid } = way;
  const { cost, next, goal } = way.ready;
  const { spots, links, crossed, straight } = grid;
  const price = (n: number) => cost[n]! / PER_METRE;
  const start = grid.spotFor(from, barriers, price) ?? grid.spotFor(from, undefined, price);
  if (start === undefined || cost[start] === NEVER) return undefined;

  // The first door or section up along the way.
  let toBreak: number | undefined;
  for (let n = start; next[n]! >= 0 && toBreak === undefined; n = next[n]!) {
    for (let k = 0; k < STEPS.length; k++) {
      if (links[n * STEPS.length + k] === next[n]) toBreak = crossed[n * STEPS.length + k]?.find((b) => grid.up(b, barriers));
    }
  }

  // Cut the corners that the body has room to cut: head for the furthest of the
  // next few spots that it can go straight to. The one that is next to be broken
  // doesn't count, since walking up against it is how it gets broken. Any other
  // that is up does, or beside a gap they would push at the section next to it.
  const ahead: Spot[] = [];
  for (let at = next[start]!, i = 0; i < AHEAD; at = next[at]!, i++) {
    ahead.push(at < 0 ? goal : spots[at]!);
    if (at < 0) break;
  }
  let aim: Spot = spots[start]!;
  for (let i = ahead.length - 1; i >= 0; i -= 2) {
    if (!straight(from, ahead[i]!, barriers, toBreak)) continue;
    aim = ahead[i]!;
    break;
  }
  // Standing on the spot it would head for, it heads for the one after.
  if (aim === spots[start] && Math.hypot(aim.x - from.x, aim.z - from.z) < SPACING / 4) {
    aim = next[start]! < 0 ? goal : spots[next[start]!]!;
  }

  if (toBreak === undefined) return { x: aim.x, z: aim.z };
  const doors = grid.ground.doors.length;
  return { x: aim.x, z: aim.z, breaks: toBreak < doors ? { kind: 'door', index: toBreak } : { kind: 'section', index: toBreak - doors } };
}
