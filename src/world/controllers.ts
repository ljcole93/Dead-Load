// What the game draws on the motor controller cabinets: the name plate, the
// drive's screen, the ammeter and its needle, and the amber lamp that says the
// overload has tripped. The rooms draw the cabinets themselves, from
// art/parts.py, which says where each of these goes. All but a cabinet's lamp is
// one shape, drawn at once.
import { BufferGeometry, CircleGeometry, Float32BufferAttribute, Matrix4, Mesh, MeshBasicMaterial, type Object3D, PlaneGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import door from '../data/drive-door.json' with { type: 'json' };
import jobs from '../data/jobs.json' with { type: 'json' };
import type { Motor, Readings } from '../sim/plant.ts';
import { STATION } from './layout.ts';
import type { Point } from './light.ts';
import { TURN } from './models.ts';
import { ammeterShare, driveScreen, overloadLit } from './signs.ts';
import { CONTROLLER_PARTS, SCREEN_GLYPHS, controllerFace } from './textures.ts';

// Metres from the middle of the cabinet's foot: across as seen from in front, and
// up. Where things are on the door is in src/data/drive-door.json.
const middle = ([left, bottom, wide, tall]: number[]) => ({ x: left! + wide! / 2, y: bottom! + tall! / 2, wide: wide!, tall: tall! });
const NAME = middle(door.items.namePlate);
const AMMETER = { ...middle(door.items.ammeter), radius: 0.105 };
/** The drive's screen: four figures across, and the glass they stand on. */
const SCREEN = { ...middle(door.items.screen), wide: 0.34, tall: 0.19, figure: 0.076, high: 0.13 };
const LAMP = { ...middle(door.items.lamp), radius: 0.052, out: 0.022 };
const LAMP_NAME = middle(door.items.lampName);
/** How far behind the cabinet's front the face of its door is. */
const DOOR_BACK = 0.068;
const PICTURE = [512, 512] as const;
// Amber, lit and not. Unlit glass is never brighter than the room it is in.
const LIT = 0xffae1a;
const UNLIT = 0x4a3410;
const UNLIT_LEAST = 0.15;

export interface Controllers {
  things: Object3D[];
  /** The painted faces, for the brightness slider. */
  lettering: MeshBasicMaterial[];
  watch(now: Readings): void;
  /** How brightly the station's lamps burn, from 0 to 1. */
  burn(station: number): void;
}

/** Makes a flat shape show one part of the picture. */
function showing(shape: BufferGeometry, [left, top, wide, tall]: readonly [number, number, number, number]): BufferGeometry {
  const uv = shape.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (left + uv.getX(i) * wide) / PICTURE[0], 1 - (top + (1 - uv.getY(i)) * tall) / PICTURE[1]);
  return shape;
}

