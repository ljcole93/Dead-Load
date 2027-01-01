// The dead as the game holds them: made the first time any are asked for, moved
// on a tick at a time, and read between ticks to be drawn smoothly.
import type { Readings } from '../sim/plant.ts';
import type { Door, Doorway } from '../world/doors.ts';
import { type Dead, createDead, createSiege, hunt, stepDead } from './dead.ts';
import { buildGrid, type Spot } from './grid.ts';
import { GAPS, barriersFor, gather, inTheDoorway, inWalls, withCount } from './horde.ts';
import { noiseAt, plantNoise } from './noise.ts';

/** What a tick of the game has to tell them. */
export interface Game {
  /** How many the test menu asks for. */
  count: number;
  /** Whether they all know where the player is. */
  hunting: boolean;
  player: Spot;
  sprinting: boolean;
  doors: readonly Door[];
  readings: Pick<Readings, 'generatorOutput' | 'safetyValves'>;
}

export function createNight(seed: number) {
  let siege: ReturnType<typeof createSiege> | undefined;
  let dead: Dead = createDead(seed);
  let before = dead.walkers;
  let doors: readonly Door[] = [];
  /** Held still, for counting what they cost to draw. */
  let frozen = false;
  const made = () => (siege ??= createSiege(buildGrid()));

  return {
    gaps: GAPS,
    /** Brings them in or sends them away. The first time, this takes a moment. */
    count(count: number): void {
      if (count <= 0 && !siege) return;
      const next = withCount(made(), dead, count);
      if (next !== dead) [dead, before] = [next, next.walkers];
    },
    tick(game: Game): void {
      this.count(game.count);
      doors = game.doors;
      if (!siege || dead.walkers.length === 0 || frozen) return;
      const noises = plantNoise(game.readings);
      if (game.sprinting) noises.push(noiseAt('sprint', game.player));
      before = dead.walkers;
      // Doors and sections don't give way yet (task 8), so the blows are left be.
      ({ dead } = stepDead(siege, game.hunting ? hunt(dead) : dead, { player: game.player, barriers: barriersFor(siege, doors), noises }));
    },
    /** Where they are, this far from the last tick but one to the last. */
    shown(part: number) {
      return dead.walkers.map((w, i) => {
        const was = before[i] ?? w;
        const between = (from: number, to: number) => from + (to - from) * part;
        return {
          x: between(was.x, w.x),
          y: between(was.y, w.y),
          z: between(was.z, w.z),
          yaw: w.yaw,
          doing: w.doing,
          struck: w.struck,
          near: w.near,
          cramped: w.cramped,
          ticks: was.doing === w.doing && w.ticks > 0 ? w.ticks - 1 + part : w.ticks,
        };
      });
    },
    /** True if one of them is standing where this door would shut. */
    holds: (doorway: Doorway): boolean => inTheDoorway(dead.walkers, doorway),
    /** Each of them, and how far into anything solid it is, for the scripts to check. */
    report() {
      const sunk = siege ? inWalls(siege, dead, barriersFor(siege, doors)) : [];
      return dead.walkers.map((w, i) => ({ x: w.x, y: w.y, z: w.z, doing: w.doing, seen: w.seen, sunk: sunk[i] ?? 0 }));
    },
    /** Stands them all in front of somebody and holds them there, to count what they cost to draw. */
    gather(eye: Spot, turn: number): void {
      if (!siege) return;
      dead = gather(siege, dead, eye, turn, barriersFor(siege, doors));
      before = dead.walkers;
      frozen = true;
    },
  };
}
