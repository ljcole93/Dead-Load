// One of the station's big rooms. Walls, floors, decks, stairs
// and rails are built from the layout, and the machines come from the scripts in
// art/. It only dresses the room. What can be walked into is still the map's.
import {
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  type Material,
  Matrix4,
  type Object3D,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
  Vector2,
  Vector3,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import concreteColor from '../assets/textures/Concrete049_1K-JPG_Color.jpg';
import concreteNormal from '../assets/textures/Concrete049_1K-JPG_NormalGL.jpg';
import plateColor from '../assets/textures/MetalPlates001_1K-JPG_Color.jpg';
import plateNormal from '../assets/textures/MetalPlates001_1K-JPG_NormalGL.jpg';
import plateRough from '../assets/textures/MetalPlates001_1K-JPG_Roughness.jpg';
import fittingModels from '../assets/models/fittings.glb?url';
import light from '../data/light.json' with { type: 'json' };
import finishes from '../data/finish.json' with { type: 'json' };
import look from '../data/look.json' with { type: 'json' };
import pipeData from '../data/pipes.json' with { type: 'json' };
import units from '../data/units.json' with { type: 'json' };
import { nextRandom } from '../sim/rng.ts';
import { type Rect, topAt } from './collision.ts';
import { emergencyLamp, lightFrom } from './emergency.ts';
import { type Lamps, type Room } from './lamps.ts';
import { STATION } from './layout.ts';
import { TURN, modelName } from './models.ts';
import type { Motion } from './motion.ts';
import { ductLengths, ductRibs, fitted, pipeColor, pipeLengths, pipeSides } from './pipes.ts';
import { HALLS, type HallName, deckHall, doorstep, hallOf, pipeHall, within } from './rooms.ts';
import { casts } from './shadows.ts';
import { SKIN, ahead, reach, skinOver, trimmed } from './skin.ts';
import { signCells, signTall } from './signs-paint.ts';
import { type PlateList, dials, formwork, plates, wornPaint } from './textures.ts';

const { CELL, DECK_THICKNESS, DECKS, DOORS, DUCTS, EMERGENCY_LAMPS, EQUIPMENT, LAMPS, PIPES, ROOFS, SIGNS, SOLIDS, STAIRS, VALVE, WALL_HEIGHT } = STATION;
type Tint = readonly number[];
type Paint = 'floor' | 'wall' | 'plate' | 'paint' | 'dial' | 'glow';

// How finely surfaces are cut, so that stored light can vary over them.
const FINE = 1;
const STEP_RISE = 0.2;

const cut = (metres: number) => Math.max(1, Math.round(metres / FINE));

/** Gives a shape one color, with nothing closed in unless it says so. */
export function tinted(shape: BufferGeometry, tint: Tint, shut: (y: number) => number = () => 1): BufferGeometry {
  const at = shape.getAttribute('position');
  const colors = new Float32Array(at.count * 4);
  for (let i = 0; i < at.count; i++) colors.set([tint[0]!, tint[1]!, tint[2]!, shut(at.getY(i))], i * 4);
  return shape.setAttribute('color', new Float32BufferAttribute(colors, 4));
}

/** Lays a texture straight on in metres, from whichever way each corner faces most. */
export function laid(shape: BufferGeometry): BufferGeometry {
  const at = shape.getAttribute('position');
  const normal = shape.getAttribute('normal');
  const uv = shape.getAttribute('uv');
  for (let i = 0; i < at.count; i++) {
    const [x, y, z] = [Math.abs(normal.getX(i)), Math.abs(normal.getY(i)), Math.abs(normal.getZ(i))];
    if (y > Math.max(x, z)) uv.setXY(i, at.getX(i), at.getZ(i));
    else if (x > z) uv.setXY(i, at.getZ(i), at.getY(i));
    else uv.setXY(i, at.getX(i), at.getY(i));
  }
  return shape;
}

export function block(minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number, tint: Tint, fine = true): BufferGeometry {
  const [w, h, d] = [maxX - minX, maxY - minY, maxZ - minZ];
  const middle = [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2] as const;
  const shape = fine ? new BoxGeometry(w, h, d, cut(w), cut(h), cut(d)) : new BoxGeometry(w, h, d);
  // Being cut up makes no odds to its shadow, so that comes from a plain box.
  if (fine) shape.userData['caster'] = new BoxGeometry(w, h, d).translate(...middle);
  return tinted(laid(shape.translate(...middle)), tint);
}

/** Takes away the sides of a plain box that can never be seen: 0 and 1 are its ends in x, 2 and 3 its top and bottom, 4 and 5 its ends in z. */
export function without(box: BufferGeometry, ...sides: number[]): BufferGeometry {
  return box.setIndex([...box.index!.array].filter((_, i) => !sides.includes(Math.floor(i / 6))));
}

/** A round bar or pipe between two points. A fine one is cut up for the light, with a simpler shape to cast its shadow. */
export function bar(from: Vector3, to: Vector3, radius: number, tint: Tint, sides = 6, fine = true): BufferGeometry {
  const run = to.clone().sub(from);
  const turned = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), run.clone().normalize());
  const round = (around: number, cuts: number) =>
    new CylinderGeometry(radius, radius, run.length(), around, cuts, true).applyQuaternion(turned).translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
  const shape = tinted(round(sides, fine ? Math.max(1, Math.round(run.length() / 1.5)) : 1), tint);
  if (fine) shape.userData['caster'] = round(radius > 0.04 ? 4 : 3, 1);
  return shape;
}

/** A soft dark edge round the foot of something: solid at the inside, nothing at the outside. */
export function skirt(r: Rect, y: number, reach: number, dark: number): BufferGeometry {
  const inner: [number, number][] = [[r.minX, r.minZ], [r.maxX, r.minZ], [r.maxX, r.maxZ], [r.minX, r.maxZ]];
  const outer: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z], i) => [inner[i]![0] + x! * reach, inner[i]![1] + z! * reach]);
  const points: number[] = [];
  const colors: number[] = [];
  const put = ([x, z]: [number, number], alpha: number) => {
    points.push(x, y, z);
    colors.push(0, 0, 0, alpha);
  };
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    // A middle row bends the fade, dark close in and long at the edge.
    const middle = (k: number): [number, number] => [inner[k]![0] + (outer[k]![0] - inner[k]![0]) * 0.35, inner[k]![1] + (outer[k]![1] - inner[k]![1]) * 0.35];
    for (const [a, b, c, d, near, far] of [
      [inner[i]!, inner[j]!, middle(j), middle(i), dark, dark * 0.42],
      [middle(i), middle(j), outer[j]!, outer[i]!, dark * 0.42, 0],
    ] as const) {
      put(a, near); put(c, far); put(b, near);
      put(a, near); put(d, far); put(c, far);
    }
  }
  const shape = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points, 3));
  return shape.setAttribute('color', new Float32BufferAttribute(colors, 4));
}

