// Everything out of doors: the ground, the outside walls, the two
// yards and the fence. Its light is stored in the surfaces in three parts, as a
// room's is, and the three lamps that follow the player serve a yard like a room.
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  type Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector3,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import groundNormal from '../assets/textures/Concrete049_1K-JPG_NormalGL.jpg';
import groundColor from '../assets/textures/Concrete049_1K-JPG_Color.jpg';
import yardModels from '../assets/models/yards.glb?url';
import finishes from '../data/finish.json' with { type: 'json' };
import light from '../data/light.json' with { type: 'json' };
import pipeData from '../data/pipes.json' with { type: 'json' };
import yards from '../data/yards.json' with { type: 'json' };
import { nextRandom } from '../sim/rng.ts';
import type { Rect } from './collision.ts';
import { fenceSections, sectionMatrix } from './fence.ts';
import { type Kit, bar, block, laid, pieces, plain, skirt, texture, tinted } from './hall.ts';
import type { Lamps } from './lamps.ts';
import { STATION } from './layout.ts';
import { skyOn } from './light.ts';
import { TURN, modelName } from './models.ts';
import { fitted, pipeColor, pipeLengths, pipeSides } from './pipes.ts';
import { BUILDING, outdoors, pipeHall } from './rooms.ts';
import { BULB, BULB_SIZE } from './shapes.ts';
import { SKIN, ahead } from './skin.ts';
import { fenceSigns, hungShapes, onWalls } from './hung-signs.ts';
import { chainLink, cladding, plates, woodChips, wornPaint } from './textures.ts';

const { BOUNDS, CELL, DECK_THICKNESS, DOORS, EQUIPMENT, LAMPS, PIPES, ROOFS, SIGNS, SOLIDS, WALL_HEIGHT } = STATION;
type Paint = 'ground' | 'concrete' | 'clad' | 'paint' | 'chips' | 'wet' | 'water' | 'dial';
type Tint = readonly number[];

const { finish, walls } = yards;

/** How far the ground runs on past the fence, so the site doesn't end in mid air. */
const BEYOND = 40;
// Stored light can vary over surfaces cut this finely.
const FINE = 1.3;

export interface Yards {
  /** All of it that is below the top of the walls, and that only the yards see. */
  group: Group;
  /** What shows over the walls, and so from the boiler house too. */
  tall: Group;
  /** All of it that never moves, in a few large parts, to leave out what is off the screen. */
  still: Mesh[];
  /** Those that somebody up on the boiler can't see: the walls stand before what is near them, and the fog is before the rest. */
  hidden: Mesh[];
  /** Those of them that stand along one end of the building only. */
  flank: Record<'west' | 'east', Mesh[]>;
  /** Leans a fence section into the station, in radians, or takes it away. */
  stand(section: number, tilt: number, gone?: boolean): void;
}

/** Numbers from 0 to 1 that change smoothly from place to place, the same every time. */
function blotches(start: number): (x: number, z: number) => number {
  let seed = start;
  const blot = Array.from({ length: 64 * 64 }, () => {
    const next = nextRandom(seed);
    seed = next.state;
    return next.value;
  });
  return (x, z) => {
    const [i, j] = [Math.floor(x), Math.floor(z)];
    const [u, v] = [x - i, z - j];
    const cell = (a: number, b: number) => blot[(((b % 64) + 64) % 64) * 64 + (((a % 64) + 64) % 64)]!;
    return (cell(i, j) * (1 - u) + cell(i + 1, j) * u) * (1 - v) + (cell(i, j + 1) * (1 - u) + cell(i + 1, j + 1) * u) * v;
  };
}

