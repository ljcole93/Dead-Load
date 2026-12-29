// What the drives and the discharge gauges read, and what is drawn at each machine.
import { type BufferAttribute, type Mesh, MeshBasicMaterial, Texture, Vector3 } from 'three';
import { expect, test, vi } from 'vitest';
import door from '../../src/data/drive-door.json' with { type: 'json' };
import plant from '../../src/data/plant.json' with { type: 'json' };
import { breakDown, tripBreaker } from '../../src/sim/casualties.ts';
import {
  coldPlant,
  type Motor,
  type Plant,
  readPlant,
  runningPlant,
  setAir,
  setFeedwater,
  startMachine,
  stepPlant,
  stopMachine,
  turnFeedwaterValve,
} from '../../src/sim/plant.ts';
import { TICKS_PER_SECOND } from '../../src/sim/world.ts';
import { createControllers, glyphAt } from '../../src/world/controllers.ts';
import { createDischargeGauges } from '../../src/world/discharge.ts';
import { ammeterShare, dischargeShare, driveScreen, overloadLit, speedsNow } from '../../src/world/signs.ts';
import { spinsNow } from '../../src/world/soundMix.ts';
import { CONTROLLER_PARTS, SCREEN_GLYPHS } from '../../src/world/textures.ts';
import { STATION } from '../../src/world/layout.ts';
import { workplace } from '../../src/world/work.ts';

// There is no page here to paint the faces on.
vi.mock('../../src/world/textures.ts', async (original) => ({ ...(await original<object>()), controllerFace: () => new Texture(), pressureFace: () => new Texture() }));

const MOTORS: Record<Motor, string> = { feedPumpA: 'Feed pump A', feedPumpB: 'Feed pump B', airFan: 'Air fan', exhaustFan: 'Exhaust fan' };
const EACH = Object.keys(MOTORS) as Motor[];
const PUMPS = ['feedPumpA', 'feedPumpB'] as const;
const running = runningPlant(0.6);
const allOn = EACH.reduce(startMachine, running);
const dark = (p: Plant): Plant => stepPlant(stopMachine(p, 'backupGenerator'));
const blackout = dark({ ...allOn, breakerClosed: false });
const after = (p: Plant, seconds: number): Plant => {
  for (let i = 0; i < seconds * TICKS_PER_SECOND; i++) p = stepPlant(p);
  return p;
};

test('fans turn with the air demand and pumps with the feedwater demand, and no flow is changed', () => {
  for (const motor of EACH) {
    const up = readPlant(setAir(setFeedwater(allOn, 1.2), 0.9)).motorSpeed[motor];
    expect(up, motor).toBeGreaterThan(readPlant(setAir(setFeedwater(allOn, 0.3), 0.2)).motorSpeed[motor]);
  }
  expect(readPlant(setFeedwater(allOn, 1.2)).motorSpeed.airFan).toBe(readPlant(allOn).motorSpeed.airFan);
  expect(readPlant(setAir(allOn, 1)).motorSpeed.feedPumpA).toBe(readPlant(allOn).motorSpeed.feedPumpA);
});

test('a pump alone at the most feedwater is at 100%, and two share the work and turn slower', () => {
  const alone = setFeedwater(running, plant.feedwaterMost);
  expect(readPlant(alone).motorSpeed).toMatchObject({ feedPumpA: 1, feedPumpB: 0 });
  const both = readPlant(startMachine(alone, 'feedPumpB')).motorSpeed;
  expect(both.feedPumpA).toBeLessThan(1);
  expect(both.feedPumpA).toBe(both.feedPumpB);
  expect(both.feedPumpA).toBeGreaterThan(plant.leastSpeed);
  // What the water does goes by the valve alone, as before.
  expect(readPlant(startMachine(alone, 'feedPumpB')).feedwaterFlow).toBe(readPlant(alone).feedwaterFlow);
});

