import { expect, test } from 'vitest';
import night from '../../src/data/night.json' with { type: 'json' };
import { breakDown, fix, whyNotFix } from '../../src/sim/casualties.ts';
import {
  closeBreaker,
  type Plant,
  readPlant,
  resetBoiler,
  resetTurbine,
  runningPlant,
  setAir,
  setFeedwater,
  setFuel,
  setLevelControl,
  setLoad,
  startMachine,
  startPurge,
  stepPlant,
  stopMachine,
  turnFeedwaterValve,
} from '../../src/sim/plant.ts';

/** The smallest change on a gauge that a player would notice on a phone. */
const VISIBLE = 0.03;

const level = (p: Plant): number => readPlant(p).drumLevel;
const pressure = (p: Plant): number => readPlant(p).steamPressure;
const output = (p: Plant): number => readPlant(p).generatorOutput;
const feedwater = (p: Plant): number => readPlant(p).feedwaterFlow;
const tripped = (p: Plant): boolean => readPlant(p).boilerTripped || readPlant(p).turbineTripped;

/** The plant at every tick of this many seconds, starting with the one given. */
function run(plant: Plant, seconds: number, act = (p: Plant): Plant => p): Plant[] {
  const seen = [plant];
  for (let i = 0; i < seconds * night.ticksPerSecond; i++) seen.push((plant = stepPlant(act(plant))));
  return seen;
}
const after = (plant: Plant, seconds: number): Plant => run(plant, seconds).at(-1)!;

test('Feed pump trips: feedwater flow drops to zero and level falls steadily. Start the standby pump from the board, or by hand at the pump. If ignored, the boiler trips on low level.', () => {
  for (const load of [0.6, 1]) {
    for (const [pump, standby] of [['feedPumpA', 'feedPumpB'], ['feedPumpB', 'feedPumpA']] as const) {
      const before = startMachine(stopMachine(runningPlant(load), 'feedPumpA'), pump);
      expect(feedwater(before)).toBeGreaterThan(VISIBLE);
      const struck = breakDown(before, pump);
      expect(readPlant(struck)).toMatchObject({ feedwaterFlow: 0, running: { [pump]: false } });
      const falling = [0, 10, 20, 30].map((seconds) => level(after(struck, seconds)));
      falling.slice(1).forEach((now, i) => expect(now).toBeLessThan(falling[i]! - VISIBLE));

      const trip = run(struck, 600).find(tripped)!;
      expect(readPlant(trip)).toMatchObject({ boilerTripped: true, turbineTripped: false });
      expect(level(trip)).toBeLessThan(falling.at(-1)!);

      const caught = after(struck, 20);
      const saved = run(startMachine(caught, standby), 300);
      expect(feedwater(saved.at(-1)!)).toBeGreaterThan(VISIBLE);
      expect(saved.some(tripped)).toBe(false);
      for (const p of saved) expect(level(p)).toBeGreaterThan(level(caught) - VISIBLE);
    }
  }
});

test("Feedwater valve sticks: valve demand moves but flow doesn't. Free it or work it by hand at the valve. If ignored, level drifts to a trip.", () => {
  for (const load of [0.6, 1]) {
    const before = runningPlant(load);
    const struck = breakDown(before, 'feedwaterValve');
    /** Moves the demand down and up, and gives how far the flow follows. */
    const follows = (p: Plant): number => {
      const [low, high] = [load - 0.3, load + 0.3].map((to) => after(setFeedwater(p, to), 15));
      expect(readPlant(high!).feedwaterDemand).toBeGreaterThan(readPlant(low!).feedwaterDemand + VISIBLE);
      return feedwater(high!) - feedwater(low!);
    };
    expect(follows(before)).toBeGreaterThan(VISIBLE);
    expect(Math.abs(follows(struck))).toBeLessThan(VISIBLE / 3);

    // The level controller can't move it either.
    for (const levelControl of [false, true]) {
      const ignored = run(setLevelControl(struck, levelControl), 900);
      const trip = ignored.find(tripped)!;
      expect(trip).toBeDefined();
      expect(Math.abs(level(trip) - level(before))).toBeGreaterThan(VISIBLE);
    }

    const caught = after(struck, 30);
    const freed = fix(caught, 'feedwaterValve');
    expect(follows(freed)).toBeGreaterThan(VISIBLE);
    // Still stuck, but the player has put it where it needs to be.
    const byHand = turnFeedwaterValve(caught, load);
    expect(Math.abs(follows(byHand))).toBeLessThan(VISIBLE / 3);
    for (const p of [freed, byHand]) {
      const saved = run(p, 300);
      expect(saved.some(tripped)).toBe(false);
      expect(Math.abs(feedwater(saved.at(-1)!) - feedwater(before))).toBeLessThan(VISIBLE / 3);
    }
  }
});

