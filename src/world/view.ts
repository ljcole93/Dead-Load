// Draws the map. It reads where the player is and decides nothing.
import {
  ACESFilmicToneMapping,
  BoxGeometry,
  Box3,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  EdgesGeometry,
  Float32BufferAttribute,
  Fog,
  Frustum,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  type Object3D,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  PointsMaterial,
  Scene,
  SpotLight,
  SRGBColorSpace,
  Texture,
  TorusGeometry,
  Quaternion,
  Vector3,
  Vector4,
  WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import jobs from '../data/jobs.json' with { type: 'json' };
import light from '../data/light.json' with { type: 'json' };
import pipeData from '../data/pipes.json' with { type: 'json' };
import sky from '../data/sky.json' with { type: 'json' };
import turbineHall from '../data/turbine-hall.json' with { type: 'json' };
import type { Readings } from '../sim/plant.ts';
import { nextRandom } from '../sim/rng.ts';
import player from '../data/player.json' with { type: 'json' };
import { type Rect, topAt } from './collision.ts';
import type { Door } from './doors.ts';
import { emergencyLamp, lightFrom } from './emergency.ts';
import { createDrumGauges } from './gauges.ts';
import { STATION, VALVE_DEPTH, VALVE_WIDTH } from './layout.ts';
import { type Burning, type Point, lightParts, shadowBox } from './light.ts';
import type { NewLook } from './new-look.ts';
import { ductLengths, fitted, pipeColor, pipeLengths, pipeSides } from './pipes.ts';
import { HALLS, deckHall, doorRoom, hallAt, outdoors, pipeHall, redrawn, roomLamp } from './rooms.ts';
import { casts } from './shadows.ts';
import type { Left } from './sight.ts';
import type { Walker } from './walker.ts';

const COLORS: Record<string, number> = { wall: 0x6f757a, pillar: 0x8d9397, box: 0xa7abae, deck: 0x7b8185, stair: 0x8a9094, rail: 0xc2c6c8, door: 0x5d7885, roof: 0x53585c, fence: 0x8c9296, gate: 0xb0a58c, wheel: 0xd5d9db, chained: 0x3f4447, equipment: 0x9a9fa3, steel: 0x7e868c };
// How tall each drawn step is, as near as the rise divides.
const STEP_RISE = 0.2;
// How far a railing's posts stand out past its rails. Faces in the same place
// flicker as the player moves.
const POST_PROUD = 0.015;
// How far the valve's wheel turns before its shadow is worked out again.
const WHEEL_SHADOW = Math.PI / 60;
const FLOOR = 0x4a4e52;
const GROUND = 0x4b4f41;
const SKY = 0x0b1020;
// Bare ground drawn past the fence, so the site doesn't end in mid air.
const BEYOND = 40;
const LINES = 0x2b2f33;
// Seen from above, each level is cut this far over its floor.
const CUT = 2.6;
const { BOUNDS, CELL, CONCRETE, DECK_THICKNESS, DECKS, DOORS, DUCTS, EMERGENCY_LAMPS, EQUIPMENT, FENCE, LAMPS, PIPES, RAIL_THICKNESS, ROOFS, SIGNS, SOLIDS, STAIRS, START, VALVE, WALL_HEIGHT } =
  STATION;
// Signs are dark boards with pale words. Only exit signs are green.
const SIGN = { board: '#22282c', exit: '#1d6b3a', words: '#eef2f4', height: 0.45, pixels: 96 };
// The lamp itself glows. It is warm white, as amber and red are for alarms.
const BULB = 0xfff3dc;
// The matching dial's face and needle.
const DIAL_FACE = 0x9d9b90;
const NEEDLE = 0x151513;
// A lamp that is out is nearly black, and the glass of an emergency lamp dull gray.
const BULB_OUT = 0.02;
const GLASS = 0xf2f8ff;
const GLASS_OUT = 0.12;
// The lines on edges are drawn as bright everywhere, so they fade with the lamps.
const LINES_OUT = 0.3;
// Thinner than this and a machine casts no shadow worth working out.
const SHADOW_METRES = 1.5;
const WIDTH = BOUNDS.maxX - BOUNDS.minX;
const DEPTH = BOUNDS.maxZ - BOUNDS.minZ;

/** The things worked by hand that are seen to move. */
export interface Moving {
  /** How far open each valve's wheel is, from 0, shut, to 1. */
  feedwaterValve: number;
  isolationValve: number;
  /** Where the needle of the matching dial stands, in turns from the top. */
  outOfStep: number;
  /** The boiler drain's wheel, from 0, shut, to 1. */
  boilerDrain: number;
  /** As the sight glass and the drum gauges show it, from 0, empty, to 1. */
  drumLevel: number;
}

export interface View {
  draw(walker: Walker, fieldOfView: number, doors: readonly Door[], moving: Moving, seconds: number): void;
  /**
   * Switches the new look and its zombies on or off. The new look loads the first
   * time it is asked for, and the plain one stays until it is ready.
   */
  show(newLook: boolean, zombies: boolean, crowd: boolean): void;
  /** What the new look is up to. */
  look(): 'plain' | 'loading' | 'new' | 'failed';
  /** Sets how brightly the lamps burn. */
  burn(lamps: Burning): void;
  /** Shows in the new look what the plant reads: steam, smoke, machines at work and the town's lights. */
  watch(now: Readings): void;
  /** How bright everything lit is, 1 being as made, and how far off the dark closes in. */
  tune(brightness: number, fogFar: number): void;
  resize(width: number, height: number, pixelRatio: number): void;
  /** Works out every shadow again, one lamp to a picture, as when a door moves. Pictures cost the most then. */
  stir(): void;
  /** The last picture's work, how many things the graphics chip has been given so far, and the puffs of steam in the air. */
  counts(): { calls: number; triangles: number; prepared: number; puffs: number };
}

/**
 * Lines on the floor between cells, which make movement easy to judge. They are
 * drawn one cell at a time because long lines that ran past the camera went
 * missing in the test browser. Those in the halls are kept apart, as the new
 * look hides them.
 */
function floorLines(inside: boolean): BufferGeometry {
  const points: number[] = [];
  const add = (...line: [number, number, number, number, number, number]) => {
    const [ax, , az, bx, , bz] = line;
    if ((hallAt((ax + bx) / 2, 0.1, (az + bz) / 2, 0.01) !== undefined) === inside) points.push(...line);
  };
  const y = 0.005;
  for (let x = BOUNDS.minX; x <= BOUNDS.maxX; x += CELL) {
    for (let z = BOUNDS.minZ; z < BOUNDS.maxZ; z += CELL) add(x, y, z, x, y, z + CELL);
  }
  for (let z = BOUNDS.minZ; z <= BOUNDS.maxZ; z += CELL) {
    for (let x = BOUNDS.minX; x < BOUNDS.maxX; x += CELL) add(x, y, z, x + CELL, y, z);
  }
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points, 3));
}

