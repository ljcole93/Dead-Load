// The dead: their state and one tick of it. They wander, go to the loudest thing
// they can hear, chase the player on sight, beat on what is in their way, get
// hit and fall. The state is plain data with a seeded random, and nothing here
// draws them, hurts the player, fires a gun or says how strong a door is.
//
// For whoever does: `walkers` says where each is, which way it faces and what it
// is doing, to draw it. `reaching` says which are close enough to hurt the
// player. `hitWalker` is a shot or a blow landing on one. A tick returns the
// blows that landed on doors and sections.
import data from '../data/combat.json' with { type: 'json' };
import night from '../data/night.json' with { type: 'json' };
import { nextRandom } from '../sim/rng.ts';
import { type Rect, floorUnder, inTheWay, slide } from '../world/collision.ts';
import { type Face, type Faces, across, along, cramped, crowded, faceOf, facesOf, holdOff, keptOff, onLevel, upFaces } from './faces.ts';
import type { Barrier, Barriers } from './ground.ts';
import { type Grid, type Spot, RADIUS } from './grid.ts';
import type { Noise } from './noise.ts';
import { PLAYER, type Ways, createPaths, noWays, wayFor, workOnPaths } from './paths.ts';
import { createSight } from './sight.ts';
import { type Heading, follow } from './way.ts';

const rules = data.dead;
const hearing = data.noise;

export const TICK = 1 / night.ticksPerSecond;
const ticks = (seconds: number) => Math.round(seconds * night.ticksPerSecond);
export const HIT_TICKS = ticks(rules.hitSeconds);
export const FALL_TICKS = ticks(rules.fallSeconds);
const BLOW_TICKS = ticks(rules.blowSeconds);
const FORGET_TICKS = ticks(rules.forgetSeconds);
const WAIT_TICKS = ticks(rules.waitSeconds);

/** Where a shot landed, which picks how it is taken. */
export type Where = 'head' | 'chest' | 'left' | 'right' | 'legs';

export type Doing = 'idle' | 'walk' | 'chase' | 'beat' | 'reach' | 'hit' | 'fall' | 'down';

export interface Walker {
  id: number;
  /** The feet. */
  x: number;
  y: number;
  z: number;
  /** Which way it faces: the turn about the upright from facing +z, in radians. */
  yaw: number;
  doing: Doing;
  /** How many ticks it has been doing that. */
  ticks: number;
  health: number;
  /** Where the last shot landed. */
  struck: Where;
  /** Whether it came from within about 2 m, hard enough to throw it off its feet. */
  near: boolean;
  /** Whether it is too close to a door or a section to fall any way but where it stands. */
  cramped: boolean;
  /** Its own speed, as a part of the usual one. */
  pace: number;
  /** Ticks left before it forgets the player. More than 0 and it is after them. */
  seen: number;
  /** The noise it is going to, and how loud that is. */
  heard: (Spot & { loudness: number }) | null;
  /** Where it is heading just now, and what it has to break on that way. */
  head: Heading | null;
  /** Somewhere it is wandering to. */
  aim: Spot | null;
  /** Ticks left of standing about, or of trying to get to where it wanders. */
  rest: number;
  /** Goes up while it can't move and down while it can. */
  stuck: number;
}

export interface Dead {
  tick: number;
  rng: number;
  walkers: Walker[];
  ways: Ways;
}

/** What a tick is told about the rest of the game. */
export interface Around {
  /** The player's feet, or nothing when there is nobody to see. */
  player?: Spot;
  barriers: Barriers;
  /** What is sounding just now. */
  noises: readonly Noise[];
}

/** One blow on a door or a section. */
export interface Blow {
  walker: number;
  on: Barrier;
}

export const createDead = (seed: number): Dead => ({ tick: 0, rng: seed | 0, walkers: [], ways: noWays() });

/** Adds one at a place where a body can stand. */
export function addWalker(dead: Dead, at: Spot, yaw = 0): Dead {
  const roll = nextRandom(dead.rng);
  const walker: Walker = {
    id: dead.walkers.length,
    x: at.x,
    y: at.y,
    z: at.z,
    yaw,
    doing: 'idle',
    ticks: 0,
    health: rules.health,
    struck: 'chest',
    near: false,
    cramped: false,
    pace: 1 + (roll.value * 2 - 1) * rules.paceSpread,
    seen: 0,
    heard: null,
    head: null,
    aim: null,
    rest: 0,
    stuck: 0,
  };
  return { ...dead, rng: roll.state, walkers: [...dead.walkers, walker] };
}

