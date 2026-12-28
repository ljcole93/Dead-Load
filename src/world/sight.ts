// Which rooms can be seen from where the player stands, going by the doors that
// are shut. Whatever is out of sight need not be drawn.
import controlRoom from '../data/control-room.json' with { type: 'json' };
import type { Door } from './doors.ts';
import { STATION } from './layout.ts';
import { BUILDING, type Box, CONTROL_ROOM, HALLS, type HallName, hallAt, within } from './rooms.ts';

const { CELL, DECKS } = STATION;

/** A room with walls round it, or 'open' for the yards all round them. */
export type Place = HallName | 'control' | 'open';

const placeAt = (x: number, y: number, z: number, margin = 0): Place | undefined => (within(CONTROL_ROOM, x, y, z, margin) ? 'control' : hallAt(x, y, z, margin));

/** What each door has on its two sides. */
export const SIDES: readonly [Place, Place][] = STATION.DOORS.map((door) => {
  const [x, z] = [(door.minX + door.maxX) / 2, (door.minZ + door.maxZ) / 2];
  // Doors stand in the middle of a wall as thick as a cell.
  const past = CELL / 2 + 0.2;
  const [across, along] = door.maxX - door.minX < door.maxZ - door.minZ ? [past, 0] : [0, past];
  const side = (way: number) => placeAt(x + across * way, door.bottom + 0.1, z + along * way) ?? 'open';
  return [side(-1), side(1)];
});

/**
 * The player's own room, and all that can be reached from it past doors that are even a little open.
 * The control room's windows look into the turbine hall, unless glass is false.
 */
export function inSight(at: Corner, doors: readonly Door[], glass = true): ReadonlySet<Place> {
  const start = placeAt(at.x, at.y + 0.1, at.z) ?? placeAt(at.x, at.y + 0.1, at.z, 0.6) ?? 'open';
  const seen = new Set<Place>([start]);
  const links = [...(glass ? [['control', 'turbine'] as const] : []), ...SIDES.filter((_, i) => (doors[i]?.amount ?? 0) > 0)];
  for (const place of seen) {
    for (const [a, b] of links) {
      if (a === place) seen.add(b);
      if (b === place) seen.add(a);
    }
  }
  return seen;
}

type Corner = { x: number; y: number; z: number };
type Bounds = { min: Corner; max: Corner };

/** The holes for those windows, right through the wall. */
export const WINDOWS: readonly Box[] = controlRoom.windows.map((w) => ({
  minX: w.x * CELL,
  maxX: (w.x + 1) * CELL,
  minZ: w.z * CELL,
  maxZ: (w.z + w.length) * CELL,
  bottom: controlRoom.floor + w.bottom,
  top: controlRoom.floor + w.top,
}));

/** True if somebody on the ground can't see any of a window because of one deck, such as the gallery right under it. */
export function deckHides(eye: Corner, window: Box): boolean {
  const side = eye.x > window.maxX ? window.maxX : window.minX;
  return DECKS.some((deck) => {
    const top = deck.top ?? 0;
    if (eye.y >= top || window.bottom <= top) return false;
    // Both are flat, so if the deck is in the way of every corner it hides all between them.
    return [window.bottom, window.top].every((y) =>
      [window.minZ, window.maxZ].every((z) => {
        const part = (top - eye.y) / (y - eye.y);
        const [x, along] = [eye.x + (side - eye.x) * part, eye.z + (z - eye.z) * part];
        return x >= deck.minX && x <= deck.maxX && along >= deck.minZ && along <= deck.maxZ;
      }),
    );
  });
}

const overlap = (box: Bounds, room: Box) => box.max.x > room.minX - 0.1 && box.min.x < room.maxX + 0.1 && box.max.z > room.minZ - 0.1 && box.min.z < room.maxZ + 0.1;

/** What is left from the plain look: signs, the walls and roofs, and the rest. */
export type Left = 'sign' | 'shell' | 'rest';

/** True if any of a box is out of doors. */
const outside = ({ min, max }: Bounds) => min.x < BUILDING.minX || max.x > BUILDING.maxX || min.z < BUILDING.minZ || max.z > BUILDING.maxZ;

/** True if a door has a room in sight on one side of it, or the yards. */
export const doorSeen = (seen: ReadonlySet<Place>, door: number): boolean => SIDES[door]!.some((place) => seen.has(place));

/** True for something left from the plain look that could be in view, given the rooms that are. */
export function couldShow(seen: ReadonlySet<Place>, box: Bounds, kind: Left): boolean {
  // What is indoors shows only with its room, even from the yards.
  if (seen.has('open') && (kind === 'shell' || outside(box))) return true;
  // The boiler house has no roof, so whatever is taller than its walls shows over them.
  if (seen.has('boiler') && box.min.x < HALLS.boiler.maxX - 0.01 && box.max.y > STATION.WALL_HEIGHT) return true;
  // Every room lays its own surfaces over the walls.
  if (kind === 'shell') return false;
  // The control room keeps some of its plain furniture. Halls draw everything of their own but the signs.
  // What it keeps is on its own floor or above, never in the room under it.
  if (seen.has('control') && overlap(box, CONTROL_ROOM) && box.max.y > CONTROL_ROOM.bottom) return true;
  return kind === 'sign' && [...seen].some((place) => place in HALLS && overlap(box, HALLS[place as HallName]));
}
