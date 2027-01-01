// What the game draws on the drives' cabinets: the tag, the plates, the warning
// sign, the keypad with its screen, the lamps and the selector's knob, which
// turns. The rooms draw the cabinets
// themselves, from art/parts.py, and src/data/drive-door.json says where each of
// these goes. Each cabinet's door is one shape, drawn at once.
import { BoxGeometry, BufferGeometry, CircleGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial, type Object3D, PlaneGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import door from '../data/drive-door.json' with { type: 'json' };
import jobs from '../data/jobs.json' with { type: 'json' };
import type { Motor, Readings } from '../sim/plant.ts';
import { STATION } from './layout.ts';
import type { Point } from './light.ts';
import { TURN } from './models.ts';
import { type DriveReadout, driveReadout, overloadLit } from './signs.ts';
import { CONTROLLER_PARTS, type DoorSwatch, controllerFace, doorSwatchAt } from './textures.ts';

// Metres from the middle of the cabinet's foot: across as seen from in front, and up.
const middle = ([left, bottom, wide, tall]: number[]) => ({ x: left! + wide! / 2, y: bottom! + tall! / 2, wide: wide!, tall: tall! });
const ITEMS = door.items;
const FACE = middle(door.keypadFace);
/** The keypad's screen and its little light, from its own size, as its keys are drawn. */
const UNIT = FACE.wide / 100;
const GLASS = { x: FACE.x, y: FACE.y + FACE.tall / 2 - (9 + (84 * 0.66) / 2) * UNIT, wide: 84 * UNIT, tall: 84 * 0.66 * UNIT };
const LED = { x: FACE.x, y: FACE.y + FACE.tall / 2 - 72 * UNIT, radius: 2.6 * UNIT };
const LAMP_RADIUS = 0.024;
/** The selector's bar, and how far it turns to each side of straight up: right is REMOTE, left LOCAL. */
const KNOB = { long: 0.07, wide: 0.018, deep: 0.014, tip: 0.018, out: 0.027, turn: (40 * Math.PI) / 180 };
/** How far in front of the door each is. The case of the disconnect and the lamps' collars stand proud. */
const OUT = { flat: 0.003, keypad: 0.004, glass: 0.006, led: 0.007, disconnect: 0.031, lamp: 0.0135 };
/** How far behind the cabinet's front the face of its door is. */
const DOOR_BACK = 0.068;
const PICTURE = [1024, 768] as const;
/** Lit as if a station lamp shone full on it. */
const GLOW = [0, 1, 0];
const PLATES = ['platePower', 'plateRun', 'plateOverload', 'plateReset', 'selectorPlate', 'namePlate', 'warningSign'] as const;
const LAMPS = ['lampPower', 'lampRun', 'lampOverload'] as const;

export interface Controllers {
  things: Object3D[];
  /** The painted faces, for the brightness slider. */
  lettering: MeshBasicMaterial[];
  watch(now: Readings): void;
}

/** Makes a flat shape show one part of the picture. */
function showing(shape: BufferGeometry, [left, top, wide, tall]: readonly [number, number, number, number]): BufferGeometry {
  const uv = shape.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (left + uv.getX(i) * wide) / PICTURE[0], 1 - (top + (1 - uv.getY(i)) * tall) / PICTURE[1]);
  return shape;
}

const quad = (at: { x: number; y: number; wide: number; tall: number }, z: number) => new PlaneGeometry(at.wide, at.tall).translate(at.x, at.y, z);

interface Face {
  motor: Motor;
  picture: BufferGeometry;
  /** Where in the merged corners each thing that changes starts, and how many it has. */
  glass: [number, number];
  led: [number, number];
  lamps: [number, number][];
  knob: [number, number];
  /** The knob's corners in each place it can be. */
  poses: Record<DriveReadout['from'], ArrayLike<number>>;
  /** How the station's light falls on the door, for all that doesn't glow. */
  light: readonly number[];
  paint(shown: DriveReadout | undefined, stoppedAt: number): void;
  local: boolean;
  /** What the screen last said, and the speed it had when last not tripped. */
  text: string;
  rpm: number;
}

/** Lights these corners by themselves, or only by the room they are in. */
function glow(face: Face, [first, count]: [number, number], on: boolean): void {
  const lit = face.picture.getAttribute('lit');
  const [x, y, z] = on ? GLOW : face.light;
  for (let i = first; i < first + count; i++) lit.setXYZ(i, x!, y!, z!);
  lit.needsUpdate = true;
}

/** Gives these corners one of the plain colors. */
function color(face: Face, [first, count]: [number, number], swatch: DoorSwatch): void {
  const uv = face.picture.getAttribute('uv');
  const [u, v] = doorSwatchAt(swatch);
  for (let i = first; i < first + count; i++) uv.setXY(i, u, v);
  uv.needsUpdate = true;
}

/** The bar through the middle of the selector, turned this far from straight up, with its pointing end marked. */
function knobAt(turn: number, z: number): BufferGeometry {
  const { x, y } = middle(ITEMS.selector);
  const { long, wide, deep, tip } = KNOB;
  const parts = [new BoxGeometry(wide, long - tip, deep).translate(0, -tip / 2, 0), new BoxGeometry(wide, tip, deep).translate(0, (long - tip) / 2, 0)];
  parts.forEach((part, i) => {
    const [u, v] = doorSwatchAt(i ? 'knobTip' : 'knob');
    for (let k = 0; k < part.getAttribute('uv').count; k++) part.getAttribute('uv').setXY(k, u, v);
  });
  return mergeGeometries(parts).rotateZ(turn).translate(x, y, z);
}