test('the gauge of a running pump stands a little above boiler pressure and holds there', () => {
  const now = readPlant(running);
  expect(now.dischargePressure.feedPumpA).toBeCloseTo(now.steamPressure + plant.dischargeOver);
  let p = running;
  for (let i = 0; i < 30; i++) expect(readPlant((p = after(p, 1))).dischargePressure.feedPumpA).toBeCloseTo(now.dischargePressure.feedPumpA, 1);
  expect(dischargeShare(now, 'feedPumpA')).toBeGreaterThan(0.5);
});

test('a stopped or tripped pump’s gauge is right down while the other pump runs', () => {
  const two = startMachine(running, 'feedPumpB');
  for (const [stopped, other] of [PUMPS, [PUMPS[1], PUMPS[0]]] as const) {
    for (const p of [stopMachine(two, stopped), breakDown(two, stopped), tripBreaker(two, stopped)]) {
      expect(readPlant(p).dischargePressure[stopped]).toBe(0);
      expect(readPlant(p).dischargePressure[other]).toBeGreaterThan(1);
    }
  }
});

test('with little water getting away the gauge of a running pump stands higher', () => {
  const usual = readPlant(running).dischargePressure.feedPumpA;
  const stuck = breakDown(running, 'feedwaterValve');
  expect(readPlant(stuck).dischargePressure.feedPumpA).toBeGreaterThan(usual + 0.2);
  const shut = turnFeedwaterValve(stuck, 0);
  expect(readPlant(shut).dischargePressure.feedPumpA).toBeGreaterThan(readPlant(stuck).dischargePressure.feedPumpA);
  // Asking for none shuts the valve, and next to none gets away then either.
  expect(readPlant(after(setFeedwater(running, 0), 10)).dischargePressure.feedPumpA).toBeGreaterThan(readPlant(after(running, 10)).dischargePressure.feedPumpA);
});

test('the screen shows the speed, 0 after an overload, and nothing at all without power', () => {
  for (const motor of EACH) {
    const now = readPlant(allOn);
    expect(driveScreen(now, motor), motor).toBe(Math.round(now.motorSpeed[motor] * 100));
    expect(driveScreen(readPlant(stopMachine(allOn, motor)), motor), motor).toBe(0);
    const overload = readPlant(breakDown(allOn, motor));
    expect([driveScreen(overload, motor), ammeterShare(overload, motor), overloadLit(overload, motor)], motor).toEqual([0, 0, true]);
    const breaker = readPlant(tripBreaker(allOn, motor));
    expect([driveScreen(breaker, motor), ammeterShare(breaker, motor), overloadLit(breaker, motor)], motor).toEqual([undefined, 0, false]);
    // Even if the overload was already out, a tripped breaker leaves its lamp dark.
    expect(overloadLit(readPlant(tripBreaker(breakDown(allOn, motor), motor)), motor), motor).toBe(false);
    for (const p of [blackout, dark({ ...breakDown(allOn, motor), breakerClosed: false })]) {
      expect([driveScreen(readPlant(p), motor), ammeterShare(readPlant(p), motor), overloadLit(readPlant(p), motor)], motor).toEqual([undefined, 0, false]);
    }
  }
});

test('what is seen to turn and the pitch of its sound follow the same speed', () => {
  for (const p of [setAir(setFeedwater(running, 1.4), 0.2), breakDown(running, 'airFan')]) {
    const now = readPlant(p);
    for (const motor of EACH) {
      expect(speedsNow(now)[motor], motor).toBe(now.motorSpeed[motor]);
      expect(spinsNow(now).speeds[motor], motor).toBe(now.motorSpeed[motor]);
    }
  }
});