/** The dark that gathers where a wall meets the floor, on both of them. */
export function corner(from: [number, number], to: [number, number], out: [number, number], reach: number, dark: number): BufferGeometry {
  const points: number[] = [];
  const colors: number[] = [];
  const put = (p: [number, number], away: number, up: number, alpha: number) => {
    points.push(p[0] + out[0] * away, up, p[1] + out[1] * away);
    colors.push(0, 0, 0, alpha);
  };
  const lift = 0.012;
  const strip = (a: [number, number, number], b: [number, number, number]) => {
    put(from, a[0], a[1], a[2]); put(to, a[0], a[1], a[2]); put(to, b[0], b[1], b[2]);
    put(from, a[0], a[1], a[2]); put(to, b[0], b[1], b[2]); put(from, b[0], b[1], b[2]);
  };
  strip([0, lift, dark], [reach * 0.35, lift, dark * 0.42]);
  strip([reach * 0.35, lift, dark * 0.42], [reach, lift, 0]);
  strip([lift, 0, dark], [lift, reach * 0.35, dark * 0.42]);
  strip([lift, reach * 0.35, dark * 0.42], [lift, reach, 0]);
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points, 3)).setAttribute('color', new Float32BufferAttribute(colors, 4));
}

export async function texture(file: string, metres: number, color = false): Promise<Texture> {
  const map = await new TextureLoader().loadAsync(file);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.repeat.set(1 / metres, 1 / metres);
  map.anisotropy = look.anisotropy;
  if (color) map.colorSpace = SRGBColorSpace;
  return map;
}

/** What every hall is made of, loaded once. */
// How far a sign painted on a wall stands off it. Any closer, and the wall is drawn over it when seen from the side.
export const SIGN_OUT = 0.02;

export interface Kit {
  concrete: Texture;
  concreteBumps: Texture;
  plate: Texture;
  plateBumps: Texture;
  plateRough: Texture;
  panels: Texture;
  dial: Texture;
  /** The valves that go on pipes in any hall. */
  fittings: Object3D;
}

export async function loadKit(): Promise<Kit> {
  const [concrete, concreteBumps, plate, plateBumps, plateShine, fittings] = await Promise.all([
    texture(concreteColor, finishes.concreteMetres, true),
    texture(concreteNormal, finishes.concreteMetres),
    texture(plateColor, finishes.plateMetres, true),
    texture(plateNormal, finishes.plateMetres),
    texture(plateRough, finishes.plateMetres),
    new GLTFLoader().loadAsync(fittingModels),
  ]);
  return { concrete, concreteBumps, plate, plateBumps, plateRough: plateShine, panels: formwork(finishes.panelMetres), dial: dials(units.boilerHouseDials.faces), fittings: fittings.scene };
}

/** What a hall's own data file says about it. */
export interface HallPlan {
  /** The parts of it with lamps lit in real time. Two at most. */
  zones: { bottom: number; top: number; lamps: { x: number; y: number; z: number; aim: number[] }[] }[];
  /** Machines that cast the shadow of a plain box, set in by this much. */
  boxCasters: Record<string, number>;
  /** What it does differently from src/data/finish.json. */
  finish?: Partial<typeof finishes>;
  /** Paint on the lower part of the walls. */
  band?: { height: number; color: Tint };
  /** The underside of the roof or the floor above, on beams unless something else holds it up. A hall without one is open to the sky. */
  ceiling?: { color: Tint; beamMetres?: number; beamWide?: number; beamDeep?: number };
  /** A line painted on the floor round each machine that stands on it. */
  marking?: { away: number; wide: number; color: Tint };
  /** Machines slung from the ceiling: how far in the rods are, and how far from the middle as a part of the length. */
  hangers?: Record<string, { in: number; along: number }>;
  /** A handwheel on one of its machines' south faces that turns, apart from the hand valve's. */
  handwheel?: { of: string; model: string; height: number; out: number };
  /** Where the crane's beams run, which hold out the lamps near them on arms, so that none hangs in its way. */
  lampArms?: { beams: number[]; height: number; longest: number };
  /** Grated drains in the floor. */
  drains?: { x: number; z: number; along: string; length: number }[];
  /** The gauge faces, signs and names on its machines, if they aren't the usual gauges. */
  plates?: PlateList;
  /** Steel whose paint shows its years: how many metres of it before the marks repeat. */
  wornPaintMetres?: number;
  /** Cable trays along the walls, or hung from whatever is above. */
  trays?: { x: number; z: number; along: string; length: number; height: number; hung?: boolean }[];
  /** How high the conduit from the top of a machine runs up the wall behind it, to a junction box, by the machine's name. */
  conduits?: Record<string, number>;
  /** What lies on the floor: rubber mats to stand on, and the steel covers of cable trenches. */
  covers?: { x: number; z: number; w: number; d: number; kind: string }[];
  /** Models that hang on a wall or from something, or hold the building up, and are too shallow or too high to be in the way. */
  fixtures?: { model: string; x: number; z: number; height: number; faces: string }[];
  /**
   * Of those in boxCasters, the ones so big that only the box casts their shadow,
   * and that are left out of the picture for somebody standing on top of them.
   */
  casings?: string[];
  /** Painted signs on its walls, or on the walls just outside its doors, by their names in the plates. */
  wallSigns?: { sign: string; x: number; z: number; height: number; wide: number; faces: string }[];
}

export interface Hall {
  group: Group;
  /** All of it that never moves, in a few large parts. */
  still: Mesh[];
  /** The parts that run on out of the room, which the yards see too. */
  outside: Group;
  /** What stands over the walls of one open to the sky. */
  overWalls: Group;
  /** The sides of the big casings, and the boxes on whose tops nobody can see them. */
  casing: { meshes: Mesh[]; under: readonly Rect[] };
  room: Room;
  /** The wheel of the hand valve, if the valve is in here. It turns about its own z. */
  wheel: Mesh | undefined;
  /** The other handwheel its data file names, which turns the same way. */
  handwheel: Mesh | undefined;
  /** The wheels of the hand valves on its pipes, which turn the same way. */
  drainWheels: Mesh[];
  /** A door leaf of this room's, where the leaf stands when shut. */
  door(leaf: Rect & { bottom: number; top: number }): { shape: BufferGeometry; paint: Material };
}

