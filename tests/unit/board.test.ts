import { describe, expect, test } from 'vitest';
import data from '../../src/data/board.json' with { type: 'json' };
import plant from '../../src/data/plant.json' with { type: 'json' };
import { breakDown } from '../../src/sim/casualties.ts';
import { coldPlant, type Plant, readPlant, runningPlant, setLevelControl, stepPlant, tripBoiler, tripTurbine } from '../../src/sim/plant.ts';
import { TICKS_PER_SECOND } from '../../src/sim/world.ts';
import { type Control, CONTROLS, nextSetting, press, type Switch, SWITCHES } from '../../src/ui/boardActions.ts';

/** Someone at the board, who can only press its buttons and wait. */
class Operator {
  plant: Plant;
  constructor(from: Plant) {
    this.plant = from;
  }
  get now() {
    return readPlant(this.plant);
  }
  wait(seconds: number): void {
    for (let i = 0; i < seconds * TICKS_PER_SECOND; i++) this.plant = stepPlant(this.plant);
  }
  /** Presses a button on the machines page, twice if it asks. Returns the plant's reason if it is refused. */
  press(name: keyof typeof SWITCHES): string | undefined {
    const { plant: after, reason } = press(this.plant, SWITCHES[name].press(this.now));
    this.plant = after;
    return reason;
  }
  /** Taps a control up or down until it is where it should be. */
  set(label: string, to: number): string | undefined {
    const control = controlNamed(label);
    for (let taps = 0; taps < 40 && Math.abs(control.read(this.now) - to) > data.controlStep / 2; taps++) {
      const { plant: after, reason } = press(this.plant, control.move(to > control.read(this.now) ? 1 : -1));
      if (reason) return reason;
      this.plant = after;
      this.wait(0.25);
    }
    expect(control.read(this.now)).toBeCloseTo(to);
    return undefined;
  }
}
const controlNamed = (label: string): Control => CONTROLS.find((c) => c.label === label)!;
const automatic = (load: number): Plant => setLevelControl(runningPlant(load), true);

test('a control moves by whole steps and stops at its ends', () => {
  expect(nextSetting(0.6, 1, 1)).toBeCloseTo(0.65);
  expect(nextSetting(0.6, -1, 1)).toBeCloseTo(0.55);
  expect(nextSetting(1, 1, 1)).toBe(1);
  expect(nextSetting(0, -1, 1)).toBe(0);
  // Every step from end to end, up and back down, with none skipped or stuck.
  const steps = Math.round(1.5 / data.controlStep);
  let at = 0;
  for (let i = 1; i <= steps; i++) expect((at = nextSetting(at, 1, 1.5))).toBeCloseTo(i * data.controlStep);
  for (let i = steps - 1; i >= 0; i--) expect((at = nextSetting(at, -1, 1.5))).toBeCloseTo(i * data.controlStep);
});

test('a setting between steps goes to the next one, and the percentage on show always changes', () => {
  expect(nextSetting(0.6137, 1, 1)).toBeCloseTo(0.65);
  expect(nextSetting(0.6137, -1, 1)).toBeCloseTo(0.6);
  // This one already shows as 65%.
  expect(nextSetting(0.6496, 1, 1)).toBeCloseTo(0.7);
  expect(nextSetting(0.6504, -1, 1)).toBeCloseTo(0.6);
});

test('the feedwater runs past full load and the other controls stop there', () => {
  for (const { label, most, move, read } of CONTROLS) {
    let p = runningPlant(0.9);
    for (let i = 0; i < 20; i++) p = press(p, move(1)).plant;
    expect(read(readPlant(p)), label).toBeCloseTo(label === 'Feedwater' ? plant.feedwaterMost : 1);
    expect(most, label).toBeCloseTo(label === 'Feedwater' ? plant.feedwaterMost : 1);
  }
});

test('the level controller is handed the feedwater, and lets go when it is worked by hand', () => {
  const feedwater = controlNamed('Feedwater');
  const auto = feedwater.auto!;
  let p = runningPlant(0.6);
  expect(auto.on(readPlant(p))).toBe(false);
  p = press(p, auto.press(readPlant(p))).plant;
  expect(auto.on(readPlant(p))).toBe(true);
  expect(auto.on(readPlant(press(p, feedwater.move(1)).plant))).toBe(false);
  p = press(p, auto.press(readPlant(p))).plant;
  expect(auto.on(readPlant(p))).toBe(false);
  expect(readPlant(p).feedwaterDemand).toBeCloseTo(0.6);
});

