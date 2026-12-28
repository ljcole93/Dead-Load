import './ui/style.css';
import boardData from './data/board.json' with { type: 'json' };
import night from './data/night.json' with { type: 'json' };
import resolution from './data/resolution.json' with { type: 'json' };
import { NO_ALARMS, acknowledge, stepAlarms } from './sim/alarms.ts';
import { readPlant, stepPlant } from './sim/plant.ts';
import { SHUT_VALVE, startTurning, stepValve, stopTurning, valvePosition } from './sim/valve.ts';
import { createBoard } from './ui/board.ts';
import { press } from './ui/boardActions.ts';
import { createFrameCounter, createLookSwitches, createSliders, createStaminaBar, createUseButton, createValveGauge, setUpFullScreen, setUpTestMenu } from './ui/controls.ts';
import { find } from './ui/find.ts';
import { createHandheld } from './ui/handheld.ts';
import { createTestPlant, startingPlant } from './ui/testPlant.ts';
import { createTouch } from './ui/touch.ts';
import { SHUT, type Door, doorInReach, doorSolids, stepDoor } from './world/doors.ts';
import { STATION } from './world/layout.ts';
import { reachTo } from './world/reach.ts';
import { FULL_RESOLUTION, stepResolution } from './world/resolution.ts';
import { FULL_STAMINA } from './world/stamina.ts';
import { createView } from './world/view.ts';
import { type Walker, look, move } from './world/walker.ts';
import { type Work, keepWorking, startWork } from './world/work.ts';

const canvas = find<HTMLCanvasElement>('view');
// Add ?overhead to the address to see the station from above, and &level=4
// for the floor plan at that height.
const query = new URLSearchParams(location.search);
const overhead = query.has('overhead') ? Number(query.get('level') ?? 0) : undefined;
document.body.classList.toggle('overhead', overhead !== undefined);
const { DOORS, DOOR_SECONDS, EQUIPMENT, FLOORS, SOLIDS, START, VALVE } = STATION;
const BOARD = EQUIPMENT.find((e) => e.name === 'Board')!;

const view = createView(canvas, overhead);
const touch = createTouch(canvas, find('stick'), find('knob'));
const settings = createSliders();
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
// Add ?at=x,z,height,turn,tilt to stand somewhere else, for taking pictures.
// The turn and tilt are in degrees.
const [atX, atZ, atHeight, atTurn, atTilt] = (query.get('at') ?? '').split(',').map(Number);
if (atX !== undefined && atZ !== undefined) {
  walker = { x: atX, z: atZ, y: atHeight ?? 0, yaw: ((atTurn ?? 0) * Math.PI) / 180, pitch: ((atTilt ?? 0) * Math.PI) / 180 };
}
// The new look and its zombies are switched in the test menu, or with ?new and ?zombies.
const looks = createLookSwitches(query.has('new'), query.has('zombies'));
// Add ?dark to see the new look with its lamps out.
if (query.has('dark')) view.power(0);
let stamina = FULL_STAMINA;
let doors: Door[] = DOORS.map(() => SHUT);
/** What the Use button would work: a door by its number, the valve or the board. */
type Usable = number | 'valve' | 'board';
let reachable: Usable | undefined;
let valve = SHUT_VALVE;
let valveBefore = valve;
/** Set while the player's hands are on the valve. */
let work: Work | undefined;
// The simulation moves in fixed ticks. This is time not yet given to it.
const TICK = 1 / night.ticksPerSecond;
let owed = 0;
let plant = startingPlant();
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
createTestPlant(find('testPlant'), (action) => (plant = action(plant)));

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
const showValve = createValveGauge(find('valve'), find('valveLabel'), find('valveFill'));
const showUse = createUseButton(find<HTMLButtonElement>('use'), () => {
  if (reachable === 'valve') {
    valve = startTurning(valve);
    work = startWork(walker, VALVE);
    reachable = undefined;
  } else if (reachable === 'board') {
    openBoard();
  } else if (reachable !== undefined) {
    doors = doors.map((door, i) => (i === reachable ? { ...door, open: !door.open } : door));
  }
});

/** Whatever the Use button would work, the nearest if there are several. */
function inReach(): Usable | undefined {
  const door = doorInReach(walker, DOORS, doors, SOLIDS);
  let nearest: Usable | undefined = door;
  let distance = door === undefined ? Infinity : reachTo(walker, DOORS[door]!, SOLIDS)!;
  for (const [name, at] of [['valve', VALVE], ['board', BOARD]] as const) {
    const to = reachTo(walker, at, SOLIDS) ?? Infinity;
    if (to < distance) [nearest, distance] = [name, to];
  }
  return nearest;
}

function useLabel(): string | undefined {
  if (reachable === undefined) return undefined;
  if (reachable === 'valve') return valve.opening ? 'Open valve' : 'Close valve';
  if (reachable === 'board') return 'Use board';
  return doors[reachable]!.open ? 'Shut door' : 'Open door';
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
  ({ walker, stamina } = move(walker, stamina, input, settings, seconds, solids, FLOORS));
  if (work) {
    work = keepWorking(work, walker, VALVE);
    if (!work) valve = stopTurning(valve);
  }
  for (owed += seconds; owed >= TICK; owed -= TICK) {
    valveBefore = valve;
    valve = stepValve(valve);
    plant = stepPlant(plant);
    alarms = stepAlarms(alarms, readPlant(plant));
    if (untilSample-- > 0) continue;
    untilSample = night.ticksPerSecond / boardData.samplesPerSecond - 1;
    const now = readPlant(plant);
    board.record(now);
    board.show(now, alarms);
    showHandheld(now, alarms);
  }
  if (!valve.turning) work = undefined;
  // Drawn between the last two ticks, so the wheel turns smoothly.
  const was = valvePosition(valveBefore);
  const open = was + (valvePosition(valve) - was) * (owed / TICK);

  reachable = work || atBoard ? undefined : inReach();
  showUse(useLabel());
  showValve(work || reachable === 'valve' ? open : undefined);
  showStamina(stamina);
  view.tune(settings.brightness, settings.fogFar);
  view.show(looks.newLook, looks.zombies);
  view.lift(readPlant(plant).safetyValves);
  view.draw(walker, settings.fieldOfView, doors, open, seconds);
  if (!menu.hidden) {
    const { calls, triangles } = view.counts();
    const text = `Resolution ${Math.round(drawn.scale * 100)}% · ${calls} draw calls · ${triangles} triangles`;
    if (stats.textContent !== text) stats.textContent = text;
    looks.report(view.look());
  }
  countFrame(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Read by scripts/shot.ts to check the controls and count the drawing work.
Object.assign(window, { deadLoad: () => ({ ...walker, stamina: stamina.level, valve: valvePosition(valve), scale: drawn.scale, look: view.look(), ...view.counts() }) });
