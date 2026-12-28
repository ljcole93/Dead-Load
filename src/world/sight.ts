// Which rooms can be seen from where the player stands, going by the doors that
// are shut. Whatever is out of sight need not be drawn.
import type { Door } from './doors.ts';
import { STATION } from './layout.ts';
import { CONTROL_ROOM, ENCLOSED, HALLS, type HallName, hallAt, within } from './rooms.ts';

/** A room with walls round it, or everywhere else, which is taken as one. */
export type Place = HallName | 'control' | 'open' | (string & {});

function placeAt(x: number, y: number, z: number, margin = 0): Place | undefined {
  if (within(CONTROL_ROOM, x, y, z, margin)) return 'control';
  return hallAt(x, y, z, margin) ?? ENCLOSED.find((e) => within(e.box, x, y, z, margin))?.name;
}

/** What each door has on its two sides. */
const SIDES: readonly [Place, Place][] = STATION.DOORS.map((door) => {
  const [x, z] = [(door.minX + door.maxX) / 2, (door.minZ + door.maxZ) / 2];
  // Doors stand in the middle of a wall as thick as a cell.
  const past = STATION.CELL / 2 + 0.2;
  const [across, along] = door.maxX - door.minX < door.maxZ - door.minZ ? [past, 0] : [0, past];
  const side = (way: number) => placeAt(x + across * way, door.bottom + 0.1, z + along * way) ?? 'open';
  return [side(-1), side(1)];
});

/** The player's own room, and all that can be reached from it past doors that are even a little open. */
export function inSight(at: { x: number; y: number; z: number }, doors: readonly Door[]): ReadonlySet<Place> {
  const start = placeAt(at.x, at.y + 0.1, at.z) ?? placeAt(at.x, at.y + 0.1, at.z, 0.6) ?? 'open';
  const seen = new Set<Place>([start]);
  // The control room's windows look into the turbine hall.
  const links = [['control', 'open'] as const, ...SIDES.filter((_, i) => (doors[i]?.amount ?? 0) > 0)];
  for (const place of seen) {
    for (const [a, b] of links) {
      if (a === place) seen.add(b);
      if (b === place) seen.add(a);
    }
  }
  return seen;
}

type Corner = { x: number; z: number };

/** True for something left from the plain look that could be in view, given the rooms that are. */
export function couldShow(seen: ReadonlySet<Place>, box: { min: Corner; max: Corner }, sign: boolean): boolean {
  if ([...seen].some((place) => !(place in HALLS))) return true;
  // The boiler house has no roof, so the tops of things in the yard show over its walls.
  if (seen.has('boiler') && box.min.x < HALLS.boiler.maxX - 0.01) return true;
  // Halls draw everything of their own but the signs.
  if (!sign) return false;
  return [...seen].some((place) => {
    const hall = HALLS[place as HallName];
    return box.max.x > hall.minX - 0.1 && box.min.x < hall.maxX + 0.1 && box.max.z > hall.minZ - 0.1 && box.min.z < hall.maxZ + 0.1;
  });
}
