import { expect, test } from 'vitest';
import data from '../../src/data/jobs.json' with { type: 'json' };
import player from '../../src/data/player.json' with { type: 'json' };
import { breakDown, fix } from '../../src/sim/casualties.ts';
import { type Hands, IDLE, type Job, JOBS, jobsAt, letGo, lookAt, startJob, stepJobs, wheelTurn, WORKPLACES, workDone } from '../../src/sim/jobs.ts';
import { coldPlant, openBreaker, type Plant, readPlant, runningPlant, setFeedwater, setLevelControl, setLoad, startMachine, stepPlant, stopMachine } from '../../src/sim/plant.ts';
import { TICKS_PER_SECOND } from '../../src/sim/world.ts';
import { jobLabel, jobText } from '../../src/ui/jobText.ts';
import { blackOut, sessionPlant } from '../../src/ui/testPlant.ts';
import { buildLayout } from '../../src/world/layout.ts';
import { gapTo, reachTo } from '../../src/world/reach.ts';
import { type Walker, walk } from '../../src/world/walker.ts';
import { keepWorking, startWork, workplace } from '../../src/world/work.ts';
import map from './rooms.json' with { type: 'json' };

const PUMP_A = 'Feed pump A';
const PUMP_B = 'Feed pump B';
const CONTROLLER_A = 'Feed pump A controller';
const CONTROLLER_B = 'Feed pump B controller';
const BREAKER_A = 'Feed pump A breaker';
const BREAKER_B = 'Feed pump B breaker';
const VALVE = 'Feedwater valve';
const GENERATOR = 'Backup generator';
const ISOLATION = 'Steam isolation valve';
const BREAKER = 'Generator breaker';
const BOILER_HOUSE = ['Fuel feeder A', 'Fuel feeder B', 'ID fan controller', 'ID fan breaker', 'Primary air fan controller', 'Primary air fan breaker', 'Boiler drain'];
/** The drives and breakers of the two newer fans and of the feeders. */
const NEWER = ['Secondary air fan', 'FGR fan', 'Fuel feeder A', 'Fuel feeder B'].flatMap((name) => [`${name} controller`, `${name} breaker`]);
/** Places that only show something. The feeders do too, and are listed above. */
const READ_ONLY = [PUMP_A, PUMP_B, 'ID fan', 'Primary air fan', 'Secondary air fan', 'FGR fan', 'Sight glass', 'Level gauge'];

const job = (id: string): Job => JOBS.find((j) => j.id === id)!;
const labels = (place: string, p: Plant): string[] => jobsAt(place, p).map((j) => j.label);

interface Scene {
  hands: Hands;
  plant: Plant;
}
/** Starts a job, which the plant has to allow. */
function begin(plant: Plant, id: string, hands = IDLE): Scene {
  const started = startJob(hands, plant, job(id));
  expect(started.reason, id).toBeUndefined();
  return { hands: started.hands, plant };
}
/** Time passing, with the work and the plant both going on. */
function pass({ hands, plant }: Scene, ticks: number): Scene {
  for (let i = 0; i < ticks; i++) {
    ({ hands, plant } = stepJobs(hands, plant));
    plant = stepPlant(plant);
  }
  return { hands, plant };
}
/** Does a whole job, which takes as long as the data says and not a tick less. */
function finish(plant: Plant, id: string): Plant {
  const nearly = pass(begin(plant, id), job(id).ticks - 1);
  expect(nearly.hands.busy, id).toBe(id);
  const done = pass(nearly, 1);
  expect(done.hands, id).toEqual(IDLE);
  return done.plant;
}

test('every job is at a place on the map and is for something in the plant', () => {
  const { running, broken } = coldPlant();
  for (const { at, does, what, seconds } of data.jobs) {
    expect(workplace(at), at).toBeDefined();
    const things = does === 'start' || does === 'stop' ? running : does === 'fix' ? broken : does === 'reset' ? coldPlant().motorBreakerTripped : does === 'remote' ? coldPlant().inLocal : { feedwaterValve: 0, isolationValve: 0, boilerDrain: 0, breaker: 0 };
    expect(Object.keys(things), `${does} ${what}`).toContain(what);
    // Closing the breaker is all in the timing, so it is the one job done at a touch.
    if (does === 'connect') expect(seconds).toBe(0);
    else expect(seconds).toBeGreaterThanOrEqual(1);
    expect(seconds).toBeLessThan(15);
  }
  expect(new Set(JOBS.map((j) => j.id)).size).toBe(JOBS.length);
  expect(WORKPLACES).toEqual([CONTROLLER_A, BREAKER_A, CONTROLLER_B, BREAKER_B, VALVE, GENERATOR, ISOLATION, BREAKER, ...BOILER_HOUSE, ...NEWER, ...READ_ONLY]);
});

