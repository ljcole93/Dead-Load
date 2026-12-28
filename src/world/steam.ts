// Steam from the safety valves, so that high pressure can be seen from across
// the boiler house. It shows what the plant says, and the plant never hears back.
import { Group, MeshBasicMaterial, type ShaderMaterial, UniformsLib, UniformsUtils, Vector3 as Direction } from 'three';
import {
  ApplyForce,
  BatchedRenderer,
  type Behavior,
  Bezier,
  ColorOverLife,
  ConeEmitter,
  ConstantColor,
  ConstantValue,
  Gradient,
  IntervalValue,
  LimitSpeedOverLife,
  type Particle,
  ParticleSystem,
  PiecewiseBezier,
  RotationOverLife,
  SizeOverLife,
  Vector3,
  Vector4,
} from 'three.quarks';
import data from '../data/steam.json' with { type: 'json' };
import type { Lamps } from './lamps.ts';
import { STATION } from './layout.ts';
import { hallAt } from './rooms.ts';
import type { Place } from './sight.ts';
import { puffs } from './textures.ts';

/** Where the steam comes out and which way: the open end of the pipe from every safety valve on the map. */
export const OUTLETS = STATION.EQUIPMENT.filter((e) => e.name === data.machine).map((e) => {
  const pipe = STATION.PIPES.find(({ points: [p] }) => p && p.x >= e.minX && p.x <= e.maxX && p.y >= e.bottom && p.y <= e.top && p.z >= e.minZ && p.z <= e.maxZ);
  const [before, end] = pipe?.points.slice(-2) ?? [];
  if (!pipe || !before || !end) throw new Error(`No pipe leads the steam away from the ${data.machine} at ${e.minX}, ${e.minZ}`);
  return {
    at: end,
    aim: new Direction(end.x - before.x, end.y - before.y, end.z - before.z).normalize(),
    radius: pipe.radius,
    room: hallAt((e.minX + e.maxX) / 2, e.bottom, (e.minZ + e.maxZ) / 2),
  };
});

/**
 * Puffs a second from each valve, by how far it has lifted, from 0 to 1. One that
 * is barely open still blows hard enough to see.
 */
export const puffsPerSecond = (lifted: number) => (lifted > 0 ? data.perSecond * (data.leastOpen + (1 - data.leastOpen) * lifted) : 0);

export interface Steam {
  group: Group;
  /** How far the plant says the safety valves have lifted, from 0 to 1. */
  lift(lifted: number): void;
  update(seconds: number, seen: ReadonlySet<Place>): void;
  /** How many puffs are in the air. */
  count(): number;
}

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const between = ([least, most]: readonly number[]) => new IntervalValue(least!, most!);
/** A smooth change from one amount to another over a puff's life. */
const over = (from: number, early: number, late: number, to: number) => new PiecewiseBezier([[new Bezier(from, early, late, to), 0]]);

/** One of the pictures on a sheet, which are numbered from 0. */
export class AnyOf extends ConstantValue {
  override genValue(): number {
    return Math.floor(Math.random() * this.value);
  }
}

/**
 * Every puff made in one frame starts from the same spot, which leaves gaps in a
 * fast jet when frames are slow. This moves each one on by its share of the frame.
 */
class SetOff implements Behavior {
  type = 'SetOff';
  frame = 0;
  initialize(puff: Particle): void {
    const early = Math.random() * this.frame;
    puff.position.addScaledVector(puff.velocity, early);
    puff.age = early;
  }
  frameUpdate(seconds: number): void {
    this.frame = seconds;
  }
  update(): void {}
  reset(): void {}
  toJSON(): { type: string } {
    return { type: this.type };
  }
  clone(): Behavior {
    return new SetOff();
  }
}

/**
 * The library's shader leaves out the fog and the screen's own colors, which
 * everything else here has. This adds both, dims the steam when the lamps go
 * out, and fades any puff that is about to fill the screen.
 */
