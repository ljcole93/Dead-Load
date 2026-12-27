import './ui/style.css';
import { createFrameCounter, createSliders, createStaminaBar, createUseButton, setUpFullScreen } from './ui/controls.ts';
import { find } from './ui/find.ts';
import { createTouch } from './ui/touch.ts';
import { SHUT, type Door, doorInReach, doorSolids, stepDoor } from './world/doors.ts';
import { DOORS, DOOR_SECONDS, FLOORS, SOLIDS, START } from './world/layout.ts';
import { FULL_STAMINA } from './world/stamina.ts';
import { createView } from './world/view.ts';
import { type Walker, look, move } from './world/walker.ts';

const canvas = find<HTMLCanvasElement>('view');
// Add ?overhead to the address to see the whole room from above.
const overhead = new URLSearchParams(location.search).has('overhead');
document.body.classList.toggle('overhead', overhead);

const view = createView(canvas, overhead);
const touch = createTouch(canvas, find('stick'), find('knob'));
const settings = createSliders();
const countFrame = createFrameCounter(find('fps'));
const showStamina = createStaminaBar(find('stamina'), find('staminaFill'));
setUpFullScreen(find<HTMLButtonElement>('fullscreen'));

let walker: Walker = { ...START, pitch: 0 };
let stamina = FULL_STAMINA;
let doors: Door[] = DOORS.map(() => SHUT);
let reachable: number | undefined;
const showUse = createUseButton(find<HTMLButtonElement>('use'), () => {
  if (reachable === undefined) return;
  doors = doors.map((door, i) => (i === reachable ? { ...door, open: !door.open } : door));
});
let last = performance.now();

function resize(): void {
  touch.release();
  view.resize(canvas.clientWidth, canvas.clientHeight, Math.min(window.devicePixelRatio || 1, 2));
}
window.addEventListener('resize', resize);
resize();

// A thumb that was down when the app was left must not keep walking.
document.addEventListener('visibilitychange', () => touch.release());
window.addEventListener('blur', () => touch.release());

function frame(now: number): void {
  // Cap the gap so a slow frame can't throw the player across the room.
  const seconds = Math.min(Math.max(0, now - last) / 1000, 0.1);
  last = now;
  const { dx, dy } = touch.takeLook();
  walker = look(walker, dx, dy, settings.lookSpeed);
  const input = { stick: touch.stick(), sprint: touch.sprint() };
  doors = doors.map((door) => stepDoor(door, seconds, DOOR_SECONDS));
  const solids = [...SOLIDS, ...doorSolids(DOORS, doors)];
  ({ walker, stamina } = move(walker, stamina, input, settings, seconds, solids, FLOORS));
  reachable = doorInReach(walker, DOORS, doors, SOLIDS);
  showUse(reachable === undefined ? undefined : doors[reachable]!.open ? 'Shut door' : 'Open door');
  showStamina(stamina);
  view.draw(walker, settings.fieldOfView, doors);
  countFrame(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Read by scripts/shot.ts to check the controls and count the drawing work.
Object.assign(window, { deadLoad: () => ({ ...walker, stamina: stamina.level, ...view.counts() }) });
