// Turns the shafts and shakes the machines. They stay merged with the rest of
// their room, so nothing more is drawn: each corner says which place in a short
// list of movements it follows, and the graphics chip moves it there.
import { type Material, Matrix4, Vector3 } from 'three';
import data from '../data/signs.json' with { type: 'json' };
import turbineHall from '../data/turbine-hall.json' with { type: 'json' };
import type { Readings } from '../sim/plant.ts';
import { STATION } from './layout.ts';
import { AT_REST, MOVERS, type Mover, type Speeds, jitter, shakeMetres, speedsNow, stepAngles, stepSpeeds } from './signs.ts';

interface Turns {
  on: string;
  model: string;
  at: number[];
  along: string;
}

const movers = data.movers as Record<Mover, { shakes: string[]; turns?: Turns }>;
const turning = MOVERS.filter((name) => movers[name].turns);
/** Slot 0 never moves. Then comes one for each machine that shakes, then one for each shaft. */
const SLOTS = 1 + MOVERS.length + turning.length;

/** Where an axle runs through, going by the machine or fixture it is on. */
function axle({ on, at, along }: Turns): { pivot: Vector3; way: Vector3 } {
  const machine = STATION.EQUIPMENT.find((e) => e.name === on);
  const fixture = turbineHall.fixtures.find((f) => f.model === on);
  const foot = machine
    ? new Vector3((machine.minX + machine.maxX) / 2, machine.bottom, (machine.minZ + machine.maxZ) / 2)
    : fixture && new Vector3(fixture.x * STATION.CELL, fixture.height, fixture.z * STATION.CELL);
  if (!foot) throw new Error(`Nothing is called ${on}`);
  const [a, b] = at as [number, number];
  return along === 'x' ? { pivot: foot.add(new Vector3(0, a, b)), way: new Vector3(1, 0, 0) } : { pivot: foot.add(new Vector3(a, b, 0)), way: new Vector3(0, 0, 1) };
}

export interface Motion {
  /** The slot that whatever is called this shakes with, or 0 for one that stands still. */
  shaking(name: string): number;
  /** What is seen to turn on whatever is called this, and the slot it follows. */
  turns(name: string): { model: string; slot: number } | undefined;
  /** Makes a material move what it draws. */
  paint<T extends Material>(material: T): T;
  /** Moves everything on by this much. */
  step(now: Readings, seconds: number): void;
}

export function createMotion(): Motion {
  const uniform = { value: Array.from({ length: SLOTS }, () => new Matrix4()) };
  const axles = turning.map((name) => axle(movers[name].turns!));
  const [move, back] = [new Matrix4(), new Matrix4()];
  let speeds: Speeds | undefined;
  let angles = AT_REST;
  let clock = 0;
  return {
    shaking: (name) => MOVERS.findIndex((mover) => movers[mover].shakes.includes(name)) + 1,
    turns(name) {
      const found = turning.findIndex((mover) => movers[mover].turns!.on === name);
      return found < 0 ? undefined : { model: movers[turning[found]!].turns!.model, slot: 1 + MOVERS.length + found };
    },
    paint(material) {
      const before = material.onBeforeCompile.bind(material);
      const key = material.customProgramCacheKey();
      material.onBeforeCompile = (shader, renderer) => {
        before(shader, renderer);
        shader.uniforms['motions'] = uniform;
        const swap = (from: string, to: string) => {
          if (!shader.vertexShader.includes(from)) throw new Error(`Three.js no longer has ${from} in its shader`);
          shader.vertexShader = shader.vertexShader.replace(from, to);
        };
        swap('#include <common>', `#include <common>\nattribute float motion;\nuniform mat4 motions[${SLOTS}];`);
        swap('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = mat3(motions[int(motion + 0.5)]) * objectNormal;');
        swap('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = (motions[int(motion + 0.5)] * vec4(transformed, 1.0)).xyz;');
      };
      material.customProgramCacheKey = () => `${key} moving`;
      return material;
    },
    step(now, seconds) {
      speeds = speeds ? stepSpeeds(speeds, now, seconds) : speedsNow(now);
      angles = stepAngles(angles, speeds, seconds);
      clock += seconds;
      MOVERS.forEach((name, i) => {
        const far = shakeMetres(speeds![name], now.wear);
        const [x, y, z] = jitter(clock, i);
        uniform.value[1 + i]!.makeTranslation(x * far, y * far, z * far);
      });
      turning.forEach((name, i) => {
        const { pivot, way } = axles[i]!;
        // Anticlockwise as seen from the south or the east.
        move.makeRotationAxis(way, angles[name]).setPosition(pivot);
        back.makeTranslation(-pivot.x, -pivot.y, -pivot.z);
        uniform.value[1 + MOVERS.length + i]!.multiplyMatrices(uniform.value[1 + MOVERS.indexOf(name)]!, move).multiply(back);
      });
    },
  };
}