test('Fuel chute plugs: pressure sags, and one feeder turns with no fuel. Stop that feeder and clear the chute at the boiler. If ignored, pressure and output keep falling.', () => {
  for (const load of [0.6, 1]) {
    for (const [chute, feeder, other] of [['chuteA', 'feederA', 'feederB'], ['chuteB', 'feederB', 'feederA']] as const) {
      const before = runningPlant(load);
      expect(readPlant(before).feederFlow[feeder]).toBeGreaterThan(VISIBLE);
      const struck = breakDown(before, chute);
      const sagging = after(struck, 30);
      expect(readPlant(sagging)).toMatchObject({ running: { feederA: true, feederB: true }, feederFlow: { [feeder]: 0 } });
      expect(readPlant(sagging).feederFlow[other]).toBeGreaterThan(VISIBLE);
      expect(pressure(sagging)).toBeLessThan(pressure(before) - VISIBLE);

      const ignored = [0, 30, 60, 90, 120].map((seconds) => after(struck, seconds));
      ignored.slice(1).forEach((now, i) => {
        expect(pressure(now)).toBeLessThan(pressure(ignored[i]!) - VISIBLE / 3);
        expect(output(now)).toBeLessThan(output(ignored[i]!) - VISIBLE / 3);
      });

      // It can't be cleared while the feeder is turning.
      expect(whyNotFix(sagging, chute)).toMatch(/\w/);
      expect(fix(sagging, chute)).toEqual(sagging);
      const stopped = stopMachine(sagging, feeder);
      expect(whyNotFix(stopped, chute)).toBeUndefined();
      const saved = run(startMachine(fix(stopped, chute), feeder), 300);
      expect(saved.some(tripped)).toBe(false);
      const recovered = saved.at(-1)!;
      expect(readPlant(recovered).feederFlow[feeder]).toBeGreaterThan(VISIBLE);
      expect(Math.abs(pressure(recovered) - pressure(before))).toBeLessThan(VISIBLE);
      expect(Math.abs(output(recovered) - output(before))).toBeLessThan(VISIBLE);
    }
  }
});

/** Presses everything on the board that could bring the plant back, every tick. */
function pressEverything(p: Plant, purge = startPurge): Plant {
  const now = readPlant(p);
  p = startMachine(startMachine(setAir(p, 0.8), 'idFan'), 'primaryAirFan');
  p = purge(resetTurbine(resetBoiler(p)));
  p = startMachine(startMachine(startMachine(p, 'oilPump'), 'burnerA'), 'burnerB');
  p = setFuel(startMachine(startMachine(p, 'feederA'), 'feederB'), 0.5);
  p = setFeedwater(p, now.steamFlow + 4 * (0.5 - now.drumLevel));
  p = setLoad(p, now.steamPressure > 0.7 ? 0.3 : 0);
  return Math.abs(now.turbineSpeed - 1) < 0.03 && Math.abs(now.outOfStep) < 0.05 ? closeBreaker(p) : p;
}

test("Fan trips: the draft noise stops and the boiler trips. Reset the fan, purge, relight. If ignored, there is no power until it's fixed.", () => {
  for (const fan of ['primaryAirFan', 'idFan'] as const) {
    const struck = breakDown(runningPlant(0.6), fan);
    expect(readPlant(after(struck, 1))).toMatchObject({
      running: { [fan]: false },
      boilerTripped: true,
      fireLit: false,
      fuelFlow: 0,
    });
    expect(readPlant(after(struck, 10)).airFlow).toBeLessThan(VISIBLE);

    // Nothing on the board brings it back.
    const ignored = run(after(struck, 1), 600, pressEverything);
    expect(ignored.some((p) => readPlant(p).fireLit)).toBe(false);
    for (const p of ignored.slice(-300 * night.ticksPerSecond)) expect(readPlant(p).townPower).toBe(0);

    // Once the fan is reset, it still takes a purge before the fire.
    for (const p of [after(struck, 20), ignored.at(-1)!]) {
      const reset = fix(p, fan);
      const unpurged = run(reset, 300, (now) => pressEverything(now, (same) => same));
      expect(unpurged.some((now) => readPlant(now).fireLit)).toBe(false);
      const relit = readPlant(run(reset, 300, pressEverything).at(-1)!);
      expect(relit).toMatchObject({ fireLit: true, boilerTripped: false, running: { [fan]: true } });
      expect(relit.townPower).toBeGreaterThan(VISIBLE);
    }
  }
});
