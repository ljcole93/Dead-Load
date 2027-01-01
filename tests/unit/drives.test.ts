// What the drives and the discharge gauges read, and what is drawn at each machine.
import { type BufferAttribute, type Mesh, MeshBasicMaterial, Texture, Vector3 } from 'three';
import { expect, test, vi } from 'vitest';
import door from '../../src/data/drive-door.json' with { type: 'json' };
import plant from '../../src/data/plant.json' with { type: 'json' };
import signs from '../../src/data/signs.json' with { type: 'json' };
import { breakDown, tripBreaker } from '../../src/sim/casualties.ts';
import { coldPlant, type Motor, type Plant, readPlant, runningPlant, setAir, setFeedwater, startMachine, stepPlant, stopAtDrive, stopMachine, switchToRemote, turnFeedwaterValve, setFgr, setFuel, setSecondaryAir } from '../../src/sim/plant.ts';
import { TICKS_PER_SECOND } from '../../src/sim/world.ts';
import { createControllers } from '../../src/world/controllers.ts';
import { createDischargeGauges } from '../../src/world/discharge.ts';
import { type DriveReadout, dischargeShare, driveReadout, overloadLit, speedsNow } from '../../src/world/signs.ts';
import { spinsNow } from '../../src/world/soundMix.ts';
import { doorSwatchAt, type DoorSwatch } from '../../src/world/textures.ts';
import { STATION } from '../../src/world/layout.ts';
import { workplace } from '../../src/world/work.ts';
import { type Rect, apart } from './rects.ts';

// There is no page here to paint the faces on. What each cabinet's screen was last asked to show is kept instead.
const screens = vi.hoisted(() => [] as { tag: string; shown: unknown; stoppedAt: number }[]);
vi.mock('../../src/world/textures.ts', async (original) => ({
  ...(await original<object>()),
  controllerFace: ([tag]: string[]) => {
    const screen = { tag: tag!, shown: undefined as unknown, stoppedAt: 0 };
    screens.push(screen);
    return { map: new Texture(), show: (shown: unknown, stoppedAt: number) => void Object.assign(screen, { shown, stoppedAt }) };
  },
  pressureFace: () => new Texture(),
}));

const MOTORS: Record<Motor, string> = { feedPumpA: 'Feed pump A', feedPumpB: 'Feed pump B', primaryAirFan: 'Primary air fan', idFan: 'ID fan', secondaryAirFan: 'Secondary air fan', fgrFan: 'FGR fan', feederA: 'Fuel feeder A', feederB: 'Fuel feeder B' };
const EACH = Object.keys(MOTORS) as Motor[];
const PUMPS = ['feedPumpA', 'feedPumpB'] as const;
const FEEDERS: readonly Motor[] = ['feederA', 'feederB'];
const running = runningPlant(0.6);
const allOn = EACH.reduce(startMachine, running);
const dark = (p: Plant): Plant => stepPlant(stopMachine(p, 'backupGenerator'));
const blackout = dark({ ...allOn, breakerClosed: false });
const after = (p: Plant, seconds: number): Plant => {
  for (let i = 0; i < seconds * TICKS_PER_SECOND; i++) p = stepPlant(p);
  return p;
};

