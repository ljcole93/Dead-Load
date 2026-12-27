// Everything the new look adds to the plain station. It is only loaded when the
// test menu asks for it, so the plain look costs nothing extra.
import type { BufferGeometry, Material, Scene } from 'three';
import { buildBoilerHouse } from './boiler-house.ts';
import type { Rect } from './collision.ts';
import { buildControlRoom } from './control-room.ts';
import type { Door, Doorway } from './doors.ts';
import { createLamps } from './lamps.ts';
import { STATION } from './layout.ts';
import { BOILER_HOUSE, doorRoom, within } from './rooms.ts';
import type { Walker } from './walker.ts';
import { buildZombies } from './zombies.ts';

export interface NewLook {
  show(on: boolean, zombies: boolean): void;
  /** stirred is true while something that casts a shadow, such as a door, is moving. */
  update(walker: Walker, seconds: number, doors: readonly Door[], stirred: boolean): void;
  /** The leaf of a door in one of its rooms, where it stands when shut. */
  door(door: Doorway): { shape: BufferGeometry; paint: Material } | undefined;
  /** True while the player is shut in the boiler house, from where nothing east of it can be seen. */
  shutIn(walker: Walker, doors: readonly Door[]): boolean;
  /** How brightly the lamps burn: 1 as normal, 0 for a blackout. */
  power(level: number): void;
}

export async function createNewLook(scene: Scene, occluders: readonly Rect[]): Promise<NewLook> {
  const lamps = createLamps(occluders);
  const control = buildControlRoom(lamps);
  const boiler = await buildBoilerHouse(lamps);
  const dead = await buildZombies(lamps, boiler.room);
  const groups = [lamps.group, control.group, boiler.group, boiler.outside];
  scene.add(...groups, dead.group);
  const boilerDoors = STATION.DOORS.flatMap((door, i) => (doorRoom(door) === 'boiler' ? [i] : []));
  // The boiler house has no windows, so with its doors shut it can't be seen from
  // outside, nor the rest of the station from inside.
  const inside = (walker: Walker) => within(BOILER_HOUSE, walker.x, walker.y, walker.z, 0.5);
  const ajar = (doors: readonly Door[]) => boilerDoors.some((i) => (doors[i]?.amount ?? 0) > 0);
  let walking = false;
  return {
    show(on, zombies) {
      for (const group of groups) group.visible = on;
      walking = on && zombies;
      dead.group.visible = walking;
    },
    update(walker, seconds, doors, stirred) {
      boiler.group.visible = inside(walker) || ajar(doors);
      dead.group.visible = walking && boiler.group.visible;
      control.group.visible = !inside(walker) || ajar(doors);
      if (walking) dead.move(seconds);
      lamps.follow({ x: walker.x, y: walker.y, z: walker.z }, seconds, walking ? dead.spots : [], stirred);
    },
    door(door) {
      const room = doorRoom(door);
      return room === 'control' ? control.door(door) : room === 'boiler' ? boiler.door(door) : undefined;
    },
    shutIn: (walker, doors) => inside(walker) && !ajar(doors),
    power(level) {
      lamps.power.value = level;
    },
  };
}
