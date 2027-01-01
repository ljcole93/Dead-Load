// The ground the dead are on and what stands in their way. They are stopped by
// the same floors, walls, rails and machines as the player, with two changes:
// there is ground outside the fence, and the fence is one thin solid to a
// section, so that a section that is down leaves a gap.
import data from '../data/combat.json' with { type: 'json' };
import type { Rect } from '../world/collision.ts';
import { fenceSections } from '../world/fence-sections.ts';
import { STATION } from '../world/layout.ts';

const { outside, fenceThickness } = data.way;

/** What is in the way just now, door by door and section by section, as numbered in the station. */
export interface Barriers {
  /** Shut, or not yet clear of the doorway, and not broken. */
  doors: readonly boolean[];
  /** Standing. */
  sections: readonly boolean[];
}

/** Something the dead can break to get through. */
export interface Barrier {
  kind: 'door' | 'section';
  index: number;
}

/** One solid for each section, outside the line that the player is stopped at. */
function sectionSolids(station: typeof STATION): Rect[] {
  const { BOUNDS, FENCE } = station;
  return fenceSections(station).sections.map(({ x, z, length }) => {
    const top = FENCE!.height;
    const out = (at: number, low: number) => (Math.abs(at - low) < 0.01 ? [at - fenceThickness, at] : [at, at + fenceThickness]) as [number, number];
    if (Math.abs(z - BOUNDS.minZ) < 0.01 || Math.abs(z - BOUNDS.maxZ) < 0.01) {
      const [minZ, maxZ] = out(z, BOUNDS.minZ);
      return { minX: x - length / 2, maxX: x + length / 2, minZ, maxZ, top };
    }
    const [minX, maxX] = out(x, BOUNDS.minX);
    return { minX, maxX, minZ: z - length / 2, maxZ: z + length / 2, top };
  });
}

export function buildGround(station: typeof STATION = STATION) {
  const { BOUNDS, FENCE, DOORS, DECKS, STAIRS, SOLIDS } = station;
  const around: Rect = {
    minX: BOUNDS.minX - outside,
    maxX: BOUNDS.maxX + outside,
    minZ: BOUNDS.minZ - outside,
    maxZ: BOUNDS.maxZ + outside,
  };
  // The player's fence is a wall a cell thick all round the ground. It gives way
  // here to the sections and the gate, which is never broken.
  const gate: Rect[] = FENCE
    ? [{ minX: FENCE.gate.x, maxX: FENCE.gate.x + fenceThickness, minZ: FENCE.gate.minZ, maxZ: FENCE.gate.maxZ, top: FENCE.height }]
    : [];
  return {
    around,
    floors: [{ ...around, top: 0 }, ...DECKS, ...STAIRS] as readonly Rect[],
    /** What never moves. */
    fixed: [...SOLIDS.filter((s) => s.kind !== 'fence'), ...gate] as readonly Rect[],
    gate: gate as readonly Rect[],
    doors: DOORS as readonly Rect[],
    sections: sectionSolids(station) as readonly Rect[],
  };
}

export type Ground = ReturnType<typeof buildGround>;

/** Everything one of the dead can walk into just now. */
export function solidsFor(ground: Ground, barriers: Barriers): Rect[] {
  return [
    ...ground.fixed,
    ...ground.doors.filter((_, i) => barriers.doors[i]),
    ...ground.sections.filter((_, i) => barriers.sections[i]),
  ];
}