/** Whether something drawn is within reach of a place on the map. */
const isAt = (middle: Vector3, place: string): boolean => {
  const { minX, maxX, minZ, maxZ } = workplace(place);
  return middle.x > minX - 0.1 && middle.x < maxX + 0.1 && middle.z > minZ - 0.1 && middle.z < maxZ + 0.1;
};
const corners = (mesh: Mesh, from: number, count: number): number[] => Array.from((mesh.geometry.getAttribute('position') as BufferAttribute).array.slice(from * 3, (from + count) * 3));

test('each controller’s screen and needle show its own motor, and go dead without power', () => {
  const { things, watch } = createControllers((paint) => paint, () => [1, 0, 0]);
  const faces = (things as Mesh[]).filter((thing) => thing.geometry.hasAttribute('lit'));
  const lamps = (things as Mesh[]).filter((thing) => !thing.geometry.hasAttribute('lit'));
  expect(faces).toHaveLength(EACH.length);
  // The screen's glass and four figures are the last twenty corners, and the needle the three before them.
  const figures = (mesh: Mesh): string => {
    const uv = mesh.geometry.getAttribute('uv');
    const first = uv.count - 16;
    return Array.from({ length: 4 }, (_, i) => {
      const at = [uv.getX(first + i * 4) * 512, (1 - uv.getY(first + i * 4)) * 512];
      if (Math.abs(at[0]! - CONTROLLER_PARTS.dead[0]) < 1) return '-';
      return [...SCREEN_GLYPHS].find((glyph) => Math.abs(glyphAt(glyph)[0] - at[0]!) < 1 && Math.abs(glyphAt(glyph)[1] - at[1]!) < 1)!;
    }).join('');
  };
  const needle = (mesh: Mesh) => corners(mesh, mesh.geometry.getAttribute('position').count - 23, 3);
  const faceAt = (motor: Motor): number => {
    const found = faces.findIndex((mesh) => {
      mesh.geometry.computeBoundingBox();
      return isAt(mesh.geometry.boundingBox!.getCenter(new Vector3()), `${MOTORS[motor]} controller`);
    });
    expect(found, motor).toBeGreaterThanOrEqual(0);
    return found;
  };
  const lit = (i: number) => (lamps[i]!.material as MeshBasicMaterial).color.getHex() === 0xffae1a;

  const allOff = EACH.reduce(stopMachine, allOn);
  watch(readPlant(allOff));
  expect(faces.map(figures)).toEqual(EACH.map(() => '  0%'));
  const rest = faces.map(needle);
  for (const motor of EACH) {
    const own = faceAt(motor);
    const on = readPlant(startMachine(allOff, motor));
    watch(on);
    faces.forEach((mesh, i) => {
      expect(figures(mesh), motor).toBe(i === own ? `${driveScreen(on, motor)}%`.padStart(4) : '  0%');
      if (i === own) expect(needle(mesh), motor).not.toEqual(rest[i]);
      else expect(needle(mesh), motor).toEqual(rest[i]);
    });
    watch(readPlant(tripBreaker(allOn, motor)));
    expect(figures(faces[own]!), motor).toBe('----');
    expect(needle(faces[own]!), motor).toEqual(rest[own]);
    expect(lit(own), motor).toBe(false);
    expect(faces.filter((mesh) => figures(mesh) === '----'), motor).toHaveLength(1);
    watch(readPlant(breakDown(allOn, motor)));
    expect(figures(faces[own]!), motor).toBe('  0%');
    expect(lamps.map((_, i) => lit(i)), motor).toEqual(lamps.map((_, i) => i === own));
    watch(readPlant(blackout));
    expect(faces.map(figures), motor).toEqual(EACH.map(() => '----'));
    expect(faces.map(needle), motor).toEqual(rest);
    expect(lamps.some((_, i) => lit(i)), motor).toBe(false);
    watch(readPlant(allOff));
  }
});

