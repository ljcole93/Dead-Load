// A thumb on the left half moves. A thumb on the right half looks.
import player from '../data/player.json' with { type: 'json' };
import { type Stick, sprintFrom, stickFrom } from '../world/walker.ts';

export interface Touch {
  stick(): Stick;
  /** True while the moving thumb is pushed far enough forward to sprint. */
  sprint(): boolean;
  /** How far the looking thumb has dragged since this was last asked. */
  takeLook(): { dx: number; dy: number };
  release(): void;
}

export function createTouch(surface: HTMLElement, ring: HTMLElement, knob: HTMLElement): Touch {
  let move: { id: number; x: number; y: number } | null = null;
  let aim: { id: number; x: number; y: number } | null = null;
  let stick: Stick = { right: 0, forward: 0 };
  let sprint = false;
  let dx = 0;
  let dy = 0;

  const radius = player.stickRadiusPixels;
  ring.style.width = ring.style.height = `${radius * 2}px`;

  function moveKnob(x: number, y: number): void {
    const length = Math.hypot(x, y);
    const scale = length > radius ? radius / length : 1;
    knob.style.transform = `translate(${x * scale}px, ${y * scale}px)`;
  }

  function stopMoving(): void {
    move = null;
    stick = { right: 0, forward: 0 };
    sprint = false;
    ring.hidden = true;
  }

  surface.addEventListener('pointerdown', (e) => {
    const leftHalf = e.clientX < surface.clientWidth / 2;
    if (leftHalf && !move) {
      move = { id: e.pointerId, x: e.clientX, y: e.clientY };
      ring.style.left = `${e.clientX}px`;
      ring.style.top = `${e.clientY}px`;
      ring.hidden = false;
      moveKnob(0, 0);
    } else if (!leftHalf && !aim) {
      aim = { id: e.pointerId, x: e.clientX, y: e.clientY };
    } else {
      return;
    }
    surface.setPointerCapture(e.pointerId);
  });

  surface.addEventListener('pointermove', (e) => {
    if (e.pointerId === move?.id) {
      stick = stickFrom(e.clientX - move.x, e.clientY - move.y);
      sprint = sprintFrom(e.clientX - move.x, e.clientY - move.y, sprint);
      moveKnob(e.clientX - move.x, e.clientY - move.y);
    } else if (e.pointerId === aim?.id) {
      dx += e.clientX - aim.x;
      dy += e.clientY - aim.y;
      aim = { id: e.pointerId, x: e.clientX, y: e.clientY };
    }
  });

  function lift(e: PointerEvent): void {
    if (e.pointerId === move?.id) stopMoving();
    else if (e.pointerId === aim?.id) aim = null;
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    surface.addEventListener(type, lift);
  }
  // A long press must not open the browser's menu.
  surface.addEventListener('contextmenu', (e) => e.preventDefault());

  return {
    stick: () => stick,
    sprint: () => sprint,
    takeLook() {
      const drag = { dx, dy };
      dx = 0;
      dy = 0;
      return drag;
    },
    release() {
      stopMoving();
      aim = null;
      dx = 0;
      dy = 0;
    },
  };
}
