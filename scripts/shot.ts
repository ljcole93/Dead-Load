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
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  calls: number;
  triangles: number;
  stamina: number;
  valve: number;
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
  // Keep pushing long enough to cross the map.
  await page.waitForTimeout(8000);
  const end = await state(page);
  await touch('touchEnd', []);

  if (Math.hypot(moved.x - start.x, moved.z - start.z) < 0.5) errors.push('The left thumb did not move');
  if (moved.yaw === start.yaw) errors.push('The right thumb did not look');
  const r = player.radius - 1e-6;
  if (end.x < r || end.z < r || end.x > ROOM_WIDTH - r || end.z > ROOM_DEPTH - r) {
    errors.push(`The player left the map: ${end.x}, ${end.z}`);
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
    `Sprinted ${Math.hypot(sprinting.x - before.x, sprinting.z - before.z).toFixed(1)} m in about a second, emptied the bar and refilled it.`,
  );
  await runner.close();

  // Up one stairway, along the landing and down the other, by thumb.
  const climber = await open(844, 390);
  const hand = await climber.context().newCDPSession(climber);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', point?: [number, number]) =>
    hand.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: point ? [{ id: 1, x: point[0], y: point[1] }] : [],
    });
  async function forwardUntil(done: string): Promise<void> {
    await send('touchStart', [150, 300]);
    await send('touchMove', [150, 245]);
    await climber.waitForFunction(done, undefined, { timeout: 30000 });
    await send('touchEnd');
  }
  /** Drags the right thumb. Positive turns right. */
  async function turn(degrees: number): Promise<void> {
    const pixels = degrees / player.lookDegreesPerPixel;
    const from = 640 - pixels / 2;
    await send('touchStart', [from, 200]);
    await send('touchMove', [from + pixels, 200]);
    await send('touchEnd');
    await climber.waitForTimeout(300);
  }
  const where = 'window.deadLoad()';
  await forwardUntil(`${where}.y > 1`);
  await climber.screenshot({ path: 'shots/stairs.png' });
  await forwardUntil(`${where}.z < 0.5`);
  await turn(90);
  await forwardUntil(`${where}.x > 6`);
  await turn(60);
  await climber.screenshot({ path: 'shots/landing.png' });
  await turn(-60);
  // The landing door is shut. Walk into it, then open it with a second finger
  // while the first is still pushing.
  const use = climber.locator('#use');
  await forwardUntil(`${where}.x > 7`);
  await climber.screenshot({ path: 'shots/door.png' });
  await send('touchStart', [150, 300]);
  await send('touchMove', [150, 245]);
  await climber.waitForFunction(`${where}.x > 8.05`, undefined, { timeout: 30000 });
  await climber.waitForTimeout(500);
  if ((await state(climber)).x > 8.1) errors.push('Walked through a shut door');
  const box = await use.boundingBox();
  if (!box) throw new Error('No Use button at the door');
  const first = { id: 1, x: 150, y: 245 };
  const second = { id: 2, x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await hand.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [first, second] });
  await hand.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [second] });
  // Stop close enough to reach back to the door.
  await climber.waitForFunction(`${where}.x > 9.3`, undefined, { polling: 'raf', timeout: 30000 });
  await send('touchEnd');
  // Turn round, shut it behind, and turn back.
  // Two drags, since one of 180 degrees would run off the screen.
  await turn(90);
  await turn(90);
  if (!(await use.isVisible()) || (await use.textContent()) !== 'Shut door') {
    throw new Error(`No Shut door button behind: ${JSON.stringify(await state(climber))}`);
  }
  await climber.screenshot({ path: 'shots/open.png' });
  await use.tap();
  await climber.waitForTimeout(700);
  await climber.screenshot({ path: 'shots/shut.png' });
  if ((await use.textContent()) !== 'Open door') errors.push('The door did not shut');
  await turn(-90);
  await turn(-90);
  await forwardUntil(`${where}.x > 13.4`);
  const top = await state(climber);
  await turn(90);
  await forwardUntil(`${where}.z > 8`);
  const bottom = await state(climber);
  if (Math.abs(top.y - 2.5) > 0.01) errors.push(`Not on the landing: ${top.y}`);
  if (bottom.y !== 0) errors.push(`Not back on the ground: ${bottom.y}`);
  console.log(
    `Climbed to ${top.y.toFixed(1)} m, crossed to x ${top.x.toFixed(1)} and came down to ${bottom.y.toFixed(1)} m. ` +
      `${top.calls} draw calls and ${top.triangles} triangles at the far end.`,
  );
  await climber.close();

  // Start the valve, look away, walk off partway, come back and finish.
  const worker = await open(844, 390);
  const grip = await worker.context().newCDPSession(worker);
  const act = (type: 'touchStart' | 'touchMove' | 'touchEnd', point?: [number, number]) =>
    grip.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: point ? [{ id: 1, x: point[0], y: point[1] }] : [],
    });
  async function walkUntil(push: number, done: string): Promise<void> {
    await act('touchStart', [150, 260]);
    await act('touchMove', [150, 260 - push]);
    await worker.waitForFunction(done, undefined, { polling: 'raf', timeout: 30000 });
    await act('touchEnd');
  }
  async function face(degrees: number): Promise<void> {
    const pixels = degrees / player.lookDegreesPerPixel;
    await act('touchStart', [640 - pixels / 2, 200]);
    await act('touchMove', [640 + pixels / 2, 200]);
    await act('touchEnd');
    await worker.waitForTimeout(300);
  }
  const button = worker.locator('#use');
  await walkUntil(55, 'window.deadLoad().z < 7.6');
  await face(-90);
  await walkUntil(55, 'window.deadLoad().x < 1.6');
  if ((await button.textContent()) !== 'Open valve') throw new Error('No Open valve button');
  await worker.screenshot({ path: 'shots/valve.png' });
  await button.tap();
  await worker.waitForFunction('window.deadLoad().valve >= 0.3', undefined, { polling: 'raf' });
  await face(40);
  await worker.screenshot({ path: 'shots/turning.png' });
  await face(-40);
  await walkUntil(-55, 'window.deadLoad().x > 2.4');
  const left = (await state(worker)).valve;
  await worker.waitForTimeout(1000);
  if ((await state(worker)).valve !== left) errors.push('The valve kept turning after walking away');
  await walkUntil(55, 'window.deadLoad().x < 1.6');
  await worker.screenshot({ path: 'shots/partway.png' });
  await button.tap();
  await worker.waitForFunction('window.deadLoad().valve === 1', undefined, { timeout: 30000 });
  await worker.waitForTimeout(300);
  await worker.screenshot({ path: 'shots/opened.png' });
  if ((await button.textContent()) !== 'Close valve') errors.push('An open valve did not offer to close');
  console.log(`Left the valve ${Math.round(left * 100)}% open, came back and opened it fully.`);
  await worker.close();

  const above = await open(844, 390, '?overhead');
  await above.screenshot({ path: 'shots/overhead.png' });
  const upright = await open(390, 844);
  await upright.screenshot({ path: 'shots/portrait.png' });
  console.log('Saved room, walking, sprinting, spent, refilling, stairs, landing, door, open, shut, valve, turning, partway, opened, overhead and portrait pictures in shots/');
} finally {
  await browser.close();
  await server.close();
}
if (errors.length > 0) {
  console.error(`Page errors:\n${errors.join('\n')}`);
  process.exit(1);
}
