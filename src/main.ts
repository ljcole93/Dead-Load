import './ui/style.css';
import boardData from './data/board.json' with { type: 'json' };
import combat from './data/combat.json' with { type: 'json' };
import night from './data/night.json' with { type: 'json' };
import resolution from './data/resolution.json' with { type: 'json' };
import player from './data/player.json' with { type: 'json' };
import turbineHall from './data/turbine-hall.json' with { type: 'json' };
import { createNight } from './combat/night.ts';
import { NO_ALARMS, acknowledge, stepAlarms } from './sim/alarms.ts';
import { createSchedule, stepCasualties } from './sim/casualties.ts';
import { IDLE, type Job, WORKPLACES, dialNeedle, jobNow, jobsAt, letGo, startJob, stepJobs, wheelTurn } from './sim/jobs.ts';
import { readPlant, stepPlant } from './sim/plant.ts';
import { createBoard } from './ui/board.ts';
import { press } from './ui/boardActions.ts';
import { createFrameCounter, createJobPanel, createSliders, createStaminaBar, createUseButtons, createDeadSwitches, setUpFullScreen, setUpTestMenu, showLoadFailed } from './ui/controls.ts';
import { find } from './ui/find.ts';
import { createHandheld } from './ui/handheld.ts';
import { jobLabel, jobText } from './ui/jobText.ts';
import { blackOut, createTestPlant, sessionPlant, startingPlant } from './ui/testPlant.ts';
import { createTouch } from './ui/touch.ts';
import { SHUT, type Door, doorInReach, doorSolids, stepDoor } from './world/doors.ts';
import { STATION } from './world/layout.ts';
import { fadeLamps, lampsFor } from './world/light.ts';
import { reachTo } from './world/reach.ts';
import { FULL_RESOLUTION, stepResolution } from './world/resolution.ts';
import { createSound } from './world/sound.ts';
import { FULL_STAMINA } from './world/stamina.ts';
import { type Moving, createView } from './world/view.ts';
import { type Walker, look, move } from './world/walker.ts';
import { type Work, keepWorking, startWork, workplace, workplaces } from './world/work.ts';

const canvas = find<HTMLCanvasElement>('view');
// Add ?overhead to the address to see the station from above, and &level=4
// for the floor plan at that height.
const query = new URLSearchParams(location.search);
const overhead = query.has('overhead') ? Number(query.get('level') ?? 0) : undefined;
document.body.classList.toggle('overhead', overhead !== undefined);
const { DOORS, DOOR_SECONDS, FLOORS, SOLIDS, START } = STATION;
const BOARD = workplace('Board');
const PLACES = WORKPLACES.flatMap((name) => workplaces(name).map((at) => ({ name, at })));

const view = createView(canvas, overhead);
const touch = createTouch(canvas, find('stick'), find('knob'));
const settings = createSliders();
const sound = createSound();
const countFrame = createFrameCounter(find('fps'));
const showStamina = createStaminaBar(find('stamina'), find('staminaFill'));
setUpFullScreen(find<HTMLButtonElement>('fullscreen'));
const menu = find('testMenu');
setUpTestMenu(find('fps'), menu);
const stats = find('stats');
// Add ?sharp to the address to hold full resolution, for taking pictures.
const sharp = query.has('sharp');
let drawn = FULL_RESOLUTION;

