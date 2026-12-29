// The discharge gauge on each feed pump. It is mechanical, so it needs no power
// and is never too dark to read. Both are one shape, drawn at once. Where they
// go is in src/data/signs.json.
import { BufferAttribute, BufferGeometry, CircleGeometry, CylinderGeometry, Float32BufferAttribute, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Sphere, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import data from '../data/signs.json' with { type: 'json' };
import type { Readings } from '../sim/plant.ts';
import { STATION } from './layout.ts';
import { dischargeShare } from './signs.ts';
import { type PressureSwatch, pressureFace, pressureSwatchAt } from './textures.ts';

// How dim they get when everything else is out.
const DIMMEST = 0.4;
// Metres. The case is this much wider than its face, and this deep.
const RIM = 0.018;
const DEEP = 0.06;
/** The pipe it is tapped in by. */
const STUB = 0.02;

const PUMPS = ['feedPumpA', 'feedPumpB'] as const;
const NAMES = { feedPumpA: 'Feed pump A', feedPumpB: 'Feed pump B' } as const;

export interface DischargeGauges {
  mesh: Mesh;
  /** Moves the needles toward what the plant reads. With no time given they go straight there. */
  watch(now: Readings, seconds?: number): void;
  /** How brightly the station's lamps burn, from 0 to 1. */
  burn(station: number): void;
}

/** Colors a shape from one of the plain patches of the face's picture. */
function painted(shape: BufferGeometry, swatch: PressureSwatch): BufferGeometry {
  const uv = shape.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, ...pressureSwatchAt(swatch));
  return shape;
}

export function createDischargeGauges(): DischargeGauges {
  const { radius, pumps } = data.gauge;
  const [wide, tail, tip] = [radius * 0.075, radius * 0.22, radius * 0.82];
  const arrow = painted(
    new BufferGeometry()
      .setAttribute('position', new Float32BufferAttribute([-wide, -tail, 0, wide, -tail, 0, 0, tip, 0], 3))
      .setAttribute('normal', new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
      .setAttribute('uv', new Float32BufferAttribute(new Float32Array(6), 2)),
    'needle',
  );

  /** A length of small pipe from one point to another. */
  function pipe(from: Vector3, to: Vector3): BufferGeometry {
    const along = to.clone().sub(from);
    const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), along.clone().normalize());
    const middle = from.clone().add(to).multiplyScalar(0.5);
    return new CylinderGeometry(STUB, STUB, along.length(), 6, 1, true).applyQuaternion(turn).translate(middle.x, middle.y, middle.z);
  }

  const gauges = PUMPS.map((pump) => {
    const machine = STATION.EQUIPMENT.find((e) => e.name === NAMES[pump])!;
    const { at, faces, tap } = pumps[NAMES[pump]];
    const foot = new Vector3((machine.minX + machine.maxX) / 2, machine.bottom, (machine.minZ + machine.maxZ) / 2);
    const inPlace = ([x, y, z]: number[]) => new Vector3(x!, y!, z!).add(foot);
    // Made facing south with the middle of its case at nothing, then turned.
    const place = new Matrix4().makeRotationY((faces * Math.PI) / 180).setPosition(inPlace(at));
    const middle = inPlace(at);
    const body = new CylinderGeometry(radius + RIM, radius + RIM, DEEP, 18).rotateX(Math.PI / 2);
    const face = new CircleGeometry(radius, 18).translate(0, 0, DEEP / 2 + 0.002);
    const run = [new Vector3(0, 0, -DEEP / 2).applyMatrix4(place), ...tap.map(inPlace)];
    const still = [
      ...run.slice(1).map((to, i) => painted(pipe(run[i]!, to), 'pipe').toNonIndexed()),
      ...[painted(body, 'rim'), face].map((shape) => shape.toNonIndexed().applyMatrix4(place)),
    ];
    return { pump, place, middle, still, shown: 0 };
  });

  const parts = gauges.flatMap(({ still }) => [...still, arrow.clone()]);
  const shape = mergeGeometries(parts);
  const positions = shape.getAttribute('position') as BufferAttribute;
  /** Where in the merged shape each needle starts. */
  const needles: number[] = [];
  let filled = 0;
  for (const part of parts) {
    if (part.getAttribute('position').count === 3) needles.push(filled);
    filled += part.getAttribute('position').count;
  }
  const corner = new Vector3();
  const spin = new Matrix4();
  function point(i: number): void {
    const { place, shown } = gauges[i]!;
    // The scale runs clockwise from low on the left to low on the right.
    spin.makeRotationZ(Math.PI * (0.75 - 1.5 * shown)).setPosition(0, 0, DEEP / 2 + 0.005);
    spin.premultiply(place);
    const from = arrow.getAttribute('position');
    for (let v = 0; v < 3; v++) {
      corner.fromBufferAttribute(from, v).applyMatrix4(spin);
      positions.setXYZ(needles[i]! + v, corner.x, corner.y, corner.z);
    }
    positions.needsUpdate = true;
  }
  gauges.forEach((_, i) => point(i));
  // A needle never leaves its face, so the space taken stays right.
  shape.computeBoundingBox();
  shape.boundingSphere = shape.boundingBox!.getBoundingSphere(new Sphere());
  const paint = new MeshBasicMaterial({ map: pressureFace(data.gauge.normal.map((p) => p / data.gauge.fullPressure) as [number, number]), toneMapped: false });

  const mesh = new Mesh(shape, paint);
  // For the tests: where each pump's needle is in the merged shape, in the order of PUMPS.
  mesh.userData['needles'] = needles;
  return {
    mesh,
    watch(now, seconds) {
      const part = seconds === undefined ? 1 : Math.min(1, seconds / data.gauge.easeSeconds);
      gauges.forEach((gauge, i) => {
        const wanted = dischargeShare(now, gauge.pump);
        const next = Math.abs(wanted - gauge.shown) < 0.002 ? wanted : gauge.shown + (wanted - gauge.shown) * part;
        if (next === gauge.shown) return;
        gauge.shown = next;
        point(i);
      });
    },
    burn(station) {
      paint.color.setScalar(Math.max(DIMMEST, station));
    },
  };
}
