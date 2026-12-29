// The ways the dead share: one to the player and a few to loud places, worked out
// one at a time. The state only says what each way is to and when the next is
// ready. The ways themselves are made from that, so a saved night, loaded again,
// goes on as it would have.
import data from '../data/combat.json' with { type: 'json' };
import type { Barriers } from './ground.ts';
import type { Grid, Spot } from './grid.ts';
import { type Way, createWay, workOnWay } from './way.ts';

const { spotsPerTick, noiseWays } = data.dead;
const { samePlace } = data.noise;

/** What a way is worked out to. */
export interface Request {
  goal: Spot;
  /** The spot on the grid that stands for the goal. */
  spot: number;
  doors: boolean[];
  sections: boolean[];
}

export interface Ways {
  /** What each way in use is to: the player first, then the loud places. */
  ready: (Request | null)[];
  /** The one being worked out, and the tick from which it is used. */
  making: { channel: number; request: Request; due: number } | null;
  /** The one that was last begun. */
  last: number;
}

export const PLAYER = 0;
export const noWays = (): Ways => ({ ready: Array.from({ length: 1 + noiseWays }, () => null), making: null, last: PLAYER });

const bits = (up: readonly boolean[]) => up.map(Number).join('');
const key = ({ goal, doors, sections }: Request) => `${goal.x},${goal.y},${goal.z},${bits(doors)},${bits(sections)}`;

interface Made {
  way: Way;
  key: string;
}

export function createPaths(grid: Grid) {
  const made = (): Made => ({ way: createWay(grid), key: '' });
  return { ready: Array.from({ length: 1 + noiseWays }, made), making: made() };
}

export type Paths = ReturnType<typeof createPaths>;

/** Puts what was asked for in hand, dropping whatever was half done. */
function begin(slot: Made, request: Request): void {
  const { way } = slot;
  way.makingFor = undefined;
  way.waiting = 0;
  for (const bucket of way.ring) bucket.length = 0;
  slot.key = key(request);
}

function work(slot: Made, request: Request, budget: number): void {
  workOnWay(slot.way, request.goal, request, budget);
}

/** The way being followed for a channel, or nothing if none has been finished. */
export function wayFor(paths: Paths, ways: Ways, channel: number): Way | undefined {
  const request = ways.ready[channel];
  if (!request) return undefined;
  const slot = paths.ready[channel]!;
  // Only after a load, or with paths that were used for another night.
  if (slot.key !== key(request)) {
    begin(slot, request);
    work(slot, request, Infinity);
  }
  slot.way.ready.goal = { ...request.goal };
  return slot.way;
}

/** Which loud places the noise ways should be to: those that most are going to. */
function wantedPlaces(ways: Ways, places: readonly { at: Spot; count: number }[]): (Spot | undefined)[] {
  const top = [...places].sort((a, b) => b.count - a.count || a.at.x - b.at.x || a.at.z - b.at.z || a.at.y - b.at.y).slice(0, noiseWays);
  const wanted: (Spot | undefined)[] = Array.from({ length: 1 + noiseWays }, () => undefined);
  const left: Spot[] = [];
  // A way stays with its place while that is still wanted.
  for (const { at } of top) {
    const channel = ways.ready.findIndex((r, i) => i !== PLAYER && r && !wanted[i] && Math.hypot(r.goal.x - at.x, r.goal.y - at.y, r.goal.z - at.z) <= samePlace);
    if (channel > 0) wanted[channel] = at;
    else left.push(at);
  }
  for (let channel = 1; channel <= noiseWays; channel++) wanted[channel] ??= left.shift();
  return wanted;
}

/** One tick's share of the working-out. */
export function workOnPaths(
  paths: Paths,
  ways: Ways,
  tick: number,
  barriers: Barriers,
  player: Spot | undefined,
  places: readonly { at: Spot; count: number }[],
): Ways {
  const { grid } = paths.ready[0]!.way;
  let { making, last } = ways;
  if (!making) {
    const wanted = wantedPlaces(ways, places);
    wanted[PLAYER] = player;
    const stale = wanted.flatMap((goal, channel) => {
      if (!goal) return [];
      const spot = grid.spotFor(goal, barriers);
      if (spot === undefined) return [];
      const had = ways.ready[channel];
      if (had && had.spot === spot && bits(had.doors) === bits(barriers.doors) && bits(had.sections) === bits(barriers.sections)) return [];
      return [{ channel, request: { goal: { x: goal.x, y: goal.y, z: goal.z }, spot, doors: [...barriers.doors], sections: [...barriers.sections] } }];
    });
    // The player's first, but not twice running while another waits.
    const next = stale.find((s) => s.channel !== last) ?? stale[0];
    if (next) {
      making = { ...next, due: tick + Math.ceil(grid.spots.length / spotsPerTick) };
      last = next.channel;
    }
  }
  if (!making) return ways;

  const slot = paths.making;
  if (slot.key !== key(making.request)) begin(slot, making.request);
  work(slot, making.request, spotsPerTick);
  if (tick < making.due) return { ready: ways.ready, making, last };

  work(slot, making.request, Infinity);
  const { channel, request } = making;
  [paths.ready[channel], paths.making] = [slot, paths.ready[channel]!];
  return { ready: ways.ready.map((had, i) => (i === channel ? request : had)), making: null, last };
}