let walker: Walker = { ...START, pitch: 0 };
/** Stands the player at x,z,height,turn,tilt. The turn and tilt are in degrees. */
function standAt(place: string): void {
  const [x, z, height = 0, turn = 0, tilt = 0] = place.split(',').map(Number);
  if (x === undefined || z === undefined) return;
  walker = { x, z, y: height, yaw: (turn * Math.PI) / 180, pitch: (tilt * Math.PI) / 180 };
}
// Add ?at= to the address to start somewhere else, for taking pictures.
standAt(query.get('at') ?? '');
// Used by scripts/look.ts to go from view to view.
Object.assign(window, { standAt, stir: view.stir });
// There are no dead until the test menu or ?dead=20 brings them, and &hunt has them know where the player is.
const deadSwitches = createDeadSwitches(Number(query.get('dead') ?? 0), query.has('hunt'), combat.horde.most);
/** How long a tick of the dead has been taking, in milliseconds. */
let deadTook = 0;
// The picture stays covered until the station is ready, and the night waits for it.
const cover = find('loading');
let ready = overhead !== undefined;
cover.hidden = ready;
let stamina = FULL_STAMINA;
let doors: Door[] = DOORS.map(() => SHUT);
/** Something close enough to use. */
interface InReach {
  /** What can be done there, each with its own button. */
  choices: { label: string; act: () => void }[];
  /** The machine or valve it is, if there is ever work to do at it. */
  place?: string;
}
let reached: InReach = { choices: [] };
let hands = IDLE;
/** Set while the player's hands are on a job. */
let work: Work | undefined;
/** Why the plant would not have the last job, said there until this time. */
let refusal: { place: string; reason: string; until: number } | undefined;
// The simulation moves in fixed ticks. This is time not yet given to it.
const TICK = 1 / night.ticksPerSecond;
let owed = 0;
// A session starts cold and dark. Add ?running to start with the plant lit and
// running instead, ?dark for a blackout, or &dark=0 for one with the batteries flat too.
const dark = query.get('dark');
let plant =
  dark !== null
    ? { ...blackOut(startingPlant()), battery: dark === '' ? 1 : Number(dark) }
    : query.has('running')
      ? startingPlant()
      : sessionPlant();
let lamps = lampsFor(readPlant(plant));
// The seed for what breaks down is chosen here, once. Add ?seed=7 to the address
// to have the same ones every time, or ?calm to start with random breakdowns off.
const seed = Number(query.get('seed') ?? Date.now());
let schedule = createSchedule(seed, plant);
const dead = createNight(seed);
/** What is seen to move, as the plant has it now. */
const moving = (): Moving => ({
  feedwaterValve: wheelTurn('feedwaterValve', plant),
  isolationValve: wheelTurn('isolationValve', plant),
  outOfStep: dialNeedle(plant, turbineHall.matchDial.fromSpeed),
  boilerDrain: wheelTurn('boilerDrain', plant),
  drumLevel: readPlant(plant).drumLevel,
});
let movingBefore = moving();
let alarms = NO_ALARMS;
let atBoard = false;
/** Ticks until the gauges are read again. */
let untilSample = 0;
const showHandheld = createHandheld(find('handheld'));
const board = createBoard(find('board'), find('fps'), {
  press(what) {
    const { plant: after, reason } = press(plant, what);
    plant = after;
    board.show(readPlant(plant), alarms);
    return reason;
  },
  acknowledge() {
    alarms = acknowledge(alarms);
    board.show(readPlant(plant), alarms);
  },
  leave: leaveBoard,
});
const breakdownsOn = createTestPlant(find('testPlant'), (action) => (plant = action(plant)), !query.has('calm'));

function openBoard(): void {
  atBoard = true;
  // A thumb still on the stick must not keep walking.
  touch.release();
  board.open();
  board.show(readPlant(plant), alarms);
}
/** The player taps to leave. Anything that reaches them there can call this too. */
function leaveBoard(): void {
  atBoard = false;
  board.close();
}
const showJob = createJobPanel(find('job'));
const showUse = createUseButtons(find('use'), (which) => reached.choices[which]?.act());

function refuse(place: string, reason: string | undefined): void {
  refusal = reason ? { place, reason, until: performance.now() + boardData.reasonSeconds * 1000 } : undefined;
}

function begin(job: Job): void {
  const started = startJob(hands, plant, job);
  ({ hands, plant } = started);
  if (hands.busy) work = startWork(walker, workplace(job.at));
  refuse(job.at, started.reason);
}

