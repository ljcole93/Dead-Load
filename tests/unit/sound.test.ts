import { expect, test } from 'vitest';
import board from '../../src/data/board.json' with { type: 'json' };
import map from '../../src/data/map.json' with { type: 'json' };
import data from '../../src/data/sounds.json' with { type: 'json' };
import { NO_ALARMS, acknowledge, stepAlarms } from '../../src/sim/alarms.ts';
import { breakDown } from '../../src/sim/casualties.ts';
import { coldPlant, type Plant, readPlant, runningPlant, stepPlant, turnIsolationValve } from '../../src/sim/plant.ts';
import { loopOf } from '../../src/world/sound.ts';
import { SOURCES, VOICES, mixAt, spinsNow, stepSpins } from '../../src/world/soundMix.ts';

const running = () => runningPlant(board.startLoad);
// Eyes at the board, and out in the gate yard.
const AT_BOARD = { x: 25, y: 5.6, z: 23.5 };
const IN_YARD = { x: 59, y: 1.6, z: 15 };

function hear(plant: Plant, ear = AT_BOARD, alarms = NO_ALARMS) {
  const now = readPlant(plant);
  return mixAt(spinsNow(now), now, alarms, ear);
}

test('nearer is louder', () => {
  const at = SOURCES.primaryAirFan;
  const from = (metres: number) => hear(running(), { x: at.x + metres, y: 1.6, z: at.z }).primaryAirFan.gain;
  expect(from(4)).toBeGreaterThan(from(8));
  expect(from(8)).toBeGreaterThan(from(11));
});

test('the control room hears both fans, quieter and duller than in the boiler house', () => {
  const board = hear(running());
  const beside = hear(running(), { ...SOURCES.primaryAirFan, y: 1.6 });
  for (const fan of ['primaryAirFan', 'idFan'] as const) {
    expect(board[fan].gain).toBeGreaterThan(0.04);
    expect(board[fan].cutoff).toBeLessThan(beside[fan].cutoff);
  }
  expect(beside.primaryAirFan.gain).toBeGreaterThan(3 * board.primaryAirFan.gain);
});

test('a stopped machine is silent, and one that trips runs down over a second or two', () => {
  expect(hear(running()).feedPumpB.gain).toBe(0);
  const tripped = readPlant(stepPlant(breakDown(running(), 'primaryAirFan')));
  let spins = spinsNow(readPlant(running()));
  spins = stepSpins(spins, tripped, 0.5);
  const slowing = mixAt(spins, tripped, NO_ALARMS, AT_BOARD).primaryAirFan;
  expect(slowing.gain).toBeGreaterThan(0);
  expect(slowing.gain).toBeLessThan(hear(running()).primaryAirFan.gain);
  expect(slowing.pitch).toBeLessThan(1);
  for (let i = 0; i < 20; i++) spins = stepSpins(spins, tripped, 0.1);
  expect(mixAt(spins, tripped, NO_ALARMS, AT_BOARD).primaryAirFan.gain).toBe(0);
  expect(spins.idFan).toBe(1);
  expect(spins.speeds.idFan).toBe(readPlant(running()).motorSpeed.idFan);
});

test('the safety valves are as loud as they are open', () => {
  const lifted = (safetyValves: number) => mixAt(spinsNow(readPlant(running())), { ...readPlant(running()), safetyValves }, NO_ALARMS, IN_YARD).safetyValves.gain;
  expect(lifted(0)).toBe(0);
  expect(lifted(0.1)).toBeGreaterThan(0);
  expect(lifted(1)).toBeGreaterThan(2 * lifted(0.1));
});

test('the alarm tone lasts until acknowledged, and a dead board has none', () => {
  const plant = stepPlant(turnIsolationValve(coldPlant(), 0));
  const alarms = stepAlarms(NO_ALARMS, readPlant(plant));
  expect(hear(plant, AT_BOARD, alarms).alarm.gain).toBeGreaterThan(0);
  expect(hear(plant, AT_BOARD, acknowledge(alarms)).alarm.gain).toBe(0);
  expect(hear({ ...plant, battery: 0 }, AT_BOARD, alarms).alarm.gain).toBe(0);
});

test('the alarm can be heard in every hall and both yards', () => {
  const plant = stepPlant(turnIsolationValve(coldPlant(), 0));
  const alarms = stepAlarms(NO_ALARMS, readPlant(plant));
  const atBoard = hear(plant, AT_BOARD, alarms).alarm.gain;
  for (const name of ['Boiler house', 'Pump room', 'Electrical room', 'Turbine hall', 'Fuel yard', 'Gate yard']) {
    const { x, z, w, d, height } = map.areas.find((a) => a.name === name)!;
    // The four corners and the middle, as the farthest spot is always a corner.
    for (const [across, along] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5]] as const) {
      const ear = { x: x + w * across, y: height + 1.6, z: z + d * along };
      expect(hear(plant, ear, alarms).alarm.gain, name).toBeGreaterThan(0.45 * atBoard);
    }
  }
});

test('everything sounding at once still fits, wherever it is heard from', () => {
  const now = { ...readPlant(running()), safetyValves: 1 };
  const all = { primaryAirFan: 1, idFan: 1, feedPumpA: 1, feedPumpB: 1, oilPump: 1, burnerA: 1, burnerB: 1 };
  const spins = { ...all, speeds: all };
  const alarms = stepAlarms(NO_ALARMS, { ...now, stationPowered: false });
  for (const ear of [AT_BOARD, IN_YARD, ...VOICES.map((v) => SOURCES[v])]) {
    const mix = mixAt(spins, now, alarms, ear);
    expect(VOICES.reduce((sum, v) => sum + mix[v].gain, 0)).toBeLessThanOrEqual(data.mostAtOnce + 1e-9);
  }
});

test('every loop peaks at full and joins up with itself', () => {
  for (const name of VOICES) {
    const loop = loopOf(name, 22050);
    expect(Math.max(...loop.map(Math.abs))).toBeCloseTo(1);
    const steps = [...loop.slice(1)].map((v, i) => Math.abs(v - loop[i]!));
    expect(Math.abs(loop[0]! - loop.at(-1)!)).toBeLessThanOrEqual(Math.max(...steps));
  }
});