test('nothing is started or stopped at a machine: drives have both', () => {
  const plants = [runningPlant(0.6), coldPlant(), breakDown(runningPlant(0.6), 'feedPumpA'), blackOut(runningPlant(0.6))];
  for (const p of plants) {
    for (const machine of [PUMP_A, PUMP_B, 'ID fan', 'Primary air fan', 'Secondary air fan', 'FGR fan']) expect(labels(machine, p)).toEqual([]);
    for (const feeder of ['Fuel feeder A', 'Fuel feeder B']) expect(labels(feeder, p).filter((label) => /^(Start|Stop) /.test(label))).toEqual([]);
  }
  for (const [at, what] of [[CONTROLLER_A, 'pump A'], [CONTROLLER_B, 'pump B'], ['ID fan controller', 'fan'], ['Primary air fan controller', 'fan'], ['Secondary air fan controller', 'secondary fan'], ['FGR fan controller', 'FGR fan'], ['Fuel feeder A controller', 'feeder A'], ['Fuel feeder B controller', 'feeder B']] as const) {
    expect(labels(at, runningPlant(0.6))).toEqual([at === CONTROLLER_B ? `Start ${what}` : `Stop ${what}`]);
    expect(labels(at, coldPlant())).toEqual([`Start ${what}`]);
  }
  expect(jobsAt(CONTROLLER_A, coldPlant())[0]!.whyNot(coldPlant())).toMatch(/no power/);
});

test('with nothing wrong, the jobs are to start the standby pump, shut the steam off, stop a feeder or open the drain', () => {
  const steady = runningPlant(0.6);
  expect(WORKPLACES.flatMap((place) => labels(place, steady))).toEqual(['Stop pump A', 'Start pump B', 'Close valve', 'Stop fan', 'Stop fan', 'Open drain', 'Stop secondary fan', 'Stop FGR fan', 'Stop feeder A', 'Stop feeder B']);
  const said = (place: string) => lookAt(place, steady);
  expect(WORKPLACES.map((place) => [place, said(place)]).filter(([, words]) => words !== 'Running')).toEqual([
    [CONTROLLER_B, 'Stopped'], [BREAKER_B, 'Stopped'], [VALVE, '60%, set from the board'], [ISOLATION, 'Open'], [BREAKER, 'Closed'], ['Boiler drain', 'Shut'], [PUMP_B, 'Stopped'], ['Sight glass', 'Drum level 50%'], ['Level gauge', 'Drum level 50%'],
  ]);
});

test('a tripped pump: start the standby by hand, then reset the first one to be the next standby', () => {
  for (const [struck, standby, letters] of [['feedPumpA', 'feedPumpB', 'AB'], ['feedPumpB', 'feedPumpA', 'BA']] as const) {
    const [here, there] = [`Feed pump ${letters[0]}`, `Feed pump ${letters[1]}`];
    let p = breakDown(startMachine(stopMachine(runningPlant(0.6), 'feedPumpA'), struck), struck);
    expect(readPlant(p).feedwaterFlow).toBe(0);
    // It is offered nothing but its reset until it is reset, and nothing at the pump.
    const controller = `${here} controller`;
    expect(lookAt(here, p)).toBe('Stopped');
    expect(labels(here, p)).toEqual([]);
    expect(startJob(IDLE, p, job(`start ${struck}`)).reason).toBe('It won’t start.');
    expect(labels(controller, p)).toEqual([`Reset pump ${letters[0]}`]);
    p = finish(p, `start ${standby}`);
    expect(readPlant(p).feedwaterFlow).toBeGreaterThan(0.5);
    expect(labels(`${there} controller`, p)).toEqual([`Stop pump ${letters[1]}`, 'Switch to REMOTE']);
    p = finish(p, `fix ${struck}`);
    // A reset pump waits to be started, and takes over when the other one trips.
    expect(readPlant(p).running[struck]).toBe(false);
    expect(labels(controller, p)).toEqual([`Start pump ${letters[0]}`]);
    p = finish(breakDown(p, standby), `start ${struck}`);
    expect(readPlant(p).feedwaterFlow).toBeGreaterThan(0.5);
  }
});

