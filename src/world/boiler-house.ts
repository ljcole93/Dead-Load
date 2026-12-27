// The boiler house in the new look. Walls, floors, decks, stairs and rails are
// built from the layout, and the machines come from art/boiler_house.py. It only
// dresses the room. What can be walked into is still the map's.
import {
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  SphereGeometry,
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
import modelFile from '../assets/models/boiler-house.glb?url';
import light from '../data/light.json' with { type: 'json' };
import house from '../data/boiler-house.json' with { type: 'json' };
import look from '../data/look.json' with { type: 'json' };
import { nextRandom } from '../sim/rng.ts';
import { type Rect, topAt } from './collision.ts';
import { type Lamps, type Room } from './lamps.ts';
import { STATION } from './layout.ts';
import { modelName } from './models.ts';
import { BOILER_HOUSE, redrawn, redrawnPipe, within } from './rooms.ts';
import { dials, formwork } from './textures.ts';

const { CELL, DECK_THICKNESS, DECKS, EQUIPMENT, LAMPS, PIPES, SOLIDS, STAIRS, WALL_HEIGHT } = STATION;
type Tint = readonly number[];
type Paint = 'floor' | 'wall' | 'plate' | 'paint' | 'dial' | 'glow';

// How finely surfaces are cut, so that stored light can vary over them.
const FINE = 1;
// New surfaces stand this far proud of the plain walls they cover.
const SKIN = 0.006;
const STEP_RISE = 0.2;

const cut = (metres: number) => Math.max(1, Math.round(metres / FINE));

/** Gives a shape one color, with nothing closed in unless it says so. */
function tinted(shape: BufferGeometry, tint: Tint, shut: (y: number) => number = () => 1): BufferGeometry {
  const at = shape.getAttribute('position');
  const colors = new Float32Array(at.count * 4);
  for (let i = 0; i < at.count; i++) colors.set([tint[0]!, tint[1]!, tint[2]!, shut(at.getY(i))], i * 4);
  return shape.setAttribute('color', new Float32BufferAttribute(colors, 4));
}

/** Lays a texture straight on in metres, from whichever way each corner faces most. */
function laid(shape: BufferGeometry): BufferGeometry {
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

function block(minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number, tint: Tint, fine = true): BufferGeometry {
  const [w, h, d] = [maxX - minX, maxY - minY, maxZ - minZ];
  const middle = [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2] as const;
  const shape = fine ? new BoxGeometry(w, h, d, cut(w), cut(h), cut(d)) : new BoxGeometry(w, h, d);
  // Being cut up makes no odds to its shadow, so that comes from a plain box.
  if (fine) shape.userData['caster'] = new BoxGeometry(w, h, d).translate(...middle);
  return tinted(laid(shape.translate(...middle)), tint);
}

/** A round bar or pipe between two points. */
function bar(from: Vector3, to: Vector3, radius: number, tint: Tint, sides = 6): BufferGeometry {
  const run = to.clone().sub(from);
  const shape = new CylinderGeometry(radius, radius, run.length(), sides, Math.max(1, Math.round(run.length() / 1.5)), true);
  shape.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), run.clone().normalize()));
  return tinted(shape.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2), tint);
}

