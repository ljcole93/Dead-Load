// The signs you can see, but for the steam: the shafts and shaking machines, the
// stack's smoke and the town's lights. Everything they are comes from readings.
import { Group } from 'three';
import type { Readings } from '../sim/plant.ts';
import { createFlame } from './flame.ts';
import type { Lamps } from './lamps.ts';
import { type Motion, createMotion } from './motion.ts';
import type { Place } from './sight.ts';
import { smokeFrom, townLit } from './signs.ts';
import { createStack } from './smoke.ts';
import { createTown } from './town.ts';

export interface Signs {
  /** Moves the machines. The rooms are built with it. */
  motion: Motion;
  /** What is drawn apart from the rooms. */
  group: Group;
  watch(now: Readings): void;
  update(seconds: number, seen: ReadonlySet<Place>, eye: { x: number; y: number; z: number }): void;
}

export function createSigns(lamps: Lamps): Signs {
  const motion = createMotion();
  const stack = createStack(lamps);
  const town = createTown();
  const flame = createFlame();
  const group = new Group();
  group.add(stack.group, town.points, flame.mesh);
  let reading: Readings | undefined;
  return {
    motion,
    group,
    watch(now) {
      reading = now;
      stack.pour(smokeFrom(now));
      flame.watch(now);
    },
    update(seconds, seen, eye) {
      if (!reading) return;
      motion.step(reading, seconds);
      stack.update(seconds, seen);
      flame.update(seconds, seen.has('boiler'), eye.y);
      const lit = townLit(reading);
      town.light(lit.lights, lit.brightness);
      town.points.position.set(eye.x, eye.y, eye.z);
      // Only the yards see past the walls.
      town.points.visible = lit.lights > 0 && seen.has('open');
    },
  };
}