test('freeing the stuck valve hands it back to the board', () => {
  const stuck = setFeedwater(breakDown(runningPlant(0.6), 'feedwaterValve'), 0.8);
  expect(labels(VALVE, stuck)).toEqual(['Free valve', 'Open valve', 'Close valve']);
  expect(lookAt(VALVE, stuck)).toBe('Stuck at 36%');
  const freed = finish(stuck, 'fix feedwaterValve');
  expect(labels(VALVE, freed)).toEqual([]);
  const settled = pass({ hands: IDLE, plant: freed }, 10 * TICKS_PER_SECOND).plant;
  expect(readPlant(settled).feedwaterFlow).toBeCloseTo(0.8);
  expect(lookAt(VALVE, settled)).toBe('80%, set from the board');
});

test('a stuck valve turns by hand, and stays where the hands leave it', () => {
  const stuck = breakDown(runningPlant(0.6), 'feedwaterValve');
  const flow = (scene: Scene): number => readPlant(scene.plant).feedwaterFlow;
  // It tells while it turns, and not only at the end.
  const opening = begin(stuck, 'open feedwaterValve');
  const flows = [0, 1, 2, 3].map((seconds) => flow(pass(opening, seconds * TICKS_PER_SECOND)));
  flows.slice(1).forEach((now, i) => expect(now).toBeGreaterThan(flows[i]! + 0.03));
  const turned = pass(opening, 2 * TICKS_PER_SECOND);
  const left = { ...turned, hands: letGo(turned.hands) };
  expect(flow(pass(left, 200))).toBe(flow(left));
  expect(lookAt(VALVE, left.plant)).toMatch(/^Stuck at/);
  // The hands come off by themselves at either end.
  for (const [id, end, only] of [['open feedwaterValve', 1, 'Close valve'], ['close feedwaterValve', 0, 'Open valve']] as const) {
    const done = pass(begin(left.plant, id), job(id).ticks + 2);
    expect(done.hands).toEqual(IDLE);
    expect(wheelTurn('feedwaterValve', done.plant)).toBe(end);
    expect(labels(VALVE, done.plant)).toEqual(['Free valve', only]);
  }
});

test('leave a job halfway, come back and finish from there', () => {
  const stuck = breakDown(runningPlant(0.6), 'feedwaterValve');
  const freeing = job('fix feedwaterValve');
  let scene = pass(begin(stuck, freeing.id), freeing.ticks / 2);
  expect(workDone(scene.hands, freeing)).toBe(0.5);
  scene = pass({ ...scene, hands: letGo(scene.hands) }, 500);
  expect(workDone(scene.hands, freeing)).toBe(0.5);
  expect(jobLabel(scene.hands, freeing)).toBe('Free valve (50%)');
  // Turning the wheel in between doesn't undo any of it, and nor does a save.
  scene = pass(begin(scene.plant, 'open feedwaterValve', scene.hands), 20);
  scene = JSON.parse(JSON.stringify({ ...scene, hands: letGo(scene.hands) })) as Scene;
  scene = pass(begin(scene.plant, freeing.id, scene.hands), freeing.ticks / 2);
  expect(scene.hands).toEqual(IDLE);
  expect(scene.plant.broken.feedwaterValve).toBe(false);
});

test('a half-done job is forgotten once there is no point to it', () => {
  const tripped = breakDown(runningPlant(0.6), 'feedPumpA');
  const half = pass(begin(tripped, 'fix feedPumpA'), 40);
  // Put right some other way while the hands are still on it.
  const after = pass({ ...half, plant: fix(half.plant, 'feedPumpA') }, 1);
  expect(after.hands).toEqual(IDLE);
  const starting = pass(begin(after.plant, 'start feedPumpB'), 20);
  expect(pass({ ...starting, plant: startMachine(starting.plant, 'feedPumpB') }, 1).hands).toEqual(IDLE);
  // The next trip takes the whole job again.
  finish(breakDown(startMachine(after.plant, 'feedPumpA'), 'feedPumpA'), 'fix feedPumpA');
});