const standing = (w: Walker) => w.doing !== 'fall' && w.doing !== 'down';

/** A shot or a blow landing on one of them. It staggers, or falls if that was enough. */
export function hitWalker(dead: Dead, id: number, damage = 1, struck: Where = 'chest', near = false): Dead {
  return {
    ...dead,
    walkers: dead.walkers.map((w): Walker => {
      if (w.id !== id || !standing(w)) return w;
      const health = w.health - damage;
      // Whoever did it is now known about.
      return { ...w, health, struck, near, doing: health > 0 ? 'hit' : 'fall', ticks: 0, seen: FORGET_TICKS, head: null, aim: null };
    }),
  };
}

/** Those close enough to hurt the player. */
export const reaching = (dead: Dead): Walker[] => dead.walkers.filter((w) => w.doing === 'reach');

/** What a night needs besides its state. Made once for a grid, and shared. */
export function createSiege(grid: Grid) {
  const found = new Map<string, Spot | undefined>();
  /** Where a body can get to for a noise, which a machine's middle isn't. Kept, since most noises don't move. */
  const nearest = ({ x, y, z }: Spot): Spot | undefined => {
    const at = `${x},${y},${z}`;
    if (!found.has(at)) {
      if (found.size >= 256) found.clear();
      const spot = grid.spotFor({ x, y, z });
      found.set(at, spot === undefined ? undefined : grid.spots[spot]!);
    }
    return found.get(at);
  };
  return { grid, faces: facesOf(grid.ground), paths: createPaths(grid), sight: createSight(grid.ground), nearest };
}

export type Siege = ReturnType<typeof createSiege>;

const apartBy = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
/** How loud a noise is to someone at a place. */
const loudAt = (at: Spot, noise: Spot & { loudness: number }) => noise.loudness - apartBy(at, noise);

/** The noise it goes to after this tick, and whether that one is still sounding. */
function listen(w: Walker, noises: readonly (Spot & { loudness: number })[]): { heard: Walker['heard']; sounding: boolean } {
  let heard = w.heard && { ...w.heard, loudness: w.heard.loudness - hearing.fadeMetres * TICK };
  if (heard && heard.loudness <= 0) heard = null;
  let sounding = false;
  for (const noise of noises) {
    if (heard && apartBy(heard, noise) <= hearing.samePlace && loudAt(w, noise) > 0) {
      heard = { ...noise };
      sounding = true;
    }
  }
  for (const noise of noises) {
    const loud = loudAt(w, noise);
    if (loud <= 0 || (heard && loud <= loudAt(w, heard) + hearing.margin)) continue;
    heard = { ...noise };
    sounding = true;
  }
  return { heard, sounding };
}

/** How far in from the sides of what it beats on one has to stand, so that its hands land on it. */
const inFrom = (on: Barrier) => (on.kind === 'door' ? data.face.handsMetres : 0);

/** The door or section it would have to break, if its hands can get at it. */
function touching(faces: Faces, w: Walker, barriers: Barriers, on: Barrier): boolean {
  if (!(on.kind === 'door' ? barriers.doors : barriers.sections)[on.index]) return false;
  const face = faceOf(faces, on);
  if (!onLevel(face, w)) return false;
  const a = along(face, w);
  if (a < face.low + inFrom(on) - 1e-6 || a > face.high - inFrom(on) + 1e-6) return false;
  return Math.abs(across(face, w) - face.middle) < keptOff(face, w.id) + rules.beatMetres;
}

/** The place in front of it to pound from, for one that has nearly got there. */
function stanceAt(grid: Grid, faces: Faces, w: Walker, barriers: Barriers, on: Barrier): { x: number; z: number } | undefined {
  const face = faceOf(faces, on);
  if (!onLevel(face, w)) return undefined;
  const a = along(face, w);
  const from = across(face, w) - face.middle;
  const off = keptOff(face, w.id);
  if (Math.abs(from) > off + 1 || a < face.low - 1 || a > face.high + 1) return undefined;
  const to = Math.min(face.high - inFrom(on), Math.max(face.low + inFrom(on), a));
  const out = face.middle + (Math.sign(from) || 1) * off;
  const at = face.axis === 'x' ? { x: out, y: w.y, z: to } : { x: to, y: w.y, z: out };
  const number = on.kind === 'door' ? on.index : grid.ground.doors.length + on.index;
  return grid.straight(w, at, barriers, number) ? at : undefined;
}