export async function buildHall(name: HallName, plan: HallPlan, modelFile: string, kit: Kit, lamps: Lamps, motion: Motion): Promise<Hall> {
  const model = await new GLTFLoader().loadAsync(modelFile);
  const finish = { ...finishes, ...plan.finish };
  const area = HALLS[name];
  const mine = (r: Rect) => hallOf(r) === name;

  const zones = plan.zones.map((z) => ({
    box: { ...area, bottom: z.bottom, top: z.top },
    lamps: z.lamps.map(({ x, y, z: south, aim }) => ({ x: x * CELL, y, z: south * CELL, aim: { x: aim[0]! * CELL, y: aim[1]!, z: aim[2]! * CELL } })),
  }));
  const real = zones.flatMap((z) => z.lamps);
  const others = LAMPS.filter((l) => !real.some((k) => Math.hypot(k.x - l.x, k.y - l.y, k.z - l.z) < 0.01));
  const room = lamps.room(zones, others, new Color(...(light.moon.color as [number, number, number])));

  // The averages of the two photographs, which the color then replaces. That
  // takes out their own cast and leaves the grain.
  const concreteAverage = new Color(0.205, 0.165, 0.13);
  const plateAverage = new Color(0.218, 0.241, 0.264);
  const over = (c: Color) => new Color(1 / c.r, 1 / c.g, 1 / c.b);
  const paints: Record<Paint, Material> = {
    floor: lamps.paint(
      new MeshLambertMaterial({ map: kit.concrete, normalMap: kit.concreteBumps, vertexColors: true }),
      room,
      { average: new Color(1, 1, 1), keep: 0.62 },
    ),
    wall: lamps.paint(new MeshLambertMaterial({ map: kit.panels, normalMap: kit.concreteBumps, normalScale: new Vector2(0.45, 0.45), vertexColors: true, ...ahead(1) }), room),
    plate: lamps.paint(
      new MeshStandardMaterial({ map: kit.plate, normalMap: kit.plateBumps, normalScale: new Vector2(finish.plateBumps, finish.plateBumps), roughnessMap: kit.plateRough, roughness: 1.9, metalness: 0.2, vertexColors: true }),
      room,
      { average: new Color(1, 1, 1), keep: finish.plateKeep },
    ),
    paint: lamps.paint(new MeshStandardMaterial({ map: plan.wornPaintMetres ? wornPaint(plan.wornPaintMetres) : null, roughness: 0.6, metalness: 0.15, vertexColors: true }), room),
    dial: lamps.paint(new MeshLambertMaterial({ map: plan.plates ? plates(plan.plates) : kit.dial, vertexColors: true }), room),
    glow: lamps.glow(0xfff0d6),
  };
  (paints.floor as MeshLambertMaterial).color = over(concreteAverage);
  (paints.plate as MeshStandardMaterial).color = over(plateAverage);
  // What machines are painted with can move them.
  for (const paint of [paints.paint, paints.plate, paints.dial]) motion.paint(paint);

  const shapes = new Map<Paint, BufferGeometry[]>(Object.keys(paints).map((k) => [k as Paint, []]));
  const shadows: BufferGeometry[] = [];
  const put = (paint: Paint, castsShadow: boolean, ...more: BufferGeometry[]) => {
    shapes.get(paint)!.push(...more);
    if (castsShadow) shadows.push(...more.map((shape) => (shape.userData['caster'] as BufferGeometry | undefined) ?? shape));
  };
  const dark: BufferGeometry[] = [];
  const { minX, maxX, minZ, maxZ } = area;
  // A hall open to the sky can stand taller than its walls.
  const roof = Math.min(area.top, WALL_HEIGHT);

  // The floor, uneven in tone as poured concrete is.
  let seed = 41;
  const blot = Array.from({ length: 64 * 64 }, () => {
    const next = nextRandom(seed);
    seed = next.state;
    return next.value;
  });
  const smooth = (x: number, z: number) => {
    const [i, j] = [Math.floor(x), Math.floor(z)];
    const [u, v] = [x - i, z - j];
    const cell = (a: number, b: number) => blot[(((b % 64) + 64) % 64) * 64 + (((a % 64) + 64) % 64)]!;
    return (cell(i, j) * (1 - u) + cell(i + 1, j) * u) * (1 - v) + (cell(i, j + 1) * (1 - u) + cell(i + 1, j + 1) * u) * v;
  };
  const [wide, deep] = [maxX - minX, maxZ - minZ];
  const ground = laid(new PlaneGeometry(wide, deep, Math.round(wide / 0.75), Math.round(deep / 0.75)).rotateX(-Math.PI / 2).translate(minX + wide / 2, 0, minZ + deep / 2));
  tinted(ground, finish.floorColor);
  {
    const at = ground.getAttribute('position');
    const color = ground.getAttribute('color');
    for (let i = 0; i < at.count; i++) {
      const tone = 0.68 + 0.4 * smooth(at.getX(i) / 2.7, at.getZ(i) / 2.7) + 0.24 * smooth(at.getX(i) * 1.1, at.getZ(i) * 1.1);
      color.setXYZ(i, color.getX(i) * tone, color.getY(i) * tone, color.getZ(i) * tone);
    }
  }
  put('floor', false, ground);
  // Joints between the pours.
  const joint = [0.03, 0.03, 0.03];
  for (let x = minX + finish.jointMetres; x < maxX; x += finish.jointMetres) {
    put('paint', false, tinted(new PlaneGeometry(0.025, deep, 1, cut(deep)).rotateX(-Math.PI / 2).translate(x, 0.004, minZ + deep / 2), joint));
  }
  for (let z = minZ + finish.jointMetres; z < maxZ; z += finish.jointMetres) {
    put('paint', false, tinted(new PlaneGeometry(wide, 0.025, cut(wide), 1).rotateX(-Math.PI / 2).translate(minX + wide / 2, 0.004, z), joint));
  }

  // Walls: a skin over the part of each that shows in the room, as far into its
  // doorways as the doors.
  const reachable = reach(area);
  for (const wall of SOLIDS.filter((s) => s.kind === 'wall')) {
    const { minX: x0, maxX: x1, minZ: z0, maxZ: z1, bottom: y0, top: y1 } = skinOver(wall, reachable);
    if (x1 <= x0 || z1 <= z0) continue;
    const split = plan.band && y0 < plan.band.height ? Math.min(plan.band.height, y1) : y0;
    for (const [low, high, tint] of [[y0, split, plan.band?.color ?? finish.wallColor], [split, y1, finish.wallColor]] as const) {
      // What is only as thick as the skin itself is the edge of a wall on the floor above.
      if (high - low <= 2 * SKIN) continue;
      const skin = block(x0, x1, low, high, z0, z1, tint);
      put('wall', true, trimmed(skin, reachable));
    }
    if (y0 > 0) continue;
    const shade = finish.contactMetres;
    if (x1 < minX + 0.1) dark.push(corner([x1, Math.max(minZ, z0)], [x1, Math.min(maxZ, z1)], [1, 0], shade, finish.contactDark));
    if (x0 > maxX - 0.1) dark.push(corner([x0, Math.min(maxZ, z1)], [x0, Math.max(minZ, z0)], [-1, 0], shade, finish.contactDark));
    if (z1 < minZ + 0.1) dark.push(corner([Math.min(maxX, x1), z1], [Math.max(minX, x0), z1], [0, 1], shade, finish.contactDark));
    if (z0 > maxZ - 0.1) dark.push(corner([Math.max(minX, x0), z0], [Math.min(maxX, x1), z0], [0, -1], shade, finish.contactDark));
  }

  // The roof or the floor above from below, on beams across the shorter way.
  if (plan.ceiling) {
    const { color, beamMetres = Infinity, beamWide = 0, beamDeep = 0 } = plan.ceiling;
    const under = roof - 0.04;
    put('wall', false, tinted(laid(new PlaneGeometry(wide, deep, cut(wide), cut(deep)).rotateX(Math.PI / 2).translate(minX + wide / 2, under, minZ + deep / 2)), color));
    const across = wide < deep;
    const [from, to] = across ? [minZ, maxZ] : [minX, maxX];
    for (let at = from + beamMetres; at < to - 0.5; at += beamMetres) {
      for (const [half, low, high] of [[beamWide / 2, under - beamDeep, under - beamDeep + 0.03], [0.012, under - beamDeep, under]] as const) {
        put('paint', false, across ? block(minX, maxX, low, high, at - half, at + half, finish.steelColor) : block(at - half, at + half, low, high, minZ, maxZ, finish.steelColor));
      }
    }
  }

  // A hall open to the sky shows the edge of the roof next door, over the top of the wall.
  for (const next of plan.ceiling ? [] : ROOFS) {
    if (next.minX < maxX || next.minX > maxX + CELL) continue;
    put('paint', false, block(next.minX - SKIN, next.minX + 0.1, WALL_HEIGHT, WALL_HEIGHT + DECK_THICKNESS + SKIN, Math.max(next.minZ, minZ - CELL), Math.min(next.maxZ, maxZ + CELL), finish.steelColor));
  }

  // Steel sills in the doorways, over whatever floor is on the other side.
  for (const door of DOORS) {
    const step = doorstep(door, area);
    if (step) put('plate', false, block(step.minX, step.maxX, step.bottom, step.top, step.minZ, step.maxZ, finish.deckColor));
  }

  // Drains: a dark slot with a grating over it.
  for (const drain of plan.drains ?? []) {
    const flat = (a: number, c: number, long: number, wide: number, y: number, tint: Tint) => {
      const [w, d] = drain.along === 'x' ? [long, wide] : [wide, long];
      const [x, z] = drain.along === 'x' ? [a, c] : [c, a];
      put('paint', false, tinted(new PlaneGeometry(w, d, cut(w), cut(d)).rotateX(-Math.PI / 2).translate(drain.x * CELL + x, y, drain.z * CELL + z), tint));
    };
    const long = drain.length * CELL;
    flat(long / 2, 0, long, 0.24, 0.007, [0.008, 0.009, 0.01]);
    for (const side of [-0.13, 0.13]) flat(long / 2, side, long, 0.03, 0.009, finish.steelColor);
    for (let a = 0.04; a < long; a += 0.08) flat(a, 0, 0.022, 0.24, 0.009, finish.steelColor);
  }

  /** The underside of whatever is over a spot: a deck, or else the roof. */
  const above = (x: number, y: number, z: number) =>
    Math.min(roof, ...DECKS.filter((d) => x > d.minX && x < d.maxX && z > d.minZ && z < d.maxZ).map((d) => (d.top ?? 0) - DECK_THICKNESS).filter((under) => under > y));

  // Cable trays: a shallow trough on brackets, with the cables lying in it.
  for (const tray of plan.trays ?? []) {
    const lengthways = tray.along === 'x';
    const [x, z] = [tray.x * CELL, tray.z * CELL];
    const long = tray.length * CELL;
    /** A box from so far along the tray to so far, across it and up. */
    const piece = (a0: number, a1: number, c0: number, c1: number, y0: number, y1: number, tint: Tint, fine = true) =>
      lengthways ? block(x + a0, x + a1, tray.height + y0, tray.height + y1, z + c0, z + c1, tint, fine) : block(x + c0, x + c1, tray.height + y0, tray.height + y1, z + a0, z + a1, tint, fine);
    const steel = finish.railColor.map((c) => c * 0.7);
    put('paint', false, piece(0, long, -0.13, 0.13, 0, 0.008, steel), piece(0, long, -0.138, -0.13, 0, 0.07, steel), piece(0, long, 0.13, 0.138, 0, 0.07, steel));
    for (const [c, radius] of [[-0.08, 0.026], [-0.02, 0.02], [0.03, 0.03], [0.09, 0.022]] as const) {
      const spot = (a: number) => new Vector3(lengthways ? x + a : x + c, tray.height + 0.01 + radius, lengthways ? z + c : z + a);
      put('paint', false, bar(spot(0.02), spot(long - 0.02), radius, [0.035, 0.037, 0.04]));
    }
    for (let a = 0.6; a < long; a += 1.8) {
      put('paint', false, piece(a - 0.02, a + 0.02, -0.18, 0.18, -0.04, 0, finish.steelColor, false));
      if (!tray.hung) continue;
      for (const c of [-0.165, 0.165]) {
        const foot = new Vector3(lengthways ? x + a : x + c, tray.height - 0.04, lengthways ? z + c : z + a);
        put('paint', false, bar(foot, foot.clone().setY(above(foot.x, foot.y, foot.z)), 0.008, finish.railColor, 5, false));
      }
    }
  }

  for (const cover of plan.covers ?? []) {
    const [x0, z0] = [cover.x * CELL, cover.z * CELL];
    const [x1, z1] = [x0 + cover.w * CELL, z0 + cover.d * CELL];
    const steel = cover.kind === 'steel';
    put(steel ? 'plate' : 'paint', false, without(block(x0, x1, 0, 0.012, z0, z1, steel ? finish.deckColor : [0.035, 0.037, 0.036], false), 3));
  }

  // Decks: plate on beams, with a deep edge.
  for (const deck of DECKS.filter((d) => deckHall(d) === name)) {
    const top = deck.top ?? 0;
    const thin = 0.03;
    put('plate', true, block(deck.minX, deck.maxX, top - thin, top, deck.minZ, deck.maxZ, finish.deckColor));
    const edge = 0.06;
    const low = top - DECK_THICKNESS;
    const steel = finish.steelColor;
    put(
      'paint',
      true,
      block(deck.minX, deck.minX + edge, low, top - 0.005, deck.minZ, deck.maxZ, steel),
      block(deck.maxX - edge, deck.maxX, low, top - 0.005, deck.minZ, deck.maxZ, steel),
      block(deck.minX, deck.maxX, low, top - 0.005, deck.minZ, deck.minZ + edge, steel),
      block(deck.minX, deck.maxX, low, top - 0.005, deck.maxZ - edge, deck.maxZ, steel),
    );
    const across = deck.maxX - deck.minX < deck.maxZ - deck.minZ;
    const long = across ? deck.maxZ - deck.minZ : deck.maxX - deck.minX;
    const beams = Math.round(long / 1.5);
    for (let i = 1; i < beams; i++) {
      const at = (across ? deck.minZ : deck.minX) + (long * i) / beams;
      put(
        'paint',
        false,
        across
          ? block(deck.minX + edge, deck.maxX - edge, low + 0.02, top - thin, at - 0.04, at + 0.04, steel)
          : block(at - 0.04, at + 0.04, low + 0.02, top - thin, deck.minZ + edge, deck.maxZ - edge, steel),
      );
    }
  }

  // Posts under the decks: a steel H on a plate bolted to the floor.
  for (const post of SOLIDS.filter((s) => s.kind === 'pillar' && mine(s))) {
    const [x, z, wide] = [(post.minX + post.maxX) / 2, (post.minZ + post.maxZ) / 2, (post.maxX - post.minX) / 2];
    const [foot, head] = [post.bottom ?? 0, post.top ?? 0];
    const parts = Math.ceil((head - foot) / 1.5);
    for (let i = 0; i < parts; i++) {
      const [low, high] = [foot + ((head - foot) * i) / parts, foot + ((head - foot) * (i + 1)) / parts];
      for (const edge of [x - wide, x + wide - 0.02]) put('paint', true, without(block(edge, edge + 0.02, low, high, z - wide, z + wide, finish.steelColor, false), 2, 3));
      put('paint', false, without(block(x - wide, x + wide, low, high, z - 0.007, z + 0.007, finish.steelColor, false), 0, 1, 2, 3));
    }
    for (const y of [foot, head - 0.02]) put('paint', false, block(x - wide - 0.06, x + wide + 0.06, y, y + 0.02, z - wide - 0.06, z + wide + 0.06, finish.steelColor, false));
    dark.push(skirt(post, foot + 0.008, 0.3, finish.contactDark));
  }
  for (const { x, y, z, out, post } of SIGNS) {
    if (post === undefined || !within(area, x, post + 0.1, z)) continue;
    // Just behind the board, so it doesn't cross the words.
    put('paint', true, bar(new Vector3(x - out.x * 0.04, post, z - out.z * 0.04), new Vector3(x - out.x * 0.04, y, z - out.z * 0.04), 0.03, finish.railColor));
  }

  // Stairs: closed steel treads between two stringers.
  for (const stair of STAIRS.filter(mine)) {
    const { along, from, to } = stair.ramp;
    const count = Math.ceil(Math.abs(to - from) / STEP_RISE);
    const [min, max] = along === 'x' ? [stair.minX, stair.maxX] : [stair.minZ, stair.maxZ];
    const side = 0.05;
    const under = (top: number) => Math.max(stair.bottom ?? 0, stair.base === undefined ? 0 : top - 0.45);
    // One slope just under the treads casts the shadow of them all.
    const slab = new BoxGeometry(stair.maxX - stair.minX, 1, stair.maxZ - stair.minZ).translate((stair.minX + stair.maxX) / 2, 0, (stair.minZ + stair.maxZ) / 2);
    const corners = slab.getAttribute('position');
    for (let i = 0; i < corners.count; i++) {
      const top = topAt(stair, corners.getX(i), corners.getZ(i)) - STEP_RISE / 2 - 0.035;
      corners.setY(i, corners.getY(i) > 0 ? top : Math.min(top, under(top)));
    }
    shadows.push(slab);
    for (let i = 0; i < count; i++) {
      const a = min + ((max - min) * i) / count;
      const b = min + ((max - min) * (i + 1)) / count;
      const [x, z] = along === 'x' ? [(a + b) / 2, stair.minZ] : [stair.minX, (a + b) / 2];
      const top = topAt(stair, x, z);
      const bottom = under(top);
      const nose = 0.03;
      const tread = (grow: number, lowY: number, highY: number, tint: Tint) =>
        along === 'x'
          ? block(a - grow, b + grow, lowY, highY, stair.minZ + side, stair.maxZ - side, tint, false)
          : block(stair.minX + side, stair.maxX - side, lowY, highY, a - grow, b + grow, tint, false);
      put('paint', false, without(tread(0, bottom, top - 0.035, finish.steelColor), 2));
      put('plate', false, without(tread(nose, top - 0.035, top, finish.stairColor), ...(along === 'x' ? [4, 5] : [0, 1])));
    }
    const rise = to - from;
    const run = max - min;
    const slope = Math.atan2(rise, run);
    const middle = (from + to) / 2;
    const bandLong = Math.hypot(run, rise);
    for (const at of along === 'x' ? [stair.minZ + side / 2, stair.maxZ - side / 2] : [stair.minX + side / 2, stair.maxX - side / 2]) {
      const board = along === 'x' ? new BoxGeometry(bandLong, 0.34, side, cut(bandLong)).rotateZ(slope) : new BoxGeometry(side, 0.34, bandLong, 1, 1, cut(bandLong)).rotateX(-slope);
      board.translate(along === 'x' ? (min + max) / 2 : at, middle - 0.02, along === 'x' ? at : (min + max) / 2);
      put('paint', true, tinted(board, finish.railColor.map((c) => c * 0.55)));
    }
  }

  // Rails: round bar on posts, with a kick plate along a deck.
  const stood = new Set<string>();
  for (const rail of SOLIDS.filter((s) => s.kind === 'rail' && mine(s))) {
    const along = rail.maxX - rail.minX > rail.maxZ - rail.minZ ? 'x' : 'z';
    const [min, max] = along === 'x' ? [rail.minX, rail.maxX] : [rail.minZ, rail.maxZ];
    const [mx, mz] = [(rail.minX + rail.maxX) / 2, (rail.minZ + rail.maxZ) / 2];
    const spot = (a: number, drop: number) => {
      const [x, z] = along === 'x' ? [a, mz] : [mx, a];
      return new Vector3(x, topAt(rail, x, z) - drop, z);
    };
    const tall = rail.ramp ? Math.min(rail.ramp.from, rail.ramp.to) - (rail.base ?? 0) : (rail.top ?? 0) - (rail.bottom ?? 0);
    for (const drop of [0.024, tall / 2]) put('paint', drop < 0.1, bar(spot(min, drop), spot(max, drop), 0.024, finish.railColor, 5));
    const posts = Math.max(1, Math.round((max - min) / (CELL * 1.5)));
    for (let i = 0; i <= posts; i++) {
      const a = min + ((max - min) * i) / posts;
      const top = spot(a, 0.024);
      const key = `${top.x.toFixed(1)},${top.y.toFixed(1)},${top.z.toFixed(1)}`;
      if (stood.has(key)) continue;
      stood.add(key);
      put('paint', true, bar(spot(a, tall), top, 0.024, finish.railColor, 5));
    }
    if (rail.ramp) continue;
    const foot = rail.bottom ?? 0;
    put('paint', false, along === 'x' ? block(min, max, foot, foot + 0.1, mz - 0.006, mz + 0.006, finish.steelColor) : block(mx - 0.006, mx + 0.006, foot, foot + 0.1, min, max, finish.steelColor));
  }

  // The pipes, painted by what is in them, and the covered belt that brings the wood.
  const pipes = PIPES.filter((p) => pipeHall(p) === name);
  for (const pipe of pipes) {
    const color = pipeColor(pipe.carries).toArray();
    const sides = pipeSides(pipe.radius);
    if (!pipe.belt) {
      put('paint', false, ...pipeLengths(pipe.points, pipe.radius, sides, 1.5).map((shape) => tinted(shape, color)));
      // The thinnest throw no shadow that is worth its cost.
      if (pipe.radius > 0.02) shadows.push(...pipeLengths(pipe.points, pipe.radius, pipe.radius > 0.1 ? 6 : 4, Infinity));
    }
    pipe.points.slice(1).forEach((end, i) => {
      const start = pipe.points[i]!;
      const [a, b] = [new Vector3(start.x, start.y, start.z), new Vector3(end.x, end.y, end.z)];
      const long = a.distanceTo(b);
      if (pipe.belt) {
        const way = b.clone().sub(a).normalize();
        const steep = Math.hypot(way.x, way.z) < 0.5;
        const turned = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), way);
        const size = pipe.radius * 1.35;
        const place = (shape: BufferGeometry, at: Vector3) => shape.applyQuaternion(turned).translate(at.x, at.y, at.z);
        put('paint', true, tinted(place(laid(new BoxGeometry(size, size, long, 1, 1, cut(long))), a.clone().lerp(b, 0.5)), finish.laggingColor.map((c) => c * 0.8)));
        for (let m = 0.4; m < long && !steep; m += 1.5) {
          put('paint', false, tinted(place(new BoxGeometry(size + 0.08, size + 0.08, 0.06), a.clone().addScaledVector(way, m)), finish.steelColor));
        }
        return;
      }
      const way = b.clone().sub(a).normalize();
      // Clips hold it, clear of its bends and valves.
      for (let m = 0.6; m < long - Math.max(0.3, pipe.radius * 2); m += 2.4) {
        const at = a.clone().addScaledVector(way, m);
        if (pipe.valves.some((v) => at.distanceTo(new Vector3(v.x, v.y, v.z)) < 0.3 * v.size)) continue;
        put('paint', false, bar(at, at.clone().addScaledVector(way, 0.05), pipe.radius + 0.012, finish.steelColor, sides, false));
      }
    });
  }

  // The ducts for air and smoke, ribbed so that they don't drum.
  const ducts = DUCTS.filter((d) => pipeHall(d) === name);
  for (const duct of ducts) {
    const color = pipeColor(duct.carries).toArray();
    put('paint', false, ...ductLengths(duct, 1.2).map((shape) => tinted(shape, color)));
    put('paint', false, ...ductRibs(duct, 1.1, 0.035, 0.05).map((shape) => tinted(shape, color.map((c) => c * 0.6))));
    shadows.push(...ductLengths(duct, Infinity));
  }

  // The machines, each standing in the box the map gives it.
  const { boxCasters } = plan;
  function place(name: string, where: Matrix4, shades = true, from?: Object3D, leaveOut?: string, slot = 0): void {
    // Small fittings are left out of the shadows, where they'd never be missed.
    const boxed = boxCasters[name.split(' ')[0]!] !== undefined;
    // On one this big the fittings' own shadows are lost beside the box's.
    const casing = plan.casings?.includes(name.split(' ')[0]!) ?? false;
    if (casing) shades = false;
    for (const { kind, shape } of pieces(name, from ?? model.scene)) {
      if (kind === leaveOut) continue;
      if (casing) shape.userData['casing'] = true;
      // With no plates of its own a room has the boiler house's two faces side by side.
      // A model is named after its machine, with its size on the end.
      if (kind === 'dial' && !plan.plates) showFace(shape, units.boilerHouseDials.machines[name.replace(/ [\dx.]+$/, '') as keyof typeof units.boilerHouseDials.machines] ?? 0);
      if (slot) shape.setAttribute('motion', new Float32BufferAttribute(new Float32Array(shape.getAttribute('position').count).fill(slot), 1));
      put(kind === 'trim' ? 'paint' : (kind as Paint), shades && (kind === 'paint' || (kind === 'plate' && !boxed)), shape.applyMatrix4(where));
    }
  }
  /** Squeezes a gauge's face into its half, or its share, of the room's picture. */
  function showFace(shape: BufferGeometry, face: number): void {
    const uv = shape.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setX(i, (face + uv.getX(i)) / units.boilerHouseDials.faces.length);
  }
  const stand = (name: string, x: number, y: number, z: number, turn = 0, shades = true, slot = 0): void =>
    place(name, new Matrix4().makeRotationY(turn).setPosition(x, y, z), shades, undefined, undefined, slot);
  /** Stands a machine or fixture by the name it has, along with whatever turns on it, which casts no shadow. */
  const run = (called: string, model: string, x: number, y: number, z: number, turn = 0, shades = true): void => {
    stand(model, x, y, z, turn, shades, motion.shaking(called));
    const turns = motion.turns(called);
    if (turns) stand(turns.model, x, y, z, turn, false, turns.slot);
  };
  const floors = new Set([0, ...DECKS.map((d) => d.top ?? 0)]);
  for (const e of EQUIPMENT.filter(mine)) {
    run(e.name, modelName.of(e), (e.minX + e.maxX) / 2, e.bottom, (e.minZ + e.maxZ) / 2, TURN[e.faces]);
    const up = plan.conduits?.[e.name];
    if (up !== undefined) {
      // On from the stub on top of the model, close to the wall behind it, and clipped to it.
      const behind = -(e.maxZ - e.minZ) / 2 + 0.085;
      const [x, z] = [(e.minX + e.maxX) / 2 + behind * Math.sin(TURN[e.faces]!), (e.minZ + e.maxZ) / 2 + behind * Math.cos(TURN[e.faces]!)];
      put('paint', true, bar(new Vector3(x, e.top, z), new Vector3(x, up, z), 0.026, finish.steelColor));
      for (let y = e.top + 0.3; y < up; y += 0.9) put('paint', false, block(x - 0.05, x + 0.05, y, y + 0.04, z - 0.05, z + 0.05, finish.railColor, false));
      put('paint', false, block(x - 0.09, x + 0.09, up, up + 0.24, z - 0.08, z + 0.08, finish.steelColor, false));
    }
    const inset = boxCasters[e.name];
    if (inset !== undefined) {
      const [w, h, d] = [e.maxX - e.minX - 2 * inset, e.top - e.bottom - inset, e.maxZ - e.minZ];
      // One that joins its neighbors runs the whole way, and one on the floor is set in all round.
      const deep = e.bottom > 0 ? d : d - 2 * inset;
      shadows.push(new BoxGeometry(w, h, deep).translate((e.minX + e.maxX) / 2, e.top - h / 2, (e.minZ + e.maxZ) / 2));
    }
    const sling = plan.hangers?.[e.name];
    if (sling) {
      const mid = [(e.minX + e.maxX) / 2, (e.minZ + e.maxZ) / 2] as const;
      for (const s of [-1, 1]) {
        for (const x of [e.minX + sling.in, e.maxX - sling.in]) {
          const z = mid[1] + s * sling.along * (e.maxZ - e.minZ);
          put('paint', true, bar(new Vector3(x, e.bottom - 0.03, z), new Vector3(x, roof, z), 0.022, finish.railColor));
          put('paint', false, block(x - 0.05, x + 0.05, e.bottom - 0.02, e.bottom, z - 0.05, z + 0.05, finish.railColor, false));
        }
      }
    }
    if (plan.marking && e.bottom === 0) {
      const { away, wide: line, color } = plan.marking;
      const [x0, x1, z0, z1] = [e.minX - away, e.maxX + away, e.minZ - away, e.maxZ + away];
      for (const [ax, bx, az, bz] of [[x0, x1, z0, z0 + line], [x0, x1, z1 - line, z1], [x0, x0 + line, z0 + line, z1 - line], [x1 - line, x1, z0 + line, z1 - line]] as const) {
        put('paint', false, tinted(new PlaneGeometry(bx - ax, bz - az, cut(bx - ax), cut(bz - az)).rotateX(-Math.PI / 2).translate((ax + bx) / 2, 0.005, (az + bz) / 2), color));
      }
    }
    if (floors.has(e.bottom)) dark.push(skirt(e, e.bottom + 0.008, Math.min(finish.contactMetres, 0.25 + (e.top - e.bottom) * 0.3), finish.contactDark));
  }
  // Lamps by a wall are fixed to it. The rest hang on a rod from whatever is above.
  for (const lamp of LAMPS.filter((l) => within(area, l.x, l.y, l.z))) {
    // One out in the open is fixed to a post instead of a wall.
    if (lamp.post !== undefined) {
      stand('Lamp', lamp.x, lamp.y, lamp.z, 0);
      put('paint', true, bar(new Vector3(lamp.x - 0.11, lamp.post, lamp.z), new Vector3(lamp.x - 0.11, lamp.y + 0.12, lamp.z), 0.03, finish.railColor));
      continue;
    }
    const west = lamp.x - minX < maxX - lamp.x;
    if (Math.min(lamp.x - minX, maxX - lamp.x) < 0.5) {
      stand('Lamp', west ? minX + 0.1 : maxX - 0.1, lamp.y, lamp.z, west ? 0 : Math.PI);
      continue;
    }
    // It gives the light, so it casts no shadow.
    stand('Hanging lamp', lamp.x, lamp.y, lamp.z, 0, false);
    const { beams = [], height = 0, longest = 0 } = plan.lampArms ?? {};
    const beam = beams.find((x) => lamp.y < height && Math.abs(x - lamp.x) <= longest);
    const top = Math.min(beam === undefined ? Infinity : height, above(lamp.x, lamp.y, lamp.z));
    if (beam !== undefined && top === height) put('paint', false, bar(new Vector3(beam, height, lamp.z), new Vector3(lamp.x, height, lamp.z), 0.022, finish.steelColor));
    // One made for a low ceiling is hung straight from it.
    if (top > lamp.y + 0.45) put('paint', false, bar(new Vector3(lamp.x, lamp.y + 0.45, lamp.z), new Vector3(lamp.x, top, lamp.z), 0.012, finish.steelColor));
  }

  for (const lamp of EMERGENCY_LAMPS) {
    const { x, y, z } = lightFrom(lamp);
    if (within(area, x, y, z)) put('paint', false, tinted(emergencyLamp(lamp).body, finish.railColor));
  }

  // Nothing over the highest lamp throws a shadow into the room.
  const highest = Math.max(...real.map((l) => l.y));
  for (const f of plan.fixtures ?? []) run(f.model, f.model, f.x * CELL, f.height, f.z * CELL, TURN[f.faces], f.height < highest);

  // Signs on the walls, each two triangles of the picture the machines' plates are in.
  if (plan.plates) {
    const { cells, end } = signCells(plan.plates.signs, plan.plates.dials.length);
    const tall = end + 64 * Math.ceil(plan.plates.words.length / 4);
    for (const s of plan.wallSigns ?? []) {
      const [x, y, w, h] = cells.get(s.sign)!;
      const shape = new PlaneGeometry(s.wide, s.wide * signTall(s.sign));
      const uv = shape.getAttribute('uv');
      // Just inside its cell, so that its neighbors never show at the edge.
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + w * (0.01 + 0.98 * uv.getX(i))) / 1024, 1 - (y + h * (0.02 + 0.96 * (1 - uv.getY(i)))) / tall);
      const turn = TURN[s.faces]!;
      shape.rotateY(turn).translate(s.x * CELL + SIGN_OUT * Math.sin(turn), s.height, s.z * CELL + SIGN_OUT * Math.cos(turn));
      put('dial', false, tinted(shape, [1, 1, 1]));
    }
  }

  // The valves that are only for show, and then the one to turn. All are made on an upright pipe, facing east.
  const { kinds, bigFrom } = pipeData.fittings;
  const fittings = [...pipes, ...ducts].flatMap((pipe) => pipe.valves);
  for (const v of fittings) {
    const kind: { model: string; big?: string } = kinds[v.kind];
    // One that turns by hand loses its chained wheel, which is all that is painted as trim.
    const unchained = v.name === undefined ? undefined : 'trim';
    place(v.size >= bigFrom && kind.big ? kind.big : kind.model, fitted(v, v.along!, v.faces, v.size), false, kit.fittings, unchained);
  }
  const facing = Math.atan2(VALVE.out.x, VALVE.out.z);
  const valveHere = within(area, VALVE.at.x, VALVE.height, VALVE.at.z);
  if (valveHere) {
    const { pipe, height, along, out } = VALVE;
    place('Valve', fitted({ ...pipe, y: height }, along, { ...out, y: 0 }));
  }

  const group = new Group();
  // What runs on out of the room, and so can be seen from the yards too.
  const outside = new Group();
  // What stands over the walls, seen from the yards but from no other room.
  const overWalls = new Group();
  const still: Mesh[] = [];
  const casing: Mesh[] = [];
  for (const [kind, list] of shapes) {
    // In halves, or quarters for the paint on all the steel, so that what is behind you needn't
    // be drawn. Steel that spans the room is kept apart, or a quarter would reach all the way over.
    const parts = new Map<string, BufferGeometry[]>();
    for (const shape of list) {
      shape.computeBoundingBox();
      const { min, max } = shape.boundingBox!;
      const half = min.z + max.z < minZ + maxZ ? 'north' : 'south';
      const side = max.x - min.x > (maxX - minX) / 2 ? 'across' : min.x + max.x < minX + maxX ? 'west' : 'east';
      const over = !plan.ceiling && max.y > WALL_HEIGHT + 0.5;
      // A hall with no plates of its own has so few gauge faces that they are drawn as one.
      const split = kind === 'dial' && !plan.plates ? 'across' : kind !== 'paint' ? half : side === 'across' ? side : `${half} ${side}`;
      const where = min.x < minX - 1 || max.x > maxX + 1 ? 'beyond' : over ? (shape.userData['casing'] ? `casing ${half}` : `above ${split}`) : split;
      parts.set(where, [...(parts.get(where) ?? []), plain(shape)]);
    }
    for (const [where, some] of parts) {
      // Only the bare floors and walls take the shade of a machine's box where it stands. What is drawn inside it is the machine itself.
      const mesh = new Mesh(room.store(mergeGeometries(some), kind === 'paint' || kind === 'dial'), paints[kind]);
      mesh.receiveShadow = kind !== 'glow';
      // Drawn before the little that lies under them.
      mesh.renderOrder = -1;
      (where === 'beyond' ? outside : where.startsWith('above') || where.startsWith('casing') ? overWalls : group).add(mesh);
      still.push(mesh);
      if (where.startsWith('casing')) casing.push(mesh);
    }
  }
  group.add(lamps.cast(shadows, room));
  const soot = new Mesh(mergeGeometries(dark), new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, ...ahead(2) }));
  soot.renderOrder = 1;
  group.add(soot);

  /** A wheel that turns, with its axle's end at the spot, facing this way. */
  function turner(name: string, x: number, height: number, z: number, way: number, shades = true): Mesh {
    // Lit where it will stand, then brought back to its axle to spin.
    const shape = room.store(mergeGeometries(pieces(name, model.scene).map((p) => plain(p.shape))).rotateY(way).translate(x, height, z));
    shape.translate(-x, -height, -z).rotateY(-way);
    const mesh = new Mesh(shape, paints.paint);
    if (shades) casts(mesh);
    mesh.position.set(x, height, z);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = way;
    group.add(mesh);
    return mesh;
  }
  const wheel = valveHere ? turner('Valve wheel', VALVE.hub.x, VALVE.height, VALVE.hub.z, facing) : undefined;
  let handwheel: Mesh | undefined;
  if (plan.handwheel) {
    const { of, model: its, height, out } = plan.handwheel;
    const e = EQUIPMENT.find((m) => m.name === of)!;
    // It stands close to its own machine, so like other small fittings it throws no shadow worth its cost.
    handwheel = turner(its, (e.minX + e.maxX) / 2, e.bottom + height, (e.minZ + e.maxZ) / 2 + out, 0, false);
  }

  const drainWheels = fittings
    .filter((v) => v.name !== undefined)
    .map((v) => turner('Drain wheel', v.x + v.faces.x * 0.28, v.y, v.z + v.faces.z * 0.28, Math.atan2(v.faces.x, v.faces.z), false));

  return {
    group,
    still,
    outside,
    overWalls,
    casing: { meshes: casing, under: EQUIPMENT.filter((e) => mine(e) && plan.casings?.includes(e.name)) },
    room,
    wheel,
    handwheel,
    drainWheels,
    door(leaf) {
      const thick = leaf.maxX - leaf.minX < leaf.maxZ - leaf.minZ ? 'x' : 'z';
      const parts = [block(leaf.minX, leaf.maxX, leaf.bottom, leaf.top, leaf.minZ, leaf.maxZ, finish.doorColor)];
      const proud = 0.012;
      const band = (low: number, high: number, tint: Tint) =>
        thick === 'x'
          ? block(leaf.minX - proud, leaf.maxX + proud, low, high, leaf.minZ + 0.06, leaf.maxZ - 0.06, tint, false)
          : block(leaf.minX + 0.06, leaf.maxX - 0.06, low, high, leaf.minZ - proud, leaf.maxZ + proud, tint, false);
      parts.push(band(leaf.bottom + 0.04, leaf.bottom + 0.34, finish.steelColor), band(leaf.bottom + 1.02, leaf.bottom + 1.1, finish.railColor), band(leaf.top - 0.16, leaf.top - 0.08, finish.steelColor));
      return { shape: room.store(mergeGeometries(parts.map(plain))), paint: paints.paint };
    },
  };
}

