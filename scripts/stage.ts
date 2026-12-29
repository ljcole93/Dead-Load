// Opens the built game for the scripts, and gives them its clock. A computer
// without a graphics chip draws a few pictures a second, so a script that went
// by its own clock would find the game somewhere else each time. Here time only
// passes in the game when a script plays it, by the same step for every picture.
// Only some of those pictures reach the screen, as nobody sees the rest.
import { type Browser, type CDPSession, type Page, chromium } from 'playwright-core';
import { type PreviewServer, preview } from 'vite';

/** What main.ts leaves on the window for scripts. */
export interface State {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  calls: number;
  triangles: number;
  stamina: number;
  /** How far round the feedwater valve's wheel is, from 0 to 1. */
  valve: number;
  /** How brightly each kind of lamp burns, from 0 to 1. */
  lamps: { station: number; emergency: number };
  station: 'loading' | 'ready' | 'failed';
  /** Things the graphics chip has been given so far. */
  prepared: number;
  /** Puffs of steam in the air. */
  puffs: number;
}
export interface Game {
  deadLoad: () => State;
  /** Stands the player at x,z,height,turn,tilt. */
  standAt: (place: string) => void;
  /** Not the game's own: addClock() puts it there. */
  clock: { play(pictures: number): Promise<void>; run(): void; fine(on: boolean): void };
}

export const FULL = { width: 844, height: 390 };
/** Pixels across for each one of the page's, as on a phone. */
const FINE = 2;
/** The same for the 3D world while nobody is looking. The words and buttons over it stay fine. */
const COARSE = 0.25;
/** While time passes, the 3D world is drawn on the screen for one picture in this many, and for the last. */
const DRAWN = 4;