/** What is left of a rectangle round a hole in it. */
function round(r: Rect, hole: Rect): Rect[] {
  const minZ = Math.max(r.minZ, Math.min(r.maxZ, hole.minZ));
  const maxZ = Math.max(r.minZ, Math.min(r.maxZ, hole.maxZ));
  const minX = Math.max(r.minX, Math.min(r.maxX, hole.minX));
  const maxX = Math.max(r.minX, Math.min(r.maxX, hole.maxX));
  if (minX === maxX || minZ === maxZ) return [r];
  return [{ ...r, maxX: minX }, { ...r, minX: maxX }, { minX, maxX, minZ: r.minZ, maxZ: minZ }, { minX, maxX, minZ: maxZ, maxZ: r.maxZ }].filter(
    (part) => part.maxX > part.minX && part.maxZ > part.minZ,
  );
}

/** How many pieces to cut a length into, so that light can vary along it. */
const parts = (metres: number) => Math.max(1, Math.ceil(metres / light.surfaceMetres - 0.01));

/** A box filling a rectangle between two heights. */
function slab(r: Rect, bottom: number, top: number): BoxGeometry {
  const [w, h, d] = [r.maxX - r.minX, top - bottom, r.maxZ - r.minZ];
  const shape = new BoxGeometry(w, h, d, parts(w), parts(h), parts(d));
  shape.translate((r.minX + r.maxX) / 2, (bottom + top) / 2, (r.minZ + r.maxZ) / 2);
  return shape;
}

/** Drawn steps. The feet follow a smooth slope through the middle of them. */
function steps(stair: (typeof STAIRS)[number]): BufferGeometry[] {
  const { along, from, to } = stair.ramp;
  const count = Math.ceil(Math.abs(to - from) / STEP_RISE);
  const [min, max] = along === 'x' ? [stair.minX, stair.maxX] : [stair.minZ, stair.maxZ];
  return Array.from({ length: count }, (_, i) => {
    const a = min + ((max - min) * i) / count;
    const b = min + ((max - min) * (i + 1)) / count;
    const step = along === 'x' ? { ...stair, minX: a, maxX: b } : { ...stair, minZ: a, maxZ: b };
    const middle = topAt(stair, (step.minX + step.maxX) / 2, (step.minZ + step.maxZ) / 2);
    return slab(step, stair.bottom ?? 0, middle);
  });
}

/** A top rail and a middle rail on posts, open enough to see through. */
function railing(rail: Rect & { base?: number }, uprights: Post[]): BufferGeometry[] {
  const t = RAIL_THICKNESS;
  const along = rail.maxX - rail.minX > rail.maxZ - rail.minZ ? 'x' : 'z';
  const [min, max] = along === 'x' ? [rail.minX, rail.maxX] : [rail.minZ, rail.maxZ];
  const length = max - min;
  const x = (rail.minX + rail.maxX) / 2;
  const z = (rail.minZ + rail.maxZ) / 2;
  const rise = rail.ramp ? rail.ramp.to - rail.ramp.from : 0;
  const slope = Math.atan2(rise, length);
  const reach = Math.hypot(length, rise);
  // A stair rail stands as high above its stairs as a landing rail does.
  const tall = rail.ramp ? Math.min(rail.ramp.from, rail.ramp.to) - (rail.base ?? 0) : (rail.top ?? 0) - (rail.bottom ?? 0);
  const posts = Math.ceil(length / CELL) + 1;
  for (let i = 0; i < posts; i++) {
    const at = min + (length * i) / (posts - 1);
    const [px, pz] = along === 'x' ? [at, z] : [x, at];
    const top = topAt(rail, px, pz) + POST_PROUD;
    // Rails that meet share a post.
    const shared = uprights.some((p) => Math.hypot(p.x - px, p.z - pz) < t / 2 && Math.abs(p.top - top) < t / 2);
    if (!shared) uprights.push({ x: px, z: pz, bottom: top - POST_PROUD - tall, top, thick: t + POST_PROUD * 2 });
  }
  return [0, tall / 2].map((drop) => {
    const bar =
      along === 'x'
        ? new BoxGeometry(reach, t, t, parts(reach)).rotateZ(slope)
        : new BoxGeometry(t, t, reach, 1, 1, parts(reach)).rotateX(-slope);
    return bar.translate(x, topAt(rail, x, z) - drop - t / 2, z);
  });
}

/**
 * A handwheel facing along z, centred on its own axle so it can be spun. One
 * spoke is longer than the rim, which makes the turning easy to read.
 */
function handwheel(): BufferGeometry {
  const radius = VALVE_WIDTH / 2 - 0.03;
  return mergeGeometries([
    new TorusGeometry(radius, 0.03, 8, 24),
    new BoxGeometry(radius * 2, 0.04, 0.04),
    new BoxGeometry(0.04, radius * 2, 0.04),
    new BoxGeometry(0.09, 0.09, 0.09).translate(0, radius, 0),
  ]);
}

/** Where an upright square post stands. */
interface Post {
  x: number;
  z: number;
  bottom: number;
  top: number;
  thick: number;
}

/** Posts and wires round the edge of the ground, open enough to see through. */
function fencing(fence: NonNullable<typeof FENCE>, posts: Post[]): BufferGeometry[] {
  const { height, postMetres, gate } = fence;
  const { minX, maxX, minZ, maxZ } = BOUNDS;
  const runs = [
    ['x', minZ, minX, maxX],
    ['x', maxZ, minX, maxX],
    ['z', minX, minZ, maxZ],
    ['z', maxX, minZ, gate.minZ],
    ['z', maxX, gate.maxZ, maxZ],
  ] as const;
  return runs.flatMap(([along, at, from, to]) => {
    const spot = (a: number): [number, number] => (along === 'x' ? [a, at] : [at, a]);
    const count = Math.ceil((to - from) / postMetres);
    for (let i = 0; i <= count; i++) {
      const [x, z] = spot(from + ((to - from) * i) / count);
      posts.push({ x, z, bottom: 0, top: height, thick: 0.12 });
    }
    const wires = [0.25, 0.5, 0.75, 1].map((part) => {
      const [x, z] = spot((from + to) / 2);
      const wire = along === 'x' ? new BoxGeometry(to - from, 0.03, 0.03, parts(to - from)) : new BoxGeometry(0.03, 0.03, to - from, 1, 1, parts(to - from));
      return wire.translate(x, height * part - 0.05, z);
    });
    return wires;
  });
}

