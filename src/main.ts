import './ui/style.css';
import { createFrameCounter, createSliders, setUpFullScreen } from './ui/controls.ts';
import { find } from './ui/find.ts';
import { createTouch } from './ui/touch.ts';
import { SOLIDS, START } from './world/layout.ts';
import { createView } from './world/view.ts';
import { type Walker, look, walk } from './world/walker.ts';

const canvas = find<HTMLCanvasElement>('view');
// Add ?overhead to the address to see the whole room from above.
const overhead = new URLSearchParams(location.search).has('overhead');
document.body.classList.toggle('overhead', overhead);

const view = createView(canvas, overhead);
const touch = createTouch(canvas, find('stick'), find('knob'));
const settings = createSliders();
const countFrame = createFrameCounter(find('fps'));
setUpFullScreen(find<HTMLButtonElement>('fullscreen'));

let walker: Walker = { ...START, pitch: 0 };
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
  walker = walk(walker, touch.stick(), settings.walkSpeed, seconds, SOLIDS);
  view.draw(walker, settings.fieldOfView);
  countFrame(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Read by scripts/shot.ts to check the controls and count the drawing work.
Object.assign(window, { deadLoad: () => ({ ...walker, ...view.counts() }) });
