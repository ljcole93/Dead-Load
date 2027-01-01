import { Box3, type BufferAttribute, MeshBasicMaterial, Vector3 } from 'three';
import { expect, test } from 'vitest';
import { breakDown, resetBreaker, tripBreaker } from '../../src/sim/casualties.ts';
import { type Motor, readPlant, runningPlant, startMachine } from '../../src/sim/plant.ts';
import { createBreakers } from '../../src/world/breakers.ts';
import { STATION } from '../../src/world/layout.ts';
import { workplace } from '../../src/world/work.ts';

const MOTORS: Record<Motor, string> = { feedPumpA: 'Feed pump A', feedPumpB: 'Feed pump B', primaryAirFan: 'Primary air fan', idFan: 'ID fan', secondaryAirFan: 'Secondary air fan', fgrFan: 'FGR fan', feederA: 'Fuel feeder A', feederB: 'Fuel feeder B' };
const EACH = Object.keys(MOTORS) as Motor[];
/** Every motor running. */
const allOn = EACH.reduce(startMachine, runningPlant(0.6));

/** Whether something drawn is within the width of a place on the map. */
const isAt = (middle: Vector3, place: string): boolean => {
  const { minX, maxX, minZ, maxZ } = workplace(place);
  return middle.x > minX - 0.1 && middle.x < maxX + 0.1 && middle.z > minZ - 0.1 && middle.z < maxZ + 0.1;
};

test('a tripped breaker turns the handle at its own door, an overload turns none, and a reset puts it up', () => {
  const { mesh, watch } = createBreakers(new MeshBasicMaterial(), (shape) => {
    shape.setAttribute('color', shape.getAttribute('position').clone());
    shape.setAttribute('lit', shape.getAttribute('position').clone());
    return shape;
  });
  const each = mesh.geometry.getAttribute('position').count / EACH.length;
  /** The space each of the handles takes, in the order they are drawn. */
  const handles = (): Box3[] => {
    const at = mesh.geometry.getAttribute('position') as BufferAttribute;
    return EACH.map((_, i) => new Box3().setFromPoints(Array.from({ length: each }, (__, v) => new Vector3().fromBufferAttribute(at, i * each + v))));
  };
  const up = handles();

  for (const motor of EACH) {
    // Two doors can be one over the other, so its place in the map is what tells them apart.
    const own = STATION.BREAKERS.findIndex((door) => door.name === `${MOTORS[motor]} breaker`);
    expect(own, motor).toBeGreaterThanOrEqual(0);
    const middle = up[own]!.getCenter(new Vector3());
    expect(isAt(middle, `${MOTORS[motor]} breaker`), motor).toBe(true);
    expect(middle.y, motor).toBeGreaterThan(STATION.BREAKERS[own]!.hub - 0.05);
    expect(middle.y, motor).toBeLessThan(STATION.BREAKERS[own]!.top);
    const tripped = tripBreaker(allOn, motor);
    watch(readPlant(tripped));
    handles().forEach((box, i) => {
      if (i !== own) return expect(box, motor).toEqual(up[i]);
      // Out to the side: lower at the top and wider than when it stood up.
      expect(box.max.y, motor).toBeLessThan(up[i]!.max.y - 0.1);
      expect(box.max.z, motor).toBeGreaterThan(up[i]!.max.z + 0.1);
    });
    watch(readPlant(resetBreaker(tripped, motor)));
    expect(handles(), motor).toEqual(up);
    watch(readPlant(breakDown(allOn, motor)));
    expect(handles(), motor).toEqual(up);
  }
});
