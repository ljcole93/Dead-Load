// Opens the built game on a phone-sized screen, walks and looks with two
// thumbs at once, and saves pictures. Fails if the page reports an error, the
// thumbs do nothing or the player gets through a wall.
import { mkdirSync } from 'node:fs';
import { type Page, chromium } from 'playwright-core';
import { preview } from 'vite';
import player from '../src/data/player.json' with { type: 'json' };
import { ROOM_DEPTH, ROOM_WIDTH } from '../src/world/layout.ts';

mkdirSync('shots', { recursive: true });
const server = await preview({ preview: { port: 0 }, logLevel: 'error' });
const url = server.resolvedUrls?.local[0];
if (!url) throw new Error('Preview server did not start');

const chrome = process.env['CHROME_PATH'];
const browser = await chromium.launch(chrome ? { executablePath: chrome } : { channel: 'chrome' });
const errors: string[] = [];

interface State {
  x: number;
  z: number;
  yaw: number;
  pitch: number;
  calls: number;
  triangles: number;
  stamina: number;
}

async function open(width: number, height: number, query = ''): Promise<Page> {
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(url + query);
  await page.waitForTimeout(1000);
  return page;
}

const state = (page: Page): Promise<State> =>
  page.evaluate(() => (window as unknown as { deadLoad: () => State }).deadLoad());

try {
  const page = await open(844, 390);
  await page.screenshot({ path: 'shots/room.png' });
  const start = await state(page);

  // Left thumb pushes forward and to the right while the right thumb drags.
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: [number, number, number][]) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map(([id, x, y]) => ({ id, x, y })),
    });
  await touch('touchStart', [[1, 150, 260], [2, 640, 240]]);
  await touch('touchMove', [[1, 170, 200], [2, 600, 250]]);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: 'shots/walking.png' });
  const moved = await state(page);
  // Keep pushing long enough to cross the room twice.
  await page.waitForTimeout(8000);
  const end = await state(page);
  await touch('touchEnd', []);

  if (Math.hypot(moved.x - start.x, moved.z - start.z) < 0.5) errors.push('The left thumb did not move');
  if (moved.yaw === start.yaw) errors.push('The right thumb did not look');
  const r = player.radius - 1e-6;
  if (end.x < r || end.z < r || end.x > ROOM_WIDTH - r || end.z > ROOM_DEPTH - r) {
    errors.push(`The player left the room: ${end.x}, ${end.z}`);
  }
  console.log(
    `Walked from (${start.x.toFixed(1)}, ${start.z.toFixed(1)}) to (${end.x.toFixed(1)}, ${end.z.toFixed(1)}). ` +
      `${start.calls} draw calls, ${start.triangles} triangles at the start.`,
  );
  await page.close();

  // Push the left thumb straight up, well past the edge of the stick.
  const runner = await open(844, 390);
  const thumb = await runner.context().newCDPSession(runner);
  const drag = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) =>
    thumb.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ id: 1, x: 150, y }] });
  const before = await state(runner);
  await drag('touchStart', 300);
  await drag('touchMove', 190);
  await runner.waitForTimeout(1000);
  await runner.screenshot({ path: 'shots/sprinting.png' });
  const sprinting = await state(runner);
  if (!(sprinting.stamina < 1)) errors.push('Pushing past the edge did not sprint');
  if (!(await runner.locator('#stamina').isVisible())) errors.push('The stamina bar did not appear');
  await runner.waitForFunction(() => document.querySelector('#stamina.spent'), undefined, { timeout: 30000 });
  await runner.screenshot({ path: 'shots/spent.png' });
  await drag('touchEnd');
  // Partly refilled: pushing again must not sprint yet.
  await runner.waitForFunction(
    () => parseFloat(document.querySelector<HTMLElement>('#staminaFill')?.style.width ?? '0') > 50,
    undefined,
    { timeout: 30000 },
  );
  const waiting = await state(runner);
  await drag('touchStart', 300);
  await drag('touchMove', 190);
  await runner.waitForTimeout(500);
  await runner.screenshot({ path: 'shots/refilling.png' });
  if (!((await state(runner)).stamina > waiting.stamina)) errors.push('Sprinted before the bar was full again');
  await drag('touchEnd');
  await runner.waitForFunction(() => document.querySelector<HTMLElement>('#stamina')?.hidden, undefined, {
    timeout: 30000,
  });
  console.log(
    `Sprinted ${(sprinting.x - before.x).toFixed(1)} m in about a second, emptied the bar and refilled it.`,
  );
  await runner.close();

  const above = await open(844, 390, '?overhead');
  await above.screenshot({ path: 'shots/overhead.png' });
  const upright = await open(390, 844);
  await upright.screenshot({ path: 'shots/portrait.png' });
  console.log('Saved room, walking, sprinting, spent, refilling, overhead and portrait pictures in shots/');
} finally {
  await browser.close();
  await server.close();
}
if (errors.length > 0) {
  console.error(`Page errors:\n${errors.join('\n')}`);
  process.exit(1);
}
