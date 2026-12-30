// The station as it is seen: its rooms, yards, lamps, steam, signs of life and
// the dead. It is loaded apart from the rest, so that the loading screen is up
// while it comes.
import { Box3, type BufferGeometry, type Frustum, type Material, Mesh, MeshBasicMaterial, type Object3D, PMREMGenerator, type Scene, Vector3, type WebGLRenderer } from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import boilerModels from '../assets/models/boiler-house.glb?url';
import electricalModels from '../assets/models/electrical-room.glb?url';
import pumpModels from '../assets/models/pump-room.glb?url';
import turbineModels from '../assets/models/turbine-hall.glb?url';
import boilerHouse from '../data/boiler-house.json' with { type: 'json' };
import electricalRoom from '../data/electrical-room.json' with { type: 'json' };
import player from '../data/player.json' with { type: 'json' };
import pumpRoom from '../data/pump-room.json' with { type: 'json' };
import turbineHall from '../data/turbine-hall.json' with { type: 'json' };
import type { Rect } from './collision.ts';
import { buildControlRoom } from './control-room.ts';
import type { Door, Doorway } from './doors.ts';
import { cellsOf, IN_WALL, leafSeen, openings, screened, seenThrough } from './doorway.ts';
import { lightFrom } from './emergency.ts';
import { buildHall, loadKit } from './hall.ts';
import { createLamps } from './lamps.ts';
import { STATION } from './layout.ts';
import type { Burning } from './light.ts';
import { BUILDING, CONTROL_ROOM, HALLS, doorRoom, outdoors, within } from './rooms.ts';
import { type Loose, type Place, WINDOWS, couldShow, deckHides, inSight } from './sight.ts';
import { createSigns } from './show-signs.ts';
import { createSteam } from './steam.ts';
import type { Readings } from '../sim/plant.ts';
import type { Walker } from './walker.ts';
import type { Jolt } from './weapon.ts';
import { buildYards } from './yards.ts';
import { type Shown, buildZombies } from './zombies.ts';

export interface StationScene {
  /** Everything it draws, apart from the doors. */
  parts: Object3D[];
  /** on is false to keep it all hidden, as while it is made ready. */
  show(on: boolean): void;
  /** Takes where the dead are. gaps are the fence sections down, which lie flat while there are any of them. */
  dead(now: readonly Shown[], gaps: readonly number[]): void;
  /**
   * stirred is true while something that casts a shadow, such as a door, is
   * moving. Returns how far a shot jolts the view, if the gun is out.
   */
  update(walker: Walker, seconds: number, doors: readonly Door[], stirred: boolean): Jolt | undefined;
  /** Turns the wheels of the hand valve and the steam isolation valve to these angles. */
  turnWheels(feedwater: number, isolation: number): void;
  /** Turns the boiler drain's wheel to this angle. */
  turnDrain(angle: number): void;
  /** The leaf of a door in one of its rooms, where it stands when shut. */
  door(door: Doorway): { shape: BufferGeometry; paint: Material } | undefined;
  /** True if something that no room builds could be in view from where the player stands. */
  couldShow(box: Box3, kind: Loose): boolean;
  /** Shows what the plant reads: the steam, the smoke, the machines and the town's lights. */
  watch(now: Readings): void;
  /** True if a door has something in sight on one side of it. */
  doorSeen(door: number): boolean;
  /** How many puffs of steam are in the air. */
  puffs(): number;
  /** Leaves out the parts of the halls that are off the screen, and rooms past windows that are. */
  trim(view: Frustum): void;
  /** Sets how brightly the lamps burn. */
  burn(lamps: Burning): void;
}

/** How far a fence section that is down has tipped over, in radians. */
const FLAT = 1.52;

/** A plain lit room, blurred, for shiny surfaces to reflect. Made once, on the phone. */
function surroundings(renderer: WebGLRenderer) {
  const maker = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const { texture } = maker.fromScene(room, 0.04);
  room.dispose();
  maker.dispose();
  return texture;
}

