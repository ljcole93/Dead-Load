// The sight glass and the drum gauges, which show the real level in both looks.
// They need no power, so they are never too dark to read.
import { BoxGeometry, BufferAttribute, BufferGeometry, CircleGeometry, Float32BufferAttribute, Matrix4, Mesh, MeshBasicMaterial, Sphere, Vector3 } from 'three';
import { STATION } from './layout.ts';
import { type Swatch, levelDial, swatchAt } from './textures.ts';

// How dim they get when everything else is out.
const DIMMEST = 0.4;
// Where art/boiler_house.py leaves room for them, from the middle of each machine's foot.
const FACE = { out: 0.119, up: 0.855, radius: 0.185 };
const GLASS = { from: 0.048, to: 0.094, half: 0.04, bottom: 0.38, top: 0.92 };
// The plain look has bare boxes, so they go on the outside of those.
const PROUD = 0.004;

export interface DrumGauges {
  mesh: Mesh;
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

  // The faces, their needles and what stands in the glass are one shape, drawn at
  // once. What isn't a face takes its color from a corner of the face's picture.
  const colored = (shape: BufferGeometry, swatch: Swatch): BufferGeometry => {
    const uv = shape.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, ...swatchAt(swatch));
    return shape;
  };
  // A face, facing east.
  const disc = new CircleGeometry(FACE.radius, 18).rotateY(Math.PI / 2).toNonIndexed();
  // One triangle, pointing up, to turn about the dial's middle.
  const [wide, tail, tip] = [FACE.radius * 0.09, FACE.radius * 0.2, FACE.radius * 0.82];
  const arrow = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([0, -tail, wide, 0, -tail, -wide, 0, tip, 0], 3));
  arrow.setAttribute('uv', new Float32BufferAttribute(new Float32Array(6), 2));
  colored(arrow, 'needle');
  // The water, and the empty part over it, each a box stood on its foot.
  const box = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0).toNonIndexed();
  const water = colored(box.clone(), 'water');
  const empty = colored(box.clone(), 'empty');

  const parts = [...dials.flatMap(() => [disc, arrow]), ...glasses.flatMap(() => [water, empty])];
  const count = parts.reduce((sum, part) => sum + part.getAttribute('position').count, 0);
  const positions = new BufferAttribute(new Float32Array(count * 3), 3);
  const uvs = new Float32Array(count * 2);
  let filled = 0;
  for (const part of parts) {
    uvs.set(part.getAttribute('uv').array, filled * 2);
    filled += part.getAttribute('position').count;
  }
  const shape = new BufferGeometry().setAttribute('position', positions).setAttribute('uv', new BufferAttribute(uvs, 2));
  // As it moves, it is given room for wherever any of it may be.
  const all = [...dials, ...glasses].map((e) => new Vector3(middle(e).x, e.bottom + 0.7, middle(e).z));
  const centre = all.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(all.length);
  shape.boundingSphere = new Sphere(centre, Math.max(...all.map((p) => p.distanceTo(centre))) + 1);
  const paint = new MeshBasicMaterial({ map: levelDial(), toneMapped: false });

  const corner = new Vector3();
  const place = new Matrix4();
  let shown = '';
  function set(level: number, newLook: boolean): void {
    const now = `${level.toFixed(3)} ${newLook}`;
    if (now === shown) return;
    shown = now;
    let at = 0;
    const put = (part: BufferGeometry): void => {
      const from = part.getAttribute('position');
      for (let i = 0; i < from.count; i++) {
        corner.fromBufferAttribute(from, i).applyMatrix4(place);
        positions.setXYZ(at++, corner.x, corner.y, corner.z);
      }
    };
    // The scale on a face runs clockwise from low on the left to low on the right.
    const turn = Math.PI * (0.75 - 1.5 * level);
    for (const e of dials) {
      const out = newLook ? middle(e).x + FACE.out : e.maxX + PROUD;
      place.makeTranslation(out, e.bottom + FACE.up, middle(e).z);
      put(disc);
      place.makeRotationX(turn).setPosition(out + 0.002, e.bottom + FACE.up, middle(e).z);
      put(arrow);
    }
    for (const e of glasses) {
      const { x, z } = middle(e);
      const deep = newLook ? GLASS.half * 2 : e.maxZ - e.minZ + PROUD * 2;
      const across = GLASS.to - GLASS.from;
      const centreX = x + (GLASS.from + GLASS.to) / 2;
      const low = e.bottom + GLASS.bottom;
      const tall = GLASS.top - GLASS.bottom;
      const full = Math.max(0.01, level) * tall;
      for (const [part, foot, height] of [[water, low, full], [empty, low + full, Math.max(0.001, tall - full)]] as const) {
        place.makeScale(across, height, deep).setPosition(centreX, foot, z);
        put(part);
      }
    }
    positions.needsUpdate = true;
  }
  set(0.5, false);
  shape.computeBoundingBox();

  return {
    mesh: new Mesh(shape, paint),
    set,
    burn(station) {
      paint.color.setScalar(Math.max(DIMMEST, station));
    },
  };
}