/** Loose triangles holding only what every shape here has, so that they can be joined. */
export function plain(shape: BufferGeometry): BufferGeometry {
  const flat = shape.index ? shape.toNonIndexed() : shape;
  const out = new BufferGeometry();
  for (const name of ['position', 'normal', 'uv', 'color']) out.setAttribute(name, flat.getAttribute(name));
  // Which movement it follows, 0 being none.
  out.setAttribute('motion', flat.getAttribute('motion') ?? new Float32BufferAttribute(new Float32Array(flat.getAttribute('position').count), 1));
  return out;
}

/** A round soft shadow to go under something small. */
export function blob(radius: number, dark: number): BufferGeometry {
  const shape = new CircleGeometry(radius, 20).rotateX(-Math.PI / 2);
  const at = shape.getAttribute('position');
  const colors: number[] = [];
  for (let i = 0; i < at.count; i++) colors.push(0, 0, 0, i === 0 ? dark : 0);
  return shape.setAttribute('color', new Float32BufferAttribute(colors, 4));
}

/** The pieces of a model, one for each thing it is painted with. */
export function pieces(name: string, from: Object3D): { kind: string; shape: BufferGeometry }[] {
  const found = from.getObjectByName(modelName.inScene(name));
  if (!found) throw new Error(`No model called ${name}`);
  found.updateMatrixWorld(true);
  const list: { kind: string; shape: BufferGeometry }[] = [];
  found.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    const shape = (part.geometry as BufferGeometry).clone().applyMatrix4(part.matrixWorld);
    const color = shape.getAttribute('color');
    const plain = new Float32Array(color.count * 4);
    for (let i = 0; i < color.count; i++) plain.set([color.getX(i), color.getY(i), color.getZ(i), color.getW(i)], i * 4);
    list.push({ kind: (part.material as Material).name, shape: shape.setAttribute('color', new Float32BufferAttribute(plain, 4)) });
  });
  return list;
}