test('each motor turns with the demand it follows, and no flow is changed', () => {
  const set = (to: number) => (p: Plant) => setFuel(setFgr(setSecondaryAir(setAir(p, to), to), to), to);
  for (const motor of EACH) {
    const up = readPlant(set(0.9)(setFeedwater(allOn, 1.2))).motorSpeed[motor];
    expect(up, motor).toBeGreaterThan(readPlant(set(0.2)(setFeedwater(allOn, 0.3))).motorSpeed[motor]);
  }
  expect(readPlant(setFeedwater(allOn, 1.2)).motorSpeed.primaryAirFan).toBe(readPlant(allOn).motorSpeed.primaryAirFan);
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

test('the keypad reads the speed, what goes with it, a fault after an overload, and nothing at all without power', () => {
  for (const motor of EACH) {
    const now = readPlant(allOn);
    const speed = now.motorSpeed[motor];
    const shown = driveReadout(now, motor)!;
    expect(shown, motor).toMatchObject({ state: 'run', percent: Math.round(speed * 100), rpm: Math.round(speed * 1800), torque: Math.round((FEEDERS.includes(motor) ? 0.6 + 0.1 * speed : speed * speed) * 100), busVolts: 655 });
    expect(shown.hz, motor).toBeCloseTo(speed * 60);
    expect(shown.amps, motor).toBeGreaterThan(signs.drive.motors[motor].idleAmps);
    expect(driveReadout(readPlant(stopMachine(allOn, motor)), motor), motor).toMatchObject({ state: 'ready', percent: 0, rpm: 0, hz: 0, amps: 0, torque: 0, busVolts: 655 });
    const overload = readPlant(breakDown(allOn, motor));
    expect([driveReadout(overload, motor)?.state, overloadLit(overload, motor)], motor).toEqual(['fault', true]);
    const breaker = readPlant(tripBreaker(allOn, motor));
    expect([driveReadout(breaker, motor), overloadLit(breaker, motor)], motor).toEqual([undefined, false]);
    // Even if the overload was already out, a tripped breaker leaves its lamp dark.
    expect(overloadLit(readPlant(tripBreaker(breakDown(allOn, motor), motor)), motor), motor).toBe(false);
    for (const p of [blackout, dark({ ...breakDown(allOn, motor), breakerClosed: false })]) {
      expect([driveReadout(readPlant(p), motor), overloadLit(readPlant(p), motor)], motor).toEqual([undefined, false]);
    }
  }
});

test('the numbers are the ones the drawing shows at 64% speed', () => {
  const now = { ...readPlant(allOn), motorSpeed: { ...readPlant(allOn).motorSpeed, feedPumpA: 0.64 } };
  expect(driveReadout(now, 'feedPumpA')).toMatchObject({ percent: 64, rpm: 1152, amps: 102, torque: 41 });
});

test('every motor has its own current, a feeder reads far below a pump, and each reading fits its box', () => {
  expect(Object.keys(signs.drive.motors).sort()).toEqual([...EACH].sort());
  const at = (motor: Motor, speed: number) => {
    const now = readPlant(allOn);
    return driveReadout({ ...now, motorSpeed: { ...now.motorSpeed, [motor]: speed } }, motor)!;
  };
  for (const speed of [0, 0.05, 0.5, 1]) {
    for (const motor of EACH) {
      const shown = at(motor, speed);
      // Half the screen is 47 hundredths wide. A character of bold sans is about 0.6 of its size, 9.4 for the current and 6.9 for torque.
      expect(`${shown.ampsText} A`.length * 0.6 * 9.4, motor).toBeLessThan(47);
      expect(`Torque ${shown.torque}%`.length * 0.6 * 6.9, motor).toBeLessThan(47);
    }
    for (const feeder of FEEDERS) expect(at(feeder, speed).amps, feeder).toBeLessThanOrEqual(at('feedPumpA', speed).amps / 5);
  }
  expect(at('feederA', 1).ampsText).toBe('8.2');
  expect([at('feederA', 0.05).torque, at('feederA', 1).torque]).toEqual([61, 70]);
  // At the same speed: the ID fan the biggest of the fans, then the primary, secondary and FGR fans.
  const fans = (['idFan', 'primaryAirFan', 'secondaryAirFan', 'fgrFan'] as const).map((fan) => at(fan, 1).amps);
  expect(fans).toEqual([...fans].sort((a, b) => b - a));
  expect(new Set(fans).size).toBe(4);
});

test('what is seen to turn and the pitch of its sound follow the same speed', () => {
  for (const p of [setAir(setFeedwater(running, 1.4), 0.2), breakDown(running, 'primaryAirFan')]) {
    const now = readPlant(p);
    for (const motor of EACH) {
      expect(speedsNow(now)[motor], motor).toBe(now.motorSpeed[motor]);
      // Only the pumps and the two first fans have a voice of their own.
      const heard = spinsNow(now).speeds as Partial<Record<Motor, number>>;
      if (motor in heard) expect(heard[motor], motor).toBe(now.motorSpeed[motor]);
    }
  }
});

/** Whether something drawn is within reach of a place on the map. */
const isAt = (middle: Vector3, place: string): boolean => {
  const { minX, maxX, minZ, maxZ } = workplace(place);
  return middle.x > minX - 0.1 && middle.x < maxX + 0.1 && middle.z > minZ - 0.1 && middle.z < maxZ + 0.1;
};
const corners = (mesh: Mesh, from: number, count: number): number[] => Array.from((mesh.geometry.getAttribute('position') as BufferAttribute).array.slice(from * 3, (from + count) * 3));

test('each cabinet’s screen and lamps show its own motor, and go dead without power', () => {
  screens.length = 0;
  const { things, watch } = createControllers((paint) => paint, () => [0.5, 0, 0]);
  const meshes = things as Mesh[];
  expect(meshes).toHaveLength(EACH.length);
  const own = (motor: Motor): number => {
    const found = meshes.findIndex((mesh) => {
      mesh.geometry.computeBoundingBox();
      return isAt(mesh.geometry.boundingBox!.getCenter(new Vector3()), `${MOTORS[motor]} controller`);
    });
    expect(found, motor).toBeGreaterThanOrEqual(0);
    expect(screens[found]!.tag, motor).toBe(MOTORS[motor].toUpperCase());
    return found;
  };
  /** Which of these colors a mesh shows anywhere. */
  const showsColor = (i: number, swatch: DoorSwatch): boolean => {
    const uv = meshes[i]!.geometry.getAttribute('uv');
    const [u, v] = doorSwatchAt(swatch);
    return Array.from({ length: uv.count }, (_, k) => k).some((k) => Math.abs(uv.getX(k) - u) < 1e-4 && Math.abs(uv.getY(k) - v) < 1e-4);
  };
  const lamps = (i: number) => (['powerOn', 'runOn', 'overloadOn'] as const).map((swatch) => showsColor(i, swatch));
  const state = (i: number) => (screens[i]!.shown as DriveReadout | undefined)?.state;
  /** How many corners glow by themselves. */
  const glowing = (i: number) => {
    const lit = meshes[i]!.geometry.getAttribute('lit');
    return Array.from({ length: lit.count }, (_, k) => lit.getY(k)).filter((y) => y === 1).length;
  };

  // Set straight, as some fans can't be started on their own.
  const off = readPlant(EACH.reduce(stopMachine, allOn));
  watch(off);
  for (const motor of EACH) {
    const i = own(motor);
    expect([state(i), lamps(i)], motor).toEqual(['ready', [true, false, false]]);
    const on = readPlant(allOn);
    watch(on);
    expect([state(i), lamps(i)], motor).toEqual(['run', [true, true, false]]);
    const rpm = (screens[i]!.shown as DriveReadout).rpm;
    watch(readPlant(breakDown(allOn, motor)));
    expect([state(i), lamps(i), screens[i]!.stoppedAt], motor).toEqual(['fault', [true, false, true], rpm]);
    // The speed it stopped at is still there when the power comes back.
    watch(readPlant(dark({ ...breakDown(allOn, motor), breakerClosed: false })));
    expect([state(i), lamps(i), glowing(i)], motor).toEqual([undefined, [false, false, false], 0]);
    watch(readPlant(breakDown(allOn, motor)));
    expect(screens[i]!.stoppedAt, motor).toBe(rpm);
    watch(readPlant(tripBreaker(allOn, motor)));
    expect([state(i), lamps(i), glowing(i)], motor).toEqual([undefined, [false, false, false], 0]);
    expect(screens.filter((screen) => !screen.shown), motor).toHaveLength(1);
    watch(off);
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

const items = Object.entries(door.items) as [string, Rect][];
test('nothing on a drive’s door overlaps: 2 cm between any two, and 3 cm from the edge', () => {
  const [left, bottom, wide, tall] = door.door as Rect;
  items.forEach(([name, rect], i) => {
    const [x, y, w, h] = rect;
    expect(Math.min(x - left, left + wide - x - w, y - bottom, bottom + tall - y - h), `${name} and the edge`).toBeGreaterThanOrEqual(0.03 - 1e-9);
    for (const [other, its] of items.slice(i + 1)) expect(apart(rect, its), `${name} and ${other}`).toBeGreaterThanOrEqual(0.02 - 1e-9);
  });
});

test('what the game draws on a door stays inside its own places', () => {
  const { things, watch } = createControllers((paint) => paint, () => [1, 0, 0]);
  watch(readPlant(allOn));
  const places = items;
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

test('each drive’s knob turns with its own switch, with power or without, and its screen says where it is', () => {
  const { things, watch } = createControllers((paint) => paint, () => [1, 0, 0]);
  const corners = () => (things as Mesh[]).map((mesh) => Array.from(mesh.geometry.getAttribute('position').array));
  watch(readPlant(allOn));
  const remote = corners();
  for (const motor of EACH) {
    for (const p of [stopAtDrive(allOn, motor), dark(stopAtDrive(allOn, motor))]) {
      watch(readPlant(p));
      expect(corners().filter((now, i) => now.join() !== remote[i]!.join()), motor).toHaveLength(1);
    }
    expect(driveReadout(readPlant(stopAtDrive(allOn, motor)), motor)?.from).toBe('LOCAL');
    watch(readPlant(switchToRemote(stopAtDrive(allOn, motor), motor)));
    expect(corners(), motor).toEqual(remote);
  }
});
