// What can be heard. A noise is a place with a loudness, and a tick is given the
// ones sounding just then. The plant's are worked out from its readings. Shots,
// sprinting and the steam blast are more places in the same list, added by
// whatever makes them.
import data from '../data/combat.json' with { type: 'json' };
import type { Readings } from '../sim/plant.ts';
import { STATION } from '../world/layout.ts';
import type { Spot } from './grid.ts';

export interface Noise extends Spot {
  /** How many metres it carries. */
  loudness: number;
}

/** The middle of the foot of the machines with this name. */
function placeOf(name: string): Spot {
  const found = STATION.EQUIPMENT.filter((e) => e.name === name);
  if (found.length === 0) throw new Error(`No machine called ${name}`);
  const mean = (of: (e: (typeof found)[number]) => number) => found.reduce((sum, e) => sum + of(e), 0) / found.length;
  return { x: mean((e) => (e.minX + e.maxX) / 2), y: mean((e) => e.bottom), z: mean((e) => (e.minZ + e.maxZ) / 2) };
}

const { load, safetyValves } = data.noise;
const TURBINE = placeOf(load.at);
const VALVES = placeOf(safetyValves.at);

/** A shot, a sprinting footfall or the steam blast, sounding at a place. */
export const noiseAt = (kind: 'shot' | 'sprint' | 'steamBlast', { x, y, z }: Spot): Noise => ({ x, y, z, loudness: data.noise[kind].carries });

/** The plant's noises just now: the turbine under load, and the safety valves blowing. */
export function plantNoise(readings: Pick<Readings, 'generatorOutput' | 'safetyValves'>): Noise[] {
  const noises: Noise[] = [];
  if (readings.generatorOutput > 0) noises.push({ ...TURBINE, loudness: load.carries * readings.generatorOutput });
  if (readings.safetyValves > 0) noises.push({ ...VALVES, loudness: safetyValves.carries * readings.safetyValves });
  return noises;
}
