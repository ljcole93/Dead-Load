// How much light falls on a point: a little from the night sky and the rest from
// lamps. Worked out once when the station is drawn, so it costs nothing a frame.
// The lamps can still go out, as their part is kept apart from the sky's.
import light from '../data/light.json' with { type: 'json' };
import type { Readings } from '../sim/plant.ts';
import type { Rect } from './collision.ts';

export interface Point {
  x: number;
  y: number;
  z: number;
}

/** True if the straight line between two points passes through the box. */
function blocks(box: Rect, a: Point, b: Point): boolean {
  let enter = 0;
  let leave = 1;
  const sides: [number, number, number, number][] = [
    [a.x, b.x - a.x, box.minX, box.maxX],
    [a.y, b.y - a.y, box.bottom ?? 0, box.top ?? Infinity],
    [a.z, b.z - a.z, box.minZ, box.maxZ],
  ];
  for (const [from, run, min, max] of sides) {
    if (run === 0) {
      if (from <= min || from >= max) return false;
      continue;
    }
    const first = (min - from) / run;
    const second = (max - from) / run;
    enter = Math.max(enter, Math.min(first, second));
    leave = Math.min(leave, Math.max(first, second));
    if (enter >= leave) return false;
  }
  return true;
}

const holds = (box: Rect, at: Point): boolean =>
  at.x > box.minX && at.x < box.maxX && at.z > box.minZ && at.z < box.maxZ && at.y > (box.bottom ?? 0) && at.y < (box.top ?? Infinity);

/**
 * The boxes a machine casts its shadow with. A round one gets the box that fits
 * inside it, or it would stand in its own light, and a heap casts none. Light
 * gets in between the legs of one that has them.
 */
export function shadowBox<T extends Rect & { shape: string; bottom: number; top: number; legs?: number }>(machine: T): Rect | undefined {
  if (machine.shape === 'box') return machine.legs ? { ...machine, bottom: machine.bottom + machine.legs } : machine;
  if (machine.shape === 'heap') return undefined;
  // The part of a circle's width that a square inside it takes up, a touch under.
  const inside = 0.69;
  const squeeze = (min: number, max: number): [number, number] => {
    const middle = (min + max) / 2;
    const half = ((max - min) / 2) * inside;
    return [middle - half, middle + half];
  };
  const [minX, maxX] = machine.shape === 'lieX' ? [machine.minX, machine.maxX] : squeeze(machine.minX, machine.maxX);
  const [minZ, maxZ] = machine.shape === 'lieZ' ? [machine.minZ, machine.maxZ] : squeeze(machine.minZ, machine.maxZ);
  const [bottom, top] =
    machine.shape === 'lieX' || machine.shape === 'lieZ' ? squeeze(machine.bottom, machine.top) : [machine.bottom, machine.top];
  return { minX, maxX, minZ, maxZ, bottom, top };
}

/** Light on a surface, with the sky's part kept apart from the lamps'. */
export interface LightParts {
  /** How much night sky it gets. */
  sky: number;
  /** How much lamp light it gets. */
  glow: number;
  /** Which way most of the lamp light comes from. It is short if it comes from all round. */
  toward: Point;
}

/** How much of the night sky's light a surface gets, facing the way of its normal. */
export function skyOn(normal: Point, { up, side, down, lean }: Omit<typeof light.moon, 'color'>): number {
  return normal.y > 0.5 ? up : normal.y < -0.5 ? down : side + lean * (normal.x + 0.5 * normal.z);
}

/**
 * Returns a function giving the light on a surface at a point, facing the way of
 * its normal. The parts are apart so that the lamps can go out on their own.
 * With within, a box that the point is inside of doesn't shade it: that is for
 * machines, which don't fill all of the box they stand in.
 */
export function lightParts(lamps: readonly Point[], occluders: readonly Rect[]): (at: Point, normal: Point, within?: boolean) => LightParts {
  const { moon, lamp } = light;
  const reach = lamp.reach;
  // Each lamp only checks what is near enough to stand in its way.
  const lit = lamps.map((at) => ({
    at,
    near: occluders.filter(
      (o) =>
        o.minX < at.x + reach && o.maxX > at.x - reach && o.minZ < at.z + reach && o.maxZ > at.z - reach &&
        (o.bottom ?? 0) < at.y + reach && (o.top ?? Infinity) > at.y - reach,
    ),
  }));

  return (at, normal, within = false) => {
    const sky = skyOn(normal, moon);
    // Just off the surface, so it doesn't stand in its own light.
    const from = { x: at.x + normal.x * 0.05, y: at.y + normal.y * 0.05, z: at.z + normal.z * 0.05 };
    let glow = 0;
    const toward = { x: 0, y: 0, z: 0 };
    for (const { at: source, near } of lit) {
      const x = source.x - from.x;
      const y = source.y - from.y;
      const z = source.z - from.z;
      const away = Math.hypot(x, y, z);
      if (away >= reach) continue;
      // Surfaces edge on to a lamp still catch a little of it.
      const facing = away === 0 ? 1 : (x * normal.x + y * normal.y + z * normal.z) / away;
      const angle = Math.max(0, (facing + lamp.wrap) / (1 + lamp.wrap));
      if (angle === 0 || near.some((o) => blocks(o, from, source) && !(within && holds(o, from)))) continue;
      const part = lamp.strength * angle * (1 - away / reach) ** 1.5;
      glow += part;
      if (away === 0) continue;
      toward.x += (part * x) / away;
      toward.y += (part * y) / away;
      toward.z += (part * z) / away;
    }
    if (glow > 0) for (const axis of ['x', 'y', 'z'] as const) toward[axis] /= glow;
    return { sky, glow: Math.min(glow, lamp.most), toward };
  };
}

/** How brightly the lamps burn, from 0, out, to 1. */
export interface Burning {
  station: number;
  emergency: number;
}

/**
 * How the plant would have them burn. The station's lamps need its supply. The
 * emergency lamps run on the batteries, only while the others are out, and fade
 * as the last of the charge goes.
 */
export const lampsFor = (now: Pick<Readings, 'stationPowered' | 'batteryCharge'>): Burning =>
  now.stationPowered ? { station: 1, emergency: 0 } : { station: 0, emergency: Math.min(1, now.batteryCharge / light.emergency.fadesBelow) };

/** Moves the lamps toward that. None goes out or comes on all at once. */
export function fadeLamps(from: Burning, to: Burning, seconds: number): Burning {
  const step = seconds / light.fadeSeconds;
  const fade = (a: number, b: number) => a + Math.min(step, Math.max(-step, b - a));
  return { station: fade(from.station, to.station), emergency: fade(from.emergency, to.emergency) };
}
