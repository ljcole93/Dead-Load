import { expect, test } from 'vitest';
import { dialNeedle, type Hands, IDLE, JOBS, startJob, stepJobs, WORKPLACES } from '../../src/sim/jobs.ts';
import { type Plant, readPlant, runningPlant, setAir, setFuel, setLevelControl, setLoad, startMachine, startPurge, stepPlant } from '../../src/sim/plant.ts';
import { TICKS_PER_SECOND } from '../../src/sim/world.ts';
import { sessionPlant } from '../../src/ui/testPlant.ts';
import { STATION } from '../../src/world/layout.ts';
import { reachTo } from '../../src/world/reach.ts';
import { workplace } from '../../src/world/work.ts';

test('the valve and the breaker can be reached from the turbine floor', () => {
  for (const name of ['Steam isolation valve', 'Generator breaker']) {
    expect(WORKPLACES).toContain(name);
    const at = workplace(name);
    const [x, z] = [(at.minX + at.maxX) / 2, (at.minZ + at.maxZ) / 2];
    // From the south of the valve, and from the west of the breaker.
    const body = name === 'Generator breaker' ? { x: at.minX - 0.8, z, yaw: -Math.PI / 2 } : { x, z: at.maxZ + 0.8, yaw: 0 };
    expect(reachTo({ ...body, y: 4 }, at, STATION.SOLIDS), name).toBeDefined();
  }
});

test('the matching dial rests until there is something to match', () => {
  expect(dialNeedle(sessionPlant(), 0.9)).toBe(0.5);
  expect(dialNeedle(startMachine(sessionPlant(), 'backupGenerator'), 0.9)).toBe(0.5);
  // In step and on the supply, it stands at the top.
  expect(dialNeedle(runningPlant(0.5), 0.9)).toBe(0);
  // Spinning close to the supply's speed, it shows the plant's own reading.
  const near = { ...runningPlant(0.5), breakerClosed: false, turbineSpeed: 1.02, outOfStep: 0.2 };
  expect(dialNeedle(near, 0.9)).toBe(0.2);
});

test('a session can be brought from cold to powering the town', () => {
  let p: Plant = sessionPlant();
  let hands: Hands = IDLE;
  const pass = (seconds: number): void => {
    for (let i = 0; i < seconds * TICKS_PER_SECOND; i++) {
      ({ hands, plant: p } = stepJobs(hands, p));
      p = stepPlant(p);
    }
  };
  const does = (id: string): void => {
    const started = startJob(hands, p, JOBS.find((j) => j.id === id)!);
    expect(started.reason, id).toBeUndefined();
    ({ hands, plant: p } = started);
  };
  does('start backupGenerator');
  pass(6);
  for (const machine of ['idFan', 'primaryAirFan', 'feedPumpA', 'conveyor'] as const) p = startMachine(p, machine);
  p = setAir(p, 0.6);
  pass(10);
  p = startPurge(p);
  pass(15);
  for (const machine of ['oilPump', 'burnerA', 'burnerB'] as const) p = startMachine(p, machine);
  pass(45);
  p = setFuel(startMachine(startMachine(p, 'feederA'), 'feederB'), 0.5);
  p = setLevelControl(p, true);
  pass(90);
  does('open isolationValve');
  pass(9);
  p = setLoad(p, 0.3);
  pass(60);
  expect(readPlant(p).turbineSpeed).toBeCloseTo(1.02, 1);
  for (let i = 0; i < 600 && Math.abs(p.outOfStep) > 0.02; i++) pass(1 / TICKS_PER_SECOND);
  does('connect breaker');
  expect(p.breakerClosed).toBe(true);
  pass(30);
  expect(readPlant(p)).toMatchObject({ turbineTripped: false, boilerTripped: false });
  expect(readPlant(p).townPower).toBeGreaterThan(0.1);
});
