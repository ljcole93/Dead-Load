// What the game shows that no one room builds: the boards with words on them,
// the lettering and lamps of the motor controllers, the handles of their breakers,
// the glass of the emergency lamps, the sight glass, the drum gauges and the
// matching dial's needle, and a little flat gray under and between the rooms.
// Each is left out while it can't be seen.
import {
  Box3,
  BufferGeometry,
  CanvasTexture,
  Color,
  EdgesGeometry,
  Float32BufferAttribute,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  PlaneGeometry,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import light from '../data/light.json' with { type: 'json' };
import turbineHall from '../data/turbine-hall.json' with { type: 'json' };
import type { Readings } from '../sim/plant.ts';
import type { Rect } from './collision.ts';
import { createBreakers } from './breakers.ts';
import { createControllers } from './controllers.ts';
import { createDischargeGauges } from './discharge.ts';
import { emergencyLamp, lightFrom } from './emergency.ts';
import { createDrumGauges } from './gauges.ts';
import { STATION } from './layout.ts';
import { type Burning, type Point, lightParts } from './light.ts';
import { HALLS, deckHall, hallOf, outdoors } from './rooms.ts';
import { COLORS, FLOOR, LINES, type Post, colored, flats, railing, slab, standing } from './shapes.ts';
import type { Loose } from './sight.ts';

const { CELL, DECK_THICKNESS, DECKS, DOORS, EMERGENCY_LAMPS, EQUIPMENT, LAMPS, SIGNS, SOLIDS } = STATION;
// Signs are dark boards with pale words. Only exit signs are green.
const SIGN = { board: '#22282c', exit: '#1d6b3a', words: '#eef2f4', height: 0.45, pixels: 96 };
// The glass of an emergency lamp is dull gray while it is out.
const GLASS = 0xf2f8ff;
const GLASS_OUT = 0.12;
// The lines on edges are drawn as bright everywhere, so they fade with the lamps.
const LINES_OUT = 0.3;
// The matching dial's needle.
const NEEDLE = 0x151513;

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
  // The walls are brought a hair nearer the eye, so the signs come nearer still.
  const paint = new MeshBasicMaterial({ map, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  return { paint, width: (SIGN.height * board.width) / board.height };
}

export interface BetweenRooms {
  /** Everything here, with the space each takes and what kind of thing it is, to tell when it can be seen. */
  things: { thing: Object3D; box: Box3; kind: Loose }[];
  /** How far round the matching dial's needle is, in turns from the top, and how full the drum is, from 0 to 1. */
  set(outOfStep: number, drumLevel: number): void;
  /**
   * Lights the lamps, moves the drives' screens, ammeters and pumps' gauges and
   * sets the breaker handles by what the plant reads, this long after last time.
   */
  watch(now: Readings, seconds?: number): void;
  burn(lamps: Burning): void;
  /** How bright everything lit is, 1 being as made. */
  tune(brightness: number): void;
}

export function createBetweenRooms(occluders: readonly Rect[]): BetweenRooms {
  const station = lightParts(LAMPS, occluders);
  const emergency = lightParts(EMERGENCY_LAMPS.map(lightFrom), occluders);
  /** The light at a point from the sky, the station's lamps and the emergency lamps. */
  function lightAt(at: Point, normal: Point): [number, number, number] {
    const { sky, glow } = station(at, normal);
    return [sky, glow, emergency(at, normal).glow];
  }
  const tint = (color: readonly number[]) => ({ value: new Color(...(color as [number, number, number])) });
  const lights = {
    skyColor: tint(light.moon.color),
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

  const things: BetweenRooms['things'] = [];
  const add = (thing: Object3D, kind: Loose) => things.push({ thing, box: new Box3().setFromObject(thing), kind });

  // One material for all that is flat gray: the light is already worked out, so
  // the brightness slider only has to scale it.
  const solid = litBy(new MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
  const paintwork = litBy(new MeshBasicMaterial({ toneMapped: false }));
  const edge = new LineBasicMaterial({ color: LINES, toneMapped: false });
  /** Colors a shape, and works out the light that falls on each corner. */
  function bake(shape: BufferGeometry, color: number): BufferGeometry {
    const at = shape.getAttribute('position');
    const normal = shape.getAttribute('normal');
    const lit = new Float32Array(at.count * 3);
    const point = new Vector3();
    const facing = new Vector3();
    for (let i = 0; i < at.count; i++) lit.set(lightAt(point.fromBufferAttribute(at, i), facing.fromBufferAttribute(normal, i)), i * 3);
    return colored(shape, new Color(color)).setAttribute('lit', new Float32BufferAttribute(lit, 3));
  }

  // Concrete on the ground under each doorway, upper ones too, from one face of
  // the wall to the other: without it a gap a dot wide shows along some sills.
  // Where a hall is, its own floor is left to it, or the two would flicker.
  const doorways = DOORS.map(({ minX, maxX, minZ, maxZ }): Rect => {
    const [x, z, half] = [(minX + maxX) / 2, (minZ + maxZ) / 2, CELL / 2];
    return maxX - minX < maxZ - minZ ? { minX: x - half, maxX: x + half, minZ, maxZ } : { minX, maxX, minZ: z - half, maxZ: z + half };
  });
  const concrete = Object.values(HALLS).reduce((rest, hall) => rest.flatMap((part) => round(part, hall)), doorways);
  // The dark lines on the edges of the control room's floor and the safe room.
  // The rooms cover every face of both.
  const blocks = [
    ...DECKS.filter((d) => deckHall(d) === undefined).map((d) => slab(d, d.top! - DECK_THICKNESS, d.top!)),
    ...SOLIDS.filter((s) => s.kind === 'box').map((s) => slab(s, s.bottom!, s.top!)),
  ];
  // The stair rail on the line between two rooms, which neither of them takes for its own.
  const posts: Post[] = [];
  const rails = SOLIDS.filter((s) => s.kind === 'rail' && hallOf(s) === undefined).flatMap((rail) => railing(rail, posts));
  const gray = [
    ...concrete.flatMap((part) => flats(part, 0)).map((shape) => bake(shape, FLOOR)),
    ...rails.map((shape) => bake(shape, COLORS['rail']!)),
  ];
  add(new Mesh(mergeGeometries(gray), solid), 'rest');
  add(new LineSegments(mergeGeometries(blocks.map((shape) => new EdgesGeometry(shape))), edge), 'rest');
  add(
    standing(posts, new Color(COLORS['rail']), paintwork, (p) => lightAt({ x: p.x, y: (p.bottom + p.top) / 2, z: p.z }, { x: 0, y: 0, z: 1 })),
    'rest',
  );

  // Signs that say the same thing are drawn together. Those out of doors are kept
  // apart, so that the rest can be left out from the yards.
  const wording = new Map<string, (typeof SIGNS)[number][]>();
  for (const sign of SIGNS) {
    const key = `${outdoors(sign.x + sign.out.x * 0.1, sign.z + sign.out.z * 0.1)} ${sign.text}`;
    wording.set(key, [...(wording.get(key) ?? []), sign]);
  }
  const lettering = [...wording.values()].map((same) => {
    const { paint, width } = signBoard(same[0]!.text, same[0]!.exit);
    const boards = same.map(({ x, y, z, out }) => {
      const board = new PlaneGeometry(width, SIGN.height).rotateY(Math.atan2(out.x, out.z));
      // Just proud of the wall, so the two don't flicker.
      board.translate(x + out.x * 0.02, y, z + out.z * 0.02);
      const lit = lightAt({ x, y, z }, { x: out.x, y: 0, z: out.z });
      return board.setAttribute('lit', new Float32BufferAttribute(Array.from({ length: board.getAttribute('position').count }, () => lit).flat(), 3));
    });
    add(new Mesh(mergeGeometries(boards), litBy(paint, true)), 'sign');
    return paint;
  });

  // The rooms have the bodies of the emergency lamps. The glass shows through any doorway, as signs do.
  const glass = new MeshBasicMaterial({ color: GLASS, toneMapped: false });
  add(new Mesh(mergeGeometries(EMERGENCY_LAMPS.map((lamp) => emergencyLamp(lamp).glass)), glass), 'sign');

  // The needle of the matching dial, on the west face of the breaker. The room
  // draws the face. One triangle, as the turbine hall has few to spare. It points
  // up, and turns about the dial's middle.
  const { of: dialOn, height: dialUp, radius } = turbineHall.matchDial;
  const cabinet = EQUIPMENT.find((e) => e.name === dialOn)!;
  const [wide, tail, tip] = [radius * 0.09, radius * 0.2, radius * 0.82];
  const needle = new Mesh(
    new BufferGeometry().setAttribute('position', new Float32BufferAttribute([0, -tail, -wide, 0, -tail, wide, 0, tip, 0], 3)),
    new MeshBasicMaterial({ color: NEEDLE, toneMapped: false }),
  );
  needle.position.set(cabinet.minX - 0.005, cabinet.bottom + dialUp, (cabinet.minZ + cabinet.maxZ) / 2);
  add(needle, 'sign');

  const controllers = createControllers((paint) => litBy(paint, true), lightAt);
  for (const thing of controllers.things) add(thing, 'sign');
  const handles = litBy(new MeshBasicMaterial({ vertexColors: true, toneMapped: false }), true);
  const breakers = createBreakers(handles, bake);
  add(breakers.mesh, 'sign');

  const gauges = createDrumGauges();
  add(gauges.mesh, 'sign');
  const discharge = createDischargeGauges();
  add(discharge.mesh, 'sign');

  return {
    things,
    set(outOfStep, drumLevel) {
      // Clockwise as the generator runs ahead, as seen from in front.
      needle.rotation.x = outOfStep * Math.PI * 2;
      gauges.set(drumLevel);
    },
    watch(now, seconds) {
      discharge.watch(now, seconds);
      controllers.watch(now);
      breakers.watch(now);
    },
    burn({ station, emergency: batteries }) {
      controllers.burn(station);
      lights.lampPower.value = station;
      lights.sparePower.value = batteries;
      glass.color.set(GLASS).multiplyScalar(Math.max(GLASS_OUT, batteries));
      edge.color.set(LINES).multiplyScalar(LINES_OUT + (1 - LINES_OUT) * station);
      gauges.burn(station);
      discharge.burn(station);
    },
    tune(brightness) {
      solid.color.setScalar(brightness);
      handles.color.setScalar(brightness);
      paintwork.color.setScalar(brightness);
      for (const paint of [...lettering, ...controllers.lettering]) paint.color.setScalar(brightness);
    },
  };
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
