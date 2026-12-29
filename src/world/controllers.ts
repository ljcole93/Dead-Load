// What the game draws on the motor controller cabinets: the name plate, the
// ammeter, and the amber lamp that says the overload has tripped. The
// rooms draw the cabinets themselves, from art/parts.py, which says where each
// of these goes.
import { BufferGeometry, CircleGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial, type Object3D, PlaneGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import jobs from '../data/jobs.json' with { type: 'json' };
import type { Motor, Readings } from '../sim/plant.ts';
import { STATION } from './layout.ts';
import type { Point } from './light.ts';
import { TURN } from './models.ts';
import { overloadLit } from './signs.ts';
import { CONTROLLER_PARTS, controllerFace } from './textures.ts';

// Metres from the middle of the cabinet's foot: across as seen from in front, and up.
const NAME = { x: 0, y: 1.72, wide: 0.72, tall: 0.18 };
const AMMETER = { x: 0, y: 1.47, radius: 0.105 };
const LAMP = { x: -0.15, y: 1.19, radius: 0.052, out: 0.022 };
const LAMP_NAME = { x: -0.15, y: 1.07, wide: 0.24, tall: 0.06 };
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

/** Moves what an ammeter shows between its two faces in the picture, so it costs nothing to draw. */
function showRunning(dial: Dial, running: boolean): void {
  const { ammeter, ammeterRunning } = CONTROLLER_PARTS;
  const [across, down] = running ? [(ammeterRunning[0] - ammeter[0]) / PICTURE[0], (ammeterRunning[1] - ammeter[1]) / PICTURE[1]] : [0, 0];
  const uv = dial.picture.getAttribute('uv');
  dial.atRest.forEach(([u, v], i) => uv.setXY(dial.first + i, u + across, v - down));
  uv.needsUpdate = true;
  dial.running = running;
}

interface Dial {
  motor: Motor;
  /** The merged picture, and where in it the ammeter's corners are. */
  picture: BufferGeometry;
  first: number;
  atRest: [number, number][];
  running: boolean;
}

export function createControllers(lit: (paint: MeshBasicMaterial) => MeshBasicMaterial, lightAt: (at: Point, normal: Point) => [number, number, number]): Controllers {
  const things: Object3D[] = [];
  const lettering: MeshBasicMaterial[] = [];
  const lamps: { motor: Motor; paint: MeshBasicMaterial; on: boolean }[] = [];
  const dials: Dial[] = [];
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
    ].map((shape) => put(shape));
    const picture = mergeGeometries(flat);
    const [plate, ammeter] = [flat[0]!.getAttribute('position').count, flat[1]!.getAttribute('uv')];
    dials.push({
      motor: job.what as Motor,
      picture,
      first: plate,
      atRest: Array.from({ length: ammeter.count }, (_, i) => [ammeter.getX(i), ammeter.getY(i)]),
      running: false,
    });
    const middle = new Vector3(0, AMMETER.y, face).applyAxisAngle(new Vector3(0, 1, 0), turn);
    const light = lightAt(
      { x: (cabinet.minX + cabinet.maxX) / 2 + middle.x, y: cabinet.bottom + middle.y, z: (cabinet.minZ + cabinet.maxZ) / 2 + middle.z },
      out,
    );
    picture.setAttribute('lit', new Float32BufferAttribute(Array.from({ length: picture.getAttribute('position').count }, () => light).flat(), 3));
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
      for (const dial of dials) if (now.running[dial.motor] !== dial.running) showRunning(dial, !dial.running);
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