test('a job the plant refuses says why, before it starts or partway through', () => {
  const dark = coldPlant();
  const refused = startJob(IDLE, dark, job('start feedPumpA'));
  expect(refused.hands).toBe(IDLE);
  expect(refused.reason).toMatch(/no power/);
  expect(jobText(CONTROLLER_A, IDLE, dark, refused.reason)).toEqual({ title: CONTROLLER_A, words: refused.reason, bar: undefined, full: undefined });

  const half = pass(begin(runningPlant(0.6), 'start feedPumpB'), 20);
  const stopped = stepJobs(half.hands, dark);
  expect(stopped.reason).toMatch(/no power/);
  expect(stopped.hands.busy).toBeUndefined();
  expect(stopped.plant).toBe(dark);
  // Putting things right never takes power.
  let p = dark;
  for (const what of ['feedPumpA', 'feedPumpB', 'feedwaterValve'] as const) p = finish(breakDown(p, what), `fix ${what}`);
  expect(p.broken).toEqual(dark.broken);
});

test('in a blackout, only the backup generator starts, and it brings the power back', () => {
  let p = pass({ hands: IDLE, plant: blackOut(setLevelControl(runningPlant(0.6), true)) }, 1).plant;
  expect(readPlant(p)).toMatchObject({ stationPowered: false, boilerTripped: true, breakerClosed: false });
  expect(Object.values(p.running)).not.toContain(true);
  // Nobody has to hurry: it starts long after the batteries have gone flat.
  p = pass({ hands: IDLE, plant: p }, 600 * TICKS_PER_SECOND).plant;
  expect(readPlant(p).gaugesLive).toBe(false);
  for (const pump of ['feedPumpA', 'feedPumpB']) expect(startJob(IDLE, p, job(`start ${pump}`)).reason).toMatch(/backup generator/);
  expect(labels(GENERATOR, p)).toEqual(['Start generator']);
  expect(lookAt(GENERATOR, p)).toBe('Stopped');
  p = finish(p, 'start backupGenerator');
  expect(readPlant(p)).toMatchObject({ stationPowered: true, gaugesLive: true });
  expect(lookAt(GENERATOR, p)).toBe('Running');
  expect(labels(GENERATOR, p)).toEqual([]);
  // The rest waits to be started again, which now works.
  expect(Object.entries(p.running).filter(([, on]) => on)).toEqual([['backupGenerator', true]]);
  p = finish(p, 'start feedPumpA');
  expect(readPlant(p).running.feedPumpA).toBe(true);
});

test('the panel shows how far a job has got, and how far open the valve is', () => {
  const stuck = breakDown(runningPlant(0.6), 'feedwaterValve');
  expect(jobText(VALVE, IDLE, stuck)).toEqual({ title: VALVE, words: 'Stuck at 36%', bar: expect.closeTo(0.24), full: expect.closeTo(2 / 3) });
  const freeing = pass(begin(stuck, 'fix feedwaterValve'), job('fix feedwaterValve').ticks / 4);
  expect(jobText(VALVE, freeing.hands, freeing.plant)).toEqual({ title: 'Free valve', words: '25% done', bar: 0.25 });
  const turning = pass(begin(stuck, 'open feedwaterValve'), 40);
  expect(jobText(VALVE, turning.hands, turning.plant)).toMatchObject({ title: VALVE, words: expect.stringMatching(/^Stuck at 6\d%$/) });
  expect(jobText(PUMP_B, IDLE, stuck)).toEqual({ title: PUMP_B, words: 'Stopped' });
});

test('hands on the job half a minute after it strikes still save the plant at every load', () => {
  for (const load of [0.3, 0.6, 1]) {
    for (const [what, id] of [['feedPumpA', 'start feedPumpB'], ['feedwaterValve', 'fix feedwaterValve']] as const) {
      const late = pass({ hands: IDLE, plant: breakDown(setLevelControl(runningPlant(load), true), what) }, 30 * TICKS_PER_SECOND).plant;
      let plant = finish(late, id);
      for (let i = 0; i < 600 * TICKS_PER_SECOND; i++) {
        plant = stepPlant(plant);
        expect(plant.boilerTripped || plant.turbineTripped).toBe(false);
      }
      expect(readPlant(plant).drumLevel).toBeCloseTo(0.5, 1);
    }
  }
});

