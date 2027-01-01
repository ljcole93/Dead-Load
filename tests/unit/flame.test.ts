import { expect, test } from 'vitest';
import board from '../../src/data/board.json' with { type: 'json' };
import plant from '../../src/data/plant.json' with { type: 'json' };
import { type Readings, readPlant, runningPlant } from '../../src/sim/plant.ts';
import { oilPsi, portGlow } from '../../src/world/signs.ts';
import { shotOf } from '../../src/world/sound.ts';
import { SHOTS, SOURCES, mixAt, shotsAt, spinsNow } from '../../src/world/soundMix.ts';
import { NO_ALARMS } from '../../src/sim/alarms.ts';

const running = readPlant(runningPlant(board.startLoad));
/** A cold boiler with these on, and no wood. */
const lighting = (burnerA: boolean, burnerB: boolean, bedTemp = 300): Readings => ({
  ...running,
  bedTemp,
  fireLit: burnerA || burnerB,
  running: { ...running.running, oilPump: true, burnerA, burnerB },
});
const over = (now: Readings, burner: 'burnerA' | 'burnerB') => Array.from({ length: 60 }, (_, i) => portGlow(now, burner, i / 60).light);

test('a sight port glows only while its own burner is lit', () => {
  expect(Math.min(...over(lighting(true, false), 'burnerA'))).toBeGreaterThan(0);
  expect(Math.max(...over(lighting(true, false), 'burnerB'))).toBe(0);
  expect(Math.max(...over(lighting(false, false), 'burnerA'))).toBe(0);
});

test('the flame flickers over a cold bed and is steady over a hot one', () => {
  const swing = (light: number[]) => Math.max(...light) - Math.min(...light);
  expect(swing(over(lighting(true, true), 'burnerA'))).toBeGreaterThan(0.25);
  expect(swing(over(lighting(true, true, plant.woodLights), 'burnerA'))).toBe(0);
});

test('the wood’s fire glows through both ports', () => {
  expect(running.running.burnerA).toBe(false);
  expect(over(running, 'burnerA')).toEqual(Array(60).fill(1));
  expect(over(running, 'burnerB')).toEqual(Array(60).fill(1));
});

test('the oil pump’s gauge reads only while the pump runs with oil to push', () => {
  expect(oilPsi(lighting(false, false))).toBeGreaterThan(0);
  expect(oilPsi({ ...lighting(false, false), diesel: 0 })).toBe(0);
  expect(oilPsi(running)).toBe(0);
});

test('a burner lights with a thump and stops with another sound, each heard once', () => {
  const ear = SOURCES.burnerA;
  const [off, on] = [lighting(false, false), lighting(true, false)];
  expect(shotsAt(off, on, ear).map((s) => s.name)).toEqual(['light']);
  expect(shotsAt(on, on, ear)).toEqual([]);
  expect(shotsAt(on, off, ear).map((s) => s.name)).toEqual(['stop']);
  expect(shotsAt(off, on, { x: ear.x + 20, y: 1.6, z: ear.z })[0]!.gain).toBeLessThan(shotsAt(off, on, ear)[0]!.gain);
});

test('the pump and a lit burner are heard, and neither when stopped', () => {
  const mix = (now: Readings) => mixAt(spinsNow(now), now, NO_ALARMS, SOURCES.burnerA);
  expect(mix(lighting(true, false)).burnerA.gain).toBeGreaterThan(0);
  expect(mix(lighting(true, false)).burnerB.gain).toBe(0);
  expect(mix(lighting(true, false)).oilPump.gain).toBeGreaterThan(0);
  expect(mix(running).oilPump.gain).toBe(0);
});

test('the sounds heard once peak at full and end in silence', () => {
  for (const name of SHOTS) {
    const shot = shotOf(name, 22050);
    expect(Math.max(...shot.map(Math.abs)), name).toBeCloseTo(1);
    expect(Math.abs(shot[0]!), name).toBeLessThan(0.02);
    expect(Math.abs(shot.at(-1)!), name).toBeLessThan(0.02);
  }
});