/** Runs in the page, before the game. Time runs freely until the first call to play. */
function addClock([step, coarse, drawn]: [number, number, number]): void {
  const fine = window.devicePixelRatio;
  let ratio = coarse;
  Object.defineProperty(window, 'devicePixelRatio', { get: () => ratio });
  const draw = window.requestAnimationFrame.bind(window);
  // What goes to the screen can be left out without the game knowing: it still
  // does all its work for the picture, shadows included, and counts it.
  let skipping = false;
  let offScreen = false;
  let taken = 0;
  const gl = WebGL2RenderingContext.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
  const bind = gl['bindFramebuffer']!;
  gl['bindFramebuffer'] = function (this: unknown, target: unknown, to: unknown) {
    // 0x8ca8 is the framebuffer that is only read from.
    if (target !== 0x8ca8) offScreen = to !== null;
    return bind.call(this, target, to);
  };
  for (const name of ['clear', 'drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
    const real = gl[name]!;
    gl[name] = function (this: unknown, ...args: unknown[]) {
      if (!skipping || offScreen) return real.apply(this, args);
    };
  }
  const forget = window.clearTimeout.bind(window);
  let now = 0;
  let left = Infinity;
  let finished: (() => void) | undefined;
  let waiting: FrameRequestCallback[] = [];
  const timers = new Map<number, { due: number; act: () => void }>();
  // Far from any number the browser gives out.
  let last = 1e9;
  performance.now = () => now;
  window.requestAnimationFrame = (next) => waiting.push(next);
  window.setTimeout = ((act: () => void, wait = 0) => {
    timers.set(++last, { due: now + wait, act });
    return last;
  }) as typeof window.setTimeout;
  window.clearTimeout = (id) => void (timers.delete(Number(id)) || forget(id));
  draw(function pump() {
    draw(pump);
    if (left <= 0) return;
    now += step * 1000;
    for (const [id, { due, act }] of [...timers].sort(([, a], [, b]) => a.due - b.due)) {
      if (due <= now && timers.delete(id)) act();
    }
    // The last one played is always drawn, so that what is on the screen is now.
    skipping = left !== 1 && ++taken % drawn !== 0;
    const these = waiting;
    waiting = [];
    for (const next of these) next(now);
    if (--left === 0) finished?.();
  });
  const clock = {
    play: (pictures: number) =>
      new Promise<void>((done) => {
        [left, finished] = [pictures, done];
        if (left <= 0) done();
      }),
    run: () => void (left = Infinity),
    fine(on: boolean): void {
      ratio = on ? fine : coarse;
      window.dispatchEvent(new Event('resize'));
    },
  };
  Object.assign(window, { clock });
}

export interface Stage {
  page: Page;
  /** Sends touches to the page. */
  thumbs: CDPSession;
  state(): Promise<State>;
  /** Lets this many seconds pass in the game. Between calls it stands still. */
  play(seconds: number): Promise<void>;
  /** The same by the picture. */
  pictures(count: number): Promise<void>;
  /** Plays until this is true. Gives back false if it never was in so many seconds of the game. */
  until(true_: () => Promise<boolean>, seconds: number): Promise<boolean>;
  /** Changes the size of the screen. */
  resize(width: number, height: number): Promise<void>;
  /** Draws the 3D world as finely as on a phone, or coarsely and quickly. Either way the game lets go of any thumb that was down. */
  fine(on: boolean): Promise<void>;
  /** Saves shots/<name>.png just as the screen is. */
  snap(name: string): Promise<void>;
  /** Saves shots/<name>.png as finely as on a phone, and goes back to drawing coarsely. */
  picture(name: string): Promise<void>;
  close(): Promise<void>;
}

export interface Options {
  width?: number;
  height?: number;
  step?: number;
  ready?: boolean;
  /** Files the page can't have, as a pattern of addresses. What the page says about them is not held against it. */
  block?: string;
  /** Random breakdowns are off unless asked for, so that each part finds the plant as it left it. */
  breakdowns?: boolean;
}

export interface Theatre {
  /** All that has gone wrong so far. The page's own errors are added to it. */
  errors: string[];
  /** Opens the game and holds it still, once it is ready. Each picture of it takes `step` seconds. */
  open(query: string, options?: Options): Promise<Stage>;
  close(): Promise<void>;
}

export async function openTheatre(): Promise<Theatre> {
  const server: PreviewServer = await preview({ preview: { port: 0 }, logLevel: 'error' });
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error('Preview server did not start');
  const chrome = process.env['CHROME_PATH'];
  const browser: Browser = await chromium.launch(chrome ? { executablePath: chrome } : { channel: 'chrome' });
  const errors: string[] = [];
  return {
    errors,
    async open(query, { width = FULL.width, height = FULL.height, step = 1 / 15, ready = true, block, breakdowns = false } = {}) {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: FINE, hasTouch: true, isMobile: true });
      page.on('pageerror', (e) => errors.push(`${query} ${e.message}`));
      page.on('console', (m) => {
        if (m.type() === 'error' && !block) errors.push(`${query} ${m.text()}`);
      });
      const thumbs = await page.context().newCDPSession(page);
      const fine = (on: boolean): Promise<void> => page.evaluate((yes) => (window as unknown as Game).clock.fine(yes), on);
      const pictures = (count: number): Promise<void> => page.evaluate((n) => (window as unknown as Game).clock.play(n), count);
      const play = (seconds: number): Promise<void> => pictures(Math.max(1, Math.round(seconds / step)));
      const snap = async (name: string): Promise<void> => void (await page.screenshot({ path: `shots/${name}.png` }));
      if (block) await page.route(block, (route) => route.abort());
      await page.addInitScript(addClock, [step, COARSE, DRAWN] as [number, number, number]);
      await page.goto(url + query + (breakdowns ? '' : `${query ? '&' : '?'}calm`));
      await page.waitForFunction('window.deadLoad', undefined, { timeout: 30000 });
      if (ready) {
        await page.waitForFunction(() => (window as unknown as Game).deadLoad().station !== 'loading' && document.getElementById('loading')!.hidden, undefined, { timeout: 90000 });
        await play(1);
      }
      return {
        page,
        thumbs,
        state: () => page.evaluate(() => (window as unknown as Game).deadLoad()),
        play,
        pictures,
        async until(true_, seconds) {
          for (let spent = 0; spent <= seconds; spent += step * 2) {
            if (await true_()) return true;
            await pictures(2);
          }
          return false;
        },
        async resize(wide, high) {
          await page.setViewportSize({ width: wide, height: high });
          await pictures(2);
        },
        fine,
        snap,
        async picture(name) {
          await fine(true);
          await pictures(2);
          await snap(name);
          await fine(false);
        },
        close: () => page.close(),
      };
    },
    async close() {
      await browser.close();
      await server.close();
    },
  };
}