const PLANTS: [string, Plant][] = [
  ['a running plant', runningPlant(0.6)],
  ['a cold plant', coldPlant()],
  ['a tripped boiler', tripBoiler(runningPlant(0.6))],
  ['a tripped turbine', tripTurbine(runningPlant(0.6))],
];

describe.each(PLANTS)('with %s', (_, p) => {
  const now = readPlant(p);
  test.each(Object.entries<Switch>(SWITCHES))('%s asks first if it would stop or trip something, and only then', (_, item) => {
    const what = item.press(now);
    const { plant: after, reason } = press(p, what);
    const then = readPlant(after);
    const machines = Object.keys(now.running) as (keyof typeof now.running)[];
    const stops = machines.some((name) => now.running[name] && !then.running[name]);
    const trips = (then.boilerTripped && !now.boilerTripped) || (then.turbineTripped && !now.turbineTripped);
    expect(what.ask !== undefined).toBe(stops || trips);
    // A refused press changes nothing, and any other changes something.
    expect(after === p).toBe(reason !== undefined);
  });
});

test('a machine that broke down shows as stopped, and says why it will not start', () => {
  const p = breakDown(runningPlant(0.6), 'feedPumpA');
  const now = readPlant(p);
  expect(SWITCHES.feedPumpA.state(now)).toBe('Stopped');
  expect(press(p, SWITCHES.feedPumpA.press(now)).reason).toMatch(/won’t start/);
  // The standby pump starts from the board.
  const { plant: after } = press(p, SWITCHES.feedPumpB.press(now));
  expect(SWITCHES.feedPumpB.state(readPlant(after))).toBe('Running');
});

test('load goes from low to full and back from the board, with no trip', () => {
  const operator = new Operator(automatic(0.4));
  for (const load of [0.6, 0.8, 1, 0.8, 0.6, 0.4]) {
    // Air goes up before fuel and comes down after it.
    const air = Math.min(1, Math.round((load * 0.95) / data.controlStep) * data.controlStep);
    if (load > operator.now.loadDemand) operator.set('Air', air);
    operator.set('Fuel', load);
    operator.set('Air', air);
    operator.set('Load', load);
    operator.wait(60);
    expect(operator.now.boilerTripped || operator.now.turbineTripped).toBe(false);
    expect(operator.now.steamFlow).toBeCloseTo(load, 1);
  }
});

test.each([0.3, 0.6, 1])('from %s load, the boiler is tripped and relit from the board alone', (load) => {
  const operator = new Operator(automatic(load));
  operator.wait(5);
  operator.press('boiler');
  expect(operator.now.boilerTripped).toBe(true);
  expect(SWITCHES.boiler.label(operator.now)).toBe('Reset boiler');
  operator.wait(3);

  // Too early for any of these, and each says so.
  expect(operator.set('Fuel', 0.5)).toMatch(/tripped/);
  expect(operator.press('burnerA')).toMatch(/tripped/);
  expect(operator.press('feederA')).toMatch(/tripped/);

  expect(operator.press('boiler')).toBeUndefined();
  expect(SWITCHES.boiler.label(operator.now)).toBe('Trip boiler');
  operator.set('Air', 0.6);
  operator.wait(3);
  expect(SWITCHES.purge.state(operator.now)).toBe('Needed');
  expect(operator.press('purge')).toBeUndefined();
  expect(operator.press('feederA')).toMatch(/full purge/);
  operator.set('Fuel', 0.5);
  operator.wait(plant.purgeSeconds);
  expect(SWITCHES.purge.state(operator.now)).toBe('Done');
  // The bed is still hot, so it takes no burner.
  for (const step of ['feederA', 'feederB'] as const) {
    expect(operator.press(step)).toBeUndefined();
    operator.wait(2);
  }
  operator.wait(30);
  expect(SWITCHES.feederA.state(operator.now)).toBe('Running');
  expect(operator.now.furnaceHeat).toBeGreaterThan(0.4);
  expect(operator.now.boilerTripped || operator.now.turbineTripped).toBe(false);
});