/** A barred gate between two tall posts. */
function gateway(fence: NonNullable<typeof FENCE>, posts: Post[]): BufferGeometry[] {
  const { height, gate } = fence;
  const length = gate.maxZ - gate.minZ;
  const bars = Math.round(length / 0.25);
  const post = (z: number, top: number, thick: number) => posts.push({ x: gate.x, z, bottom: 0, top, thick });
  post(gate.minZ, height + 1, 0.35);
  post(gate.maxZ, height + 1, 0.35);
  for (let i = 1; i < bars; i++) post(gate.minZ + (length * i) / bars, height, 0.05);
  return [0.15, 1].map((part) =>
    new BoxGeometry(0.08, 0.1, length, 1, 1, parts(length)).translate(gate.x, height * part - 0.05, gate.minZ + length / 2),
  );
}

/** A machine as a plain shape filling its space. */
function machine(e: (typeof EQUIPMENT)[number], top: number): BufferGeometry {
  if (e.shape === 'box') return slab(e, e.bottom, top);
  const rings = parts(e.shape === 'lieX' ? e.maxX - e.minX : e.shape === 'lieZ' ? e.maxZ - e.minZ : top - e.bottom);
  const shape = e.shape === 'heap' ? new ConeGeometry(0.5, 1, 12, rings) : new CylinderGeometry(0.5, 0.5, 1, 14, rings);
  if (e.shape === 'lieX') shape.rotateZ(Math.PI / 2);
  if (e.shape === 'lieZ') shape.rotateX(Math.PI / 2);
  shape.scale(e.maxX - e.minX, top - e.bottom, e.maxZ - e.minZ);
  return shape.translate((e.minX + e.maxX) / 2, (e.bottom + top) / 2, (e.minZ + e.maxZ) / 2);
}

/** A pipe in lengths, or a belt in straight runs. */
function pipework(pipe: (typeof PIPES)[number]): BufferGeometry[] {
  if (!pipe.belt) return pipeLengths(pipe.points, pipe.radius, pipeSides(pipe.radius), light.surfaceMetres);
  const up = new Vector3(0, 1, 0);
  return pipe.points.slice(1).map((end, i) => {
    const start = pipe.points[i]!;
    const run = new Vector3(end.x - start.x, end.y - start.y, end.z - start.z);
    // A little long at each end, to close the corners.
    const shape = new CylinderGeometry(pipe.radius, pipe.radius, run.length() + pipe.radius, 4, parts(run.length()));
    shape.applyQuaternion(new Quaternion().setFromUnitVectors(up, run.normalize()));
    return shape.translate((start.x + end.x) / 2, (start.y + end.y) / 2, (start.z + end.z) / 2);
  });
}

/** A valve that is only for show: a body on its pipe, and what works it in front. */
function showValve(v: (typeof PIPES)[number]['valves'][number]): { body: BufferGeometry; wheel: BufferGeometry | undefined } {
  const { half, wide, out, rim } = pipeData.fittings.kinds[v.kind];
  const where = fitted(v, v.along!, v.faces, v.size);
  const neck = (radius: number, long: number) => new CylinderGeometry(radius, radius, long, 8).rotateZ(Math.PI / 2).translate(long / 2, 0, 0);
  if (v.kind === 'damper') {
    const plate = new BoxGeometry(0.03, half * 2, wide * 2).translate(0.015, 0, 0);
    return { body: plate.applyMatrix4(where), wheel: mergeGeometries([neck(0.02, out), new BoxGeometry(0.02, rim, 0.04).translate(out - 0.01, rim / 2, 0)]).applyMatrix4(where) };
  }
  const covered = v.kind === 'check' || v.kind === 'limiter' || v.kind === 'trap';
  const body = mergeGeometries([new CylinderGeometry(wide, wide, half * 2, 8), covered ? neck(rim * 0.9, out) : neck(0.05, out * 0.66)]).applyMatrix4(where);
  if (covered) return { body, wheel: undefined };
  if (v.kind === 'automatic') return { body, wheel: neck(rim, 0.09).translate(out - 0.09, 0, 0).applyMatrix4(where) };
  if (v.kind === 'cock') return { body, wheel: new BoxGeometry(0.02, rim, 0.03).translate(out - 0.02, rim / 2, 0).applyMatrix4(where) };
  const thick = 0.02;
  const wheel = mergeGeometries([
    new TorusGeometry(rim - thick, thick, 4, 12).rotateY(Math.PI / 2).translate(out - 0.04, 0, 0),
    new BoxGeometry(0.02, rim * 1.8, 0.025).translate(out - 0.04, 0, 0),
    neck(0.016, out),
  ]);
  return { body, wheel: wheel.applyMatrix4(where) };
}

/** The words of one sign, painted once and shared by every sign that says them. */
function signBoard(text: string, exit: boolean): { paint: MeshBasicMaterial; width: number } {
  const board = document.createElement('canvas');
  const pen = board.getContext('2d')!;
  const font = `bold ${SIGN.pixels * 0.6}px sans-serif`;
  pen.font = font;
  board.width = Math.ceil(pen.measureText(text.toUpperCase()).width + SIGN.pixels * 0.6);
  board.height = SIGN.pixels;
  pen.fillStyle = exit ? SIGN.exit : SIGN.board;
  pen.fillRect(0, 0, board.width, board.height);
  pen.fillStyle = SIGN.words;
  pen.font = font;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillText(text.toUpperCase(), board.width / 2, board.height / 2);
  const map = new CanvasTexture(board);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  return { paint: new MeshBasicMaterial({ map, toneMapped: false }), width: (SIGN.height * board.width) / board.height };
}