/** Three corners facing south, to be put where they belong. The other shapes list their corners in triangles, so it does too. */
const triangle = (): BufferGeometry =>
  new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(new Float32Array(9), 3))
    .setAttribute('normal', new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
    .setAttribute('uv', new Float32BufferAttribute([0.5, 0.5, 0.5, 0.5, 0.5, 0.5], 2))
    .setIndex([0, 1, 2]);

/** Puts a flat shape's picture somewhere else, without moving the shape. */
function repaint(shape: BufferGeometry, first: number, [left, top, wide, tall]: readonly [number, number, number, number]): void {
  const uv = shape.getAttribute('uv');
  // The corners of a plane, in Three's order: top left, top right, bottom left, bottom right.
  [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(([x, y], i) => uv.setXY(first + i, (left + x! * wide) / PICTURE[0], 1 - (top + y! * tall) / PICTURE[1]));
  uv.needsUpdate = true;
}

/** Where a figure, or the blank, is in the picture. */
export function glyphAt(glyph: string): [number, number, number, number] {
  const [left, top, wide, tall] = CONTROLLER_PARTS.glyphs;
  const i = SCREEN_GLYPHS.indexOf(glyph);
  return [left + (i % 4) * wide, top + Math.floor(i / 4) * tall, wide, tall];
}

interface Face {
  motor: Motor;
  /** The merged picture, and where in it the needle and the screen start. */
  picture: BufferGeometry;
  needle: number;
  screen: number;
  /** Takes a point from the face of a cabinet at the middle of its foot to where it is. */
  place: Matrix4;
  front: number;
  /** As they are drawn now. */
  amps: number;
  text: string;
}

const corner = new Vector3();
const turned = new Matrix4();

/** Points the ammeter's needle this far round its scale. */
function swing(face: Face, amps: number): void {
  face.amps = amps;
  const [wide, tail, tip] = [AMMETER.radius * 0.09, AMMETER.radius * 0.2, AMMETER.radius * 0.84];
  turned.makeRotationZ(Math.PI * (0.75 - 1.5 * amps)).setPosition(AMMETER.x, AMMETER.y, face.front + 0.025);
  turned.premultiply(face.place);
  const at = face.picture.getAttribute('position');
  [[-wide, -tail], [wide, -tail], [0, tip]].forEach(([x, y], i) => {
    corner.set(x!, y!, 0).applyMatrix4(turned);
    at.setXYZ(face.needle + i, corner.x, corner.y, corner.z);
  });
  at.needsUpdate = true;
}

/** Shows this on the screen, four characters, or nothing on dead glass. */
function write(face: Face, text: string): void {
  face.text = text;
  // The glass comes first, then a figure for each character.
  repaint(face.picture, face.screen, text ? glyphAt(' ') : CONTROLLER_PARTS.dead);
  for (let i = 0; i < 4; i++) repaint(face.picture, face.screen + 4 * (i + 1), text ? glyphAt(text[i]!) : CONTROLLER_PARTS.dead);
}

export function createControllers(lit: (paint: MeshBasicMaterial) => MeshBasicMaterial, lightAt: (at: Point, normal: Point) => [number, number, number]): Controllers {
  const things: Object3D[] = [];
  const lettering: MeshBasicMaterial[] = [];
  const lamps: { motor: Motor; paint: MeshBasicMaterial; on: boolean }[] = [];
  const faces: Face[] = [];
  let power = 1;
  const color = (lamp: (typeof lamps)[number]) => {
    lamp.paint.color.set(lamp.on ? LIT : UNLIT);
    if (!lamp.on) lamp.paint.color.multiplyScalar(Math.max(UNLIT_LEAST, power));
  };
  for (const cabinet of STATION.EQUIPMENT) {
    const job = jobs.jobs.find((j) => j.at === cabinet.name && j.does === 'fix');
    if (!cabinet.name.endsWith(' controller') || !job) continue;
    const turn = TURN[cabinet.faces]!;
    const out = new Vector3(Math.sin(turn), 0, Math.cos(turn));
    const depth = (Math.abs(out.z) > 0.5 ? cabinet.maxZ - cabinet.minZ : cabinet.maxX - cabinet.minX) / 2;
    const face = depth - DOOR_BACK;
    const put = (shape: BufferGeometry) =>
      shape.rotateY(turn).translate((cabinet.minX + cabinet.maxX) / 2, cabinet.bottom, (cabinet.minZ + cabinet.maxZ) / 2);

    const flat = [
      showing(new PlaneGeometry(NAME.wide, NAME.tall), CONTROLLER_PARTS.name).translate(NAME.x, NAME.y, face + 0.006),
      showing(new CircleGeometry(AMMETER.radius, 18), CONTROLLER_PARTS.ammeter).translate(AMMETER.x, AMMETER.y, face + 0.022),
      showing(new PlaneGeometry(LAMP_NAME.wide, LAMP_NAME.tall), CONTROLLER_PARTS.lamp).translate(LAMP_NAME.x, LAMP_NAME.y, face + 0.006),
      // The needle, its corners put where they belong below.
      showing(triangle(), CONTROLLER_PARTS.needle),
      // The screen's glass, and its four figures a little in front.
      new PlaneGeometry(SCREEN.wide, SCREEN.tall).translate(SCREEN.x, SCREEN.y, face + 0.019),
      ...[0, 1, 2, 3].map((i) => new PlaneGeometry(SCREEN.figure, SCREEN.high).translate(SCREEN.x + (i - 1.5) * SCREEN.figure, SCREEN.y, face + 0.021)),
    ];
    // Where the needle and the screen start among the merged corners.
    const starts = flat.map((_, i) => flat.slice(0, i).reduce((sum, shape) => sum + shape.getAttribute('position').count, 0));
    for (const shape of flat) put(shape);
    const picture = mergeGeometries(flat);
    const at = new Matrix4().makeRotationY(turn).setPosition((cabinet.minX + cabinet.maxX) / 2, cabinet.bottom, (cabinet.minZ + cabinet.maxZ) / 2);
    const drawn: Face = { motor: job.what as Motor, picture, needle: starts[3]!, screen: starts[4]!, place: at, front: face, amps: 0, text: '' };
    swing(drawn, 0);
    write(drawn, '');
    faces.push(drawn);
    const middle = new Vector3(0, AMMETER.y, face).applyAxisAngle(new Vector3(0, 1, 0), turn);
    const light = lightAt(
      { x: (cabinet.minX + cabinet.maxX) / 2 + middle.x, y: cabinet.bottom + middle.y, z: (cabinet.minZ + cabinet.maxZ) / 2 + middle.z },
      out,
    );
    // The screen glows by itself: it takes its light as if a station lamp shone full on it.
    picture.setAttribute('lit', new Float32BufferAttribute(Array.from({ length: picture.getAttribute('position').count }, (_, i) => (i < drawn.screen ? light : [0, 1, 0])).flat(), 3));
    const paint = lit(new MeshBasicMaterial({ map: controllerFace(cabinet.name.replace(/ controller$/, '')), toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    lettering.push(paint);
    things.push(new Mesh(picture, paint));

    const lamp = { motor: job.what as Motor, paint: new MeshBasicMaterial({ toneMapped: false }), on: false };
    color(lamp);
    lamps.push(lamp);
    things.push(new Mesh(put(new CircleGeometry(LAMP.radius, 12).translate(LAMP.x, LAMP.y, face + LAMP.out)), lamp.paint));
  }
  return {
    things,
    lettering,
    watch(now) {
      for (const face of faces) {
        const amps = ammeterShare(now, face.motor);
        if (amps !== face.amps) swing(face, amps);
        const speed = driveScreen(now, face.motor);
        const text = speed === undefined ? '' : `${speed}%`.padStart(4);
        if (text !== face.text) write(face, text);
      }
      for (const lamp of lamps) {
        const on = overloadLit(now, lamp.motor);
        if (on === lamp.on) continue;
        lamp.on = on;
        color(lamp);
      }
    },
    burn(station) {
      power = station;
      lamps.forEach(color);
    },
  };
}