/** Whatever is there to use, the nearest if there are several. */
function inReach(): InReach {
  if (atBoard) return { choices: [] };
  const job = jobNow(hands);
  if (job) return { place: job.at, choices: [{ label: 'Let go', act: () => (hands = letGo(hands)) }] };
  const near: (InReach & { distance: number | undefined; at?: (typeof PLACES)[number]['at'] })[] = PLACES.map(({ name, at }) => ({
    distance: reachTo(walker, at, SOLIDS),
    at,
    place: name,
    choices: jobsAt(name, plant).map((job) => ({ label: jobLabel(hands, job), act: () => begin(job) })),
  }));
  near.push({ distance: reachTo(walker, BOARD, SOLIDS), choices: [{ label: 'Use board', act: openBoard }] });
  const door = doorInReach(walker, DOORS, doors, SOLIDS);
  // Nor can it be shut on one of the dead standing in it.
  if (door !== undefined && !(doors[door]!.open && dead.holds(DOORS[door]!))) {
    const { open } = doors[door]!;
    const act = (): void => {
      doors = doors.map((d, i) => (i === door ? { ...d, open: !open } : d));
    };
    near.push({ distance: reachTo(walker, DOORS[door]!, SOLIDS), choices: [{ label: open ? 'Shut door' : 'Open door', act }] });
  }
  const close = near.filter((n) => n.distance !== undefined).sort((a, b) => a.distance! - b.distance!);
  // A machine with nothing to do at it is still worth a look, but never hides something to use.
  const found: InReach & { at?: (typeof PLACES)[number]['at'] } = close.find((n) => n.choices.length > 0) ?? close[0] ?? { choices: [] };
  // Two breaker doors one over the other are reached from the same spot, so both are offered.
  const stacked = near.filter((n) => n !== found && n.distance !== undefined && n.at && n.at.minX === found.at?.minX && n.at.minZ === found.at.minZ && n.at.maxZ === found.at.maxZ);
  return { ...(found.place && { place: found.place }), choices: [found, ...stacked].flatMap((n) => n.choices) };
}
let last = performance.now();

/** Sets how many pixels are drawn. */
function size(): void {
  const full = Math.min(window.devicePixelRatio || 1, resolution.maxPixelRatio);
  view.resize(canvas.clientWidth, canvas.clientHeight, full * drawn.scale);
}
function resize(): void {
  touch.release();
  size();
}
window.addEventListener('resize', resize);
resize();

// A thumb that was down when the app was left must not keep walking.
document.addEventListener('visibilitychange', () => touch.release());
window.addEventListener('blur', () => touch.release());

