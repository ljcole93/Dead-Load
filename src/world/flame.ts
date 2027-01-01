// The fire, as far as it is seen: the glass of each sight port beside the burners
// and the light it throws on the metal round it. One shape, drawn at once, and not
// at all while there is no flame. It only shows what the plant reads.
import { AdditiveBlending, BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial, Vector3 } from 'three';
import data from '../data/signs.json' with { type: 'json' };
import type { Readings } from '../sim/plant.ts';
import { STATION } from './layout.ts';
import { TURN } from './models.ts';
import { portGlow } from './signs.ts';

const SIDES = 12;
const { ports, casing, glass, spill } = data.flame;

export interface Flame {
  mesh: Mesh;
  watch(now: Readings): void;
  /** inSight is false while the boiler house is out of sight, and eyeHeight is how high it is looked at from. */
  update(seconds: number, inSight: boolean, eyeHeight: number): void;
}

export function createFlame(): Flame {
  const position: number[] = [];
  /** How much of its port's light each corner has. */
  const strength: number[] = [];
  const index: number[] = [];
  /** Where each port's corners begin and end. */
  const spans = ports.map(({ on, at }) => {
    const machine = STATION.EQUIPMENT.find((e) => e.name === on);
    if (!machine) throw new Error(`Nothing is called ${on}`);
    const turn = TURN[machine.faces]!;
    const foot = new Vector3((machine.minX + machine.maxX) / 2, machine.bottom, (machine.minZ + machine.maxZ) / 2);
    const first = strength.length;
    const corner = (radius: number, i: number, out: number, much: number): void => {
      const a = (Math.PI * 2 * i) / SIDES;
      const spot = new Vector3(at[0]! + Math.cos(a) * radius, at[1]! + Math.sin(a) * radius, out).applyAxisAngle(new Vector3(0, 1, 0), turn).add(foot);
      position.push(spot.x, spot.y, spot.z);
      strength.push(much);
    };
    /** Joins two rings of corners, the first of them inside the second. */
    const join = (inner: number, outer: number): void => {
      for (let i = 0; i < SIDES; i++) {
        const j = (i + 1) % SIDES;
        index.push(inner + i, outer + i, outer + j, inner + i, outer + j, inner + j);
      }
    };
    // The glass, bright in the middle.
    const middle = strength.length;
    corner(0, 0, at[2]!, 1);
    for (let i = 0; i < SIDES; i++) corner(glass, i, at[2]!, 0.7);
    for (let i = 0; i < SIDES; i++) index.push(middle, middle + 1 + i, middle + 1 + ((i + 1) % SIDES));
    // The light on the metal behind, fading outward.
    const rings = spill.map(([radius, much]) => {
      const start = strength.length;
      for (let i = 0; i < SIDES; i++) corner(radius!, i, at[2]! - casing, much!);
      return start;
    });
    for (let i = 1; i < rings.length; i++) join(rings[i - 1]!, rings[i]!);
    return { first, end: strength.length };
  });
  const colors = new Float32BufferAttribute(new Float32Array(strength.length * 3), 3);
  const shape = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(position, 3)).setAttribute('color', colors);
  shape.setIndex(index);
  const mesh = new Mesh(shape, new MeshBasicMaterial({ vertexColors: true, blending: AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  mesh.visible = false;
  let reading: Readings | undefined;
  let clock = 0;
  return {
    mesh,
    watch(now) {
      reading = now;
    },
    update(seconds, inSight, eyeHeight) {
      clock += seconds;
      let any = false;
      ports.forEach(({ burner }, p) => {
        if (!reading) return;
        const { light, color } = portGlow(reading, burner as 'burnerA' | 'burnerB', clock);
        any ||= light > 0;
        const { first, end } = spans[p]!;
        for (let i = first; i < end; i++) {
          const much = strength[i]! * light;
          colors.setXYZ(i, color[0]! * much, color[1]! * much, color[2]! * much);
        }
      });
      mesh.visible = any && inSight && eyeHeight < data.flame.seenBelow;
      if (mesh.visible) colors.needsUpdate = true;
    },
  };
}
