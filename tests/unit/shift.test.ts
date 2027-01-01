// A whole shift, played as a player would: the board's own buttons, and every
// job out in the plant done by hand. Nothing here skips ahead as the test menu
// can.
import { expect, test } from 'vitest';
import plantData from '../../src/data/plant.json' with { type: 'json' };
import { createSchedule, EQUIPMENT, type Schedule, stepCasualties } from '../../src/sim/casualties.ts';
import { IDLE, jobsAt, startJob, stepJobs } from '../../src/sim/jobs.ts';
import { coldPlant, type Equipment, type Plant, readPlant, stepPlant, turnIsolationValve } from '../../src/sim/plant.ts';
import { TICKS_PER_SECOND } from '../../src/sim/world.ts';
import { CONTROLS, press, type Switch, SWITCHES } from '../../src/ui/boardActions.ts';

/** From the board to the farthest machine that can break is about 16 seconds. */
const WALK_SECONDS = 20;

function shift() {
  // As a session starts: cold, dark and stopped, with the steam isolation valve shut.
  let plant: Plant = turnIsolationValve(coldPlant(), 0);
  let hands = IDLE;
  let schedule: Schedule | undefined;
  /** The casualty clock is held while one is being put right, so that the next waits its turn. */
  let held = false;
  const struck: Equipment[] = [];
  const trips: string[] = [];
  const now = () => readPlant(plant);

  function tick(): void {
    const before = now();
    const worked = stepJobs(hands, plant);
    ({ hands, plant } = worked);
    if (schedule && !held) {
      const next = stepCasualties(schedule, plant);
      struck.push(...EQUIPMENT.filter((e) => next.plant.broken[e] && !plant.broken[e]));
      ({ schedule, plant } = next);
    }
    plant = stepPlant(plant);
    if (now().boilerTripped && !before.boilerTripped) trips.push('boiler');
    if (now().turbineTripped && !before.turbineTripped) trips.push('turbine');
  }
  function wait(seconds: number): void {
    for (let i = 0; i < seconds * TICKS_PER_SECOND; i++) tick();
  }
  function waitUntil(what: string, true_: () => boolean, seconds = 300): void {
    for (let i = 0; i < seconds * TICKS_PER_SECOND; i++) {
      if (true_()) return;
      tick();
    }
    throw new Error(`Never ${what}: ${JSON.stringify(now())}`);
  }

  /** Does the job with these words on its button, and stays until it is done. */
  function job(place: string, label: string): void {
    const found = jobsAt(place, plant).find((j) => j.label === label);
    if (!found) throw new Error(`There is no "${label}" at the ${place}`);
    const started = startJob(hands, plant, found);
    expect(started.reason, label).toBeUndefined();
    ({ hands, plant } = started);
    waitUntil(`finished "${label}"`, () => hands.busy === undefined);
  }
  /** Presses one of the board's buttons, which the plant must not refuse. */
  function button(item: Switch): void {
    const pressed = press(plant, item.press(now()));
    expect(pressed.reason, item.label(now())).toBeUndefined();
    plant = pressed.plant;
  }
  /** Holds a control's button down until it reads this. */
  function set(label: 'Load' | 'Fuel' | 'Air' | 'Feedwater', to: number): void {
    const control = CONTROLS.find((c) => c.label === label)!;
    for (let i = 0; i < 40 && Math.abs(control.read(now()) - to) > 0.001; i++) {
      plant = press(plant, control.move(to > control.read(now()) ? 1 : -1)).plant;
    }
    expect(control.read(now()), label).toBeCloseTo(to);
  }
  function auto(): void {
    const control = CONTROLS.find((c) => c.auto)!.auto!;
    if (!control.on(now())) plant = press(plant, control.press(now())).plant;
  }

  /** Every fan that isn't running, the ID fan first. */
  function startFans(): void {
    for (const fan of ['idFan', 'primaryAirFan', 'secondaryAirFan', 'fgrFan'] as const) {
      if (!now().running[fan]) button(SWITCHES[fan]);
    }
  }
  function lightTheBoiler(): void {
    set('Air', 0.6);
    waitUntil('got air', () => now().airFlow > 0.55);
    button(SWITCHES.purge);
    waitUntil('purged', () => now().purgeProgress === 1);
    set('Fuel', 0.5);
    if (now().bedTemp < plantData.woodLights) {
      for (const item of [SWITCHES.oilPump, SWITCHES.burnerA, SWITCHES.burnerB]) {
        if (!item.on(now())) button(item);
      }
      waitUntil('had a hot bed', () => now().bedTemp >= plantData.woodLights);
    }
    button(SWITCHES.feederA);
    button(SWITCHES.feederB);
  }
  /** Times the matching needle and throws the breaker on the turbine floor. */
  function connect(): void {
    waitUntil('had steam', () => now().steamPressure > 0.7);
    set('Load', 0.2);
    waitUntil('matched', () => Math.abs(now().turbineSpeed - 1) < 0.03 && Math.abs(now().outOfStep) < 0.05);
    job('Generator breaker', 'Close breaker');
    expect(now().breakerClosed).toBe(true);
  }
  /** Up to the load it is run at, fuel and air going with it. */
  function raiseLoad(): void {
    for (const load of [0.3, 0.4, 0.5, 0.6]) {
      set('Air', load);
      set('Fuel', load);
      set('Load', load);
      set('Feedwater', load);
      wait(20);
    }
    auto();
    wait(60);
  }

  function coldStart(): void {
    job('Backup generator', 'Start generator');
    job('Steam isolation valve', 'Open valve');
    startFans();
    button(SWITCHES.feedPumpA);
    button(SWITCHES.conveyor);
    set('Feedwater', 0);
    lightTheBoiler();
    connect();
    raiseLoad();
  }

  /** Walks out to what has broken and puts it right. */
  function putRight(what: Equipment): void {
    const side = what.endsWith('B') ? 'B' : 'A';
    if (what === 'feedPumpA' || what === 'feedPumpB') {
      // The standby first, as the drum is falling.
      const other = side === 'A' ? 'B' : 'A';
      wait(WALK_SECONDS);
      job(`Feed pump ${other} controller`, `Start pump ${other}`);
      job(`Feed pump ${side} controller`, `Reset pump ${side}`);
    } else if (what === 'feedwaterValve') {
      wait(WALK_SECONDS);
      job('Feedwater valve', 'Free valve');
    } else if (what === 'chuteA' || what === 'chuteB') {
      wait(WALK_SECONDS);
      // Stopped at the board, cleared at the feeder, and started again at the board.
      const feeder = side === 'A' ? SWITCHES.feederA : SWITCHES.feederB;
      button(feeder);
      wait(WALK_SECONDS);
      job(`Fuel feeder ${side}`, `Clear chute ${side}`);
      wait(WALK_SECONDS);
      button(feeder);
    } else if (what === 'feederA' || what === 'feederB' || what === 'secondaryAirFan' || what === 'fgrFan') {
      // Nothing trips: reset it at its drive, start it there and give it back to the board.
      const [at, thing] = what === 'secondaryAirFan' ? ['Secondary air fan', 'secondary fan'] : what === 'fgrFan' ? ['FGR fan', 'FGR fan'] : [`Fuel feeder ${side}`, `feeder ${side}`];
      wait(WALK_SECONDS);
      for (const label of [`Reset ${thing}`, `Start ${thing}`, 'Switch to REMOTE']) job(`${at} controller`, label);
    } else {
      const fan = what === 'primaryAirFan' ? 'Primary air fan' : 'ID fan';
      expect(now()).toMatchObject({ boilerTripped: true, fireLit: false });
      // Nothing to feed the turbine or the drum with until the fire is back.
      set('Load', 0.2);
      set('Feedwater', 0.2);
      wait(WALK_SECONDS);
      job(`${fan} controller`, 'Reset fan');
      job(`${fan} controller`, 'Start fan');
      wait(WALK_SECONDS);
      startFans();
      button(SWITCHES.boiler);
      lightTheBoiler();
      waitUntil('had steam again', () => now().steamPressure > 0.8);
      raiseLoad();
    }
    expect(plant.broken[what], what).toBe(false);
  }

  return {
    now,
    wait,
    waitUntil,
    coldStart,
    putRight,
    button,
    set,
    lightTheBoiler,
    connect,
    raiseLoad,
    struck,
    trips,
    startBreakdowns(seed: number): void {
      schedule = createSchedule(seed, plant);
    },
    holdBreakdowns(on: boolean): void {
      held = on;
    },
  };
}

