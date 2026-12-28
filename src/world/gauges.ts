// The sight glass and the drum gauges, which show the real level in both looks.
// They need no power, so they are never too dark to read.
import {
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  Color,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Sphere,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { STATION } from './layout.ts';
import { levelDial } from './textures.ts';

const WATER = new Color(0x4f7f8c);
const EMPTY = new Color(0xc9cdc6);
const NEEDLE = 0x151513;
// How dim they get when everything else is out.
const DIMMEST = 0.4;
// Where art/boiler_house.py leaves room for them, from the middle of each machine's foot.
const FACE = { out: 0.119, up: 0.855, radius: 0.185 };
const GLASS = { from: 0.048, to: 0.094, half: 0.04, bottom: 0.38, top: 0.92 };
// The plain look has bare boxes, so they go on the outside of those.
const PROUD = 0.004;

export interface DrumGauges {
  meshes: InstancedMesh[];
  /** level is the drum's, from 0, empty, to 1. */
  set(level: number, newLook: boolean): void;
  /** How brightly the station's lamps burn, from 0 to 1. */
  burn(station: number): void;
}

export function createDrumGauges(): DrumGauges {
  const named = (name: string) => STATION.EQUIPMENT.filter((e) => e.name === name);
  const dials = named('Level gauge');
  const glasses = named('Sight glass');
  const middle = (e: (typeof dials)[number]) => ({ x: (e.minX + e.maxX) / 2, z: (e.minZ + e.maxZ) / 2 });

  // All the faces in one shape, facing east.
  const faces = new MeshBasicMaterial({ map: levelDial(), toneMapped: false });
  const disc = mergeGeometries(dials.map((e) => new CircleGeometry(FACE.radius, 18).rotateY(Math.PI / 2).translate(0, e.bottom + FACE.up, middle(e).z)));
  const face = new InstancedMesh(disc, faces, 1);
  // One triangle each, pointing up, turning about the dial's middle.
  const [wide, tail, tip] = [FACE.radius * 0.09, FACE.radius * 0.2, FACE.radius * 0.82];
  const arrow = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([0, -tail, wide, 0, -tail, -wide, 0, tip, 0], 3));
  const needles = new InstancedMesh(arrow, new MeshBasicMaterial({ color: NEEDLE, toneMapped: false }), dials.length);
  // For each glass, the water and then the empty part over it.
  const paint = new MeshBasicMaterial({ toneMapped: false });
  const columns = new InstancedMesh(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), paint, glasses.length * 2);
  for (let i = 0; i < columns.count; i++) columns.setColorAt(i, i % 2 === 0 ? WATER : EMPTY);
  // As they move, each is given room for wherever it may be.
  for (const [mesh, list] of [[needles, dials], [columns, glasses]] as const) {
    const all = list.map((e) => new Vector3(middle(e).x, e.bottom + 0.7, middle(e).z));
    const centre = all.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(all.length);
    mesh.boundingSphere = new Sphere(centre, Math.max(...all.map((p) => p.distanceTo(centre))) + 1);
  }

  const place = new Matrix4();
  const size = new Matrix4();
  let shown = '';
  function set(level: number, newLook: boolean): void {
    const now = `${level.toFixed(3)} ${newLook}`;
    if (now === shown) return;
    shown = now;
    const first = dials[0]!;
    const out = newLook ? middle(first).x + FACE.out : first.maxX + PROUD;
    face.setMatrixAt(0, place.makeTranslation(out, 0, 0));
    // The scale on the face runs clockwise from low on the left to low on the right.
    const turn = Math.PI * (0.75 - 1.5 * level);
    dials.forEach((e, i) => needles.setMatrixAt(i, place.makeRotationX(turn).setPosition(out + 0.002, e.bottom + FACE.up, middle(e).z)));
    glasses.forEach((e, i) => {
      const { x, z } = middle(e);
      const deep = newLook ? GLASS.half * 2 : e.maxZ - e.minZ + PROUD * 2;
      const wide = GLASS.to - GLASS.from;
      const at = x + (GLASS.from + GLASS.to) / 2;
      const low = e.bottom + GLASS.bottom;
      const tall = GLASS.top - GLASS.bottom;
      const filled = Math.max(0.01, level) * tall;
      for (const [part, from, height] of [[0, low, filled], [1, low + filled, Math.max(0.001, tall - filled)]] as const) {
        columns.setMatrixAt(i * 2 + part, size.makeScale(wide, height, deep).setPosition(at, from, z));
      }
    });
    for (const mesh of [face, needles, columns]) mesh.instanceMatrix.needsUpdate = true;
  }
  set(0.5, false);

  return {
    meshes: [face, needles, columns],
    set,
    burn(station) {
      const bright = Math.max(DIMMEST, station);
      faces.color.setScalar(bright);
      paint.color.setScalar(bright);
    },
  };
}