test('a session starts cold and dark, with the steam isolation valve shut', () => {
  const start = sessionPlant();
  expect(readPlant(start)).toMatchObject({ stationPowered: false, fireLit: false, breakerClosed: false, isolationValve: 0, batteryCharge: 1 });
  expect(lookAt(ISOLATION, start)).toBe('Shut');
  expect(labels(ISOLATION, start)).toEqual(['Open valve']);
  expect(jobText(ISOLATION, IDLE, start)).toEqual({ title: ISOLATION, words: 'Shut', bar: 0, full: undefined });
  const opened = pass(begin(start, 'open isolationValve'), job('open isolationValve').ticks + 2);
  expect(opened.hands).toEqual(IDLE);
  const open = opened.plant;
  expect(readPlant(open).isolationValve).toBe(1);
  expect(labels(ISOLATION, open)).toEqual(['Close valve']);
});

test('the breaker is closed at a touch, in step or not', () => {
  const close = job('connect breaker');
  // No supply to match: refused, and nothing changes.
  const refused = startJob(IDLE, sessionPlant(), close);
  expect(refused.reason).toMatch(/backup generator/);
  expect(refused.plant.turbineTripped).toBe(false);
  // Spinning beside the backup generator's supply.
  let p = setLoad(startMachine(openBreaker(runningPlant(0.1)), 'backupGenerator'), 0.2);
  p = pass({ hands: IDLE, plant: p }, 20 * TICKS_PER_SECOND).plant;
  expect(lookAt(BREAKER, p)).toMatch(/^Open\. Turbine at 10\d% speed$/);
  expect(labels(BREAKER, p)).toEqual(['Close breaker']);
  const at = (turn: number): Plant => {
    let now = p;
    for (let i = 0; i < 600 && Math.abs(Math.abs(now.outOfStep) - turn) > 0.02; i++) now = stepPlant(now);
    return now;
  };
  const good = startJob(IDLE, at(0), close);
  expect(good.hands).toEqual(IDLE);
  expect(good.plant).toMatchObject({ breakerClosed: true, turbineTripped: false });
  expect(lookAt(BREAKER, good.plant)).toBe('Closed');
  expect(labels(BREAKER, good.plant)).toEqual([]);
  const bad = startJob(IDLE, at(0.5), close);
  expect(bad.plant).toMatchObject({ breakerClosed: false, turbineTripped: true });
  expect(lookAt(BREAKER, bad.plant)).toBe('Open. The turbine has tripped');
  expect(startJob(IDLE, bad.plant, close).reason).toMatch(/Reset it first/);
});

// The rest is about standing at the job. It uses the two small test rooms, so it
// doesn't move with the station.
const { SOLIDS, VALVE: HERE } = buildLayout(map);

const WEST = Math.PI / 2;
const EAST = -Math.PI / 2;
const at = (x: number, z: number, yaw: number, y = 0): Walker => ({ x, y, z, yaw, pitch: 0 });
const front = at(HERE.maxX + 0.8, HERE.at.z, WEST);

test('Use reaches the valve only close up and facing it', () => {
  expect(reachTo(front, HERE, SOLIDS)).toBeDefined();
  expect(reachTo({ ...front, yaw: EAST }, HERE, SOLIDS)).toBeUndefined();
  expect(reachTo({ ...front, x: HERE.maxX + 2.5 }, HERE, SOLIDS)).toBeUndefined();
  expect(reachTo({ ...front, y: 2.5 }, HERE, SOLIDS)).toBeUndefined();
});

test('the valve cannot be walked through', () => {
  let walker = front;
  for (let i = 0; i < 120; i++) walker = walk(walker, { right: 0, forward: 1 }, 5, 1 / 60, SOLIDS);
  expect(gapTo(walker, HERE)).toBeCloseTo(player.radius);
});

test('looking around keeps working, walking away stops it', () => {
  let work = startWork(front, HERE);
  expect(keepWorking(work, { ...front, yaw: EAST }, HERE)).toBeDefined();
  // A small shuffle is not walking away.
  expect(keepWorking(work, { ...front, x: front.x + 0.2 }, HERE)).toBeDefined();
  expect(keepWorking(work, { ...front, x: front.x + 0.6 }, HERE)).toBeUndefined();
  // Stepping closer and then back counts from the closest point.
  work = keepWorking(work, { ...front, x: front.x - 0.4 }, HERE)!;
  expect(keepWorking(work, { ...front, x: front.x + 0.2 }, HERE)).toBeUndefined();
});