test('a whole shift: from cold, run, all four casualties fixed by hand, tripped and brought back', () => {
  const s = shift();
  s.coldStart();
  expect(s.now().townPower).toBeGreaterThan(0.4);
  expect(s.trips).toEqual([]);

  // The four casualties, with a feeder's motor as one way its fuel stops, and the two fans that trip nothing on their own.
  const kind = (e: Equipment): string => e.replace(/[AB]$/, '').replace(/^feeder$/, 'chute').replace(/^(primaryAir|id)Fan$/, 'fan').replace(/^(secondaryAir|fgr)Fan$/, 'air');
  const seen = new Set<string>();
  s.startBreakdowns(6);
  for (let count = 0; ['feedPump', 'feedwaterValve', 'chute', 'fan'].some((wanted) => !seen.has(wanted)); count++) {
    expect(count, `only saw ${[...seen].join()}`).toBeLessThan(20);
    const before = s.struck.length;
    const tripsBefore = s.trips.length;
    s.waitUntil('had a casualty', () => s.struck.length > before);
    const what = s.struck.at(-1)!;
    s.holdBreakdowns(true);
    s.putRight(what);
    seen.add(kind(what));
    // Only a fan trips the boiler before anyone can get to it.
    expect(s.trips.slice(tripsBefore), what).toEqual(kind(what) === 'fan' ? ['boiler'] : []);
    s.holdBreakdowns(false);
  }
  s.holdBreakdowns(true);
  s.wait(120);
  expect(s.now().drumLevel).toBeCloseTo(0.5, 1);
  expect(s.now().steamPressure).toBeCloseTo(1, 1);

  // Trip it from the board, and bring it back.
  s.button(SWITCHES.boiler);
  s.set('Load', 0);
  s.button(SWITCHES.turbine);
  s.wait(30);
  expect(s.now()).toMatchObject({ fireLit: false, breakerClosed: false, townPower: 0 });
  s.set('Feedwater', 0);
  s.button(SWITCHES.boiler);
  s.lightTheBoiler();
  s.waitUntil('could reset the turbine', () => s.now().drumLevel < 0.85 && s.now().turbineSpeed < 1.05);
  s.button(SWITCHES.turbine);
  s.connect();
  s.raiseLoad();
  expect(s.now().townPower).toBeGreaterThan(0.4);
});
