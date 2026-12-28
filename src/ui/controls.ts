// The frame counter, the full screen button, the hidden test menu, stamina bar,
// job panel and Use buttons.
import board from '../data/board.json' with { type: 'json' };
import light from '../data/light.json' with { type: 'json' };
import player from '../data/player.json' with { type: 'json' };
import sounds from '../data/sounds.json' with { type: 'json' };
import type { Stamina } from '../world/stamina.ts';
import { find, make, write } from './find.ts';
import type { JobText } from './jobText.ts';

interface Range {
  start: number;
  min: number;
  max: number;
  step: number;
}

export interface Settings {
  walkSpeed: number;
  sprintSpeed: number;
  staminaSeconds: number;
  lookSpeed: number;
  fieldOfView: number;
  brightness: number;
  fogFar: number;
  sound: number;
}

const UNITS: Record<keyof Settings, (value: number) => string> = {
  walkSpeed: (v) => `${v.toFixed(1)} m/s`,
  sprintSpeed: (v) => `${v.toFixed(1)} m/s`,
  staminaSeconds: (v) => `${v.toFixed(1)} s`,
  lookSpeed: (v) => `${v.toFixed(2)}×`,
  fieldOfView: (v) => `${v}°`,
  brightness: (v) => `${v.toFixed(1)}×`,
  fogFar: (v) => `${v} m`,
  sound: (v) => `${Math.round(v * 100)}%`,
};

const RANGES: Record<keyof Settings, Range> = { ...player, brightness: light.brightness, fogFar: light.fogFar, sound: sounds.slider };

/** Returns a live object that the sliders keep up to date. */
export function createSliders(): Settings {
  const settings: Settings = { walkSpeed: 0, sprintSpeed: 0, staminaSeconds: 0, lookSpeed: 0, fieldOfView: 0, brightness: 0, fogFar: 0, sound: 0 };
  for (const name of Object.keys(UNITS) as (keyof Settings)[]) {
    const range = RANGES[name];
    const input = find<HTMLInputElement>(name);
    const output = find(`${name}Value`);
    input.min = String(range.min);
    input.max = String(range.max);
    input.step = String(range.step);
    input.value = String(range.start);
    const read = (): void => {
      settings[name] = Number(input.value);
      output.textContent = UNITS[name](settings[name]);
    };
    input.addEventListener('input', read);
    read();
  }
  return settings;
}

export interface LookSwitches {
  readonly newLook: boolean;
  readonly zombies: boolean;
  readonly crowd: boolean;
  /** Shows what the new look is up to beside its switch. */
  report(state: 'plain' | 'loading' | 'new' | 'failed'): void;
}

/** The test menu's switches for the new look, and for the zombies standing in it. */
export function createLookSwitches(newLook: boolean, zombies: boolean, crowd: boolean): LookSwitches {
  const look = find<HTMLInputElement>('newLook');
  const dead = find<HTMLInputElement>('zombies');
  const many = find<HTMLInputElement>('crowd');
  const lookState = find('newLookState');
  look.checked = newLook;
  dead.checked = zombies || crowd;
  many.checked = crowd;
  look.checked ||= crowd;
  // The zombies are only made for the new look, so asking for them turns it on.
  dead.addEventListener('change', () => {
    if (dead.checked) look.checked = true;
    else many.checked = false;
  });
  many.addEventListener('change', () => {
    if (many.checked) look.checked = dead.checked = true;
  });
  look.addEventListener('change', () => {
    if (!look.checked) dead.checked = many.checked = false;
  });
  const words = { plain: 'Off', loading: 'Loading', new: 'On', failed: 'Failed' };
  return {
    get newLook() {
      return look.checked;
    },
    get zombies() {
      return dead.checked;
    },
    get crowd() {
      return many.checked;
    },
    report(state) {
      if (lookState.textContent !== words[state]) lookState.textContent = words[state];
    },
  };
}

/** The bar is on screen only while some stamina is missing. */
export function createStaminaBar(bar: HTMLElement, fill: HTMLElement): (stamina: Stamina) => void {
  return ({ level, spent }) => {
    bar.hidden = level >= 1;
    bar.classList.toggle('spent', spent);
    fill.style.width = `${level * 100}%`;
  };
}

