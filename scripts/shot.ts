// Opens the built game on a phone-sized screen, walks and looks with two
// thumbs at once, and saves pictures. Fails if the page reports an error, the
// thumbs do nothing or the player gets through a wall. Most of it is done in the
// plain look, as a computer without a graphics chip draws the new one too slowly
// to walk about in. `npm run look` takes the pictures of the new look.
import { mkdirSync } from 'node:fs';
import { type Page, chromium } from 'playwright-core';
import { preview } from 'vite';
import player from '../src/data/player.json' with { type: 'json' };
import { ALARM_TEXT } from '../src/ui/alarmText.ts';
import { STATION } from '../src/world/layout.ts';
import { workplace } from '../src/world/work.ts';
import { SIZES, workBoard } from './shot-board.ts';

mkdirSync('shots', { recursive: true });
const server = await preview({ preview: { port: 0 }, logLevel: 'error' });
const url = server.resolvedUrls?.local[0];
if (!url) throw new Error('Preview server did not start');

const { BOUNDS } = STATION;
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
  /** How far round the feedwater valve's wheel is, from 0 to 1. */
  valve: number;
  /** How brightly each kind of lamp burns, from 0 to 1. */
  lamps: { station: number; emergency: number };
  look: string;
  prepared: number;
  puffs: number;
}

// Pictures are taken at full resolution, however slow this screen is.
async function open(width: number, height: number, query = '?plain&sharp&running'): Promise<Page> {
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
  await page.waitForFunction('window.deadLoad', undefined, { timeout: 30000 });
  await page.waitForTimeout(1000);
  return page;
}

/** Three quick taps on the frame counter, sent straight in, so a slow screen can't space them out. */
async function toggleTestMenu(page: Page): Promise<void> {
  await page.locator('#fps').evaluate((counter) => {
    const { left, top, width, height } = counter.getBoundingClientRect();
    if (document.elementFromPoint(left + width / 2, top + height / 2) !== counter) throw new Error('A tap would miss the frame counter');
    for (let i = 0; i < 3; i++) counter.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
  });
}

/** The alarms whose words don't fit in their windows, on the handheld and on the board. */
const cutOff = (page: Page): Promise<string[]> =>
  page.evaluate((texts: string[]) => {
    const spills = (box: Element, words: Node): boolean => {
      const range = document.createRange();
      range.selectNodeContents(words);
      const [text, room] = [range.getBoundingClientRect(), box.getBoundingClientRect()];
      return text.top < room.top + 2 || text.bottom > room.bottom - 2 || text.left < room.left + 2 || text.right > room.right - 2;
    };
    // The game puts these back as they were in its next frame.
    const newest = document.querySelector('#handheld .alarm')!;
    newest.classList.add('lit');
    const onHandheld = texts.filter((text) => {
      newest.textContent = text;
      return spills(newest, newest);
    });
    const onBoard = [...document.querySelectorAll('#board .alarm')].filter((tile) => {
      // Only a red one is ever marked as the first in a trip.
      tile.classList.add('lit');
      if (tile.classList.contains('red')) tile.classList.add('isFirst');
      return spills(tile, tile.querySelector('span')!);
    });
    return [...onHandheld, ...onBoard.map((tile) => tile.querySelector('span')!.textContent!)];
  }, Object.values(ALARM_TEXT));