/** Turns the knob. It is a real thing on the door, so it shows with or without power. */
function turnKnob(face: Face, local: boolean): void {
  const position = face.picture.getAttribute('position');
  (position.array as Float32Array).set(face.poses[local ? 'LOCAL' : 'REMOTE'], face.knob[0] * 3);
  position.needsUpdate = true;
  face.local = local;
}

function show(face: Face, now: Readings): void {
  if (face.local !== now.inLocal[face.motor]) turnKnob(face, now.inLocal[face.motor]);
  const shown = driveReadout(now, face.motor);
  // A drive remembers the speed it tripped at, even through a loss of power.
  if (!now.overloadTripped[face.motor]) face.rpm = shown?.rpm ?? 0;
  const fault = overloadLit(now, face.motor);
  const text = JSON.stringify(shown && [shown.state, shown.from, shown.percent, shown.rpm, shown.hz.toFixed(1), shown.amps, face.rpm]) ?? '';
  if (text === face.text) return;
  face.text = text;
  face.paint(shown, face.rpm);
  glow(face, face.glass, !!shown);
  color(face, face.led, !shown ? 'ledOff' : fault ? 'ledRed' : 'ledGreen');
  glow(face, face.led, !!shown);
  const on = [!!shown, shown?.state === 'run', fault];
  const names = [['powerOn', 'powerOff'], ['runOn', 'runOff'], ['overloadOn', 'overloadOff']] as const;
  face.lamps.forEach((lamp, i) => {
    color(face, lamp, names[i]![on[i] ? 0 : 1]);
    glow(face, lamp, on[i]!);
  });
}

export function createControllers(lit: (paint: MeshBasicMaterial) => MeshBasicMaterial, lightAt: (at: Point, normal: Point) => [number, number, number]): Controllers {
  const things: Object3D[] = [];
  const lettering: MeshBasicMaterial[] = [];
  const faces: Face[] = [];
  for (const cabinet of STATION.EQUIPMENT) {
    const job = jobs.jobs.find((j) => j.at === cabinet.name && j.does === 'fix');
    if (!cabinet.name.endsWith(' controller') || !job) continue;
    const turn = TURN[cabinet.faces]!;
    const out = new Vector3(Math.sin(turn), 0, Math.cos(turn));
    const depth = (Math.abs(out.z) > 0.5 ? cabinet.maxZ - cabinet.minZ : cabinet.maxX - cabinet.minX) / 2;
    const face = depth - DOOR_BACK;
    const dot = (x: number, y: number, radius: number, z: number, sides: number) => new CircleGeometry(radius, sides).translate(x, y, z);

    const flat = [
      // The screen, the keypad's light and the lamps first: these change.
      showing(quad(GLASS, face + OUT.glass), CONTROLLER_PARTS.screen),
      dot(LED.x, LED.y, LED.radius, face + OUT.led, 8),
      ...LAMPS.map((name) => dot(middle(ITEMS[name]).x, middle(ITEMS[name]).y, LAMP_RADIUS, face + OUT.lamp, 12)),
      showing(quad(FACE, face + OUT.keypad), CONTROLLER_PARTS.keypad),
      showing(quad(middle(ITEMS.disconnect), face + OUT.disconnect), CONTROLLER_PARTS.disconnect),
      ...PLATES.map((name) => showing(quad(middle(ITEMS[name]), face + OUT.flat), CONTROLLER_PARTS[name])),
      knobAt(-KNOB.turn, face + KNOB.out),
    ];
    // Where each starts among the merged corners.
    const parts = flat.map((shape, i): [number, number] => [flat.slice(0, i).reduce((sum, before) => sum + before.getAttribute('position').count, 0), shape.getAttribute('position').count]);
    const place = (shape: BufferGeometry) => shape.rotateY(turn).translate((cabinet.minX + cabinet.maxX) / 2, cabinet.bottom, (cabinet.minZ + cabinet.maxZ) / 2);
    for (const shape of flat) place(shape);
    const poseAt = (to: number) => place(knobAt(to, face + KNOB.out)).getAttribute('position').array;
    const picture = mergeGeometries(flat);
    const at = new Vector3(0, FACE.y, face).applyAxisAngle(new Vector3(0, 1, 0), turn);
    const light = lightAt({ x: (cabinet.minX + cabinet.maxX) / 2 + at.x, y: cabinet.bottom + at.y, z: (cabinet.minZ + cabinet.maxZ) / 2 + at.z }, out);
    picture.setAttribute('lit', new Float32BufferAttribute(Array.from({ length: picture.getAttribute('position').count }, () => light).flat(), 3));

    const name = cabinet.name.replace(/ controller$/, '') as keyof typeof door.tags;
    const painted = controllerFace(door.tags[name]);
    const paint = lit(new MeshBasicMaterial({ map: painted.map, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    lettering.push(paint);
    things.push(new Mesh(picture, paint));
    const drawn: Face = { motor: job.what as Motor, picture, glass: parts[0]!, led: parts[1]!, lamps: parts.slice(2, 5), knob: parts.at(-1)!, poses: { REMOTE: poseAt(-KNOB.turn), LOCAL: poseAt(KNOB.turn) }, local: false, light, paint: painted.show, text: 'none yet', rpm: 0 };
    // Dark until the plant is first read.
    color(drawn, drawn.led, 'ledOff');
    (['powerOff', 'runOff', 'overloadOff'] as const).forEach((swatch, i) => color(drawn, drawn.lamps[i]!, swatch));
    faces.push(drawn);
  }
  return {
    things,
    lettering,
    watch(now) {
      for (const face of faces) show(face, now);
    },
  };
}