/** Signs that say the same thing are drawn together. */
function signs(light: (shape: BufferGeometry, at: Point, normal: Point) => void): Mesh[] {
  // Those out of doors are kept apart, so that the rest can be left out from the yards.
  const wording = new Map<string, (typeof SIGNS)[number][]>();
  for (const sign of SIGNS) {
    const key = `${outdoors(sign.x + sign.out.x * 0.1, sign.z + sign.out.z * 0.1)} ${sign.text}`;
    wording.set(key, [...(wording.get(key) ?? []), sign]);
  }
  return [...wording.values()].map((same) => {
    const { text } = same[0]!;
    const { paint, width } = signBoard(text, same[0]!.exit);
    const boards = same.map(({ x, y, z, out }) => {
      const board = new PlaneGeometry(width, SIGN.height).rotateY(Math.atan2(out.x, out.z));
      // Just proud of the wall, so the two don't flicker.
      board.translate(x + out.x * 0.02, y, z + out.z * 0.02);
      light(board, { x, y, z }, { x: out.x, y: 0, z: out.z });
      return board;
    });
    Object.assign(paint, { polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    return new Mesh(mergeGeometries(boards), paint);
  });
}

/** Stars scattered over the upper half of the sky, the same every time. */
function stars(): BufferGeometry {
  let state = sky.seed;
  const random = () => {
    const next = nextRandom(state);
    state = next.state;
    return next.value;
  };
  const points: number[] = [];
  for (let i = 0; i < sky.stars; i++) {
    const around = random() * Math.PI * 2;
    const up = 0.05 + random() * 0.95;
    const out = Math.sqrt(1 - up * up);
    points.push(Math.cos(around) * out * sky.distance, up * sky.distance, Math.sin(around) * out * sky.distance);
  }
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points, 3));
}

/**
 * Given a level, looks straight down at the floor plan of the whole map at that
 * height, leaving out whatever is above head height there.
 */
