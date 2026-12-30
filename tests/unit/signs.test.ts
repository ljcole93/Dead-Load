import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import board from '../../src/data/board.json' with { type: 'json' };
import night from '../../src/data/night.json' with { type: 'json' };
import data from '../../src/data/signs.json' with { type: 'json' };
import turbineHall from '../../src/data/turbine-hall.json' with { type: 'json' };
import { breakDown } from '../../src/sim/casualties.ts';
import { type Plant, readPlant, runningPlant, setAir, startMachine, stepPlant, stopMachine, tripBoiler, tripTurbine } from '../../src/sim/plant.ts';
import { STATION } from '../../src/world/layout.ts';
import { modelName } from '../../src/world/models.ts';
import { createMotion } from '../../src/world/motion.ts';
import { blackOut } from '../../src/ui/testPlant.ts';
import { AT_REST, MOVERS, TOWN, jitter, overloadLit, shakeMetres, smokeFrom, speedsNow, stepAngles, stepSpeeds, townLit } from '../../src/world/signs.ts';

const running = () => runningPlant(board.startLoad);
const after = (plant: Plant, seconds: number) => {
  for (let tick = 0; tick < seconds * night.ticksPerSecond; tick++) plant = stepPlant(plant);
  return plant;
};

test('a stopped fan runs down over a second or two, and the other keeps going', () => {
  const stopped = readPlant(stopMachine(running(), 'primaryAirFan'));
  const before = speedsNow(readPlant(running()));
  let speeds = stepSpeeds(before, stopped, 0.5);
  expect(speeds.primaryAirFan).toBeGreaterThan(0);
  expect(speeds.primaryAirFan).toBeLessThan(before.primaryAirFan);
  speeds = stepSpeeds(speeds, stopped, 3);
  expect(speeds.primaryAirFan).toBe(0);
  expect(speeds.idFan).toBe(before.idFan);
});

test('the turbine turns at the speed the plant has, so it coasts down slowly after a trip', () => {
  const now = readPlant(after(tripTurbine(running()), 10));
  const speeds = stepSpeeds(speedsNow(readPlant(running())), now, 0.1);
  expect(speeds.turbine).toBe(now.turbineSpeed);
  expect(speeds.turbine).toBeGreaterThan(0.2);
});

test('only a running shaft goes round, slowly enough for the eye to follow at 30 frames a second', () => {
  const speeds = { ...speedsNow(readPlant(running())), feedPumpB: 0 };
  const angles = stepAngles(AT_REST, speeds, 1 / 30);
  expect(angles.feedPumpB).toBe(0);
  for (const name of MOVERS.filter((n) => n !== 'backupGenerator' && speeds[n] > 0)) {
    expect(angles[name], name).toBeGreaterThan(0.05);
    // A wheel of five blades would seem to run backwards past half of this.
    expect(angles[name], name).toBeLessThan(Math.PI / 5);
  }
});

test('a running machine trembles by millimetres, a worn one more, and a stopped one not at all', () => {
  expect(shakeMetres(0, 1)).toBe(0);
  expect(shakeMetres(1, 0)).toBeGreaterThan(0.0005);
  expect(shakeMetres(1, 1)).toBeGreaterThan(shakeMetres(1, 0) * 2);
  expect(shakeMetres(1.4, 1)).toBeLessThan(0.006);
  expect(jitter(0.5, 1)).not.toEqual(jitter(0.5, 2));
  for (const way of jitter(12.34, 3)) expect(Math.abs(way)).toBeLessThanOrEqual(1);
});

test('a good fire leaves a faint wisp, and too little air makes the smoke dark and thick', () => {
  const clean = smokeFrom(readPlant(running()));
  const short = smokeFrom(readPlant(after(setAir(running(), 0.3), 20)));
  expect(clean.opacity).toBeLessThan(0.15);
  expect(short.opacity).toBeGreaterThan(0.8);
  expect(short.perSecond).toBeGreaterThan(clean.perSecond * 3);
  expect(short.size[1]).toBeGreaterThan(clean.size[1] * 2);
  expect(short.color[0]).toBeLessThan(clean.color[0]);
});

test('no fire, no smoke', () => {
  expect(smokeFrom(readPlant(after(tripBoiler(running()), 1))).perSecond).toBe(0);
});

test('the town has more and brighter lights the more power it gets, and none once the turbine trips', () => {
  const now = readPlant(running());
  const [little, much] = [townLit({ ...now, townPower: 0.1 }), townLit({ ...now, townPower: 0.9 })];
  expect(little.lights).toBeGreaterThan(0);
  expect(much.lights).toBeGreaterThan(little.lights * 3);
  expect(much.brightness).toBeGreaterThan(little.brightness);
  expect(townLit({ ...now, townPower: 1 }).lights).toBeLessThanOrEqual(TOWN.length);
  expect(townLit(readPlant(tripTurbine(running()))).lights).toBe(0);
});

test('the town lies low along the horizon to the east, past the gate', () => {
  expect(TOWN).toHaveLength(data.town.lights);
  for (const { bearing, height } of TOWN) {
    expect(height).toBeGreaterThan(-1);
    expect(height).toBeLessThan(3);
    expect(bearing).toBeGreaterThan(0);
    expect(bearing).toBeLessThan(180);
  }
});

test('everything that shakes or turns is on the map or in a room, with a model for what turns', () => {
  const motion = createMotion();
  const models = ['boiler-house', 'pump-room', 'turbine-hall'].flatMap((room) => {
    const file = readFileSync(`src/assets/models/${room}.glb`);
    // A glTF file starts with 12 bytes, then its list of contents and that list's length.
    const list = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString()) as { nodes: { name: string }[] };
    return list.nodes.map((n) => n.name);
  });
  const names = [...STATION.EQUIPMENT.map((e) => e.name), ...turbineHall.fixtures.map((f) => f.model)];
  for (const mover of Object.values(data.movers)) {
    for (const name of mover.shakes) {
      expect(names).toContain(name);
      expect(motion.shaking(name), name).toBeGreaterThan(0);
    }
    if ('turns' in mover) {
      expect(models).toContain(mover.turns.model);
      expect(motion.turns(mover.turns.on)?.model).toBe(mover.turns.model);
    }
  }
  expect(motion.shaking('Ash hopper')).toBe(0);
  expect(modelName.inScene('Primary air fan turning')).toBe('Primary_air_fan_turning');
});

test('a controller’s lamp is lit while its overload is tripped, and dark without power', () => {
  for (const motor of ['feedPumpA', 'feedPumpB', 'primaryAirFan', 'idFan'] as const) {
    const running = runningPlant(0.6);
    expect(overloadLit(readPlant(running), motor), motor).toBe(false);
    // One that has only been stopped hasn't tripped.
    expect(overloadLit(readPlant(stopMachine(running, motor)), motor), motor).toBe(false);
    const tripped = breakDown(motor === 'feedPumpB' ? { ...running, running: { ...running.running, feedPumpB: true } } : running, motor);
    expect(overloadLit(readPlant(tripped), motor), motor).toBe(true);
    const dark = stepPlant(blackOut(tripped));
    expect(overloadLit(readPlant(dark), motor), motor).toBe(false);
    expect(overloadLit(readPlant(stepPlant(startMachine(dark, 'backupGenerator'))), motor), motor).toBe(true);
  }
});