function frame(now: number): void {
  if (!ready) {
    dead.count(deadSwitches.count);
    view.dead(dead.shown(0), dead.gaps);
    view.draw(walker, settings.fieldOfView, doors, moving(), 0);
    // There is no game to show without the station, so it stops here.
    if (view.state() === 'failed') return showLoadFailed();
    const built = sound.prepare();
    ready = built && view.state() === 'ready';
    cover.hidden = ready;
    last = now;
    requestAnimationFrame(frame);
    return;
  }
  const before = drawn.scale;
  if (!sharp) drawn = stepResolution(drawn, (now - last) / 1000);
  if (drawn.scale !== before) size();
  // Cap the gap so a slow frame can't throw the player across the room.
  const seconds = Math.min(Math.max(0, now - last) / 1000, 0.1);
  last = now;
  const { dx, dy } = touch.takeLook();
  walker = look(walker, dx, dy, settings.lookSpeed);
  // No sprinting with your hands on the job.
  const input = { stick: touch.stick(), sprint: touch.sprint() && !work };
  doors = doors.map((door) => stepDoor(door, seconds, DOOR_SECONDS));
  const solids = [...SOLIDS, ...doorSolids(DOORS, doors)];
  const rested = stamina.level;
  ({ walker, stamina } = move(walker, stamina, input, settings, seconds, solids, FLOORS));
  const sprinting = stamina.level < rested;
  const job = jobNow(hands);
  work = work && job && keepWorking(work, walker, workplace(job.at));
  if (!work) hands = letGo(hands);
  for (owed += seconds; owed >= TICK; owed -= TICK) {
    movingBefore = moving();
    const worked = stepJobs(hands, plant);
    hands = worked.hands;
    if (job && worked.reason) refuse(job.at, worked.reason);
    plant = worked.plant;
    // In the same order as scripts/operator.ts, so that both play by the same rules.
    if (breakdownsOn()) ({ schedule, plant } = stepCasualties(schedule, plant));
    plant = stepPlant(plant);
    const reading = readPlant(plant);
    alarms = stepAlarms(alarms, reading);
    const began = performance.now();
    dead.tick({ count: deadSwitches.count, hunting: deadSwitches.hunting, player: walker, sprinting, doors, readings: reading });
    deadTook += (performance.now() - began - deadTook) * 0.05;
    if (untilSample-- > 0) continue;
    untilSample = night.ticksPerSecond / boardData.samplesPerSecond - 1;
    const now = readPlant(plant);
    board.record(now);
    board.show(now, alarms);
    showHandheld(now, alarms);
  }
  // Drawn between the last two ticks, so the wheels and the needle turn smoothly.
  const newest = moving();
  const between = (from: number, step: number) => from + step * (owed / TICK);
  // The needle goes on round past the bottom rather than jumping back.
  const turned = newest.outOfStep - movingBefore.outOfStep;
  const shown: Moving = {
    feedwaterValve: between(movingBefore.feedwaterValve, newest.feedwaterValve - movingBefore.feedwaterValve),
    isolationValve: between(movingBefore.isolationValve, newest.isolationValve - movingBefore.isolationValve),
    outOfStep: between(movingBefore.outOfStep, turned - Math.round(turned)),
    boilerDrain: between(movingBefore.boilerDrain, newest.boilerDrain - movingBefore.boilerDrain),
    drumLevel: between(movingBefore.drumLevel, newest.drumLevel - movingBefore.drumLevel),
  };

  reached = inReach();
  showUse(reached.choices.map((choice) => choice.label));
  const { place } = reached;
  const refused = refusal && refusal.place === place && now < refusal.until ? refusal.reason : undefined;
  showJob(place === undefined ? undefined : jobText(place, hands, plant, refused));
  showStamina(stamina);
  view.tune(settings.brightness, settings.fogFar);
  view.dead(dead.shown(owed / TICK), dead.gaps);
  const reading = readPlant(plant);
  lamps = fadeLamps(lamps, lampsFor(reading), seconds);
  view.burn(lamps);
  view.watch(reading, seconds);
  sound.update(reading, alarms, { ...walker, y: walker.y + player.eyeHeight }, settings.sound, seconds);
  view.draw(walker, settings.fieldOfView, doors, shown, seconds);
  if (!menu.hidden) {
    const { calls, triangles } = view.counts();
    // Short, so that it stays on one line and off the buttons under the menu.
    const text = `${Math.round(drawn.scale * 100)}% size · ${calls} calls · ${triangles} triangles${dead.shown(0).length > 0 ? ` · dead ${deadTook.toFixed(1)} ms` : ''}`;
    if (stats.textContent !== text) stats.textContent = text;
  }
  countFrame(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Used by the scripts: where the dead are, and to stand them all in view.
Object.assign(window, {
  deadWalkers: () => dead.report(),
  gatherDead: () => dead.gather(walker, walker.yaw),
});
// Read by scripts/shot.ts to check the controls and count the drawing work.
Object.assign(window, { deadLoad: () => ({ ...walker, stamina: stamina.level, valve: wheelTurn('feedwaterValve', plant), drain: plant.boilerDrain, drumLevel: readPlant(plant).drumLevel, isolation: plant.isolationValve, outOfStep: plant.outOfStep, speed: plant.turbineSpeed, breaker: plant.breakerClosed, scale: drawn.scale, lamps, station: view.state(), sound: sound.state(), ...view.counts() }) });