/** Whatever is too small to press, off the screen or in the way of something else, out in the plant. */
const crowded = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const shown = [...document.querySelectorAll<HTMLElement>('.use, #job, #handheld, #fps')].filter((el) => el.offsetParent !== null || el.getClientRects().length > 0);
    const boxes = shown.map((el) => ({ name: el.id || el.textContent, button: el.className === 'use', box: el.getBoundingClientRect() }));
    return boxes.flatMap(({ name, button, box }, i) => {
      const found: string[] = [];
      if (button && (box.width < 44 || box.height < 44)) found.push(`"${name}" is only ${box.width} by ${box.height}`);
      if (box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight) found.push(`"${name}" is off the screen`);
      for (const other of boxes.slice(i + 1)) {
        const apart = Math.max(box.left - other.box.right, other.box.left - box.right, box.top - other.box.bottom, other.box.top - box.bottom);
        if (apart < 4) found.push(`"${name}" is ${apart} from "${other.name}"`);
      }
      return found;
    });
  });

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
  if (end.x < BOUNDS.minX + r || end.z < BOUNDS.minZ + r || end.x > BOUNDS.maxX - r || end.z > BOUNDS.maxZ - r) {
    errors.push(`The player left the map: ${end.x}, ${end.z}`);
  }
  console.log(
    `Walked from (${start.x.toFixed(1)}, ${start.z.toFixed(1)}) to (${end.x.toFixed(1)}, ${end.z.toFixed(1)}). ` +
      `${start.calls} draw calls, ${start.triangles} triangles at the start.`,
  );
  await page.close();

  // Step up to the board, make the drum swell, trip the turbine, acknowledge
  // the alarms and leave.
  const reader = await open(844, 390);
  const boardShot = (name: string) => reader.screenshot({ path: `shots/board${name}.png` });
  const press = (name: string) => reader.getByRole('button', { name, exact: true }).tap();
  const gauge = async (name: string): Promise<number> =>
    parseInt((await reader.locator('.panel', { has: reader.getByText(name, { exact: true }) }).locator('.value').textContent()) ?? '', 10);
  /** Waits until a gauge reads past a number, or gives up and says so. */
  async function waitForGauge(name: string, wanted: (value: number) => boolean, what: string): Promise<void> {
    for (let tries = 0; tries < 300; tries++) {
      if (wanted(await gauge(name))) return;
      await reader.waitForTimeout(100);
    }
    errors.push(`${what}: ${name} reads ${await gauge(name)}%`);
  }
  await press('Use board');
  await reader.waitForTimeout(500);
  if (!(await reader.locator('#board').isVisible())) errors.push('The board did not open');
  if (await reader.locator('#handheld').isVisible()) errors.push('The handheld covers the board');
  await waitForGauge('Drum level', (level) => level === 50, 'The board did not read the plant');
  await boardShot('');
  for (const [width, height] of SIZES) {
    await reader.setViewportSize({ width, height });
    for (const text of await cutOff(reader)) errors.push(`The alarm "${text}" is cut off on a screen ${width} wide`);
  }
  // The test menu opens over the alarms and leaves the trends in view.
  await toggleTestMenu(reader);
  await press('Raise load');
  await waitForGauge('Drum level', (level) => level >= 55, 'Raising load did not swell the drum');
  await waitForGauge('Drum level', (level) => level <= 53, 'The swell did not pass');
  await press('Cut load');
  await press('Cut load');
  await waitForGauge('Drum level', (level) => level <= 42, 'Cutting load did not shrink the drum');
  await waitForGauge('Drum level', (level) => level >= 48, 'The shrink did not pass');
  await boardShot('-swell');
  await press('Trip turbine');
  await toggleTestMenu(reader);
  await reader.waitForTimeout(1000);
  await boardShot('-trip');
  const tile = reader.locator('#board .alarm', { hasText: 'Turbine trip' });
  if (!(await tile.locator('.first').isVisible())) errors.push('The first alarm in the trip was not marked');
  await press('Acknowledge');
  await reader.waitForTimeout(500);
  if ((await reader.locator('#board .alarm.sounding').count()) > 0) errors.push('Acknowledging did not quiet the alarms');
  await boardShot('-acknowledged');
  await press('Leave board');
  await reader.waitForTimeout(500);
  if (await reader.locator('#board').isVisible()) errors.push('One tap did not leave the board');
  if (!(await reader.locator('#handheld').getByText('Turbine trip').isVisible())) errors.push('The handheld did not show the newest alarm');
  await reader.screenshot({ path: 'shots/handheld.png' });
  console.log('Read the board, saw the drum swell and shrink, tripped the turbine and acknowledged it.');
  await reader.close();

  const operator = await open(844, 390);
  await workBoard(operator, errors);
  await operator.close();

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

  // A lap of the station by thumb, then the jobs in the pump room.
  const walker = await open(844, 390);
  const hand = await walker.context().newCDPSession(walker);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', point?: [number, number]) =>
    hand.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: point ? [{ id: 1, x: point[0], y: point[1] }] : [],
    });
  /** Drags the right thumb. Positive turns right. */
  async function turn(degrees: number): Promise<void> {
    while (Math.abs(degrees) > 0.5) {
      // One drag can't be longer than the screen.
      const part = Math.max(-90, Math.min(90, degrees));
      const pixels = part / player.lookDegreesPerPixel;
      await send('touchStart', [640 - pixels / 2, 200]);
      await send('touchMove', [640 + pixels / 2, 200]);
      await send('touchEnd');
      degrees -= part;
    }
    await walker.waitForTimeout(100);
  }
  /** Turns toward a point on the map. */
  async function face(x: number, z: number): Promise<void> {
    const now = await state(walker);
    const yaw = Math.atan2(now.x - x, now.z - z);
    const left = Math.atan2(Math.sin(yaw - now.yaw), Math.cos(yaw - now.yaw));
    await turn((-left * 180) / Math.PI);
  }
  const button = (name: string) => walker.getByRole('button', { name, exact: true });
  /** Walks to a point, opening any door in the way. */
  async function goTo(x: number, z: number): Promise<void> {
    for (let tries = 0; tries < 200; tries++) {
      const now = await state(walker);
      const left = Math.hypot(x - now.x, z - now.z);
      if (left < 0.35) return;
      if (await button('Open door').isVisible()) {
        await button('Open door').tap();
        await walker.waitForTimeout(500);
      }
      await face(x, z);
      // Ease off when close, so as not to overshoot.
      await send('touchStart', [150, 300]);
      await send('touchMove', [150, left > 1.5 ? 245 : 270]);
      await walker.waitForTimeout(Math.min(600, Math.max(100, (left - 0.3) * 300)));
      await send('touchEnd');
    }
    throw new Error(`Never got to ${x}, ${z}: ${JSON.stringify(await state(walker))}`);
  }
  async function visit(name: string, height: number, ...path: [number, number][]): Promise<void> {
    for (const [x, z] of path) await goTo(x, z);
    const now = await state(walker);
    if (Math.abs(now.y - height) > 0.05) errors.push(`${name} is at ${now.y} m, not ${height} m`);
    console.log(`Reached the ${name}: ${now.calls} draw calls, ${now.triangles} triangles.`);
  }
  async function picture(name: string, x: number, z: number): Promise<void> {
    await face(x, z);
    await walker.screenshot({ path: `shots/${name}.png` });
  }

  await picture('control-room', 44, 19);
  // At the window, looking out and down into the turbine hall.
  await goTo(26.8, 25.5);
  await face(37, 19);
  await walker.screenshot({ path: 'shots/overlook.png' });
  // Over the pump room to the boiler house, and up to the drum.
  await visit('walkway', 4, [21, 17], [21, 12], [21, 7], [17, 7]);
  await picture('walkway', 22, 10);
  await visit('drum platform', 8, [14, 7], [14, 8], [6, 8]);
  await picture('drum', 7, 24);
  // Down the other drum stair, then down between the boilers to the ground.
  await visit('boiler house', 0, [6, 21], [14, 21], [14, 15], [5, 15]);
  await picture('boiler-house', 14, 9);
  await visit('pump room', 0, [5, 12.5], [10.5, 12.5], [10.5, 3], [14, 3], [18, 3]);
  await picture('pump-room', 22, 12);
  await visit('electrical room', 0, [24, 11], [24, 17]);
  await picture('electrical-room', 18, 28);
  await visit('turbine hall', 0, [26, 26], [30, 26], [33, 23]);
  await picture('turbine-hall', 38, 10);
  // Under the turbine, then up to its floor.
  await visit('space under the turbine floor', 0, [33, 15.5], [37, 15.5]);
  await picture('undercroft', 43, 9);
  await visit('turbine floor', 4, [33, 15.5], [33, 29], [37, 29], [37, 21]);
  await picture('turbine-floor', 35, 8);
  await visit('turbine hall again', 0, [35, 19], [30, 19], [30, 16], [30, 8]);
  await goTo(30, 4);
  await goTo(26, 4);

  const panel = walker.locator('#job .words');
  const says = async (words: RegExp, seconds = 30): Promise<void> => {
    await panel.filter({ hasText: words }).waitFor({ timeout: seconds * 1000 }).catch(async () => {
      throw new Error(`The job panel never said ${words}: ${await panel.textContent()}`);
    });
  };
  /** Presses a button in the test menu, and shuts it again. */
  async function test(name: string): Promise<void> {
    await toggleTestMenu(walker);
    await button(name).tap();
    await toggleTestMenu(walker);
  }

  // Trip the running pump, start the standby by hand and reset the first one.
  const [pumpA, pumpB] = ['Feed pump A', 'Feed pump B'].map((name) => {
    const at = workplace(name);
    return { x: at.minX + 0.5, z: (at.minZ + at.maxZ) / 2 };
  }) as [{ x: number; z: number }, { x: number; z: number }];
  await goTo(22, 6);
  await goTo(24.2, (pumpA.z + pumpB.z) / 2);
  await face(pumpA.x, pumpA.z);
  await says(/^Running$/);
  if ((await walker.locator('.use:visible').count()) > 0) errors.push('A pump that runs as it should offered something to do');
  await test('Trip feed pump');
  await says(/^Tripped$/);
  await walker.screenshot({ path: 'shots/pump-tripped.png' });
  await face(pumpB.x, pumpB.z);
  await says(/^Stopped$/);
  await walker.screenshot({ path: 'shots/pump-standby.png' });
  await button('Start pump B').tap();
  await says(/^Running$/);
  await face(pumpA.x, pumpA.z);
  await button('Reset pump A').tap();
  await says(/^[2-9]\d% done$/);
  await walker.screenshot({ path: 'shots/pump-resetting.png' });
  await button('Start pump A').waitFor({ timeout: 30000 });
  console.log('Tripped feed pump A, started pump B by hand and reset pump A.');

  // Stick the valve. Turn it by hand and let go, then start to free it, look
  // away, walk off partway, come back and finish.
  const { at } = STATION.VALVE;
  await goTo(19, at.z);
  await goTo(17.5, at.z);
  await face(16, at.z);
  await says(/set from the board$/);
  await walker.screenshot({ path: 'shots/valve.png' });
  await test('Stick valve');
  await says(/^Stuck at/);
  await walker.screenshot({ path: 'shots/valve-stuck.png' });
  const stuck = (await state(walker)).valve;
  await button('Open valve').tap();
  await walker.waitForFunction((from) => (window as unknown as { deadLoad: () => State }).deadLoad().valve > from + 0.1, stuck, { polling: 'raf' });
  await button('Let go').tap();
  await walker.waitForTimeout(200);
  const byHand = (await state(walker)).valve;
  await walker.waitForTimeout(1000);
  if ((await state(walker)).valve !== byHand) errors.push('The valve kept turning after letting go');
  await button('Free valve').tap();
  await says(/^[2-9]\d% done$/);
  await turn(40);
  await walker.screenshot({ path: 'shots/freeing.png' });
  await turn(-40);
  await send('touchStart', [150, 260]);
  await send('touchMove', [150, 315]);
  await walker.waitForFunction('window.deadLoad().x > 18.6', undefined, { polling: 'raf' });
  await send('touchEnd');
  await goTo(17.5, at.z);
  await face(16, at.z);
  const again = walker.getByRole('button', { name: /^Free valve \(\d+%\)$/ });
  await again.waitFor({ timeout: 5000 });
  const left = await again.textContent();
  await walker.screenshot({ path: 'shots/half-freed.png' });
  // This is as many buttons as there ever are, with the longest words on them.
  for (const [width, height] of SIZES) {
    await walker.setViewportSize({ width, height });
    await walker.waitForTimeout(200);
    for (const problem of await crowded(walker)) errors.push(`At the valve on a screen ${width} by ${height}: ${problem}`);
    if (width === SIZES[0][0]) await walker.screenshot({ path: 'shots/half-freed-small.png' });
  }
  await again.tap();
  await says(/set from the board$/);
  await walker.screenshot({ path: 'shots/freed.png' });
  if ((await walker.locator('.use:visible').count()) > 0) errors.push('A freed valve still offered something to do');
  console.log(`Turned the stuck valve from ${Math.round(stuck * 150)}% to ${Math.round(byHand * 150)}% by hand, left "${left}", came back and freed it.`);

  // Black out the station, be refused a pump, find the backup generator by the
  // emergency lamps and bring the lights back.
  const lampsReach = (station: number, emergency: number) =>
    walker.waitForFunction(
      ([s, e]) => {
        const { lamps } = (window as unknown as { deadLoad: () => State }).deadLoad();
        return lamps.station === s && lamps.emergency === e;
      },
      [station, emergency] as const,
      { timeout: 10000, polling: 'raf' },
    );
  await goTo(22, 9.8);
  await goTo(24.2, (pumpA.z + pumpB.z) / 2);
  await face(pumpA.x, pumpA.z);
  await lampsReach(1, 0);
  await test('Black out');
  await lampsReach(0, 1);
  await says(/^Stopped$/);
  await button('Start pump A').tap();
  await says(/Start the backup generator\.$/);
  await walker.screenshot({ path: 'shots/blackout-refused.png' });
  for (const [width, height] of SIZES) {
    await walker.setViewportSize({ width, height });
    await button('Start pump A').tap();
    await walker.waitForTimeout(200);
    for (const problem of await crowded(walker)) errors.push(`In a blackout on a screen ${width} by ${height}: ${problem}`);
  }
  await visit('electrical room in the dark', 0, [24, 12.5], [24, 17]);
  const generator = workplace('Backup generator');
  const panelAt = { x: (generator.minX + generator.maxX) / 2, z: generator.minZ + 1 };
  await picture('blackout-room', panelAt.x, panelAt.z);
  await goTo(22.2, panelAt.z);
  await face(panelAt.x, panelAt.z);
  await says(/^Stopped$/);
  await button('Start generator').tap();
  await says(/^[2-9]\d% done$/);
  await walker.screenshot({ path: 'shots/blackout-starting.png' });
  await says(/^Running$/);
  await lampsReach(1, 0);
  await walker.screenshot({ path: 'shots/blackout-over.png' });
  if ((await walker.locator('.use:visible').count()) > 0) errors.push('A running generator still offered something to do');
  console.log('Blacked out the station, was refused a pump, walked to the backup generator and brought the lights back.');
  await test('Running plant');
  await goTo(24, 17);
  await goTo(24, 11);

  // Out of the turbine hall's east door to the gate, and look up at the sky.
  await visit('gate yard', 0, [26, 4], [30, 4], [43, 4], [43, 15], [48, 15], [62, 15]);
  await picture('gate', 72, 15);
  await send('touchStart', [430, 300]);
  await send('touchMove', [430, 160]);
  await send('touchEnd');
  await walker.waitForTimeout(100);
  await walker.screenshot({ path: 'shots/night-sky.png' });
  await send('touchStart', [430, 160]);
  await send('touchMove', [430, 300]);
  await send('touchEnd');
  await visit('north fence', 0, [62, -8]);
  await picture('fence', 30, -12);
  // Round the north side to the fuel yard, then home through the boiler house.
  await visit('fuel yard', 0, [-8, -8], [-8, 15]);
  await picture('fuel-yard', 0, 12);
  await visit('control room again', 4, [-3, 15], [2, 15], [6, 15], [14, 15], [14, 7], [17, 7], [21, 7], [21, 12], [21, 17], [24.5, 23.5]);
  await walker.close();

  for (const [name, level] of [['ground', 0], ['upper', 4], ['drum', 8]] as const) {
    const above = await open(844, 390, `?sharp&running&overhead&level=${level}`);
    await above.screenshot({ path: `shots/overhead-${name}.png` });
    await above.close();
  }
  // Three taps on the frame counter open the test menu.
  const tester = await open(844, 390, '?plain&running');
  if (await tester.locator('#sliders').isVisible()) errors.push('The test menu was open at the start');
  await toggleTestMenu(tester);
  if (!(await tester.locator('#sliders').isVisible())) errors.push('Three taps did not open the test menu');
  // The buttons under the menu still have to work, so step up to the board and back.
  await tester.getByRole('button', { name: 'Use board', exact: true }).tap();
  if (!(await tester.locator('#board').isVisible())) errors.push('The test menu covers the Use button');
  await tester.getByRole('button', { name: 'Leave board', exact: true }).tap();
  await tester.waitForTimeout(3000);
  await tester.screenshot({ path: 'shots/test-menu.png' });
  console.log(`Test menu: ${await tester.locator('#stats').textContent()}`);
  // Both looks can be switched while playing. Asking for zombies turns the new one on.
  const [look, zombies] = [tester.locator('#newLook'), tester.locator('#zombies')];
  if ((await look.isChecked()) || (await zombies.isChecked())) errors.push('?plain did not start in the plain look');
  if (await tester.locator('#loading').isVisible()) errors.push('The loading screen covered the plain look');
  await zombies.check();
  if (!(await look.isChecked())) errors.push('Asking for zombies did not turn on the new look');
  await tester.waitForFunction(() => (window as unknown as { deadLoad: () => State }).deadLoad().look === 'new', undefined, { timeout: 60000 });
  await tester.waitForTimeout(2000);
  await tester.screenshot({ path: 'shots/test-menu-new.png' });
  console.log(`New look: ${await tester.locator('#stats').textContent()}`);
  await look.uncheck();
  await tester.waitForFunction(() => (window as unknown as { deadLoad: () => State }).deadLoad().look === 'plain', undefined, { timeout: 10000 });
  if (await zombies.isChecked()) errors.push('The zombies stayed on in the plain look');
  await tester.close();

  // The game starts in the new look, without its zombies, behind a loading screen.
  // The night waits until that is gone.
  const starter = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  starter.on('pageerror', (e) => errors.push(e.message));
  await starter.goto(url);
  await starter.waitForFunction('window.deadLoad');
  const cover = starter.locator('#loading');
  if (!(await cover.isVisible())) errors.push('There was no loading screen');
  if ((await state(starter)).look !== 'loading') errors.push('The new look was not loading at the start');
  await starter.screenshot({ path: 'shots/loading.png' });
  await cover.waitFor({ state: 'hidden', timeout: 60000 });
  if ((await state(starter)).look !== 'new') errors.push('The loading screen went before the new look was ready');
  if (await starter.locator('#zombies').isChecked()) errors.push('The zombies were on at the start');
  await starter.waitForTimeout(1000);
  await starter.screenshot({ path: 'shots/start.png' });
  console.log('Started behind the loading screen, then in the new look.');
  await starter.close();

  // Everything the new look needs is made ready while it loads. Making it when a
  // door opens would stop the game for a moment.
  for (const [door, at] of [['boiler house', '17.2,7,4,90,0'], ['pump room', '21,16.2,4,0,0'], ['turbine hall', '27.2,26,0,-90,0']]) {
    const opener = await open(844, 390, `?running&zombies&at=${at}`);
    await opener.waitForFunction(() => (window as unknown as { deadLoad: () => State }).deadLoad().look === 'new', undefined, { timeout: 60000 });
    await opener.waitForTimeout(1000);
    const ready = (await state(opener)).prepared;
    await opener.getByRole('button', { name: 'Open door', exact: true }).tap();
    await opener.waitForTimeout(2000);
    const late = (await state(opener)).prepared - ready;
    if (late !== 0) errors.push(`Opening the ${door} door had to get ${late} more things ready`);
    if (!(await opener.getByRole('button', { name: 'Shut door', exact: true }).isVisible())) errors.push(`The ${door} door did not open`);
    console.log(`Opened the ${door} door in the new look, with ${late} things left to get ready.`);
    await opener.close();
  }

  // Steam starts and stops with the safety valves, and is made ready beforehand too.
  const steamer = await open(844, 390, '?running&at=6.9,8.2,8,138,14');
  const steaming = (some: boolean) =>
    steamer.waitForFunction((want) => (window as unknown as { deadLoad: () => State }).deadLoad().puffs > 0 === want, some, { timeout: 60000, polling: 'raf' });
  await steamer.waitForFunction(() => (window as unknown as { deadLoad: () => State }).deadLoad().look === 'new', undefined, { timeout: 60000 });
  await steamer.waitForTimeout(1000);
  const calm = await state(steamer);
  if (calm.puffs > 0) errors.push('There was steam with the safety valves shut');
  await toggleTestMenu(steamer);
  await steamer.getByRole('button', { name: 'Trip turbine', exact: true }).tap();
  await steaming(true);
  await steamer.waitForTimeout(1000);
  const extra = (await state(steamer)).prepared - calm.prepared;
  if (extra !== 0) errors.push(`Starting the steam had to get ${extra} more things ready`);
  await steamer.getByRole('button', { name: 'Running plant', exact: true }).tap();
  await steaming(false);
  console.log(`Tripping the turbine lifted the safety valves, with ${extra} things left to get ready for the steam. It stopped once they shut.`);
  await steamer.close();

  // A session starts cold and dark, with the steam isolation valve shut. Open it
  // by hand, then try the breaker with nothing to match.
  const colder = await open(844, 390, '?plain&sharp&at=35,10,4,0,-10');
  const words = colder.locator('#job .words');
  const reads = (wanted: RegExp) => words.filter({ hasText: wanted }).waitFor({ timeout: 40000 });
  await reads(/^Shut$/);
  await colder.screenshot({ path: 'shots/cold-valve.png' });
  await colder.getByRole('button', { name: 'Open valve', exact: true }).tap();
  await reads(/^\d+% open$/);
  await reads(/^Open$/);
  if (!(await colder.getByRole('button', { name: 'Close valve', exact: true }).isVisible())) errors.push('An open steam valve could not be shut again');
  await colder.close();
  const breaker = await open(844, 390, '?plain&sharp&at=37.5,19.8,4,-90,-6');
  await breaker.getByRole('button', { name: 'Close breaker', exact: true }).tap();
  await breaker.locator('#job .words').filter({ hasText: /backup generator/ }).waitFor({ timeout: 10000 });
  await breaker.screenshot({ path: 'shots/cold-breaker.png' });
  console.log('Started cold and dark, opened the steam isolation valve by hand and was refused at the breaker.');
  await breaker.close();

  const upright = await open(390, 844);
  await upright.screenshot({ path: 'shots/portrait.png' });
  console.log('Saved the pictures in shots/');
} finally {
  await browser.close();
  await server.close();
}
if (errors.length > 0) {
  console.error(`Page errors:\n${errors.join('\n')}`);
  process.exit(1);
}