/** A soft dark edge round the foot of something: solid at the inside, nothing at the outside. */
function skirt(r: Rect, y: number, reach: number, dark: number): BufferGeometry {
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
function corner(from: [number, number], to: [number, number], out: [number, number], reach: number, dark: number): BufferGeometry {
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

async function texture(file: string, metres: number, color = false): Promise<Texture> {
  const map = await new TextureLoader().loadAsync(file);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.repeat.set(1 / metres, 1 / metres);
  map.anisotropy = look.anisotropy;
  if (color) map.colorSpace = SRGBColorSpace;
  return map;
}

export interface BoilerHouse {
  group: Group;
  /** The parts that run on out of the room, which the yards see too. */
  outside: Group;
  room: Room;
  /** A door leaf in this look, where the leaf stands when shut. */
  door(leaf: Rect & { bottom: number; top: number }): { shape: BufferGeometry; paint: Material };
}

export async function buildBoilerHouse(lamps: Lamps): Promise<BoilerHouse> {
  const [model, cColor, cNormal, pColor, pNormal, pRough] = await Promise.all([
    new GLTFLoader().loadAsync(modelFile),
    texture(concreteColor, house.concreteMetres, true),
    texture(concreteNormal, house.concreteMetres),
    texture(plateColor, house.plateMetres, true),
    texture(plateNormal, house.plateMetres),
    texture(plateRough, house.plateMetres),
  ]);

  const zones = house.zones.map((z) => ({
    box: { ...BOILER_HOUSE, bottom: z.bottom, top: z.top },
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
  const cast = formwork(house.panelMetres);
  const paints: Record<Paint, Material> = {
    floor: lamps.paint(
      new MeshLambertMaterial({ map: cColor, normalMap: cNormal, vertexColors: true }),
      room,
      { average: new Color(1, 1, 1), keep: 0.62 },
    ),
    wall: lamps.paint(new MeshLambertMaterial({ map: cast, normalMap: cNormal, normalScale: new Vector2(0.45, 0.45), vertexColors: true }), room),
    plate: lamps.paint(
      new MeshStandardMaterial({ map: pColor, normalMap: pNormal, normalScale: new Vector2(house.plateBumps, house.plateBumps), roughnessMap: pRough, roughness: 1.9, metalness: 0.2, vertexColors: true }),
      room,
      { average: new Color(1, 1, 1), keep: house.plateKeep },
    ),
    paint: lamps.paint(new MeshStandardMaterial({ roughness: 0.6, metalness: 0.15, vertexColors: true }), room),
    dial: lamps.paint(new MeshLambertMaterial({ map: dials([['%', 0.27]]), vertexColors: true }), room),
    glow: lamps.glow(0xfff0d6),
  };
  (paints.floor as MeshLambertMaterial).color = over(concreteAverage);
  (paints.plate as MeshStandardMaterial).color = over(plateAverage);

  const shapes = new Map<Paint, BufferGeometry[]>(Object.keys(paints).map((k) => [k as Paint, []]));
  const shadows: BufferGeometry[] = [];
  const put = (paint: Paint, castsShadow: boolean, ...more: BufferGeometry[]) => {
    shapes.get(paint)!.push(...more);
    if (castsShadow) shadows.push(...more.map((shape) => (shape.userData['caster'] as BufferGeometry | undefined) ?? shape));
  };
  const dark: BufferGeometry[] = [];
  const { minX, maxX, minZ, maxZ } = BOILER_HOUSE;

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
  tinted(ground, house.floorColor);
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
  for (let x = minX + house.jointMetres; x < maxX; x += house.jointMetres) {
    put('paint', false, tinted(new PlaneGeometry(0.025, deep, 1, cut(deep)).rotateX(-Math.PI / 2).translate(x, 0.004, minZ + deep / 2), joint));
  }
  for (let z = minZ + house.jointMetres; z < maxZ; z += house.jointMetres) {
    put('paint', false, tinted(new PlaneGeometry(wide, 0.025, cut(wide), 1).rotateX(-Math.PI / 2).translate(minX + wide / 2, 0.004, z), joint));
  }

  // Walls: a skin over the part of each that shows in the room, as far into its
  // doorways as the doors.
  const inset = 0.5;
  for (const wall of SOLIDS.filter((s) => s.kind === 'wall')) {
    const [x0, x1] = [Math.max(minX - inset, wall.minX - SKIN), Math.min(maxX + inset, wall.maxX + SKIN)];
    const [z0, z1] = [Math.max(minZ - inset, wall.minZ - SKIN), Math.min(maxZ + inset, wall.maxZ + SKIN)];
    if (x1 <= x0 || z1 <= z0) continue;
    const [y0, y1] = [wall.bottom ?? 0, wall.top ?? WALL_HEIGHT];
    const skin = block(x0, x1, y0, y1, z0, z1, house.wallColor);
    put('wall', true, trimmed(skin, x0 === minX - inset, x1 === maxX + inset, z0 === minZ - inset, z1 === maxZ + inset));
    if (y0 > 0) continue;
    const reach = house.contactMetres;
    if (x1 < minX + 0.1) dark.push(corner([x1, Math.max(minZ, z0)], [x1, Math.min(maxZ, z1)], [1, 0], reach, house.contactDark));
    if (x0 > maxX - 0.1) dark.push(corner([x0, Math.min(maxZ, z1)], [x0, Math.max(minZ, z0)], [-1, 0], reach, house.contactDark));
    if (z1 < minZ + 0.1) dark.push(corner([Math.min(maxX, x1), z1], [Math.max(minX, x0), z1], [0, 1], reach, house.contactDark));
    if (z0 > maxZ - 0.1) dark.push(corner([Math.max(minX, x0), z0], [Math.min(maxX, x1), z0], [0, -1], reach, house.contactDark));
  }

  // Decks: plate on beams, with a deep edge.
  for (const deck of DECKS.filter((d) => redrawn(d))) {
    const top = deck.top ?? 0;
    const thin = 0.03;
    put('plate', true, block(deck.minX, deck.maxX, top - thin, top, deck.minZ, deck.maxZ, house.deckColor));
    const edge = 0.06;
    const low = top - DECK_THICKNESS;
    const steel = house.steelColor;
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

  // Stairs: closed steel treads between two stringers.
  for (const stair of STAIRS.filter((s) => redrawn(s))) {
    const { along, from, to } = stair.ramp;
    const count = Math.ceil(Math.abs(to - from) / STEP_RISE);
    const [min, max] = along === 'x' ? [stair.minX, stair.maxX] : [stair.minZ, stair.maxZ];
    const side = 0.05;
    for (let i = 0; i < count; i++) {
      const a = min + ((max - min) * i) / count;
      const b = min + ((max - min) * (i + 1)) / count;
      const [x, z] = along === 'x' ? [(a + b) / 2, stair.minZ] : [stair.minX, (a + b) / 2];
      const top = topAt(stair, x, z);
      const bottom = Math.max(stair.bottom ?? 0, stair.base === undefined ? 0 : top - 0.45);
      const nose = 0.03;
      const tread = (grow: number, lowY: number, highY: number, tint: Tint) =>
        along === 'x'
          ? block(a - grow, b + grow, lowY, highY, stair.minZ + side, stair.maxZ - side, tint, false)
          : block(stair.minX + side, stair.maxX - side, lowY, highY, a - grow, b + grow, tint, false);
      put('paint', true, tread(0, bottom, top - 0.035, house.steelColor));
      put('plate', false, tread(nose, top - 0.035, top, house.stairColor));
    }
    const rise = to - from;
    const run = max - min;
    const slope = Math.atan2(rise, run);
    const middle = (from + to) / 2;
    const bandLong = Math.hypot(run, rise);
    for (const at of along === 'x' ? [stair.minZ + side / 2, stair.maxZ - side / 2] : [stair.minX + side / 2, stair.maxX - side / 2]) {
      const board = along === 'x' ? new BoxGeometry(bandLong, 0.34, side, cut(bandLong)).rotateZ(slope) : new BoxGeometry(side, 0.34, bandLong, 1, 1, cut(bandLong)).rotateX(-slope);
      board.translate(along === 'x' ? (min + max) / 2 : at, middle - 0.02, along === 'x' ? at : (min + max) / 2);
      put('paint', true, tinted(board, house.railColor.map((c) => c * 0.55)));
    }
  }

  // Rails: round bar on posts, with a kick plate along a deck.
  const stood = new Set<string>();
  for (const rail of SOLIDS.filter((s) => s.kind === 'rail' && redrawn(s))) {
    const along = rail.maxX - rail.minX > rail.maxZ - rail.minZ ? 'x' : 'z';
    const [min, max] = along === 'x' ? [rail.minX, rail.maxX] : [rail.minZ, rail.maxZ];
    const [mx, mz] = [(rail.minX + rail.maxX) / 2, (rail.minZ + rail.maxZ) / 2];
    const spot = (a: number, drop: number) => {
      const [x, z] = along === 'x' ? [a, mz] : [mx, a];
      return new Vector3(x, topAt(rail, x, z) - drop, z);
    };
    const tall = rail.ramp ? Math.min(rail.ramp.from, rail.ramp.to) - (rail.base ?? 0) : (rail.top ?? 0) - (rail.bottom ?? 0);
    for (const drop of [0.024, tall / 2]) put('paint', drop < 0.1, bar(spot(min, drop), spot(max, drop), 0.024, house.railColor));
    const posts = Math.max(1, Math.round((max - min) / (CELL * 1.5)));
    for (let i = 0; i <= posts; i++) {
      const a = min + ((max - min) * i) / posts;
      const top = spot(a, 0.024);
      const key = `${top.x.toFixed(1)},${top.y.toFixed(1)},${top.z.toFixed(1)}`;
      if (stood.has(key)) continue;
      stood.add(key);
      put('paint', true, bar(spot(a, tall), top, 0.024, house.railColor));
    }
    if (rail.ramp) continue;
    const foot = rail.bottom ?? 0;
    put('paint', false, along === 'x' ? block(min, max, foot, foot + 0.1, mz - 0.006, mz + 0.006, house.steelColor) : block(mx - 0.006, mx + 0.006, foot, foot + 0.1, min, max, house.steelColor));
  }

  // The steam pipe in its lagging, and the covered belt that brings the wood.
  for (const pipe of PIPES.filter((p) => redrawnPipe(p))) {
    const belt = pipe.sides <= 4;
    pipe.points.slice(1).forEach((end, i) => {
      const start = pipe.points[i]!;
      const [a, b] = [new Vector3(start.x, start.y, start.z), new Vector3(end.x, end.y, end.z)];
      const long = a.distanceTo(b);
      if (belt) {
        const way = b.clone().sub(a).normalize();
        const steep = Math.hypot(way.x, way.z) < 0.5;
        const turned = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), way);
        const size = pipe.radius * 1.35;
        const place = (shape: BufferGeometry, at: Vector3) => shape.applyQuaternion(turned).translate(at.x, at.y, at.z);
        put('paint', true, tinted(place(laid(new BoxGeometry(size, size, long, 1, 1, cut(long))), a.clone().lerp(b, 0.5)), house.laggingColor.map((c) => c * 0.8)));
        for (let m = 0.4; m < long && !steep; m += 1.5) {
          put('paint', false, tinted(place(new BoxGeometry(size + 0.08, size + 0.08, 0.06), a.clone().addScaledVector(way, m)), house.steelColor));
        }
        return;
      }
      put('paint', true, bar(a, b, pipe.radius, house.laggingColor, 14));
      put('paint', false, tinted(new SphereGeometry(pipe.radius * 1.02, 12, 8).translate(b.x, b.y, b.z), house.laggingColor));
      const way = b.clone().sub(a).normalize();
      for (let m = 0.5; m < long; m += 1.2) {
        const at = a.clone().addScaledVector(way, m);
        put('paint', false, bar(at, at.clone().addScaledVector(way, 0.05), pipe.radius + 0.012, house.steelColor, 14));
      }
    });
  }

  // The machines, each standing in the box the map gives it.
  const boxCasters: Record<string, number> = house.boxCasters;
  function stand(name: string, x: number, y: number, z: number, turn = 0): void {
    const found = model.scene.getObjectByName(modelName.inScene(name));
    if (!found) throw new Error(`No model called ${name}`);
    found.updateMatrixWorld(true);
    found.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      const shape = (part.geometry as BufferGeometry).clone().applyMatrix4(part.matrixWorld).rotateY(turn).translate(x, y, z);
      const kind = (part.material as Material).name;
      const color = shape.getAttribute('color');
      const plain = new Float32Array(color.count * 4);
      for (let i = 0; i < color.count; i++) plain.set([color.getX(i), color.getY(i), color.getZ(i), color.getW(i)], i * 4);
      shape.setAttribute('color', new Float32BufferAttribute(plain, 4));
      // Small fittings are left out of the shadows, where they'd never be missed.
      const boxed = boxCasters[name.split(' ')[0]!] !== undefined && kind === 'plate';
      put(kind === 'trim' ? 'paint' : (kind as Paint), !boxed && (kind === 'paint' || kind === 'plate'), shape);
    });
  }
  const floors = new Set([0, ...DECKS.map((d) => d.top ?? 0)]);
  for (const e of EQUIPMENT.filter((m) => redrawn(m))) {
    stand(modelName.of(e), (e.minX + e.maxX) / 2, e.bottom, (e.minZ + e.maxZ) / 2);
    const inset = boxCasters[e.name];
    if (inset !== undefined) {
      const [w, h, d] = [e.maxX - e.minX - 2 * inset, e.top - e.bottom - inset, e.maxZ - e.minZ];
      // One that joins its neighbors runs the whole way, and one on the floor is set in all round.
      const deep = e.bottom > 0 ? d : d - 2 * inset;
      shadows.push(new BoxGeometry(w, h, deep).translate((e.minX + e.maxX) / 2, e.top - h / 2, (e.minZ + e.maxZ) / 2));
    }
    if (floors.has(e.bottom)) dark.push(skirt(e, e.bottom + 0.008, Math.min(house.contactMetres, 0.25 + (e.top - e.bottom) * 0.3), house.contactDark));
  }
  // Lamps hang on whichever long wall is nearer.
  for (const lamp of LAMPS.filter((l) => within(BOILER_HOUSE, l.x, l.y, l.z))) {
    const west = lamp.x - minX < maxX - lamp.x;
    stand('Lamp', west ? minX + 0.1 : maxX - 0.1, lamp.y, lamp.z, west ? 0 : Math.PI);
  }

  const group = new Group();
  // What runs on out of the room, and so can be seen from the yards too.
  const outside = new Group();
  for (const [kind, list] of shapes) {
    // In halves, so that the one behind you needn't be drawn.
    const parts: Record<'north' | 'south' | 'beyond', BufferGeometry[]> = { north: [], south: [], beyond: [] };
    for (const shape of list) {
      shape.computeBoundingBox();
      const { min, max } = shape.boundingBox!;
      const half = (min.z + max.z) / 2 < (minZ + maxZ) / 2 ? 'north' : 'south';
      parts[min.x < minX - 1 || max.x > maxX + 1 ? 'beyond' : half].push(plain(shape));
    }
    for (const [where, some] of Object.entries(parts)) {
      if (some.length === 0) continue;
      const mesh = new Mesh(room.store(mergeGeometries(some)), paints[kind]);
      mesh.receiveShadow = kind !== 'glow';
      // Drawn before the plain look, which these mostly hide.
      mesh.renderOrder = -1;
      (where === 'beyond' ? outside : group).add(mesh);
    }
  }
  group.add(lamps.cast(shadows));
  const soot = new Mesh(mergeGeometries(dark), new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false }));
  soot.renderOrder = 1;
  group.add(soot);

  return {
    group,
    outside,
    room,
    door(leaf) {
      const thick = leaf.maxX - leaf.minX < leaf.maxZ - leaf.minZ ? 'x' : 'z';
      const parts = [block(leaf.minX, leaf.maxX, leaf.bottom, leaf.top, leaf.minZ, leaf.maxZ, house.doorColor)];
      const proud = 0.012;
      const band = (low: number, high: number, tint: Tint) =>
        thick === 'x'
          ? block(leaf.minX - proud, leaf.maxX + proud, low, high, leaf.minZ + 0.06, leaf.maxZ - 0.06, tint, false)
          : block(leaf.minX + 0.06, leaf.maxX - 0.06, low, high, leaf.minZ - proud, leaf.maxZ + proud, tint, false);
      parts.push(band(leaf.bottom + 0.04, leaf.bottom + 0.34, house.steelColor), band(leaf.bottom + 1.02, leaf.bottom + 1.1, house.railColor), band(leaf.top - 0.16, leaf.top - 0.08, house.steelColor));
      return { shape: room.store(mergeGeometries(parts.map(plain))), paint: paints.paint };
    },
  };
}

/** Drops the hidden sides of a wall skin, which face into the wall. */
function trimmed(shape: BufferGeometry, west: boolean, east: boolean, north: boolean, south: boolean): BufferGeometry {
  const normal = shape.getAttribute('normal');
  const index = shape.index!;
  const keep: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const [x, z] = [normal.getX(corners[0]!), normal.getZ(corners[0]!)];
    if ((west && x < -0.5) || (east && x > 0.5) || (north && z < -0.5) || (south && z > 0.5)) continue;
    keep.push(...corners);
  }
  return shape.setIndex(keep);
}

/** Loose triangles holding only what every shape here has, so that they can be joined. */
function plain(shape: BufferGeometry): BufferGeometry {
  const flat = shape.index ? shape.toNonIndexed() : shape;
  const out = new BufferGeometry();
  for (const name of ['position', 'normal', 'uv', 'color']) out.setAttribute(name, flat.getAttribute(name));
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