/** How far a point on the ground is from the way the fuel truck drives. */
function fromTrack(x: number, z: number): number {
  const points = yards.track.points;
  return Math.min(
    ...points.slice(1).map((end, i) => {
      const [ax, az] = points[i]!;
      const [dx, dz] = [end[0]! - ax!, end[1]! - az!];
      const part = Math.max(0, Math.min(1, ((x - ax!) * dx + (z - az!) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(x - ax! - dx * part, z - az! - dz * part);
    }),
  );
}

export async function buildYards(kit: Kit, lamps: Lamps): Promise<Yards> {
  const [model, gravel, gravelBumps] = await Promise.all([
    new GLTFLoader().loadAsync(yardModels),
    texture(groundColor, finish.groundMetres, true),
    texture(groundNormal, finish.groundMetres),
  ]);

  const zones = yards.zones.map((z) => ({
    box: { minX: z.x * CELL, maxX: (z.x + z.w) * CELL, minZ: BOUNDS.minZ, maxZ: BOUNDS.maxZ, bottom: 0, top: WALL_HEIGHT },
    lamps: z.lamps.map(({ x, y, z: south, aim }) => ({ x: x * CELL, y, z: south * CELL, aim: { x: aim[0]! * CELL, y: aim[1]!, z: aim[2]! * CELL } })),
  }));
  const real = zones.flatMap((z) => z.lamps);
  const others = LAMPS.filter((l) => !real.some((k) => Math.hypot(k.x - l.x, k.y - l.y, k.z - l.z) < 0.01));
  // Out of doors the sky is the only thing that fills in the shadows.
  const room = lamps.room(zones, others, new Color(...(light.moon.color as [number, number, number])), (normal) => skyOn(normal, light.moon));

  // The average of each photograph, which the finish's color then replaces.
  const groundAverage = new Color(0.205, 0.165, 0.13);
  const concreteAverage = new Color(0.205, 0.165, 0.13);
  const over = (c: Color) => new Color(1 / c.r, 1 / c.g, 1 / c.b);
  const chips = woodChips(1.3);
  const paints: Record<Paint, Material> = {
    ground: lamps.paint(new MeshLambertMaterial({ map: gravel, normalMap: gravelBumps, vertexColors: true }), room, { average: new Color(1, 1, 1), keep: finish.groundKeep }),
    concrete: lamps.paint(new MeshLambertMaterial({ map: kit.concrete, normalMap: kit.concreteBumps, vertexColors: true }), room, { average: new Color(1, 1, 1), keep: 0.55 }),
    clad: lamps.paint(new MeshLambertMaterial({ map: cladding(walls.sheetMetres), vertexColors: true }), room),
    paint: lamps.paint(new MeshStandardMaterial({ map: wornPaint(finishes.plateMetres), roughness: 0.6, metalness: 0.15, vertexColors: true }), room),
    chips: lamps.paint(new MeshLambertMaterial({ map: chips, vertexColors: true }), room),
    // Soaked wood shines a little, which tells it from dry in any light.
    wet: lamps.paint(new MeshStandardMaterial({ map: chips, roughness: 0.45, metalness: 0.45, vertexColors: true }), room),
    water: lamps.paint(new MeshStandardMaterial({ roughness: 0.08, metalness: 0.6, vertexColors: true }), room),
    dial: lamps.paint(new MeshLambertMaterial({ map: plates(yards.plates), vertexColors: true }), room),
  };
  (paints.ground as MeshLambertMaterial).color = over(groundAverage);
  (paints.concrete as MeshLambertMaterial).color = over(concreteAverage);

  // Gathered by side of the building, so that what is behind you needn't be drawn.
  type Side = 'west' | 'east' | 'north' | 'south';
  const sideOf = (x: number, z: number): Side => (x <= BUILDING.minX + 0.01 ? 'west' : x >= BUILDING.maxX - 0.01 ? 'east' : z <= (BUILDING.minZ + BUILDING.maxZ) / 2 ? 'north' : 'south');
  const ONE: Paint[] = ['clad', 'concrete', 'water', 'dial'];
  const shapes = new Map<string, { paint: Paint; tall: boolean; list: BufferGeometry[] }>();
  const shadows: Record<'west' | 'east', BufferGeometry[]> = { west: [], east: [] };
  const shade = (shape: BufferGeometry, x: number) => shadows[x < BUILDING.minX + 1 ? 'west' : 'east'].push((shape.userData['caster'] as BufferGeometry | undefined) ?? shape);
  /** Takes a shape, for the side of the building it is on. A key keeps apart what would otherwise be joined. */
  function put(paint: Paint, casts: boolean, ...more: BufferGeometry[]): void {
    for (const shape of more) {
      shape.computeBoundingBox();
      const { min, max } = shape.boundingBox!;
      const [x, z] = [(min.x + max.x) / 2, (min.z + max.z) / 2];
      const tall = max.y > WALL_HEIGHT + 0.5;
      // Kinds with few faces are drawn in one go, whichever side they are on.
      const key = `${tall ? 'tall' : ONE.includes(paint) ? 'all' : sideOf(x, z)} ${paint}`;
      let part = shapes.get(key);
      if (!part) shapes.set(key, (part = { paint, tall, list: [] }));
      part.list.push(plain(shape));
      if (casts) shade(shape, x);
    }
  }
  const dark: BufferGeometry[] = [];

  // The ground: trodden gravel, darker where the fuel truck drives, uneven in tone.
  const [broad, grain] = [blotches(43), blotches(47)];
  function ground(r: Rect, step: number, y: number): void {
    const [w, d] = [r.maxX - r.minX, r.maxZ - r.minZ];
    if (w <= 0 || d <= 0) return;
    const shape = laid(new PlaneGeometry(w, d, Math.max(1, Math.round(w / step)), Math.max(1, Math.round(d / step))).rotateX(-Math.PI / 2).translate(r.minX + w / 2, y, r.minZ + d / 2));
    tinted(shape, finish.groundColor);
    const at = shape.getAttribute('position');
    const color = shape.getAttribute('color');
    for (let i = 0; i < at.count; i++) {
      const [x, z] = [at.getX(i), at.getZ(i)];
      const tone = 0.66 + 0.46 * broad(x / 3.7, z / 3.7) + 0.22 * grain(x * 0.9, z * 0.9);
      const worn = Math.max(0, Math.min(1, (yards.track.wide / 2 + 0.6 - fromTrack(x, z)) / 1.2));
      for (let c = 0; c < 3; c++) color.setComponent(i, c, (finish.groundColor[c]! + (finish.trackColor[c]! - finish.groundColor[c]!) * worn) * tone);
    }
    put('ground', false, shape);
  }
  const b = BUILDING;
  ground({ minX: BOUNDS.minX, maxX: b.minX, minZ: BOUNDS.minZ, maxZ: BOUNDS.maxZ }, FINE, 0);
  ground({ minX: b.maxX, maxX: BOUNDS.maxX, minZ: BOUNDS.minZ, maxZ: BOUNDS.maxZ }, FINE, 0);
  ground({ minX: b.minX, maxX: b.maxX, minZ: BOUNDS.minZ, maxZ: b.minZ }, FINE, 0);
  ground({ minX: b.minX, maxX: b.maxX, minZ: b.maxZ, maxZ: BOUNDS.maxZ }, FINE, 0);
  // Past the fence no lamp reaches far enough to need it cut finely.
  const far = { minX: BOUNDS.minX - BEYOND, maxX: BOUNDS.maxX + BEYOND, minZ: BOUNDS.minZ - BEYOND, maxZ: BOUNDS.maxZ + BEYOND };
  ground({ ...far, maxZ: BOUNDS.minZ }, 12, 0);
  ground({ ...far, minZ: BOUNDS.maxZ }, 12, 0);
  ground({ ...BOUNDS, minX: far.minX, maxX: BOUNDS.minX }, 12, 0);
  ground({ ...BOUNDS, minX: BOUNDS.maxX, maxX: far.maxX }, 12, 0);

  /** A flat piece laid on the ground. */
  const slab = (x0: number, x1: number, z0: number, z1: number, y: number, tint: Tint) =>
    tinted(laid(new PlaneGeometry(x1 - x0, z1 - z0, Math.max(1, Math.round((x1 - x0) / FINE)), Math.max(1, Math.round((z1 - z0) / FINE))).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, y, (z0 + z1) / 2)), tint);
  // A concrete path round the foot of the walls, a little proud of the gravel.
  const path = 1.2;
  const tone = finish.concreteColor;
  put('concrete', false, slab(b.minX - path, b.minX, b.minZ - path, b.maxZ + path, 0.008, tone), slab(b.maxX, b.maxX + path, b.minZ - path, b.maxZ + path, 0.008, tone), slab(b.minX, b.maxX, b.minZ - path, b.minZ, 0.008, tone), slab(b.minX, b.maxX, b.maxZ, b.maxZ + path, 0.008, tone));

  // The outside walls: a concrete plinth, ribbed sheet above it on steel
  // columns, and a coping round the top, with the doorways left open.
  const doors = DOORS.filter((d) => d.bottom === 0 && outdoors((d.minX + d.maxX) / 2 + 1, (d.minZ + d.maxZ) / 2) !== outdoors((d.minX + d.maxX) / 2 - 1, (d.minZ + d.maxZ) / 2));
  const faces = [
    { along: 'z', at: b.minX, out: -1, from: b.minZ, to: b.maxZ },
    { along: 'z', at: b.maxX, out: 1, from: b.minZ, to: b.maxZ },
    { along: 'x', at: b.minZ, out: -1, from: b.minX, to: b.maxX },
    { along: 'x', at: b.maxZ, out: 1, from: b.minX, to: b.maxX },
  ] as const;
  const rows = [0, walls.plinth, 2.3, 3.4, 4.6, 6, 8, WALL_HEIGHT, b.top];
  for (const face of faces) {
    // What stands proud of a face runs on past its corners as far as it stands
    // out, to meet what stands proud of the face round the corner.
    const over = (a0: number, a1: number, proud: number): [number, number] => [a0 - (a0 < face.from + 0.001 ? proud : 0), a1 + (a1 > face.to - 0.001 ? proud : 0)];
    /** An upright rectangle of this face, so far along it and up, standing so far out. */
    const sheet = (a0: number, a1: number, y0: number, y1: number, proud: number, tint: Tint) => {
      [a0, a1] = over(a0, a1, proud);
      const shape = new PlaneGeometry(a1 - a0, y1 - y0);
      shape.rotateY(face.along === 'z' ? (face.out * Math.PI) / 2 : face.out > 0 ? 0 : Math.PI);
      const [mid, depth] = [(a0 + a1) / 2, face.at + face.out * proud];
      shape.translate(face.along === 'z' ? depth : mid, (y0 + y1) / 2, face.along === 'z' ? mid : depth);
      return tinted(laid(shape), tint);
    };
    const holes = doors.filter((d) => (face.along === 'z' ? Math.abs((d.minX + d.maxX) / 2 - face.at) < CELL : false));
    const cuts = [face.from, ...holes.flatMap((d) => [d.minZ, d.maxZ]), face.to].sort((p, q) => p - q);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const [a0, a1] = [cuts[i]!, cuts[i + 1]!];
      const open = holes.some((d) => a0 >= d.minZ - 0.01 && a1 <= d.maxZ + 0.01);
      const count = Math.max(1, Math.round((a1 - a0) / FINE));
      for (let k = 0; k < count; k++) {
        const [p, q] = [a0 + ((a1 - a0) * k) / count, a0 + ((a1 - a0) * (k + 1)) / count];
        for (let r = 0; r + 1 < rows.length; r++) {
          const [y0, y1] = [rows[r]!, rows[r + 1]!];
          if (open && y1 <= 2.3 + 0.01) continue;
          const low = y1 <= walls.plinth + 0.01;
          const capped = y0 >= WALL_HEIGHT;
          // The plinth and the top are painted concrete.
          put(low || capped ? 'paint' : 'clad', false, sheet(p, q, y0, y1, low ? 0.02 : capped ? 0.1 : SKIN, low || capped ? finish.plinthColor : finish.claddingColor));
        }
      }
    }
    /** A strip standing out from this face. */
    const strip = (a0: number, a1: number, y0: number, y1: number, proud: number, tint: Tint) => {
      [a0, a1] = over(a0, a1, proud);
      const [near, far] = [Math.min(face.at, face.at + face.out * proud), Math.max(face.at, face.at + face.out * proud)];
      return face.along === 'z' ? block(near, far, y0, y1, a0, a1, tint, false) : block(a0, a1, y0, y1, near, far, tint, false);
    };
    // Columns, standing clear of the doors, the windows and the pipes down the wall.
    const taken = [
      ...holes.map((d) => [d.minZ - 0.5, d.maxZ + 0.5] as const),
      ...yards.fixtures
        .filter((f) => (face.along === 'z' ? f.x * CELL === face.at : f.z * CELL === face.at))
        .map((f) => {
          const middle = (face.along === 'z' ? f.z : f.x) * CELL;
          const half = f.model === 'Downpipe' ? 0.4 : 1.4;
          return [middle - half, middle + half] as const;
        }),
    ];
    for (let a = face.from + 0.13; a < face.to; a += walls.bay) {
      const at = Math.min(a, face.to - 0.13);
      if (taken.some(([from, to]) => at > from && at < to)) continue;
      put('paint', false, strip(at - 0.12, at + 0.12, walls.plinth, WALL_HEIGHT, 0.05, finish.steelColor));
    }
    // A rail where the sheets lap, and the plinth's edge, both broken at the doors.
    for (let i = 0; i + 1 < cuts.length; i++) {
      const [a0, a1] = [cuts[i]!, cuts[i + 1]!];
      if (!holes.some((d) => a0 >= d.minZ - 0.01 && a1 <= d.maxZ + 0.01)) put('paint', false, strip(a0, a1, walls.plinth, walls.plinth + 0.07, 0.045, finish.steelColor));
    }
    put('paint', false, strip(face.from, face.to, walls.bandHeight, walls.bandHeight + 0.09, 0.03, finish.steelColor));
    put('paint', false, strip(face.from, face.to, b.top, b.top + 0.14, 0.16, finish.concreteColor));
    // The dark that gathers at the foot of a wall.
    const reach = finishes.contactMetres;
    dark.push(
      skirt(
        face.along === 'z'
          ? { minX: face.at - (face.out < 0 ? 0.02 : 0.4), maxX: face.at + (face.out > 0 ? 0.02 : 0.4), minZ: face.from, maxZ: face.to }
          : { minX: face.from, maxX: face.to, minZ: face.at - (face.out < 0 ? 0.02 : 0.4), maxZ: face.at + (face.out > 0 ? 0.02 : 0.4) },
        0.015,
        reach * 0.6,
        finishes.contactDark,
      ),
    );
  }
  // Each outside doorway: the sides and head of the outer half of the hole,
  // and a steel sill out to the path.
  for (const door of doors) {
    const x = (door.minX + door.maxX) / 2;
    const out = x < b.minX + CELL ? b.minX : b.maxX;
    const [x0, x1] = [Math.min(x, out), Math.max(x, out)];
    put(
      'concrete',
      false,
      block(x0, x1, 0, door.top, door.minZ - 0.01, door.minZ + SKIN, finish.plinthColor),
      block(x0, x1, 0, door.top, door.maxZ - SKIN, door.maxZ + 0.01, finish.plinthColor),
      block(x0, x1, door.top - SKIN, door.top + 0.01, door.minZ, door.maxZ, finish.plinthColor),
    );
    put('paint', false, block(x0, x1, 0, 0.014, door.minZ, door.maxZ, finishes.deckColor));
  }

  // What holds the walls' light back from the yards: the walls themselves, for the lamps' shadows.
  for (const wall of SOLIDS.filter((s) => s.kind === 'wall')) {
    const foot = wall.bottom ?? 0;
    const at = (wall.minX + wall.maxX) / 2;
    const rim = wall.minX <= b.minX || wall.maxX >= b.maxX;
    if (!rim) continue;
    shade(new BoxGeometry(wall.maxX - wall.minX, (wall.top ?? WALL_HEIGHT) - foot, wall.maxZ - wall.minZ).translate(at, ((wall.top ?? WALL_HEIGHT) + foot) / 2, (wall.minZ + wall.maxZ) / 2), at);
  }

  // The machines, each standing in the box the map gives it.
  function place(name: string, where: Matrix4, casts = true): void {
    for (const { kind, shape } of pieces(name, model.scene)) {
      shape.applyMatrix4(where);
      put(kind === 'trim' ? 'paint' : (kind as Paint), casts && kind !== 'water' && kind !== 'dial', shape);
    }
  }
  const stand = (name: string, x: number, y: number, z: number, turn = 0, casts = true): void => place(name, new Matrix4().makeRotationY(turn).setPosition(x, y, z), casts);
  for (const e of EQUIPMENT) {
    const [x, z] = [(e.minX + e.maxX) / 2, (e.minZ + e.maxZ) / 2];
    if (!outdoors(x, z)) continue;
    stand(modelName.of(e), x, e.bottom, z);
    if (e.bottom === 0 && e.shape !== 'heap') dark.push(skirt(e, 0.016, Math.min(finishes.contactMetres, 0.25 + e.top * 0.3), finishes.contactDark));
    else if (e.bottom === 0) dark.push(skirt({ minX: e.minX + 0.9, maxX: e.maxX - 0.9, minZ: e.minZ + 0.9, maxZ: e.maxZ - 0.9 }, 0.016, 1.1, finishes.contactDark));
  }
  // The yard lamps' posts, and the fence lights'.
  const posts = [...SOLIDS.filter((s) => s.kind === 'pillar'), ...EQUIPMENT.filter((e) => e.name === 'Fence light' && e.bottom === 0)].filter((s) => outdoors(s.minX, s.minZ));
  for (const post of SOLIDS.filter((s) => s.kind === 'pillar' && outdoors(s.minX, s.minZ))) {
    const [x, z] = [(post.minX + post.maxX) / 2, (post.minZ + post.maxZ) / 2];
    // It casts no shadow: its own lamp sits on its top, and would throw a disc round its foot.
    stand('Lamp post', x, 0, z, 0, false);
    // Dark round the post's own foot, not the whole of the cell it stands in.
    dark.push(skirt({ minX: x - 0.1, maxX: x + 0.1, minZ: z - 0.1, maxZ: z + 0.1 }, 0.016, 0.25, finishes.contactDark));
  }
  // Over each lamp its hood. One that isn't on top of its post is held out from
  // it, or from the wall, on an arm.
  for (const lamp of LAMPS.filter((l) => outdoors(l.x, l.z))) {
    const post = posts.map((p) => ({ x: (p.minX + p.maxX) / 2, z: (p.minZ + p.maxZ) / 2 })).find((p) => Math.hypot(p.x - lamp.x, p.z - lamp.z) < 0.6);
    const door = doors.find((d) => Math.hypot((d.minX + d.maxX) / 2 - lamp.x, (d.minZ + d.maxZ) / 2 - lamp.z) < 1.5);
    const from = post && Math.hypot(post.x - lamp.x, post.z - lamp.z) > 0.1 ? post : door ? { x: lamp.x < b.minX ? b.minX : b.maxX, z: lamp.z } : undefined;
    // Nothing that holds the lamp may stand in its own light.
    stand(from ? 'Lamp arm' : 'Lamp hood', lamp.x, lamp.y, lamp.z, from ? Math.atan2(lamp.x - from.x, lamp.z - from.z) : 0, false);
  }
  // Signs on the outside walls, on the fence's posts and on the gate's.
  const hung = [...onWalls([...yards.wallSigns, ...yards.wallPlates]), ...fenceSigns(yards.fence)];
  for (const shape of hungShapes(yards.plates, hung)) put('dial', false, tinted(laid(shape), [1, 1, 1]));
  for (const f of yards.fixtures) stand(f.model, f.x * CELL, f.height, f.z * CELL, TURN[f.faces], false);
  stand('Gate', STATION.FENCE!.gate.x, 0, (STATION.FENCE!.gate.minZ + STATION.FENCE!.gate.maxZ) / 2);
  for (const { x, y, z, out, post } of SIGNS) {
    if (post === undefined || !outdoors(x, z)) continue;
    // Just behind the board, so it doesn't cross the words.
    put('paint', true, bar(new Vector3(x - out.x * 0.04, post, z - out.z * 0.04), new Vector3(x - out.x * 0.04, y, z - out.z * 0.04), 0.035, finishes.railColor));
  }

  // The pipes that stay out of doors, and the valves on them.
  const { kinds, bigFrom } = pipeData.fittings;
  for (const pipe of PIPES.filter((p) => !p.belt && pipeHall(p) === undefined)) {
    const color = pipeColor(pipe.carries).toArray();
    put('paint', false, ...pipeLengths(pipe.points, pipe.radius, pipeSides(pipe.radius), 1.5).map((shape) => tinted(shape, color)));
    for (const shape of pipeLengths(pipe.points, pipe.radius, 6, Infinity)) shade(shape, pipe.points[0]!.x);
    for (const v of pipe.valves) {
      const kind: { model: string; big?: string } = kinds[v.kind];
      const where = fitted(v, v.along!, v.faces, v.size);
      for (const piece of pieces(v.size >= bigFrom && kind.big ? kind.big : kind.model, kit.fittings)) put(piece.kind === 'trim' ? 'paint' : (piece.kind as Paint), false, piece.shape.applyMatrix4(where));
    }
  }

  const group = new Group();
  const tall = new Group();
  const still: Mesh[] = [];
  const flank: Yards['flank'] = { west: [], east: [] };
  const hidden: Mesh[] = [];
  for (const [key, { paint, tall: over, list }] of shapes) {
    const mesh = new Mesh(room.store(mergeGeometries(list), paint === 'paint' || paint === 'dial'), paints[paint]);
    mesh.receiveShadow = true;
    // Drawn before the little that lies under them.
    mesh.renderOrder = -1;
    (over ? tall : group).add(mesh);
    still.push(mesh);
    const end = key.split(' ')[0];
    if (end === 'west' || end === 'east') flank[end].push(mesh);
    if (!over && end !== 'west') hidden.push(mesh);
  }
  // The building's roofs, which show from up on the boiler, over its walls.
  const top = WALL_HEIGHT + DECK_THICKNESS;
  const roofs = new Mesh(room.store(mergeGeometries(ROOFS.map((r) => plain(tinted(laid(new PlaneGeometry(r.maxX - r.minX, r.maxZ - r.minZ, Math.ceil((r.maxX - r.minX) / 4), Math.ceil((r.maxZ - r.minZ) / 4)).rotateX(-Math.PI / 2).translate((r.minX + r.maxX) / 2, top, (r.minZ + r.maxZ) / 2)), finishes.deckColor)))), true), paints.paint);
  group.add(roofs);
  still.push(roofs);
  const soot = new Mesh(mergeGeometries(dark), new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, ...ahead(2) }));
  soot.renderOrder = 1;
  group.add(soot, lamps.cast(shadows.west, room), lamps.cast(shadows.east, room));

  // The lamps themselves, which glow until they are out.
  const bulbs = LAMPS.filter((l) => outdoors(l.x, l.z));
  const bulb = new InstancedMesh(new BoxGeometry(1, 1, 1), lamps.glow(BULB), bulbs.length);
  const size = new Matrix4().makeScale(...BULB_SIZE);
  bulbs.forEach(({ x, y, z }, i) => bulb.setMatrixAt(i, size.setPosition(x, y, z)));
  group.add(bulb);

  // The fence: a panel of chain link on two rails for each gap, and the posts
  // between them, each drawn many times from one shape.
  const { sections, posts: stakes } = fenceSections();
  const height = STATION.FENCE!.height;
  const wire = lamps.paint(new MeshLambertMaterial({ map: chainLink(), vertexColors: true, side: DoubleSide, alphaTest: 0.04 }), room);
  wire.alphaToCoverage = true;
  /** A shape that shows only the solid foot of the fence's picture. */
  const solid = (shape: BufferGeometry) => {
    const uv = shape.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, 12 / 512);
    return tinted(shape, finish.steelColor.map((c) => c * 1.7));
  };
  const panel = new PlaneGeometry(1, height - 0.12).translate(0, height / 2, 0);
  const uv = panel.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setY(i, 32 / 512 + uv.getY(i) * (480 / 512));
  const section = mergeGeometries([
    plain(tinted(panel, finish.steelColor.map((c) => c * 2.1))),
    ...[0.1, height - 0.05].map((y) => plain(solid(new BoxGeometry(1, 0.05, 0.05).translate(0, y, 0)))),
    plain(solid(new BoxGeometry(1, 0.012, 0.012).translate(0, height / 2, 0))),
  ]);
  /** Draws a shape at each of these places, lit where each one stands. */
  function repeated(shape: BufferGeometry, material: Material, at: { x: number; y: number; z: number; facing: Vector3; where: Matrix4 }[]): InstancedMesh {
    const probe = new BufferGeometry()
      .setAttribute('position', new Float32BufferAttribute(at.flatMap((p) => [p.x, p.y, p.z]), 3))
      .setAttribute('normal', new Float32BufferAttribute(at.flatMap((p) => p.facing.toArray()), 3));
    room.store(probe);
    const own = shape.clone();
    for (const name of ['stored', 'toward']) own.setAttribute(name, new InstancedBufferAttribute(probe.getAttribute(name).array as Float32Array, 4));
    const mesh = new InstancedMesh(own, material, at.length);
    at.forEach((p, i) => mesh.setMatrixAt(i, p.where));
    mesh.computeBoundingSphere();
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }
  const fence = repeated(section, wire, sections.map((s) => ({ x: s.x, y: height / 2, z: s.z, facing: new Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw)), where: sectionMatrix(s) })));
  const post = tinted(new BoxGeometry(0.09, height + 0.04, 0.09).translate(0, (height + 0.04) / 2, 0), finish.steelColor.map((c) => c * 1.5));
  const steel = lamps.paint(new MeshLambertMaterial({ vertexColors: true }), room);
  repeated(
    post,
    steel,
    stakes.map((p) => {
      // Lit on the side that faces in.
      const facing = new Vector3((BOUNDS.minX + BOUNDS.maxX) / 2 - p.x, 0, (BOUNDS.minZ + BOUNDS.maxZ) / 2 - p.z).normalize();
      return { x: p.x, y: height / 2, z: p.z, facing, where: new Matrix4().makeTranslation(p.x, 0, p.z) };
    }),
  );

  return {
    group,
    tall,
    still,
    hidden,
    flank,
    stand(section, tilt, gone = false) {
      fence.setMatrixAt(section, sectionMatrix(sections[section]!, tilt, gone));
      fence.instanceMatrix.needsUpdate = true;
      fence.computeBoundingSphere();
    },
  };
}