test('each pump’s gauge stands at its own pump, moves with it alone and needs no power', () => {
  const { mesh, watch, burn } = createDischargeGauges();
  const needle = (i: number) => corners(mesh, (mesh.userData['needles'] as number[])[i]!, 3);
  const stoppedAll = readPlant(coldPlant());
  watch(stoppedAll);
  const rest = PUMPS.map((_, i) => needle(i));
  PUMPS.forEach((pump, i) => {
    // The middle of its needle, which turns on the middle of its face.
    const [x, y, z] = needle(i);
    expect(isAt(new Vector3(x, y, z), MOTORS[pump]), pump).toBe(true);
    watch(readPlant(stopMachine(startMachine(running, pump), PUMPS[1 - i]!)));
    expect(needle(i), pump).not.toEqual(rest[i]);
    expect(needle(1 - i), pump).toEqual(rest[1 - i]);
    watch(stoppedAll);
    expect(needle(i), pump).toEqual(rest[i]);
  });
  watch(readPlant(running));
  const up = needle(0);
  watch(readPlant(blackout));
  expect(needle(0)).toEqual(rest[0]);
  burn(0);
  expect((mesh.material as MeshBasicMaterial).color.r).toBeGreaterThan(0.3);
  // It moves over a moment, not at once.
  watch(readPlant(running), 0.05);
  expect(needle(0)).not.toEqual(rest[0]);
  expect(needle(0)).not.toEqual(up);
});

type Rect = [left: number, bottom: number, wide: number, tall: number];
const items = Object.entries(door.items) as [string, Rect][];
/** The space between two rectangles, or less than none if they overlap. */
const apart = ([ax, ay, aw, ah]: Rect, [bx, by, bw, bh]: Rect): number => Math.max(bx - ax - aw, ax - bx - bw, by - ay - ah, ay - by - bh);

test('nothing on a drive’s door overlaps: 2 cm between any two, and 3 cm from the edge', () => {
  const [left, bottom, wide, tall] = door.door as Rect;
  items.forEach(([name, rect], i) => {
    const [x, y, w, h] = rect;
    expect(Math.min(x - left, left + wide - x - w, y - bottom, bottom + tall - y - h), `${name} and the edge`).toBeGreaterThanOrEqual(0.03 - 1e-9);
    for (const [other, its] of items.slice(i + 1)) expect(apart(rect, its), `${name} and ${other}`).toBeGreaterThanOrEqual(0.02 - 1e-9);
  });
});

test('what the game draws on a door stays inside its own places, and leaves the warning sign’s bare', () => {
  const { things, watch } = createControllers((paint) => paint, () => [1, 0, 0]);
  watch(readPlant(allOn));
  const places = items.filter(([name]) => name !== 'warningSign');
  for (const mesh of things as Mesh[]) {
    mesh.geometry.computeBoundingBox();
    const { min, max } = mesh.geometry.boundingBox!;
    const motor = EACH.find((m) => isAt(mesh.geometry.boundingBox!.getCenter(new Vector3()), `${MOTORS[m]} controller`))!;
    const cabinet = workplace(`${MOTORS[motor]} controller`);
    // Every controller faces north or south, so across its door is along x.
    const facing = STATION.EQUIPMENT.find((e) => e.name === `${MOTORS[motor]} controller`)!.faces === 'north' ? -1 : 1;
    const at = mesh.geometry.getAttribute('position');
    const index = mesh.geometry.index!;
    for (let t = 0; t < index.count; t += 3) {
      const points = [0, 1, 2].map((v) => [facing * (at.getX(index.getX(t + v)) - (cabinet.minX + cabinet.maxX) / 2), at.getY(index.getX(t + v)) - (cabinet.bottom ?? 0)]);
      const inside = places.some(([, [x, y, w, h]]) => points.every(([px, py]) => px! > x - 0.001 && px! < x + w + 0.001 && py! > y - 0.001 && py! < y + h + 0.001));
      expect(inside, `${motor} ${JSON.stringify(points)} between ${min.y} and ${max.y}`).toBe(true);
    }
  }
});
