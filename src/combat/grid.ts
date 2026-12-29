// The spots a way is made of: a grid over every floor, each spot with the steps
// that lead from it. Made once for a station, with the same moves and the same
// solids that stop a body, with every door open and every section down. What is
// shut or standing is only marked on the steps that run into it.
//
// A place is a spot and a height: there are floors over floors.
import data from '../data/combat.json' with { type: 'json' };
import player from '../data/player.json' with { type: 'json' };
import { type Rect, floorUnder, inTheWay, slide, topAt } from '../world/collision.ts';
import { STATION } from '../world/layout.ts';
import { type Barriers, type Ground, buildGround } from './ground.ts';

export const { spacing: SPACING, radius: RADIUS } = data.way;
const { margin } = data.way;

/** The eight ways off a spot: along the grid first, then across it. */
export const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

export interface Spot {
  x: number;
  y: number;
  z: number;
}

interface Near {
  rect: Rect;
  /** Which door or section it is, or -1 for what never moves. Doors come first. */
  barrier: number;
}

const CELL = 2;
// How far either side of a move a solid can matter: the body, and a push aside.
const ALONG = data.way.radius + 0.2;
// Where a spot can stand in its square of the grid. One with something close by
// is moved to where it has the most room, so that ways keep off corners, and so
// that a passage not much wider than a body has spots down the middle of it.
const SHIFT = 0.2;
const SHIFTS = [[0, 0], [SHIFT, 0], [-SHIFT, 0], [0, SHIFT], [0, -SHIFT], [SHIFT, SHIFT], [SHIFT, -SHIFT], [-SHIFT, SHIFT], [-SHIFT, -SHIFT]] as const;
// Far enough that nothing a short move can touch is left out of a cell's list.
const REACH = 3;

/** How far a body at this spot is from a solid, or Infinity if they never meet. */
function gap(rect: Rect, x: number, y: number, z: number): number {
  if (!inTheWay(rect, x, z, y)) return Infinity;
  return Math.hypot(x - Math.min(rect.maxX, Math.max(rect.minX, x)), z - Math.min(rect.maxZ, Math.max(rect.minZ, z)));
}

