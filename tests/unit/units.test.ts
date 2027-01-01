import { describe, expect, test } from 'vitest';
import control from '../../src/data/board.json' with { type: 'json' };
import electrical from '../../src/data/electrical-room.json' with { type: 'json' };
import plant from '../../src/data/plant.json' with { type: 'json' };
import house from '../../src/data/boiler-house.json' with { type: 'json' };
import pumps from '../../src/data/pump-room.json' with { type: 'json' };
import turbine from '../../src/data/turbine-hall.json' with { type: 'json' };
import units from '../../src/data/units.json' with { type: 'json' };
import yards from '../../src/data/yards.json' with { type: 'json' };
import { readPlant, runningPlant, stepPlant } from '../../src/sim/plant.ts';
import { TICKS_PER_SECOND } from '../../src/sim/world.ts';
import { energySent, reading, townShare } from '../../src/ui/units.ts';

/** A plant that has run long enough to settle. */
function settled(load: number) {
  let p = runningPlant(load);
  for (let i = 0; i < 300 * TICKS_PER_SECOND; i++) p = stepPlant(p);
  return readPlant(p);
}

test('a share of full reads in its unit', () => {
  expect(reading('load', 1)).toBe('3.0 MW');
  expect(reading('pressure', 1)).toBe('600 psi');
  expect(reading('steam', 0.6)).toBe('21 klb/h');
  expect(reading('feedwater', plant.feedwaterMost)).toBe('53 klb/h');
});

test('at full load the generator makes 3 MW and 2.5 of it reaches the town', () => {
  const now = settled(1);
  expect(reading('load', now.generatorOutput)).toBe('3.0 MW');
  expect(reading('town', townShare(now.townPower))).toBe('2.5 MW');
});

test('a whole night flat out sends the town 30 MWh', () => {
  // The plant counts what it has sent in seconds of output, and a night is 240 of them.
  expect(energySent((1 - plant.stationUse) * 240)).toBe('30.0 MWh');
});

test('the pressure chart ends past the safety valves', () => {
  expect(control.pressureTrendTop).toBeGreaterThan(plant.safetyOpensAt + plant.safetyRange);
});

describe('the painted dials', () => {
  const faces = [
    ...units.controlRoomDials,
    ...[house, turbine, electrical, pumps, yards].flatMap((room) => room.plates.dials),
  ].filter((face) => face.unit !== 'Match');

  test('each scale ends on a number, with its needle in the upper middle', () => {
    for (const { unit, top, step, reading: at } of faces) {
      expect(top / step, unit).toBeCloseTo(Math.round(top / step));
      expect(at / top, `${at} of ${top} ${unit}`).toBeGreaterThanOrEqual(0.35);
      expect(at / top, `${at} of ${top} ${unit}`).toBeLessThanOrEqual(0.9);
    }
  });

  test('the control room’s four agree with the board at 2 MW, and end past full load', () => {
    const now = settled(0.7);
    const board = [now.steamPressure * 600, now.generatorOutput * 3, now.steamFlow * 35, units.full.steamTemperature.amount];
    units.controlRoomDials.forEach((face, i) => expect(face.reading, face.unit).toBeCloseTo(board[i]!, 0));
    const full = [units.full.pressure, units.full.load, units.full.steam, units.full.steamTemperature];
    units.controlRoomDials.forEach((face, i) => expect(face.top, face.unit).toBeGreaterThan(full[i]!.amount));
  });
});