export function finish(material: ShaderMaterial, power: { value: number }, look: { nearFade: number[]; inTheDark: number; fogged?: number } = data): void {
  const { nearFade, inTheDark, fogged = 1 } = look;
  const swap = (shader: string, from: string, to: string) => {
    if (!shader.includes(from)) throw new Error(`three.quarks no longer has ${from} in its shader`);
    return shader.replace(from, to);
  };
  Object.assign(material.uniforms, UniformsUtils.clone(UniformsLib.fog), { lampPower: power });
  material.fog = true;
  const near = nearFade.map((metres) => metres.toFixed(2)).join(', ');
  let vertex = swap(material.vertexShader, 'void main() {', '#include <fog_pars_vertex>\nvoid main() {');
  vertex = swap(vertex, '#include <tile_vertex>', `#include <tile_vertex>\n#include <fog_vertex>\nvColor.a *= smoothstep( ${near}, - mvPosition.z );`);
  material.vertexShader = vertex;
  let fragment = swap(material.fragmentShader, 'void main() {', '#include <fog_pars_fragment>\nuniform float lampPower;\nvoid main() {');
  fragment = swap(fragment, 'outgoingLight = diffuseColor.rgb;', `outgoingLight = diffuseColor.rgb * mix( ${inTheDark.toFixed(3)}, 1.0, lampPower );`);
  fragment = swap(fragment, '#include <tonemapping_fragment>', `#include <tonemapping_fragment>\n#include <colorspace_fragment>\nvec3 clear = gl_FragColor.rgb;\n#include <fog_fragment>\ngl_FragColor.rgb = mix( clear, gl_FragColor.rgb, ${fogged.toFixed(2)} );`);
  material.fragmentShader = fragment;
}

export function createSteam(lamps: Lamps): Steam {
  const group = new Group();
  const renderer = new BatchedRenderer();
  group.add(renderer);
  const cloud = new MeshBasicMaterial({ map: puffs(), transparent: true, depthWrite: false });
  const flow = new ConstantValue(0);
  const plumes = OUTLETS.map(({ at, aim, radius }) => {
    const system = new ParticleSystem({
      worldSpace: true,
      material: cloud,
      uTileCount: 2,
      vTileCount: 2,
      startTileIndex: new AnyOf(4),
      shape: new ConeEmitter({ radius: radius / 2, angle: radians(data.spreadDegrees) }),
      emissionOverTime: flow,
      startLife: between(data.life),
      startSpeed: between(data.speed),
      startSize: between(data.size),
      startRotation: between([0, Math.PI * 2]),
      startColor: new ConstantColor(new Vector4(...(data.color as [number, number, number]), 1)),
      renderOrder: 3,
      behaviors: [
        new SetOff(),
        // It leaves as a hard jet, then the air slows it and it billows up.
        new LimitSpeedOverLife(over(data.slowsTo, data.slowsTo, data.slowsTo, data.slowsTo), data.slowing),
        new ApplyForce(new Vector3(0, 1, 0), new ConstantValue(data.rise)),
        new SizeOverLife(over(1, data.grows * 0.5, data.grows * 0.85, data.grows)),
        new RotationOverLife(between([-radians(data.spinDegrees), radians(data.spinDegrees)])),
        new ColorOverLife(new Gradient([[new Vector3(1, 1, 1), 0]], [[data.opacity, 0], [data.opacity * 0.7, 0.3], [0, 1]])),
      ],
    });
    system.emitter.position.set(at.x, at.y, at.z);
    system.emitter.quaternion.setFromUnitVectors(new Direction(0, 0, 1), aim);
    group.add(system.emitter);
    renderer.addSystem(system);
    return system;
  });
  for (const batch of renderer.batches) finish(batch.material as ShaderMaterial, lamps.power);
  const count = () => plumes.reduce((sum, plume) => sum + plume.particleNum, 0);
  return {
    group,
    lift(lifted) {
      flow.value = puffsPerSecond(lifted);
    },
    update(seconds, seen) {
      // It goes on rising while out of sight, so that it is there when a door opens.
      renderer.update(seconds);
      // The boiler house has no roof, so its steam shows from the yard as well.
      renderer.visible = count() > 0 && (seen.has('open') || OUTLETS.some(({ room }) => room !== undefined && seen.has(room)));
    },
    count,
  };
}
