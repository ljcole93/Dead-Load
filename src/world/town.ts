// The town's lights on the horizon. They are drawn round the player's eye, as
// the stars are, so that they never come closer.
import { Color, Float32BufferAttribute, BufferGeometry, Points, PointsMaterial } from 'three';
import data from '../data/signs.json' with { type: 'json' };
import { TOWN } from './signs.ts';

const radians = (degrees: number) => (degrees * Math.PI) / 180;

export interface TownLights {
  points: Points;
  /** Lights this many of them, this brightly. */
  light(lights: number, brightness: number): void;
}

export function createTown(): TownLights {
  const { distance, pixels } = data.town;
  const spots = TOWN.flatMap(({ bearing, height }) => [
    Math.sin(radians(bearing)) * distance,
    Math.tan(radians(height)) * distance,
    -Math.cos(radians(bearing)) * distance,
  ]);
  const shape = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(spots, 3));
  const color = new Color(data.town.color);
  const paint = new PointsMaterial({ size: pixels, sizeAttenuation: false, fog: false, toneMapped: false });
  const points = new Points(shape, paint);
  points.frustumCulled = false;
  return {
    points,
    light(lights, brightness) {
      shape.setDrawRange(0, lights);
      paint.color.copy(color).multiplyScalar(brightness);
    },
  };
}