export function createView(canvas: HTMLCanvasElement, level?: number): View {
  const overhead = level !== undefined;
  const cut = overhead ? level + CUT : Infinity;
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  const scene = new Scene();
  scene.background = new Color(SKY);
  // The plan from above is for checking the layout, so it is evenly lit.
  const fog = new Fog(SKY, light.fogNear, light.fogFar.start);
  if (!overhead) scene.fog = fog;

  const occluders: Rect[] = [
    ...SOLIDS.filter((s) => s.kind === 'wall').map((s) => ({ ...s, top: s.top ?? WALL_HEIGHT })),
    ...DECKS.map((d) => ({ ...d, bottom: (d.top ?? 0) - DECK_THICKNESS })),
    ...ROOFS.map((r) => ({ ...r, bottom: WALL_HEIGHT, top: WALL_HEIGHT + DECK_THICKNESS })),
    ...EQUIPMENT.filter((e) => Math.min(e.maxX - e.minX, e.maxZ - e.minZ, e.top - e.bottom) >= SHADOW_METRES).flatMap(
      (e) => shadowBox(e) ?? [],
    ),
  ];
  const station = lightParts(LAMPS, occluders);
  const emergency = lightParts(EMERGENCY_LAMPS.map(lightFrom), occluders);
  /** The light at a point from the sky, the station's lamps and the emergency lamps. */
  function lightAt(at: Point, normal: Point): [number, number, number] {
    if (overhead) return [0.8 + 0.2 * normal.y, 0, 0];
    const { sky, glow } = station(at, normal);
    return [sky, glow, emergency(at, normal).glow];
  }
  const tint = (color: readonly number[]) => ({ value: new Color(...(color as [number, number, number])) });
  const lights = {
    skyColor: tint(overhead ? [1, 1, 1] : light.moon.color),
    lampColor: tint(light.lamp.color),
    spareColor: tint(light.emergency.color.map((c) => c * light.emergency.strength)),
    lampPower: { value: 1 },
    sparePower: { value: 0 },
  };
  /** Adds up the three kinds of light as it is drawn, so that the lamps can go out. A sign is never so dark that it can't be read. */
  function litBy(material: MeshBasicMaterial, sign = false): MeshBasicMaterial {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, lights);
      const sum = 'lit.x * skyColor + lit.y * lampPower * lampColor + lit.z * sparePower * spareColor';
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 lit;\nuniform vec3 skyColor;\nuniform vec3 lampColor;\nuniform vec3 spareColor;\nuniform float lampPower;\nuniform float sparePower;\nvarying vec3 vLit;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvLit = ${sign ? `clamp(${sum}, ${light.signFloor.toFixed(2)}, 1.0)` : sum};`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vLit;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vLit;');
    };
    material.customProgramCacheKey = () => `lit ${sign}`;
    return material;
  }

  // One material for everything lit: the light is already worked out, so the
  // brightness slider only has to scale it.
  const solid = litBy(new MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
  const edge = new LineBasicMaterial({ color: LINES, toneMapped: false });
  const lettering: MeshBasicMaterial[] = [];

  /** Colors a shape, and works out the light that falls on each corner. */
  function bake(shape: BufferGeometry, color: number | Color): BufferGeometry {
    const own = new Color(color);
    const at = shape.getAttribute('position');
    const normal = shape.getAttribute('normal');
    const colors = new Float32Array(at.count * 3);
    const lit = new Float32Array(at.count * 3);
    const point = new Vector3();
    const facing = new Vector3();
    for (let i = 0; i < at.count; i++) {
      colors.set([own.r, own.g, own.b], i * 3);
      lit.set(lightAt(point.fromBufferAttribute(at, i), facing.fromBufferAttribute(normal, i)), i * 3);
    }
    return shape.setAttribute('color', new Float32BufferAttribute(colors, 3)).setAttribute('lit', new Float32BufferAttribute(lit, 3));
  }

  // Everything that never moves is gathered by patch of ground, to keep draw
  // calls down and still leave out what is behind the camera.
  const still = new Map<string, BufferGeometry[]>();
  const outlines = new Map<string, BufferGeometry[]>();
  function patch(shape: BufferGeometry, size = light.chunkMetres): string {
    shape.computeBoundingBox();
    const { min, max } = shape.boundingBox!;
    // What stands over the walls is kept apart, as it can be seen from more places.
    const kept = max.y > WALL_HEIGHT ? 'tall ' : '';
    return `${kept}${Math.floor((min.x + max.x) / 2 / size)},${Math.floor((min.z + max.z) / 2 / size)}`;
  }
  const into = (patches: Map<string, BufferGeometry[]>, at: string, shape: BufferGeometry) => {
    const list = patches.get(at);
    if (list) list.push(shape);
    else patches.set(at, [shape]);
  };
  /** What the new look hides, because it draws its own: the rooms, and all that is out of doors. */
  const plain: Object3D[] = [];
  const PLAIN = 'plain ';
  /** Signs, which both looks share. */
  const posted: Object3D[] = [];
  function keep(kind: string | Color, outline: boolean, hides: boolean, ...shapes: BufferGeometry[]): void {
    for (const shape of shapes) {
      // The walls and roofs show from afar together, so they go in bigger pieces.
      // The new look covers them inside and out, and draws all that is out of doors.
      const shell = kind === 'wall' || kind === 'roof';
      const at = (hides || shell || outside(shape) ? PLAIN : '') + patch(shape, shell ? light.chunkMetres * 3 : undefined);
      if (outline) into(outlines, at, new EdgesGeometry(shape));
      into(still, at, bake(shape, typeof kind === 'string' ? (COLORS[kind] ?? COLORS['box']!) : kind));
    }
  }
  /** True for a shape that stands out of doors. */
  function outside(shape: BufferGeometry): boolean {
    shape.computeBoundingBox();
    const { min, max } = shape.boundingBox!;
    return outdoors((min.x + max.x) / 2, (min.z + max.z) / 2);
  }
  /** Something that moves, or that is kept on its own. */
  function add(shape: BufferGeometry, color: number, outline = false): Mesh {
    const mesh = new Mesh(bake(shape, color), solid);
    if (outline) mesh.add(new LineSegments(new EdgesGeometry(shape), edge));
    scene.add(mesh);
    return mesh;
  }

  /** A flat rectangle at ground level, cut small enough to show pools of light. */
  function paint(r: Rect, y: number, color: number, hides = false): void {
    const size = light.chunkMetres;
    for (let x = r.minX; x < r.maxX; x += size) {
      for (let z = r.minZ; z < r.maxZ; z += size) {
        const [w, d] = [Math.min(size, r.maxX - x), Math.min(size, r.maxZ - z)];
        const flat = new PlaneGeometry(w, d, parts(w), parts(d)).rotateX(-Math.PI / 2);
        flat.translate(x + w / 2, y, z + d / 2);
        into(still, (hides || outside(flat) ? PLAIN : '') + patch(flat), bake(flat, color));
      }
    }
  }
  paint(BOUNDS, -0.02, GROUND);
  // Past the fence no lamp reaches far enough to need the fine cut.
  const far = { minX: BOUNDS.minX - BEYOND, maxX: BOUNDS.maxX + BEYOND, minZ: BOUNDS.minZ - BEYOND, maxZ: BOUNDS.maxZ + BEYOND };
  for (const side of [
    { ...far, maxZ: BOUNDS.minZ },
    { ...far, minZ: BOUNDS.maxZ },
    { ...BOUNDS, minX: far.minX, maxX: BOUNDS.minX },
    { ...BOUNDS, minX: BOUNDS.maxX, maxX: far.maxX },
  ]) {
    const flat = new PlaneGeometry(side.maxX - side.minX, side.maxZ - side.minZ).rotateX(-Math.PI / 2);
    plain.push(add(flat.translate((side.minX + side.maxX) / 2, -0.02, (side.minZ + side.maxZ) / 2), GROUND));
  }
  // Concrete under the buildings. The floors of the halls are kept apart from
  // what is round them, as the new look hides them.
  for (const floor of CONCRETE) {
    let rest: Rect[] = [floor];
    for (const hall of Object.values(HALLS)) {
      rest = rest.flatMap((part) => round(part, hall));
      paint(hall, 0, FLOOR, true);
    }
    for (const part of rest) paint(part, 0, FLOOR);
  }
  for (const inRoom of [false, true]) {
    const lines = new LineSegments(floorLines(inRoom), edge);
    scene.add(lines);
    plain.push(lines);
  }

  for (const block of SOLIDS) {
    if (block.kind === 'stair' || block.kind === 'rail' || block.kind === 'valve' || block.kind === 'pipe' || block.kind === 'fence' || block.kind === 'equipment') continue;
    const bottom = block.bottom ?? 0;
    // The wall over a doorway would hide the way through.
    if (overhead && bottom >= level + 2) continue;
    keep(block.kind, true, block.kind === 'pillar' && redrawn(block), slab(block, bottom, Math.min(cut, block.top ?? WALL_HEIGHT)));
  }
  for (const deck of DECKS) {
    const top = deck.top ?? 0;
    if (top < cut) keep('deck', true, deckHall(deck) !== undefined, slab(deck, top - DECK_THICKNESS, top));
  }
  for (const roof of ROOFS) if (WALL_HEIGHT < cut) keep('roof', true, false, slab(roof, WALL_HEIGHT, WALL_HEIGHT + DECK_THICKNESS));
  for (const stair of STAIRS) if ((stair.base ?? 0) < cut - 1) keep('stair', true, redrawn(stair), ...steps(stair));
  for (const e of EQUIPMENT) {
    if (overhead && (e.bottom >= cut || (e.high && e.bottom >= level + 2))) continue;
    keep(e.shape === 'box' ? 'equipment' : 'steel', true, redrawn(e, e.name), machine(e, Math.min(cut, e.top)));
  }
  // The plan shows the pipes over a level too, up to the next one.
  const onPlan = (shape: BufferGeometry) => {
    if (!overhead) return true;
    shape.computeBoundingBox();
    return shape.boundingBox!.max.y > level && shape.boundingBox!.min.y < level + WALL_HEIGHT / 3;
  };
  for (const pipe of [...PIPES, ...DUCTS]) {
    const belt = 'belt' in pipe && pipe.belt;
    if (overhead && belt) continue;
    const hides = pipeHall(pipe) !== undefined;
    const color = pipeColor(pipe.carries);
    keep(belt ? 'steel' : color, 'rings' in pipe, hides, ...('rings' in pipe ? ductLengths(pipe, light.surfaceMetres) : pipework(pipe)).filter(onPlan));
    for (const v of pipe.valves) {
      const { body, wheel } = showValve(v);
      if (!onPlan(body)) continue;
      keep(color, false, hides, body);
      // One that turns by hand has a wheel of its own, further down.
      if (wheel && v.name === undefined) keep('chained', false, hides, wheel);
    }
  }
  if (!overhead) {
    for (const { x, y, z, out, post } of SIGNS) {
      if (post === undefined) continue;
      // Just behind the board, so it doesn't cross the words.
      const [mx, mz] = [x - out.x * 0.04, z - out.z * 0.04];
      keep('fence', false, hallAt(x, post + 0.1, z) !== undefined, slab({ minX: mx - 0.04, maxX: mx + 0.04, minZ: mz - 0.04, maxZ: mz + 0.04 }, post, y));
    }
    const evenly = (board: BufferGeometry, at: Point, normal: Point) => {
      const lit = lightAt(at, normal);
      board.setAttribute('lit', new Float32BufferAttribute(Array.from({ length: board.getAttribute('position').count }, () => lit).flat(), 3));
    };
    for (const sign of signs(evenly)) {
      litBy(sign.material as MeshBasicMaterial, true);
      lettering.push(sign.material as MeshBasicMaterial);
      scene.add(sign);
      posted.push(sign);
    }
  }
  // The new look has the bodies of the emergency lamps in its own rooms. Both share the glass.
  const glass = new MeshBasicMaterial({ color: GLASS, toneMapped: false });
  if (!overhead) {
    const spares = EMERGENCY_LAMPS.map((lamp) => ({ at: lightFrom(lamp), ...emergencyLamp(lamp) }));
    for (const { at, body } of spares) keep('rail', false, roomLamp(at), body);
    const panes = new Mesh(mergeGeometries(spares.map((s) => s.glass)), glass);
    scene.add(panes);
    // It shows through any doorway, as signs do.
    posted.push(panes);
  }

  const uprights = { rail: [] as Post[], roomRail: [] as Post[], fence: [] as Post[], gate: [] as Post[], rod: [] as Post[], roomRod: [] as Post[] };
  const rails = SOLIDS.filter((s) => s.kind === 'rail' && (s.bottom ?? 0) < cut - 1);
  for (const rail of rails) keep('rail', false, redrawn(rail), ...railing(rail, redrawn(rail) ? uprights.roomRail : uprights.rail));
  if (FENCE) {
    keep('fence', false, false, ...fencing(FENCE, uprights.fence));
    keep('gate', false, false, ...gateway(FENCE, uprights.gate));
  }
  for (const [at, shapes] of still) {
    const mesh = new Mesh(mergeGeometries(shapes), solid);
    scene.add(mesh);
    if (at.startsWith(PLAIN)) plain.push(mesh);
  }
  for (const [at, shapes] of outlines) {
    const lines = new LineSegments(mergeGeometries(shapes), edge);
    scene.add(lines);
    if (at.startsWith(PLAIN)) plain.push(lines);
  }

  // Lamps indoors hang on a rod from whatever is over them.
  if (!overhead) {
    for (const lamp of LAMPS) {
      const above = [...DECKS.map((d) => ({ ...d, under: (d.top ?? 0) - DECK_THICKNESS })), ...ROOFS.map((r) => ({ ...r, under: WALL_HEIGHT }))]
        .filter((c) => lamp.x > c.minX && lamp.x < c.maxX && lamp.z > c.minZ && lamp.z < c.maxZ && c.under > lamp.y)
        .map((c) => c.under);
      if (above.length > 0) uprights[roomLamp(lamp) ? 'roomRod' : 'rod'].push({ x: lamp.x, z: lamp.z, bottom: lamp.y, top: Math.min(...above), thick: 0.04 });
    }
  }
  // Posts are all one shape, stretched and lit one by one.
  const paintwork = litBy(new MeshBasicMaterial({ toneMapped: false }));
  const unit = new BoxGeometry(1, 1, 1);
  const size = new Matrix4();
  for (const [kind, posts] of Object.entries(uprights)) {
    if (posts.length === 0) continue;
    const own = new Color(kind === 'roomRail' ? COLORS['rail'] : (COLORS[kind] ?? COLORS['steel']));
    const lit = new InstancedBufferAttribute(new Float32Array(posts.length * 3), 3);
    const mesh = new InstancedMesh(unit.clone().setAttribute('lit', lit), paintwork, posts.length);
    posts.forEach(({ x, z, bottom, top, thick }, i) => {
      mesh.setMatrixAt(i, size.makeScale(thick, top - bottom, thick).setPosition(x, (bottom + top) / 2, z));
      mesh.setColorAt(i, own);
      lit.set(lightAt({ x, y: (bottom + top) / 2, z }, { x: 0, y: 0, z: 1 }), i * 3);
    });
    scene.add(mesh);
    if (kind.startsWith('room') || kind === 'fence' || kind === 'gate') plain.push(mesh);
  }

  // The lamps themselves, which glow whatever the brightness.
  const bulb = new MeshBasicMaterial({ color: BULB, toneMapped: false });
  for (const inRoom of [false, true]) {
    const bulbs = LAMPS.filter((l) => roomLamp(l) === inRoom && (!overhead || (l.y >= level && l.y < cut + 2)));
    if (bulbs.length === 0) continue;
    const mesh = new InstancedMesh(unit, bulb, bulbs.length);
    bulbs.forEach(({ x, y, z }, i) => mesh.setMatrixAt(i, size.makeScale(0.35, 0.15, 0.35).setPosition(x, overhead ? level + 0.1 : y, z)));
    scene.add(mesh);
    if (inRoom) plain.push(mesh);
  }

  // Stars stay the same way off wherever the player walks.
  const starry = new Points(stars(), new PointsMaterial({ color: 0xcfd8ea, size: sky.starPixels, sizeAttenuation: false, fog: false, toneMapped: false }));
  starry.visible = !overhead;
  scene.add(starry);
  // Only the new look's surfaces take the tone curve and the shadows.
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  const leaves = DOORS.map((door) => {
    if (door.bottom >= cut) return undefined;
    return add(slab(door, door.bottom, Math.min(cut, door.top)), COLORS['door']!, true);
  });

  let fresh: NewLook | undefined;
  let state: 'plain' | 'loading' | 'new' | 'failed' = 'plain';
  let shown = '';
  let lamps: Burning = { station: 1, emergency: 0 };
  let stirred = false;
  /** How far round the wheel was when its shadow was last worked out. */
  let shadowed = 0;
  const freshLeaves: Mesh[] = [];
  // Plain things that stay in the new look, left out while they can't be seen.
  const stays: { thing: Object3D; box: Box3; kind: Left }[] = [];
  let doorsBefore = '';
  /** Loaded, but not yet drawn for the first time. */
  let arrived: NewLook | undefined;

  /**
   * Gets the graphics chip ready for the new look. Otherwise it would do so the
   * first time each thing came into view, and the game would stop for a moment
   * when a door opened.
   */
  async function prepare(made: NewLook): Promise<void> {
    const parts = [...made.parts, ...freshLeaves.filter(Boolean)];
    // The lamps must be on for this, as they decide how everything is lit.
    made.show(true, true, true);
    // Where the browser can, this happens alongside the game instead of stopping it.
    const alongside = renderer.extensions.has('KHR_parallel_shader_compile');
    const ready = parts.map((part) => (alongside ? renderer.compileAsync(part, eye, scene) : renderer.compile(part, eye, scene)));
    made.show(false, false, false);
    await Promise.all(ready);
    const textures = new Set<Texture>();
    for (const part of parts) {
      part.traverse((thing) => {
        if (!(thing instanceof Mesh)) return;
        for (const material of [thing.material].flat()) for (const value of Object.values(material)) if (value instanceof Texture) textures.add(value);
      });
    }
    for (const texture of textures) {
      renderer.initTexture(texture);
      await new Promise((next) => requestAnimationFrame(next));
    }
  }

  /** Draws the whole station into one pixel, which the real picture then covers. */
  function rehearse(): void {
    const before: [Object3D, boolean, boolean][] = [];
    scene.traverse((thing) => before.push([thing, thing.visible, thing.frustumCulled]));
    for (const [thing] of before) [thing.visible, thing.frustumCulled] = [true, false];
    const whole = renderer.getViewport(new Vector4());
    renderer.setViewport(0, 0, 1, 1);
    // Twice, as shadows are drawn with the number of lamps in the picture before.
    for (let i = 0; i < 2; i++) {
      for (const [thing] of before) if (thing instanceof SpotLight) thing.shadow.needsUpdate = true;
      renderer.render(scene, eye);
    }
    renderer.setViewport(whole);
    for (const [thing, visible, culled] of before) [thing.visible, thing.frustumCulled] = [visible, culled];
  }

  async function load(): Promise<void> {
    state = 'loading';
    try {
      const { createNewLook } = await import('./new-look.ts');
      const old = scene.children.filter((thing) => thing instanceof Mesh || thing instanceof LineSegments);
      const made = await createNewLook(scene, occluders, renderer);
      made.burn(lamps);
      DOORS.forEach((door, i) => {
        const leaf = leaves[i];
        const look = doorRoom(door) && made.door(door);
        if (!leaf || !look) return;
        const mesh = new Mesh(look.shape, look.paint);
        casts(mesh);
        mesh.visible = false;
        freshLeaves[i] = mesh;
        scene.add(mesh);
      });
      stays.length = 0;
      for (const thing of old) {
        if (plain.includes(thing) || leaves.includes(thing as Mesh)) continue;
        stays.push({ thing, box: new Box3().setFromObject(thing), kind: posted.includes(thing) ? 'sign' : 'rest' });
      }
      await prepare(made);
      arrived = made;
    } catch (error) {
      console.error(error);
      state = 'failed';
    }
  }

  // The valve to turn: a body on its pipe, a short stem and the wheel on the end of it.
  const { at, out, height, hub, along } = VALVE;
  const body = new CylinderGeometry(0.12, 0.12, 0.36, 10).applyMatrix4(fitted({ ...VALVE.pipe, y: height }, along, { ...out, y: 0 }));
  const stem = new CylinderGeometry(0.04, 0.04, VALVE_DEPTH - 0.1, 8).rotateX(Math.PI / 2);
  stem.rotateY(Math.atan2(out.x, out.z)).translate(at.x, height, at.z);
  // The wheel is lit where it will stand, then brought back to its axle to spin.
  const facing = Math.atan2(out.x, out.z);
  const rim = handwheel().rotateY(facing).translate(hub.x, height, hub.z);
  const wheel = add(rim, COLORS['wheel']!);
  rim.translate(-hub.x, -height, -hub.z).rotateY(-facing);
  wheel.position.set(hub.x, height, hub.z);
  wheel.rotation.order = 'YXZ';
  wheel.rotation.y = facing;
  plain.push(add(body, COLORS['steel']!), add(stem, COLORS['steel']!), wheel);

  /** The machine a fitting is on. */
  const named = (name: string) => EQUIPMENT.find((e) => e.name === name)!;
  // The steam isolation valve's wheel, on the south face of its machine. The new look has its own.
  const valveWheel = turbineHall.handwheel;
  const stop = named(valveWheel.of);
  const stopAt = new Vector3((stop.minX + stop.maxX) / 2, stop.bottom + valveWheel.height, stop.maxZ + 0.04);
  const stopRim = handwheel().translate(stopAt.x, stopAt.y, stopAt.z);
  const stopWheel = add(stopRim, COLORS['wheel']!);
  stopRim.translate(-stopAt.x, -stopAt.y, -stopAt.z);
  stopWheel.position.copy(stopAt);
  plain.push(stopWheel);

  // The matching dial on the west face of the breaker. The new look draws its
  // face, so the plain one needs its own. Both share the needle.
  const { of: dialOn, height: dialUp, radius: dialRadius } = turbineHall.matchDial;
  const cabinet = named(dialOn);
  const dialAt = new Vector3(cabinet.minX - 0.005, cabinet.bottom + dialUp, (cabinet.minZ + cabinet.maxZ) / 2);
  const facePaint = new MeshBasicMaterial({ color: DIAL_FACE, toneMapped: false });
  const dialFace = new Mesh(new CircleGeometry(dialRadius, 18).rotateY(-Math.PI / 2), facePaint);
  dialFace.position.copy(dialAt).x += 0.002;
  scene.add(dialFace);
  plain.push(dialFace);
  // One triangle, as the turbine hall has few to spare. It points up, and turns about the dial's middle.
  const [wide, tail, tip] = [dialRadius * 0.09, dialRadius * 0.2, dialRadius * 0.82];
  const needle = new Mesh(
    new BufferGeometry().setAttribute('position', new Float32BufferAttribute([0, -tail, -wide, 0, -tail, wide, 0, tip, 0], 3)),
    new MeshBasicMaterial({ color: NEEDLE, toneMapped: false }),
  );
  needle.position.copy(dialAt);
  scene.add(needle);
  // In sight whenever its room is, as the signs are.
  posted.push(needle);

  // The wheels of the hand valves on pipes. The new look has its own.
  const handValves = PIPES.flatMap((pipe) => pipe.valves).filter((v) => v.name !== undefined);
  const handWheels = handValves.map((v) => {
    const facing = Math.atan2(v.faces.x, v.faces.z);
    const hub = new Vector3(v.x + v.faces.x * 0.28, v.y, v.z + v.faces.z * 0.28);
    const rim = handwheel().scale(0.75, 0.75, 0.75).rotateY(facing).translate(hub.x, hub.y, hub.z);
    const mesh = add(rim, COLORS['wheel']!);
    rim.translate(-hub.x, -hub.y, -hub.z).rotateY(-facing);
    mesh.position.copy(hub);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = facing;
    plain.push(mesh);
    return mesh;
  });

  const gauges = createDrumGauges();
  if (!overhead) {
    scene.add(gauges.mesh);
    posted.push(gauges.mesh);
  }

  const eye = new PerspectiveCamera(player.fieldOfView.start, 1, 0.1, sky.distance + 20);
  eye.rotation.order = 'YXZ';
  const inView = new Frustum();

  const top = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  top.position.set((BOUNDS.minX + BOUNDS.maxX) / 2, 20, (BOUNDS.minZ + BOUNDS.maxZ) / 2);
  top.rotation.x = -Math.PI / 2;
  if (overhead) {
    // Mark where the player starts.
    const marker = new Mesh(new CircleGeometry(player.radius, 24), new MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
    marker.rotation.x = -Math.PI / 2;
    marker.position.set(START.x, START.y + 0.02, START.z);
    marker.visible = START.y === level;
    scene.add(marker);
  }

  return {
    tune(brightness, fogFar) {
      solid.color.setScalar(brightness);
      paintwork.color.setScalar(brightness);
      for (const sign of lettering) sign.color.setScalar(brightness);
      renderer.toneMappingExposure = brightness;
      fog.far = fogFar;
    },
    show(newLook, zombies, crowd) {
      if (overhead) return;
      if (newLook && !fresh) {
        if (state === 'plain') void load();
        return;
      }
      // Turned off after failing to load, so that turning it on tries again.
      if (state === 'failed') state = 'plain';
      const wanted = `${newLook} ${zombies} ${crowd}`;
      if (!fresh || wanted === shown) return;
      shown = wanted;
      stirred = true;
      state = newLook ? 'new' : 'plain';
      fresh.show(newLook, zombies, crowd);
      for (const thing of plain) thing.visible = !newLook;
      // The new look brings its walls a hair nearer the eye, so its signs come nearer still.
      for (const paint of lettering) paint.polygonOffset = newLook;
      freshLeaves.forEach((leaf, i) => {
        leaf.visible = newLook;
        leaves[i]!.visible = !newLook;
      });
    },
    look: () => state,
    burn(burning) {
      lamps = burning;
      lights.lampPower.value = burning.station;
      lights.sparePower.value = burning.emergency;
      bulb.color.set(BULB).multiplyScalar(Math.max(BULB_OUT, burning.station));
      glass.color.set(GLASS).multiplyScalar(Math.max(GLASS_OUT, burning.emergency));
      edge.color.set(LINES).multiplyScalar(LINES_OUT + (1 - LINES_OUT) * burning.station);
      gauges.burn(burning.station);
      fresh?.burn(burning);
    },
    watch(now) {
      fresh?.watch(now);
    },
    draw(walker, fieldOfView, doors, moving, seconds) {
      if (arrived) {
        rehearse();
        [fresh, arrived] = [arrived, undefined];
      }
      // Anticlockwise to open, as seen from in front.
      const turn = (open: number) => open * jobs.wheelTurns * Math.PI * 2;
      const angle = turn(moving.feedwaterValve);
      // The plant keeps nudging it, and working out shadows again for that would never stop.
      if (Math.abs(angle - shadowed) > WHEEL_SHADOW) [shadowed, stirred] = [angle, true];
      wheel.rotation.z = angle;
      const stopAngle = turn(moving.isolationValve);
      stopWheel.rotation.z = stopAngle;
      const drainAngle = turn(moving.boilerDrain);
      for (const mesh of handWheels) mesh.rotation.z = drainAngle;
      gauges.set(moving.drumLevel, state === 'new');
      // Clockwise as the generator runs ahead, as seen from in front.
      needle.rotation.x = moving.outOfStep * Math.PI * 2;
      DOORS.forEach((doorway, i) => {
        const amount = doors[i]?.amount ?? 0;
        leaves[i]?.position.set(doorway.slide.x * amount, 0, doorway.slide.z * amount);
        freshLeaves[i]?.position.set(doorway.slide.x * amount, 0, doorway.slide.z * amount);
      });
      if (state === 'new') {
        const doorsNow = doors.map((d) => d.amount).join();
        fresh!.turnWheels(angle, stopAngle);
        fresh!.turnDrain(drainAngle);
        fresh!.update(walker, seconds, doors, stirred || doorsNow !== doorsBefore);
        doorsBefore = doorsNow;
        stirred = false;
      }
      if (state === 'new') freshLeaves.forEach((leaf, i) => (leaf.visible = fresh!.doorSeen(i)));
      for (const { thing, box, kind } of stays) thing.visible = state !== 'new' || fresh!.couldShow(box, kind);
      if (overhead) return renderer.render(scene, top);
      if (eye.fov !== fieldOfView) {
        eye.fov = fieldOfView;
        eye.updateProjectionMatrix();
      }
      eye.position.set(walker.x, walker.y + player.eyeHeight, walker.z);
      eye.rotation.set(walker.pitch, walker.yaw, 0);
      starry.position.copy(eye.position);
      if (state === 'new') {
        eye.updateMatrixWorld();
        fresh!.trim(inView.setFromProjectionMatrix(eye.projectionMatrix.clone().multiply(eye.matrixWorldInverse)));
      }
      renderer.render(scene, eye);
    },
    resize(width, height, pixelRatio) {
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);
      eye.aspect = width / height;
      eye.updateProjectionMatrix();
      // Fit the room and its walls, whatever the shape of the screen.
      const half = Math.max((DEPTH + 3) / 2, ((WIDTH + 3) / 2) * (height / width));
      top.top = half;
      top.bottom = -half;
      top.right = half * (width / height);
      top.left = -top.right;
      top.updateProjectionMatrix();
    },
    stir() {
      stirred = true;
    },
    counts: () => ({
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      prepared: (renderer.info.programs?.length ?? 0) + renderer.info.memory.textures + renderer.info.memory.geometries,
      puffs: state === 'new' ? fresh!.puffs() : 0,
    }),
  };
}