/** Shows the machine or valve in reach and how the work on it is going, or nothing. */
export function createJobPanel(root: HTMLElement): (text?: JobText) => void {
  const title = make(root, 'div', 'label');
  const words = make(root, 'div', 'words');
  const track = make(root, 'div', 'track');
  const fill = make(track, 'div', 'fill');
  const mark = make(track, 'div', 'mark');
  return (text) => {
    root.hidden = text === undefined;
    if (text === undefined) return;
    write(title, text.title);
    write(words, text.words);
    track.hidden = text.bar === undefined;
    fill.style.width = `${(text.bar ?? 0) * 100}%`;
    mark.hidden = text.full === undefined;
    mark.style.left = `${(text.full ?? 0) * 100}%`;
  };
}

/**
 * Acts on the touch, because a second finger gets no click while the first is
 * down. It also ignores the click that lands on whatever a tap has just opened.
 */
export function onPress(button: HTMLButtonElement, act: () => void): void {
  button.type = 'button';
  button.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    act();
  });
  // A click with no pointer comes from a keyboard.
  button.addEventListener('click', (e) => {
    if (e.detail === 0) act();
  });
}

/** Acts on the touch, then over and over while it is held, until `act` returns false. */
export function onHold(button: HTMLButtonElement, act: () => boolean): void {
  let timer = 0;
  const stop = (): void => clearTimeout(timer);
  const again = (): void => {
    // The board can shut, or the app be left, under a thumb that is still down.
    if (button.offsetParent === null || document.hidden || !act()) return;
    timer = window.setTimeout(again, board.repeatSeconds * 1000);
  };
  button.type = 'button';
  button.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    stop();
    // A thumb that slides off the button still ends the hold when it lifts.
    button.setPointerCapture(e.pointerId);
    if (act()) timer = window.setTimeout(again, board.holdSeconds * 1000);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) button.addEventListener(type, stop);
  // A click with no pointer comes from a keyboard.
  button.addEventListener('click', (e) => {
    if (e.detail === 0) act();
  });
}

/** A button for each thing that can be done from here, the first nearest the thumb. `use` gets its number. */
export function createUseButtons(root: HTMLElement, use: (which: number) => void): (labels: readonly string[]) => void {
  const buttons: HTMLButtonElement[] = [];
  return (labels) => {
    while (buttons.length < labels.length) {
      const which = buttons.length;
      const button = make(root, 'button', 'use');
      onPress(button, () => use(which));
      buttons.push(button);
    }
    buttons.forEach((button, i) => {
      button.hidden = labels[i] === undefined;
      write(button, labels[i] ?? '');
    });
  };
}

export function setUpFullScreen(button: HTMLButtonElement): void {
  if (!document.fullscreenEnabled) {
    button.hidden = true;
    return;
  }
  button.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) return await document.exitFullscreen();
      await document.documentElement.requestFullscreen();
      // Not every browser can lock the screen, and that is fine.
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (to: string) => Promise<void>;
      };
      await orientation.lock?.('landscape');
    } catch {
      // Full screen is a convenience. The game plays without it.
    }
  });
  document.addEventListener('fullscreenchange', () => {
    button.textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen';
  });
}

/** Call once a frame. Updates the frame rate twice a second. */
export function createFrameCounter(label: HTMLElement): (now: number) => void {
  let since = 0;
  let frames = 0;
  return (now) => {
    if (since === 0) since = now;
    else frames++;
    if (now - since >= 500) {
      label.textContent = `${Math.round((frames * 1000) / (now - since))} fps`;
      since = now;
      frames = 0;
    }
  };
}

/** Three quick taps on the frame counter open the test menu, and three more shut it. */
export function setUpTestMenu(counter: HTMLElement, menu: HTMLElement): void {
  let taps = 0;
  let last = -Infinity;
  counter.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    // Each within a second of the one before.
    taps = e.timeStamp - last < 1000 ? taps + 1 : 1;
    last = e.timeStamp;
    if (taps < 3) return;
    taps = 0;
    menu.hidden = !menu.hidden;
  });
}