/** Which way is square on to a face from where it stands. */
const facing = (face: Face, at: Spot): number => {
  const back = Math.sign(across(face, at) - face.middle);
  return face.axis === 'x' ? Math.atan2(-back, 0) : Math.atan2(0, -back);
};

/** How far a body at a place is into whatever of these it is furthest into. */
export function sunk(at: Spot, solids: readonly Rect[]): number {
  let most = 0;
  for (const r of solids) {
    if (!inTheWay(r, at.x, at.z, at.y)) continue;
    const dx = at.x - Math.min(r.maxX, Math.max(r.minX, at.x));
    const dz = at.z - Math.min(r.maxZ, Math.max(r.minZ, at.z));
    most = Math.max(most, RADIUS - Math.hypot(dx, dz));
  }
  return most;
}

/** All of them know where the player is, as though each had just seen them. */
export const hunt = (dead: Dead): Dead => ({ ...dead, walkers: dead.walkers.map((w) => (standing(w) ? { ...w, seen: FORGET_TICKS } : w)) });

/** A tick of the dead. */
export function stepDead(siege: Siege, dead: Dead, around: Around): { dead: Dead; blows: Blow[] } {
  const { grid, paths, sight, faces } = siege;
  const { barriers, player } = around;
  const tick = dead.tick + 1;
  let rng = dead.rng;
  const random = () => {
    const roll = nextRandom(rng);
    rng = roll.state;
    return roll.value;
  };
  const between = ({ min, max }: { min: number; max: number }) => min + random() * (max - min);
  const blows: Blow[] = [];

  const noises = around.noises.flatMap((noise) => {
    const at = siege.nearest(noise);
    return at ? [{ ...at, loudness: noise.loudness }] : [];
  });

  // What each of them knows.
  const heardNow: boolean[] = [];
  const walkers = dead.walkers.map((was, i): Walker => {
    const w = { ...was, ticks: was.ticks + 1 };
    if (!standing(w)) return w;
    const { heard, sounding } = listen(w, noises);
    w.heard = heard;
    heardNow[i] = sounding;
    w.seen = Math.max(0, w.seen - 1);
    if (!player) w.seen = 0;
    else if ((tick + w.id) % rules.sightTicks === 0 && apartBy(w, player) <= rules.sightMetres && sight(w, player, barriers.doors)) w.seen = FORGET_TICKS;
    return w;
  });

  const places: { at: Spot; count: number }[] = [];
  for (const w of walkers) {
    if (!standing(w) || w.seen > 0 || !w.heard) continue;
    const place = places.find((p) => apartBy(p.at, w.heard!) <= hearing.samePlace);
    if (place) place.count++;
    else places.push({ at: w.heard, count: 1 });
  }
  const chased = walkers.some((w) => standing(w) && w.seen > 0);
  const ways = workOnPaths(paths, dead.ways, tick, barriers, chased ? player : undefined, places);

  /** The way to a noise: the one made for it, or failing that another that can be heard. */
  const channelFor = (w: Walker): number | undefined => {
    let other: number | undefined;
    for (let c = 1; c < ways.ready.length; c++) {
      const request = ways.ready[c];
      if (!request) continue;
      if (apartBy(request.goal, w.heard!) <= hearing.samePlace) return c;
      if (other === undefined && noises.some((n) => apartBy(request.goal, n) <= hearing.samePlace && loudAt(w, n) > 0)) other = c;
    }
    return other;
  };

  /** Where to head along a way, asked afresh only every few ticks. */
  const along = (w: Walker, channel: number | undefined, goal: Spot): Heading | null => {
    if (apartBy(w, goal) <= rules.directMetres && grid.straight(w, goal, barriers)) return { x: goal.x, z: goal.z };
    const near = w.head && Math.hypot(w.head.x - w.x, w.head.z - w.z) < 0.1;
    if (w.head && !near && (tick + w.id) % rules.headTicks !== 0) return w.head;
    const way = channel === undefined ? undefined : wayFor(paths, ways, channel);
    return (way && follow(way, w, barriers)) ?? null;
  };

  /**
   * Moves a body, keeping it out of everything solid. `slide` pushes out of one
   * thing at a time, so a gap narrower than a body would leave it in one side or
   * the other: a step that ends further into anything than it began isn't taken.
   */
  const up = upFaces(faces, barriers);
  const move = (w: Walker, dx: number, dz: number, held = true) => {
    const solids = grid.solidsAlong(w, { x: w.x + dx, z: w.z + dz }, barriers);
    const was = sunk(w, solids);
    for (const [x, z] of [[dx, dz], [dx, 0], [0, dz]] as const) {
      const slid = slide(w, x, z, RADIUS, solids, grid.ground.floors);
      const to = held ? holdOff(up, w.id, w, slid) : slid;
      if (sunk(to, solids) > was + 1e-7) continue;
      w.x = to.x;
      w.y = slid.y;
      w.z = to.z;
      return;
    }
  };

  const start = walkers.map((w) => ({ x: w.x, z: w.z }));
  /** How far each meant to go. */
  const meant: number[] = [];
  const doing: Doing[] = walkers.map((w) => w.doing);
  // One that a door has shut on, or that came at it from the side, is pushed back
  // to arm's length, whether it is on its feet or not.
  for (const w of walkers) {
    const out = crowded(up, w.id, w, w.doing === 'reach');
    const far = Math.hypot(out.x, out.z);
    if (far > 1e-9) {
      const part = Math.min(1, data.face.pushMetres / far);
      move(w, out.x * part, out.z * part, false);
    }
    if (standing(w)) w.cramped = cramped(faces, barriers, w);
  }

  /** Whether one that is pounding already has the place where this one is. */
  const taken = (i: number): boolean =>
    walkers.some((o, j) => j !== i && doing[j] === 'beat' && apartBy(o, walkers[i]!) < rules.apart * rules.abreast);

  walkers.forEach((w, i) => {
    meant[i] = 0;
    if (w.doing === 'down') return;
    if (w.doing === 'fall') {
      if (w.ticks >= FALL_TICKS) doing[i] = 'down';
      return;
    }
    if (w.doing === 'hit' && w.ticks < HIT_TICKS) return;

    let speed = rules.walkSpeed;
    let head: Heading | null = null;
    if (w.seen > 0 && player) {
      const dx = player.x - w.x;
      const dz = player.z - w.z;
      w.aim = null;
      if (Math.hypot(dx, dz) <= rules.reachMetres && Math.abs(player.y - w.y) <= rules.levelMetres && sight(w, player, barriers.doors)) {
        w.yaw = Math.atan2(dx, dz);
        w.head = null;
        w.stuck = 0;
        doing[i] = 'reach';
        return;
      }
      speed = rules.chaseSpeed;
      head = along(w, PLAYER, player);
      // With no way yet, or at the end of an old one, it makes straight for them.
      if (!head || (!head.breaks && Math.hypot(head.x - w.x, head.z - w.z) < 0.2)) head = { x: player.x, z: player.z };
      doing[i] = 'chase';
    } else if (w.heard) {
      w.aim = null;
      // There means able to walk straight up to it: close through a wall or from halfway up a stair isn't.
      const there = apartBy(w, w.heard) <= hearing.arriveMetres && grid.straight(w, w.heard, barriers);
      // Having got there and found it quiet, it forgets it.
      if (there && !heardNow[i]) w.heard = null;
      if (!there && w.heard) head = along(w, channelFor(w), w.heard);
      doing[i] = head ? 'walk' : 'idle';
    } else {
      w.rest--;
      if (w.aim && (w.rest <= 0 || w.stuck >= WAIT_TICKS || Math.hypot(w.aim.x - w.x, w.aim.z - w.z) < 0.2)) {
        w.aim = null;
        w.rest = ticks(between(rules.restSeconds));
      } else if (!w.aim && w.rest <= 0) {
        const turn = random() * Math.PI * 2;
        const far = between(rules.wanderMetres);
        const [x, z] = [w.x + Math.sin(turn) * far, w.z + Math.cos(turn) * far];
        const y = floorUnder(grid.ground.floors, x, z, w.y);
        if (y !== undefined && grid.straight(w, { x, y, z }, barriers)) {
          w.aim = { x, y, z };
          w.rest = ticks(rules.wanderSeconds);
          w.stuck = 0;
        }
      }
      if (w.aim) head = { x: w.aim.x, z: w.aim.z };
      doing[i] = head ? 'walk' : 'idle';
    }

    w.head = head;
    if (!head) return;
    const on = head.breaks;
    // There is only room for so many abreast. The rest wait behind them.
    const beating = on && touching(faces, w, barriers, on) && (w.doing === 'beat' || !taken(i));
    const to = (on && !beating && stanceAt(grid, faces, w, barriers, on)) || head;
    const [dx, dz] = [to.x - w.x, to.z - w.z];
    const far = Math.hypot(dx, dz);
    if (far > 1e-6) w.yaw = Math.atan2(dx, dz);
    if (on && beating) {
      doing[i] = 'beat';
      const face = faceOf(faces, on);
      w.yaw = facing(face, w);
      w.stuck = 0;
      // Right up to where its hands get to it.
      const short = Math.abs(across(face, w) - face.middle) - keptOff(face, w.id);
      if (short > 1e-3) {
        const by = -Math.sign(across(face, w) - face.middle) * Math.min(short, speed * TICK);
        move(w, face.axis === 'x' ? by : 0, face.axis === 'z' ? by : 0);
      }
      // It lands halfway through each swing.
      const swung = w.doing === 'beat' ? w.ticks : 0;
      if (swung % BLOW_TICKS === Math.floor(BLOW_TICKS / 2)) blows.push({ walker: w.id, on });
      return;
    }
    const step = Math.min(far, speed * w.pace * TICK);
    meant[i] = step;
    if (step > 0) move(w, (dx / far) * step, (dz / far) * step);
  });

  keepApart(walkers, doing, player, move);

  walkers.forEach((w, i) => {
    let next = doing[i]!;
    if (next === 'walk' || next === 'chase') {
      const went = Math.hypot(w.x - start[i]!.x, w.z - start[i]!.z);
      w.stuck = went < meant[i]! / 4 ? Math.min(2 * WAIT_TICKS, w.stuck + 1) : Math.max(0, w.stuck - 2);
      // Held up behind others, it waits rather than walk on the spot.
      if (w.stuck >= WAIT_TICKS || (w.doing === 'idle' && w.stuck > WAIT_TICKS / 2)) next = 'idle';
    }
    if (next !== w.doing) {
      w.doing = next;
      w.ticks = 0;
    }
  });

  return { dead: { tick, rng, walkers, ways }, blows };
}

