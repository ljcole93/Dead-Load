// Smoke from the top of the stack, so that a fire short of air can be seen from
// the fuel yard. It shows what the plant says, and the plant never hears back.
import { Group, MeshBasicMaterial, type ShaderMaterial, Vector3 as Direction } from 'three';
import {
  ApplyForce,
  BatchedRenderer,
  Bezier,
  ColorOverLife,
  ConeEmitter,
  ConstantColor,
  ConstantValue,
  Gradient,
  IntervalValue,
  LimitSpeedOverLife,
  ParticleSystem,
  PiecewiseBezier,
  RotationOverLife,
  SizeOverLife,
  Vector3,
  Vector4,
} from 'three.quarks';
import data from '../data/signs.json' with { type: 'json' };
import type { Lamps } from './lamps.ts';
import { STATION } from './layout.ts';
import type { Place } from './sight.ts';
import type { Smoke } from './signs.ts';
import { AnyOf, finish } from './steam.ts';
import { puffs } from './textures.ts';

const smoke = data.smoke;

/** The top of the stack, in the middle. */
export const STACK_TOP = (() => {
  const e = STATION.EQUIPMENT.find((m) => m.name === smoke.machine);
  if (!e) throw new Error(`Nothing on the map is called ${smoke.machine}`);
  return { x: (e.minX + e.maxX) / 2, y: e.top, z: (e.minZ + e.maxZ) / 2, radius: (e.maxX - e.minX) / 4 };
})();

export interface Stack {
  group: Group;
  /** What should be coming out now. */
  pour(now: Smoke): void;
  update(seconds: number, seen: ReadonlySet<Place>): void;
}

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const between = ([least, most]: readonly number[]) => new IntervalValue(least!, most!);
const over = (from: number, early: number, late: number, to: number) => new PiecewiseBezier([[new Bezier(from, early, late, to), 0]]);

export function createStack(lamps: Lamps): Stack {
  const group = new Group();
  const renderer = new BatchedRenderer();
  group.add(renderer);
  const cloud = new MeshBasicMaterial({ map: puffs(), transparent: true, depthWrite: false });
  const flow = new ConstantValue(0);
  const size = between(smoke.clean.size);
  const color = new Vector4(0, 0, 0, 0);
  const [east, south] = smoke.drift as [number, number];
  const plume = new ParticleSystem({
    worldSpace: true,
    material: cloud,
    uTileCount: 2,
    vTileCount: 2,
    startTileIndex: new AnyOf(4),
    shape: new ConeEmitter({ radius: STACK_TOP.radius, angle: radians(8) }),
    emissionOverTime: flow,
    startLife: between(smoke.life),
    startSpeed: between(smoke.speed),
    startSize: size,
    startRotation: between([0, Math.PI * 2]),
    startColor: new ConstantColor(color),
    renderOrder: 3,
    behaviors: [
      // It leaves briskly, slows, and leans away with the night's light wind.
      new LimitSpeedOverLife(over(smoke.slowsTo, smoke.slowsTo, smoke.slowsTo, smoke.slowsTo), smoke.slowing),
      new ApplyForce(new Vector3(east, smoke.rise, south).normalize(), new ConstantValue(Math.hypot(east, smoke.rise, south))),
      new SizeOverLife(over(1, smoke.grows * 0.5, smoke.grows * 0.85, smoke.grows)),
      new RotationOverLife(between([-radians(smoke.spinDegrees), radians(smoke.spinDegrees)])),
      new ColorOverLife(new Gradient([[new Vector3(1, 1, 1), 0]], [[0, 0], [1, 0.08], [0.6, 0.55], [0, 1]])),
    ],
  });
  plume.emitter.position.set(STACK_TOP.x, STACK_TOP.y, STACK_TOP.z);
  plume.emitter.quaternion.setFromUnitVectors(new Direction(0, 0, 1), new Direction(0, 1, 0));
  group.add(plume.emitter);
  renderer.addSystem(plume);
  for (const batch of renderer.batches) finish(batch.material as ShaderMaterial, lamps.power, smoke);
  let first = true;
  return {
    group,
    pour(now) {
      flow.value = now.perSecond;
      [size.a, size.b] = now.size;
      color.set(...now.color, now.opacity);
    },
    update(seconds, seen) {
      // A fire found already burning has had its smoke up there all along.
      if (first && flow.value > 0) for (let i = 0; i < smoke.life[1]! * 5; i++) renderer.update(0.2);
      first = false;
      renderer.update(seconds);
      // It stands in the fuel yard, and shows over the walls of the boiler house, which has no roof.
      renderer.visible = plume.particleNum > 0 && (seen.has('open') || seen.has('boiler'));
    },
  };
}