export async function createStationScene(scene: Scene, occluders: readonly Rect[], renderer: WebGLRenderer): Promise<StationScene> {
  // A round tank slung up among the lamps would only black out its own underside,
  // as the stored light takes it for a box. The real-time lamps still shade it.
  const slung = STATION.EQUIPMENT.filter((e) => e.name in pumpRoom.hangers);
  const holds = (e: (typeof slung)[number], r: Rect) => r.minX >= e.minX && r.maxX <= e.maxX && r.minZ >= e.minZ && r.maxZ <= e.maxZ && (r.bottom ?? 0) >= e.bottom;
  const around = surroundings(renderer);
  const lamps = createLamps(occluders.filter((r) => !slung.some((e) => holds(e, r))), around, STATION.EMERGENCY_LAMPS.map(lightFrom));
  const control = buildControlRoom(lamps);
  const kit = await loadKit();
  const signs = createSigns(lamps);
  const [boiler, pump, electrical, turbine] = await Promise.all([
    buildHall('boiler', boilerHouse, boilerModels, kit, lamps, signs.motion),
    buildHall('pump', pumpRoom, pumpModels, kit, lamps, signs.motion),
    buildHall('electrical', electricalRoom, electricalModels, kit, lamps, signs.motion),
    buildHall('turbine', turbineHall, turbineModels, kit, lamps, signs.motion),
  ]);
  const halls = { boiler, pump, electrical, turbine };
  // After the rooms, so that a lamp is shared with a room before a yard.
  const yards = await buildYards(kit, lamps);
  const rooms = Object.entries({ control, ...halls }) as [Place, { group: Object3D }][];
  const query = new URLSearchParams(location.search);
  const dead = await buildZombies(lamps, around, query);
  // Only what asks for the weapon loads any of it.
  const asked = query.get('weapon');
  const weapon = asked === null ? undefined : await (await import('./weapon.ts')).buildWeapon(lamps, around, asked);
  if (weapon) scene.add(...weapon.meshes, weapon.light);
  const parts = [control.group, ...Object.values(halls).flatMap((hall) => [hall.group, hall.outside, hall.overWalls]), yards.group, yards.tall];
  scene.add(lamps.group, ...parts, dead.group);
  const steam = createSteam(lamps);
  scene.add(steam.group, signs.group);
  const wheel = Object.values(halls).find((hall) => hall.wheel)?.wheel;
  const handwheel = Object.values(halls).find((hall) => hall.handwheel)?.handwheel;
  const drainWheels = Object.values(halls).flatMap((hall) => hall.drainWheels);
  // Three.js does this by the ball round each part, which for ones this long is nearly always in view.
  const still = [...Object.values(halls), yards].flatMap((hall) => hall.still.map((part) => ({ part, box: new Box3().setFromObject(part) })));
  // Each room's surfaces, sorted so that only what shows through its doorways need be drawn from outside it.
  const sorted = rooms.map(([name, { group }]) => ({
    name,
    box: name === 'control' ? CONTROL_ROOM : HALLS[name as keyof typeof HALLS],
    parts: (name === 'control' ? group.children : halls[name as keyof typeof HALLS].still.filter((part) => part.parent === group))
      .filter((part): part is Mesh<BufferGeometry> => part instanceof Mesh && !(part.material instanceof MeshBasicMaterial))
      .map((part) => cellsOf(part, name)),
  }));
  let shut: readonly Door[] = [];
  let recast = false;
  let passed = 0;
  let down: readonly number[] = [];
  let seen: ReadonlySet<Place> = new Set();
  /** What is in sight without looking through the control room's windows. */
  let near: ReadonlySet<Place> = new Set();
  const windows = WINDOWS.map((w) => ({ hole: w, box: new Box3(new Vector3(w.minX, w.bottom, w.minZ), new Vector3(w.maxX, w.top, w.maxZ)) }));
  const eye = { x: 0, y: 0, z: 0 };
  return {
    parts: [...parts, dead.group, steam.group, signs.group, ...(weapon?.meshes ?? [])],
    show(on) {
      for (const group of [lamps.group, ...parts, dead.group, steam.group, signs.group]) group.visible = on;
    },
    dead(now, gaps) {
      dead.show(now);
      const wanted = now.length > 0 ? gaps : [];
      if (wanted.join() === down.join()) return;
      for (const section of down) yards.stand(section, 0);
      for (const section of wanted) yards.stand(section, FLAT);
      down = [...wanted];
    },
    update(walker, seconds, doors, stirred) {
      shut = doors;
      seen = inSight(walker, doors);
      near = inSight(walker, doors, false);
      Object.assign(eye, { x: walker.x, y: walker.y + player.eyeHeight, z: walker.z });
      passed = seconds;
      steam.update(seconds, seen);
      signs.update(seconds, seen, eye);
      lamps.follow({ x: walker.x, y: walker.y, z: walker.z }, seconds, dead.spots, stirred || recast);
      return weapon?.update(walker, seconds);
    },
    turnWheels(feedwater, isolation) {
      if (wheel) wheel.rotation.z = feedwater;
      if (handwheel) handwheel.rotation.z = isolation;
    },
    turnDrain(angle) {
      for (const each of drainWheels) each.rotation.z = angle;
    },
    door(door) {
      const room = doorRoom(door);
      return room === 'control' ? control.door(door) : room && halls[room].door(door);
    },
    watch(now) {
      steam.lift(now.safetyValves);
      signs.watch(now);
    },
    puffs: () => steam.count(),
    couldShow: (box, kind) => couldShow(seen, box, kind),
    doorSeen: (door) => leafSeen(seen, eye, door, shut),
    trim(view) {
      const glass = windows.some(({ hole, box }) => view.intersectsBox(box) && !deckHides(eye, hole));
      for (const [name, { group }] of rooms) group.visible = near.has(name) || (seen.has(name) && glass);
      // The next picture's shadows are worked out again if a different set now casts them.
      recast = dead.draw(passed, eye, view, seen);
      for (const { name, box, parts } of sorted) {
        const inside = within(box, eye.x, eye.y, eye.z, IN_WALL);
        if (!(name === 'control' ? control : halls[name as keyof typeof halls]).group.visible) continue;
        const test = inside ? undefined : seenThrough(eye, name, openings(name, shut));
        for (const part of parts) part.show(test);
      }
      yards.group.visible = seen.has('open');
      // The boiler house has no roof, so what stands over its walls shows from the yards, and theirs from in it.
      const open = seen.has('open') || seen.has('boiler');
      yards.tall.visible = open;
      // Not from the gate yard: from anywhere in it the line over its wall passes high over the highest pipe.
      for (const hall of Object.values(halls)) hall.overWalls.visible = open && eye.x <= BUILDING.maxX;
      for (const { part, box } of still) part.visible = view.intersectsBox(box);
      // On top of a casing its own sides are out of sight: the deck up there reaches its edges.
      for (const { casing } of Object.values(halls)) {
        const on = casing.under.some((r) => eye.y > (r.top ?? 0) && eye.x >= r.minX && eye.x <= r.maxX && eye.z >= r.minZ && eye.z <= r.maxZ);
        if (on) for (const mesh of casing.meshes) mesh.visible = false;
      }
      const hidden = screened(eye);
      if (hidden) for (const mesh of yards.flank[hidden]) mesh.visible = false;
      // Up on the boiler, over the walls of the building.
      if (eye.y > STATION.WALL_HEIGHT && !outdoors(eye.x, eye.z)) for (const mesh of yards.hidden) mesh.visible = false;
    },
    burn: (burning) => lamps.burn(burning),
  };
}
