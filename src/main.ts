import './ui/style.css';
import { TICKS_PER_SECOND, clockText, createWorld, isDawn, step } from './sim/world.ts';
import { drawYard } from './ui/yard.ts';

function find<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element: ${id}`);
  return el as T;
}

const canvas = find<HTMLCanvasElement>('yard');
const clock = find('clock');
const status = find('status');
const button = find<HTMLButtonElement>('action');
const context = canvas.getContext('2d');
if (!context) throw new Error('Canvas is not available');
const ctx = context;

type Mode = 'ready' | 'running' | 'paused' | 'dawn';

const text: Record<Mode, { status: string; button: string }> = {
  ready: { status: 'Night 1', button: 'Start shift' },
  running: { status: 'On shift', button: 'Pause' },
  paused: { status: 'Paused', button: 'Resume' },
  dawn: { status: 'Dawn. You made it.', button: 'Start over' },
};

let world = createWorld(1);
let mode: Mode = 'ready';
let last = 0;
let owed = 0;

function setMode(next: Mode): void {
  mode = next;
  status.textContent = text[next].status;
  button.textContent = text[next].button;
}

button.addEventListener('click', () => {
  if (mode === 'running') return setMode('paused');
  if (mode === 'dawn') world = createWorld(1);
  owed = 0;
  setMode('running');
});

// Leaving the app never costs the player a night.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && mode === 'running') setMode('paused');
});

function resize(): void {
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(canvas.clientWidth * scale);
  canvas.height = Math.round(canvas.clientHeight * scale);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
}
window.addEventListener('resize', resize);
resize();

function frame(now: number): void {
  // Cap the gap so a slow frame can't fast-forward the night.
  const elapsed = Math.min((now - last) / 1000, 0.25);
  last = now;
  if (mode === 'running') {
    owed += elapsed * TICKS_PER_SECOND;
    while (owed >= 1) {
      world = step(world);
      owed -= 1;
    }
    if (isDawn(world)) setMode('dawn');
  }
  clock.textContent = clockText(world);
  drawYard(ctx, canvas.clientWidth, canvas.clientHeight, world);
  requestAnimationFrame(frame);
}

setMode('ready');
requestAnimationFrame(frame);