/** Pushes bodies that are too close to each other, or to the player, out of each other. */
function keepApart(walkers: Walker[], doing: readonly Doing[], player: Spot | undefined, move: (w: Walker, dx: number, dz: number) => void): void {
  const push = walkers.map(() => ({ x: 0, z: 0 }));
  const up = walkers.map((_, i) => doing[i] !== 'fall' && doing[i] !== 'down');
  const between = (a: Walker, b: Spot, apart: number, turn: number) => {
    if (Math.abs(a.y - b.y) > rules.levelMetres) return undefined;
    const [dx, dz] = [a.x - b.x, a.z - b.z];
    const far = Math.hypot(dx, dz);
    if (far >= apart) return undefined;
    // Two on the very same spot go opposite ways.
    const [x, z] = far > 1e-6 ? [dx / far, dz / far] : [Math.sin(turn), Math.cos(turn)];
    return { x: x * (apart - far), z: z * (apart - far) };
  };
  walkers.forEach((a, i) => {
    if (!up[i]) return;
    for (let j = i + 1; j < walkers.length; j++) {
      if (!up[j]) continue;
      const by = between(a, walkers[j]!, rules.apart, a.id);
      if (!by) continue;
      // One that is pounding stands its ground, and the other gives way.
      const part = (doing[i] === 'beat') === (doing[j] === 'beat') ? 0.5 : doing[i] === 'beat' ? 0 : 1;
      push[i]!.x += by.x * part;
      push[i]!.z += by.z * part;
      push[j]!.x -= by.x * (1 - part);
      push[j]!.z -= by.z * (1 - part);
    }
    const off = player && between(a, player, 2 * RADIUS, a.id);
    if (off) {
      push[i]!.x += off.x;
      push[i]!.z += off.z;
    }
  });
  walkers.forEach((w, i) => {
    const { x, z } = push[i]!;
    const far = Math.hypot(x, z);
    if (far < 1e-6) return;
    const part = Math.min(1, rules.shove / far);
    move(w, x * part, z * part);
  });
}