export function buildGrid(ground: Ground = buildGround(), start: Spot = STATION.START) {
  const { around, floors } = ground;
  const columns = Math.round((around.maxX - around.minX) / SPACING);
  const rows = Math.round((around.maxZ - around.minZ) / SPACING);

  const all: Near[] = [
    ...ground.fixed.map((rect) => ({ rect, barrier: -1 })),
    ...[...ground.doors, ...ground.sections].map((rect, barrier) => ({ rect, barrier })),
  ];
  const cells = new Map<number, { all: Near[]; fixed: Rect[] }>();
  function near(x: number, z: number) {
    const [i, j] = [Math.floor(x / CELL), Math.floor(z / CELL)];
    const key = i * 4096 + j;
    let cell = cells.get(key);
    if (!cell) {
      const close = all.filter(
        ({ rect: r }) => r.minX < (i + 1) * CELL + REACH && r.maxX > i * CELL - REACH && r.minZ < (j + 1) * CELL + REACH && r.maxZ > j * CELL - REACH,
      );
      cell = { all: close, fixed: close.filter((n) => n.barrier < 0).map((n) => n.rect) };
      cells.set(key, cell);
    }
    return cell;
  }

  /** Whether a number from `Barriers` is up just now. */
  function up(barrier: number, barriers: Barriers): boolean {
    const doors = ground.doors.length;
    return barrier < doors ? barriers.doors[barrier]! : barriers.sections[barrier - doors]!;
  }

  /**
   * What a body could walk into on a straight move from one place to another:
   * the only solids `slide` needs to be given for it. Twenty of the dead against
   * every solid in the station would cost several milliseconds a tick. Given no
   * barriers, every door and section is out of the way, and `toBreak` is the number
   * of one to leave out though it is up. Good for moves of a few metres.
   */
  function solidsAlong(from: { x: number; z: number }, to: { x: number; z: number }, barriers?: Barriers, toBreak?: number): Rect[] {
    const [minX, maxX] = from.x < to.x ? [from.x - ALONG, to.x + ALONG] : [to.x - ALONG, from.x + ALONG];
    const [minZ, maxZ] = from.z < to.z ? [from.z - ALONG, to.z + ALONG] : [to.z - ALONG, from.z + ALONG];
    const solids: Rect[] = [];
    for (const { rect: r, barrier } of near((from.x + to.x) / 2, (from.z + to.z) / 2).all) {
      if (r.minX > maxX || r.maxX < minX || r.minZ > maxZ || r.maxZ < minZ) continue;
      if (barrier < 0 || (barriers && barrier !== toBreak && up(barrier, barriers))) solids.push(r);
    }
    return solids;
  }

  /** Whether a body can go straight from one place to another, as it would walk. */
  function straight(from: Spot, to: Spot, barriers?: Barriers, toBreak?: number): boolean {
    const solids = solidsAlong(from, to, barriers, toBreak);
    const [dx, dz] = [to.x - from.x, to.z - from.z];
    // A short piece at a time, as `slide` does it, so as to give up at the first
    // thing in the way.
    const pieces = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (RADIUS / 2)));
    let body = from;
    for (let i = 1; i <= pieces; i++) {
      body = slide(body, dx / pieces, dz / pieces, RADIUS, solids, floors);
      if (Math.abs(body.x - from.x - (dx * i) / pieces) > 1e-6 || Math.abs(body.z - from.z - (dz * i) / pieces) > 1e-6) return false;
    }
    return Math.abs(body.y - to.y) <= player.stepHeight / 2;
  }

  const spots: Spot[] = [];
  /** For each column of the grid, the spots in it, lowest first. */
  const columnSpots: number[][] = [];
  /** The room a body has at a place, counted no further than a way tries to leave. */
  const roomAt = (x: number, y: number, z: number) => near(x, z).fixed.reduce((least, r) => Math.min(least, gap(r, x, y, z)), RADIUS + margin);

  /** Which spots have room to spare, and which stand in the middle of their square. */
  const spare: number[] = [];
  const middle: boolean[] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns; i++) {
      // One spot to a floor in each square: stairs and landings are a step apart at most.
      const found: (Spot & { room: number; middle: boolean })[] = [];
      for (const [sx, sz] of SHIFTS) {
        const x = around.minX + (i + 0.5) * SPACING + sx;
        const z = around.minZ + (j + 0.5) * SPACING + sz;
        for (const f of floors) {
          if (x < f.minX || x > f.maxX || z < f.minZ || z > f.maxZ) continue;
          const y = topAt(f, x, z);
          if (floorUnder(floors, x, z, y) !== y) continue;
          const at = found.findIndex((o) => Math.abs(o.y - y) <= player.stepHeight);
          if (at >= 0 && found[at]!.room >= RADIUS + margin) continue;
          const room = roomAt(x, y, z);
          if (room < RADIUS - 1e-6 || (at >= 0 && room <= found[at]!.room + 1e-6)) continue;
          found[at >= 0 ? at : found.length] = { x, y, z, room, middle: sx === 0 && sz === 0 };
        }
      }
      columnSpots.push(
        found.sort((a, b) => a.y - b.y).map(({ x, y, z, room, middle: centred }) => {
          spare.push(room >= RADIUS + margin ? 1 : 0);
          middle.push(centred);
          return spots.push({ x, y, z }) - 1;
        }),
      );
    }
  }

  const column = (i: number, j: number) => (i < 0 || j < 0 || i >= columns || j >= rows ? undefined : columnSpots[j * columns + i]);
  const columnOf = (x: number, z: number) => [Math.floor((x - around.minX) / SPACING), Math.floor((z - around.minZ) / SPACING)] as const;

  /** Spots with room to spare round them. */
  const roomy = Uint8Array.from(spare);
  /** The spot each way off a spot leads to, eight to a spot, or -1. */
  const links = new Int32Array(spots.length * STEPS.length).fill(-1);
  spots.forEach((from, n) => {
    const [i, j] = columnOf(from.x, from.z);
    STEPS.forEach(([di, dj], way) => {
      const to = column(i + di, j + dj)?.find((m) => {
        const climb = Math.abs(spots[m]!.y - from.y);
        // Level, with room at both ends, there is nothing between to catch on,
        // so the move needn't be tried. It makes the grid several times quicker.
        if (climb === 0 && middle[n] && middle[m] && roomy[n] && roomy[m]) return true;
        return climb <= player.stepHeight + 0.01 && straight(from, spots[m]!);
      });
      if (to !== undefined) links[n * STEPS.length + way] = to;
    });
  });
  // A step is only kept if it can be taken back again.
  const back = [1, 0, 3, 2, 7, 6, 5, 4];
  links.forEach((to, at) => {
    const from = Math.floor(at / STEPS.length);
    if (to >= 0 && links[to * STEPS.length + back[at % STEPS.length]!] !== from) links[at] = -1;
  });

  /** The doors and sections that a body at a place would be touching. */
  const touched = (x: number, y: number, z: number) =>
    near(x, z)
      .all.filter((n) => n.barrier >= 0 && gap(n.rect, x, y, z) < RADIUS - 1e-6)
      .map((n) => n.barrier);
  /** For each spot, those it is up against. */
  const marks: (number[] | undefined)[] = spots.map(({ x, y, z }) => {
    const found = touched(x, y, z);
    return found.length > 0 ? found : undefined;
  });
  /**
   * For each link, those a body touches anywhere along it. A spot can stand well
   * clear on each side of a thin section, so the ends alone would miss it.
   */
  const crossed: (number[] | undefined)[] = new Array(links.length);
  links.forEach((to, at) => {
    if (to < 0) return;
    const [a, b] = [spots[Math.floor(at / STEPS.length)]!, spots[to]!];
    // Most steps are nowhere near a door or a section, and needn't be measured.
    if (!near(a.x, a.z).all.some((n) => n.barrier >= 0 && gap(n.rect, a.x, a.y, a.z) < RADIUS + 2)) return;
    const parts = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.1);
    const found = new Set<number>();
    for (let i = 0; i <= parts; i++) {
      const t = i / parts;
      for (const barrier of touched(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t)) found.add(barrier);
    }
    if (found.size > 0) crossed[at] = [...found];
  });

  /**
   * The spot to stand for a place: the closest that can be walked straight to,
   * or failing that the closest at all, so a noise from a machine still has one.
   * `rank` can prefer some spots to others that are as close.
   */
  function spotFor(at: Spot, barriers?: Barriers, rank: (spot: number) => number = () => 0): number | undefined {
    const [i, j] = columnOf(at.x, at.z);
    let fallback: number | undefined;
    let fallbackScore = Infinity;
    // From inside a solid nothing can be walked to, so it isn't tried. A noise
    // from a machine is such a place.
    const clear = !near(at.x, at.z).all.some(
      (n) => (n.barrier < 0 || (barriers && up(n.barrier, barriers))) && gap(n.rect, at.x, at.y, at.z) < RADIUS - 1e-6,
    );
    for (const reach of [1, 3, 8]) {
      const found: { spot: number; score: number }[] = [];
      for (let dj = -reach; dj <= reach; dj++) {
        for (let di = -reach; di <= reach; di++) {
          for (const n of column(i + di, j + dj) ?? []) {
            const to = spots[n]!;
            const climb = Math.abs(to.y - at.y);
            const score = Math.hypot(to.x - at.x, to.z - at.z) + climb + rank(n);
            if (score < fallbackScore) [fallback, fallbackScore] = [n, score];
            if (clear && climb <= player.stepHeight) found.push({ spot: n, score });
          }
        }
      }
      // Best first, so that as a rule only one is tried.
      for (const { spot } of found.sort((a, b) => a.score - b.score)) {
        if (straight(at, spots[spot]!, barriers)) return spot;
      }
    }
    return fallback;
  }

  // Only what can be got to from where the player starts, with everything open.
  const live = new Uint8Array(spots.length);
  const first = spotFor(start);
  const queue = first === undefined ? [] : [first];
  if (first !== undefined) live[first] = 1;
  for (let at = 0; at < queue.length; at++) {
    for (let way = 0; way < STEPS.length; way++) {
      const to = links[queue[at]! * STEPS.length + way]!;
      if (to < 0 || live[to]) continue;
      live[to] = 1;
      queue.push(to);
    }
  }
  columnSpots.forEach((here, c) => (columnSpots[c] = here.filter((n) => live[n])));

  return { ground, spots, links, roomy, marks, crossed, up, solidsAlong, straight, spotFor };
}

export type Grid = ReturnType<typeof buildGrid>;
