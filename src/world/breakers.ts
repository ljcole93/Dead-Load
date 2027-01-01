// The handles on the motors' breakers, in the switchgear and the motor control
// center. Up is on, and one that has tripped rests halfway to off, sticking out
// to the side. It is the only sign of that, with power or without. The rooms
// draw the doors and the plate and hub each handle turns on, from
// art/electrical_room.py. All the handles are drawn at once.
import { BoxGeometry, type BufferAttribute, type BufferGeometry, type Material, Mesh } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import jobs from '../data/jobs.json' with { type: 'json' };
import type { Motor, Readings } from '../sim/plant.ts';
import { STATION } from './layout.ts';

// Metres. How far in from a cabinet's side on the map its door is, by the way it faces.
const IN = { east: 0.1, west: 0.038 };
/** The hub's height on a full door of the switchgear. */
export const HUB_UP = 1.1;
export const ARM = { wide: 0.06, long: 0.23, deep: 0.03 };
export const GRIP = { wide: 0.085, long: 0.075, deep: 0.04 };
// Pale enough to read by the emergency lamps against its dark plate.
const PALE = 0xb9bbb0;
const BLACK = 0x26282a;

export interface Breakers {
  mesh: Mesh;
  watch(now: Readings): void;
}

/** `bake` colors a shape and works out the light on it. */
export function createBreakers(paint: Material, bake: (shape: BufferGeometry, color: number) => BufferGeometry): Breakers {
  const doors = STATION.BREAKERS.map((door) => {
    const motor = jobs.jobs.find((job) => job.at === door.name && job.does === 'reset')!.what as Motor;
    const out = door.faces === 'west' ? -1 : 1;
    const x = out > 0 ? door.maxX - IN.east : door.minX + IN.west;
    const z = (door.minZ + door.maxZ) / 2;
    /** The handle turned this far round from straight up, as seen from in front. */
    const at = (turn: number): BufferGeometry => {
      const part = (size: typeof ARM, along: number, color: number) =>
        bake(
          new BoxGeometry(size.deep, size.long, size.wide)
            .translate(0, along, 0)
            .scale(1, door.handle, door.handle)
            .rotateX(turn)
            .translate(x + (out * size.deep) / 2, door.hub, z),
          color,
        );
      return mergeGeometries([part(ARM, ARM.long / 2 - 0.02, PALE), part(GRIP, ARM.long - GRIP.long / 2 + 0.01, BLACK)]);
    };
    return { motor, on: at(0), tripped: at(Math.PI / 2), isTripped: false };
  });
  const shape = mergeGeometries(doors.map((door) => door.on));
  const each = doors[0]!.on.getAttribute('position').count;
  return {
    mesh: new Mesh(shape, paint),
    watch(now) {
      doors.forEach((door, i) => {
        const tripped = now.motorBreakerTripped[door.motor];
        if (tripped === door.isTripped) return;
        door.isTripped = tripped;
        const pose = tripped ? door.tripped : door.on;
        for (const name of ['position', 'normal', 'color', 'lit']) {
          const to = shape.getAttribute(name) as BufferAttribute;
          to.array.set(pose.getAttribute(name).array, i * each * to.itemSize);
          to.needsUpdate = true;
        }
      });
    },
  };
}
