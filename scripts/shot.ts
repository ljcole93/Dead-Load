// Opens the built game on a phone-sized screen and plays through all that a
// player can do in it, with real touches on it, and saves pictures. Fails if the
// page reports an error or anything does not do what it should. `npm run look`
// counts the drawing work and takes pictures at named spots.
//
// The parts run side by side. Name some to do only those:
//   npm run shot -- board jobs
import { mkdirSync } from 'node:fs';
import type { Page } from 'playwright-core';
import player from '../src/data/player.json' with { type: 'json' };
import { ALARM_TEXT } from '../src/ui/alarmText.ts';
import { STATION } from '../src/world/layout.ts';
import type { Rect } from '../src/world/collision.ts';
import { workplace } from '../src/world/work.ts';
import { SIZES, crowdedReadings, workBoard } from './shot-board.ts';
import { FULL, type Game, type Stage, openTheatre } from './stage.ts';

const { BOUNDS } = STATION;
const RUNNING = '?sharp&running';
const began = performance.now();
mkdirSync('shots', { recursive: true });
const theatre = await openTheatre();
const { errors, open } = theatre;

type Say = (words: string) => void;
/** What the finger does: goes down, moves or lifts. */
type Touch = 'touchStart' | 'touchMove' | 'touchEnd';

/** Three quick taps on the frame counter, sent straight in, so a slow screen can't space them out. */
async function toggleTestMenu({ page, pictures }: Stage): Promise<void> {
  await page.locator('#fps').evaluate((counter) => {
    const { left, top, width, height } = counter.getBoundingClientRect();
    if (document.elementFromPoint(left + width / 2, top + height / 2) !== counter) throw new Error('A tap would miss the frame counter');
    for (let i = 0; i < 3; i++) counter.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
  });
  await pictures(1);
}

/** Taps a button by its words, once it is there. */
async function tap(stage: Stage, name: string, seconds = 5): Promise<void> {
  const button = stage.page.getByRole('button', { name, exact: true });
  if (!(await stage.until(() => button.isVisible(), seconds))) throw new Error(`There was no "${name}" button`);
  await button.tap({ timeout: 10000 });
  await stage.pictures(1);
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

/** Both thumbs at once: the left pushes forward and to the right while the right one drags. */
async function thumbs(say: Say): Promise<void> {
  const stage = await open(RUNNING);
  const touch = (type: Touch, points: [number, number, number][] = []) =>
    stage.thumbs.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([id, x, y]) => ({ id, x, y })) });
  async function push(): Promise<void> {
    await touch('touchStart', [[1, 150, 260], [2, 640, 240]]);
    await touch('touchMove', [[1, 170, 200], [2, 600, 250]]);
  }
  await stage.fine(true);
  await stage.pictures(2);
  await stage.snap('room');
  const start = await stage.state();
  await push();
  await stage.play(1.2);
  await stage.snap('walking');
  const moved = await stage.state();
  await touch('touchEnd');
  await stage.fine(false);
  // Push long enough to cross the map.
  await push();
  await stage.play(8);
  const end = await stage.state();
  await touch('touchEnd');

  if (Math.hypot(moved.x - start.x, moved.z - start.z) < 0.5) errors.push('The left thumb did not move');
  if (moved.yaw === start.yaw) errors.push('The right thumb did not look');
  const r = player.radius - 1e-6;
  if (end.x < BOUNDS.minX + r || end.z < BOUNDS.minZ + r || end.x > BOUNDS.maxX - r || end.z > BOUNDS.maxZ - r) {
    errors.push(`The player left the map: ${end.x}, ${end.z}`);
  }
  say(
    `Walked from (${start.x.toFixed(1)}, ${start.z.toFixed(1)}) to (${end.x.toFixed(1)}, ${end.z.toFixed(1)}). ` +
      `${start.calls} draw calls, ${start.triangles} triangles at the start.`,
  );
  await stage.close();
}

/** Steps up to the board, makes the drum swell, trips the turbine, acknowledges the alarms and leaves. */
async function board(say: Say): Promise<void> {
  const stage = await open(RUNNING);
  const { page } = stage;
  const press = (name: string) => tap(stage, name);
  const gauge = async (name: string): Promise<number> =>
    parseInt((await page.locator('.panel', { has: page.getByText(name, { exact: true }) }).locator('.value').textContent()) ?? '', 10);
  /** Waits until a gauge reads past a number, or gives up and says so. */
  async function waitForGauge(name: string, wanted: (value: number) => boolean, what: string): Promise<void> {
    if (!(await stage.until(async () => wanted(await gauge(name)), 60))) errors.push(`${what}: ${name} reads ${await gauge(name)}%`);
  }
  await press('Use board');
  if (!(await page.locator('#board').isVisible())) errors.push('The board did not open');
  if (await page.locator('#handheld').isVisible()) errors.push('The handheld covers the board');
  await waitForGauge('Drum level', (level) => level === 50, 'The board did not read the plant');
  await stage.picture('board');
  for (const [width, height] of SIZES) {
    await stage.resize(width, height);
    for (const text of await cutOff(page)) errors.push(`The alarm "${text}" is cut off on a screen ${width} wide`);
  }
  // The test menu opens over the alarms and leaves the trends in view.
  await toggleTestMenu(stage);
  await press('Raise load');
  await waitForGauge('Drum level', (level) => level >= 55, 'Raising load did not swell the drum');
  await waitForGauge('Drum level', (level) => level <= 53, 'The swell did not pass');
  await press('Cut load');
  await press('Cut load');
  await waitForGauge('Drum level', (level) => level <= 42, 'Cutting load did not shrink the drum');
  await waitForGauge('Drum level', (level) => level >= 48, 'The shrink did not pass');
  await stage.picture('board-swell');
  await press('Trip turbine');
  await toggleTestMenu(stage);
  await stage.play(1);
  await stage.picture('board-trip');
  const tile = page.locator('#board .alarm', { hasText: 'Turbine trip' });
  if (!(await tile.locator('.first').isVisible())) errors.push('The first alarm in the trip was not marked');
  await press('Acknowledge');
  await stage.play(0.5);
  if ((await page.locator('#board .alarm.sounding').count()) > 0) errors.push('Acknowledging did not quiet the alarms');
  await stage.picture('board-acknowledged');
  await press('Leave');
  await stage.play(0.5);
  if (await page.locator('#board').isVisible()) errors.push('One tap did not leave the board');
  if (!(await page.locator('#handheld').getByText('Turbine trip').isVisible())) errors.push('The handheld did not show the newest alarm');
  await stage.picture('handheld');
  for (const [width, height] of SIZES) {
    await stage.resize(width, height);
    for (const problem of await crowdedReadings(page)) errors.push(`On the handheld, ${width} by ${height}: ${problem}`);
    await stage.picture(`handheld-readings-${width}`);
  }
  say('Read the board, saw the drum swell and shrink, tripped the turbine and acknowledged it.');
  await stage.close();
}

async function operate(say: Say): Promise<void> {
  const stage = await open(RUNNING);
  say(await workBoard(stage, errors));
  await stage.close();
}

/** Pushes the left thumb straight up, well past the edge of the stick. */
async function sprint(say: Say): Promise<void> {
  const stage = await open(RUNNING);
  const { page } = stage;
  const drag = (type: Touch, y?: number) => stage.thumbs.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ id: 1, x: 150, y }] });
  async function push(): Promise<void> {
    await drag('touchStart', 300);
    await drag('touchMove', 190);
  }
  await stage.fine(true);
  const before = await stage.state();
  await push();
  await stage.play(1);
  await stage.snap('sprinting');
  const sprinting = await stage.state();
  if (!(sprinting.stamina < 1)) errors.push('Pushing past the edge did not sprint');
  if (!(await page.locator('#stamina').isVisible())) errors.push('The stamina bar did not appear');
  await drag('touchEnd');
  await stage.fine(false);
  await push();
  if (!(await stage.until(() => page.evaluate(() => document.querySelector('#stamina.spent') !== null), 30))) throw new Error('Sprinting never emptied the bar');
  await stage.picture('spent');
  await drag('touchEnd');
  // Partly refilled: pushing again must not sprint yet.
  const fill = () => page.evaluate(() => parseFloat(document.querySelector<HTMLElement>('#staminaFill')?.style.width ?? '0'));
  if (!(await stage.until(async () => (await fill()) > 50, 30))) throw new Error('The stamina bar did not refill');
  await stage.fine(true);
  const waiting = await stage.state();
  await push();
  await stage.play(0.5);
  await stage.snap('refilling');
  if (!((await stage.state()).stamina > waiting.stamina)) errors.push('Sprinted before the bar was full again');
  await drag('touchEnd');
  await stage.fine(false);
  if (!(await stage.until(() => page.locator('#stamina').isHidden(), 30))) throw new Error('The stamina bar never went away');
  say(`Sprinted ${Math.hypot(sprinting.x - before.x, sprinting.z - before.z).toFixed(1)} m in a second, emptied the bar and refilled it.`);
  await stage.close();
}

/** Somebody who gets about the station by thumb. */
function walkerOn(stage: Stage, say: Say) {
  const { page } = stage;
  const send = (type: Touch, point?: [number, number]) =>
    stage.thumbs.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [{ id: 1, x: point[0], y: point[1] }] : [] });
  /** Drags the right thumb, between the handheld and the buttons. Positive turns right. */
  async function turn(degrees: number): Promise<void> {
    const across = 90;
    while (Math.abs(degrees) > 0.5) {
      // One drag can't be longer than the screen.
      const part = Math.max(-90, Math.min(90, degrees));
      const pixels = part / player.lookDegreesPerPixel;
      const from = 640 - pixels / 2;
      const on = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.id, [from, across] as const);
      if (on !== 'view') throw new Error(`The turning thumb would land on ${on || 'a button'}`);
      await send('touchStart', [from, across]);
      await send('touchMove', [640 + pixels / 2, across]);
      await send('touchEnd');
      degrees -= part;
    }
    await stage.pictures(1);
  }
  /** Turns toward a point on the map. */
  async function face(x: number, z: number): Promise<void> {
    const now = await stage.state();
    const yaw = Math.atan2(now.x - x, now.z - z);
    const left = Math.atan2(Math.sin(yaw - now.yaw), Math.cos(yaw - now.yaw));
    await turn((-left * 180) / Math.PI);
  }
  /** Walks to a point, opening any door in the way. */
  async function goTo(x: number, z: number): Promise<void> {
    for (let tries = 0; tries < 200; tries++) {
      const now = await stage.state();
      const left = Math.hypot(x - now.x, z - now.z);
      if (left < 0.35) return;
      if (await page.getByRole('button', { name: 'Open door', exact: true }).isVisible()) {
        await tap(stage, 'Open door');
        await stage.play(0.5);
      }
      await face(x, z);
      // Ease off when close, so as not to overshoot.
      await send('touchStart', [150, 300]);
      await send('touchMove', [150, left > 1.5 ? 245 : 270]);
      await stage.play(Math.min(0.6, Math.max(0.1, (left - 0.3) * 0.3)));
      await send('touchEnd');
    }
    throw new Error(`Never got to ${x}, ${z}: ${JSON.stringify(await stage.state())}`);
  }
  async function visit(name: string, height: number, ...path: [number, number][]): Promise<void> {
    for (const [x, z] of path) await goTo(x, z);
    const now = await stage.state();
    if (Math.abs(now.y - height) > 0.05) errors.push(`${name} is at ${now.y} m, not ${height} m`);
    say(`Reached the ${name}: ${now.calls} draw calls, ${now.triangles} triangles.`);
  }
  async function picture(name: string, x: number, z: number): Promise<void> {
    await face(x, z);
    await stage.picture(name);
  }
  return { send, turn, face, goTo, visit, picture };
}

/** From the control room through every room, by every stair, to the pump room's far door. */
async function indoors(say: Say): Promise<void> {
  const stage = await open(RUNNING);
  const { goTo, visit, picture } = walkerOn(stage, say);
  await picture('control-room', 44, 19);
  // At the window, looking out and down into the turbine hall.
  await goTo(26.8, 25.5);
  await picture('overlook', 37, 19);
  // Over the pump room to the boiler house, and up to the drum.
  await visit('walkway', 4, [21, 17], [21, 12], [21, 7], [17, 7]);
  await picture('walkway', 22, 10);
  await visit('drum platform', 13.2, [14, 7], [14, 9], [12, 9], [12, 1], [9, 1], [9, 9], [6, 9]);
  await picture('drum', 7, 24);
  // Down the other drum stair, then down between the boilers to the ground.
  await visit('boiler house', 0, [6, 20], [9, 20], [9, 28], [12, 28], [12, 20], [14, 20], [14, 15], [5, 15]);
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
  await visit('pump room again', 0, [30, 4], [26, 4]);
  await stage.close();
}

/** From the pump room round the outside of the station, and home through the boiler house. */
async function outdoors(say: Say): Promise<void> {
  const stage = await open(`${RUNNING}&at=24,11,0,0,0`);
  const { send, visit, picture } = walkerOn(stage, say);
  // Out of the turbine hall's east door to the gate, and look up at the sky.
  await visit('gate yard', 0, [26, 4], [30, 4], [43, 4], [43, 15], [48, 15], [62, 15]);
  await picture('gate', 72, 15);
  await send('touchStart', [430, 300]);
  await send('touchMove', [430, 160]);
  await send('touchEnd');
  await stage.pictures(1);
  await stage.picture('night-sky');
  await send('touchStart', [430, 160]);
  await send('touchMove', [430, 300]);
  await send('touchEnd');
  await visit('north fence', 0, [62, -8]);
  await picture('fence', 30, -12);
  // Round the north side to the fuel yard.
  await visit('fuel yard', 0, [-8, -8], [-8, 15]);
  await picture('fuel-yard', 0, 12);
  await visit('control room again', 4, [-3, 15], [2, 15], [6, 15], [14, 15], [14, 7], [17, 7], [21, 7], [21, 12], [21, 17], [24.5, 23.5]);
  await stage.close();
}

/** The hands-on jobs: the feed pumps, the stuck valve, and a blackout. Starts where the way in from the turbine hall ends. */
async function jobs(say: Say): Promise<void> {
  const stage = await open(`${RUNNING}&at=26,4,0,90,0`);
  const { page } = stage;
  const { send, turn, face, goTo, visit, picture } = walkerOn(stage, say);
  const panel = page.locator('#job .words');
  const said = async (words: RegExp): Promise<boolean> => (await panel.isVisible()) && words.test((await panel.textContent()) ?? '');
  const says = async (words: RegExp, seconds = 30): Promise<void> => {
    if (!(await stage.until(() => said(words), seconds))) throw new Error(`The job panel never said ${words}: ${await panel.textContent()}`);
  };
  const nothingToDo = async (): Promise<boolean> => (await page.locator('.use:visible').count()) === 0;
  /** Presses a button in the test menu, and shuts it again. */
  async function test(name: string): Promise<void> {
    await toggleTestMenu(stage);
    await tap(stage, name);
    await toggleTestMenu(stage);
  }

  // Trip the running pump, start the standby at its drive and reset the first one at its own.
  // Nothing is offered at a pump itself.
  const [pumpA, pumpB] = ['Feed pump A', 'Feed pump B'].map((name) => {
    const at = workplace(name);
    return { x: at.minX + 0.5, z: (at.minZ + at.maxZ) / 2 };
  }) as [{ x: number; z: number }, { x: number; z: number }];
  await goTo(22, 6);
  await goTo(24.2, (pumpA.z + pumpB.z) / 2);
  await face(pumpA.x, pumpA.z);
  await says(/^Running$/);
  if (!(await nothingToDo())) errors.push('A pump that runs as it should offered something to do');
  await test('Trip feed pump');
  await says(/^Stopped$/);
  await stage.picture('pump-tripped');
  await face(pumpB.x, pumpB.z);
  await says(/^Stopped$/);
  await stage.picture('pump-standby');
  if (!(await nothingToDo())) errors.push('A stopped pump offered something to do');
  const [door, doorB] = ['Feed pump A controller', 'Feed pump B controller'].map((name) => {
    const at = workplace(name);
    return { x: (at.minX + at.maxX) / 2, z: at.minZ };
  }) as [{ x: number; z: number }, { x: number; z: number }];
  await goTo(24.2, doorB.z - 1);
  await goTo(doorB.x, doorB.z - 1);
  await face(doorB.x, doorB.z);
  await tap(stage, 'Start pump B');
  await says(/^Running$/);
  await goTo(24.2, doorB.z - 1);
  await goTo(24.2, (pumpA.z + pumpB.z) / 2);
  await face(pumpA.x, pumpA.z);
  await says(/^Stopped$/);
  if (!(await nothingToDo())) errors.push('A tripped pump offered something to do at the pump');
  await goTo(24.2, door.z - 1);
  await goTo(door.x, door.z - 1);
  await face(door.x, door.z);
  await says(/^Stopped$/);
  await stage.picture('controller-tripped');
  await tap(stage, 'Reset pump A');
  await says(/^[2-9]\d% done$/);
  await stage.picture('pump-resetting');
  await says(/^Stopped$/);
  await stage.picture('controller-reset');
  if (!(await stage.until(() => page.getByRole('button', { name: 'Start pump A', exact: true }).isVisible(), 5))) throw new Error('Pump A was never reset');
  say('Tripped feed pump A, started pump B at its drive and reset pump A at its own.');

  // Stick the valve. Turn it by hand and let go, then start to free it, look
  // away, walk off partway, come back and finish.
  const { at } = STATION.VALVE;
  await goTo(19, at.z);
  await goTo(17.5, at.z);
  await face(16, at.z);
  await says(/set from the board$/);
  await stage.picture('valve');
  await test('Stick valve');
  await says(/^Stuck at/);
  await stage.picture('valve-stuck');
  const stuck = (await stage.state()).valve;
  await tap(stage, 'Open valve');
  if (!(await stage.until(async () => (await stage.state()).valve > stuck + 0.1, 30))) throw new Error('The stuck valve did not turn by hand');
  await tap(stage, 'Let go');
  await stage.play(0.2);
  const byHand = (await stage.state()).valve;
  await stage.play(1);
  if ((await stage.state()).valve !== byHand) errors.push('The valve kept turning after letting go');
  await tap(stage, 'Free valve');
  await says(/^[2-9]\d% done$/);
  await turn(40);
  await stage.picture('freeing');
  await turn(-40);
  await send('touchStart', [150, 260]);
  await send('touchMove', [150, 315]);
  if (!(await stage.until(async () => (await stage.state()).x > 18.6, 10))) throw new Error('Could not walk away from the valve');
  await send('touchEnd');
  await goTo(17.5, at.z);
  await face(16, at.z);
  const again = page.getByRole('button', { name: /^Free valve \(\d+%\)$/ });
  if (!(await stage.until(() => again.isVisible(), 5))) throw new Error('The valve forgot how far it had been freed');
  const left = await again.textContent();
  await stage.picture('half-freed');
  // This is as many buttons as there ever are, with the longest words on them.
  for (const [width, height] of SIZES) {
    await stage.resize(width, height);
    for (const problem of await crowded(page)) errors.push(`At the valve on a screen ${width} by ${height}: ${problem}`);
    if (width === SIZES[0][0]) await stage.snap('half-freed-small');
  }
  await stage.resize(FULL.width, FULL.height);
  await again.tap();
  await says(/set from the board$/);
  await stage.picture('freed');
  if (!(await nothingToDo())) errors.push('A freed valve still offered something to do');
  say(`Turned the stuck valve from ${Math.round(stuck * 150)}% to ${Math.round(byHand * 150)}% by hand, left "${left}", came back and freed it.`);

  // Black out the station, be refused a pump, find the backup generator by the
  // emergency lamps and bring the lights back.
  async function lampsReach(station: number, emergency: number): Promise<void> {
    const there = await stage.until(async () => {
      const { lamps } = await stage.state();
      return lamps.station === station && lamps.emergency === emergency;
    }, 10);
    if (!there) throw new Error(`The lamps never reached ${station} and ${emergency}: ${JSON.stringify((await stage.state()).lamps)}`);
  }
  await goTo(22, 9.8);
  await goTo(24.2, door.z - 1);
  await goTo(door.x, door.z - 1);
  await face(door.x, door.z);
  await lampsReach(1, 0);
  await test('Black out');
  await lampsReach(0, 1);
  await says(/^Stopped$/);
  await tap(stage, 'Start pump A');
  await says(/Start the backup generator\.$/);
  await stage.picture('blackout-refused');
  for (const [width, height] of SIZES) {
    await stage.resize(width, height);
    await tap(stage, 'Start pump A');
    await stage.play(0.2);
    for (const problem of await crowded(page)) errors.push(`In a blackout on a screen ${width} by ${height}: ${problem}`);
  }
  await stage.resize(FULL.width, FULL.height);
  await goTo(24.2, door.z - 1);
  await visit('electrical room in the dark', 0, [24, 12.5], [24, 17]);
  const generator = workplace('Backup generator');
  const panelAt = { x: (generator.minX + generator.maxX) / 2, z: generator.minZ + 1 };
  await picture('blackout-room', panelAt.x, panelAt.z);
  await goTo(22.2, panelAt.z);
  await face(panelAt.x, panelAt.z);
  await says(/^Stopped$/);
  await tap(stage, 'Start generator');
  await says(/^[2-9]\d% done$/);
  await stage.picture('blackout-starting');
  await says(/^Running$/);
  await lampsReach(1, 0);
  await stage.picture('blackout-over');
  if (!(await nothingToDo())) errors.push('A running generator still offered something to do');
  say('Blacked out the station, was refused a pump, walked to the backup generator and brought the lights back.');
  await stage.close();
}

/** A feed pump's two ways of stopping, which nothing but the lamp and the handle may tell apart. */
const TRIPS = { overload: 'Trip feed pump', breaker: 'Trip pump breaker' } as const;
type Kind = keyof typeof TRIPS;

/** Where the player stands to work pump A, its controller and its breaker, and what they face there. */
function pumpPlaces() {
  const [pump, controller, breaker] = ['Feed pump A', 'Feed pump A controller', 'Feed pump A breaker'].map(workplace) as [Rect, Rect, Rect];
  const middle = (r: Rect) => ({ x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2 });
  return {
    pump: { stand: [24.2, middle(pump).z], face: [pump.minX + 0.5, middle(pump).z] },
    controller: { stand: [middle(controller).x, controller.minZ - 1], face: [middle(controller).x, controller.minZ] },
    breaker: { stand: [breaker.maxX + 1.1, middle(breaker).z], face: [breaker.maxX, middle(breaker).z] },
  } as const;
}

/** Everything written on the screen just now, but for the frame counter. */
const wordsOnScreen = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const counter = document.querySelector<HTMLElement>('#fps')!;
    return document.body.innerText.replace(counter.innerText, '').trim();
  });

/** The alarms that follow how the plant is doing, and so can arrive a moment sooner in one run than in another. */
const PLANT_ALARMS = Object.entries(ALARM_TEXT).flatMap(([alarm, text]) => (alarm === 'feedPumpTripped' ? [] : [text]));

/**
 * The words of the same stop in two runs, but for what moves by itself: the
 * readings on the handheld, and its newest alarm once either run has one of the
 * plant's there. Whatever else is written has to match to the letter.
 */
function comparable(one: string, other: string): [string, string] {
  const gauges = (words: string) => words.replace(/\b(Load|Pressure|Drum level)(\s+)[\d.]+( MW| psi|%)/g, '$1$2#$3');
  const moved = PLANT_ALARMS.some((alarm) => one.includes(alarm) || other.includes(alarm));
  const alarms = (words: string) => (moved ? [...PLANT_ALARMS, ALARM_TEXT.feedPumpTripped].reduce((left, alarm) => left.replaceAll(alarm, '(alarm)'), words) : words);
  return [alarms(gauges(one)), alarms(gauges(other))];
}

/**
 * Trips feed pump A each way and does the very same things both times. Every
 * word on the screen has to match, so that only the lamp and the handle say
 * which it was. Then each is reset, first at the wrong one of the two.
 */
async function breakers(say: Say): Promise<void> {
  const places = pumpPlaces();
  const heard = {} as Record<Kind, string[]>;
  for (const kind of ['overload', 'breaker'] as const) {
    const stage = await open(`${RUNNING}&at=26,4,0,90,0`);
    const { page } = stage;
    const { send, goTo, face } = walkerOn(stage, say);
    /** Looking straight ahead, as one walks up. The panel naming the place has to keep to the upper half, clear of what is worked there. */
    const straight = async (name: string): Promise<void> => {
      const box = await page.locator('#job').boundingBox();
      if (box && box.y + box.height > FULL.height / 2) errors.push(`The job panel reaches down to ${box.y + box.height} of ${FULL.height} at ${name}`);
      await stage.picture(name);
    };
    /** From a step back the handles are low on the screen, so the view is tipped down. */
    const lookingDown = async (name: string, pixels = 55): Promise<void> => {
      const tilt = async (from: number, to: number): Promise<void> => {
        await send('touchStart', [640, from]);
        await send('touchMove', [640, to]);
        await send('touchEnd');
        await stage.pictures(1);
      };
      await tilt(120, 120 + pixels);
      await stage.picture(name);
      await tilt(120 + pixels, 120);
    };
    const words: string[] = [];
    const listen = async (): Promise<void> => void words.push(await wordsOnScreen(page));
    const test = async (name: string): Promise<void> => {
      await toggleTestMenu(stage);
      await tap(stage, name);
      await toggleTestMenu(stage);
    };
    type Place = keyof typeof places;
    const lookAtPlace = async (place: Place): Promise<void> => {
      await face(...places[place].face);
      await stage.play(0.3);
    };
    const walk = async (...path: (readonly [number, number])[]): Promise<void> => {
      for (const [x, z] of path) await goTo(x, z);
    };
    const toElectrical = () => walk([24.2, 12], [24, 13], [24, 16.5], [18.2, 16.5], places.breaker.stand);
    const fromElectrical = () => walk([18.2, 16.5], [24, 16.5], [24, 13], [24.2, 12]);
    const reset = async (): Promise<void> => {
      await tap(stage, 'Reset pump A');
      await stage.play(4.5);
    };

    // As it is with nothing wrong: the drive running and the handle on.
    await walk([22, 6], [24.2, 9.5], [24.2, 12], places.controller.stand);
    await lookAtPlace('controller');
    if (kind === 'overload') await straight('lamp-running');
    await toElectrical();
    await lookAtPlace('breaker');
    if (kind === 'overload') await straight('handle-on');
    await fromElectrical();
    await walk(places.pump.stand);

    await test(TRIPS[kind]);
    await lookAtPlace('pump');
    await listen();
    if ((await page.locator('.use:visible').count()) > 0) errors.push(`A tripped pump offered something to do at the pump (${kind})`);
    await walk([24.2, 12], places.controller.stand);
    await lookAtPlace('controller');
    await listen();
    if (await page.getByRole('button', { name: 'Start pump A', exact: true }).isVisible()) errors.push(`A tripped drive offered to start (${kind})`);
    await straight(`lamp-${kind}`);
    await toElectrical();
    await lookAtPlace('breaker');
    await listen();
    if (kind === 'breaker') await straight('handle-tripped');
    // Stood back, with pump B's door alongside to compare.
    await walk([18.7, places.breaker.face[1] + 1]);
    await face(places.breaker.face[0], places.breaker.face[1] + 1);
    await lookingDown(kind === 'breaker' ? 'handles-tripped-and-on' : 'handles-both-on');
    await test('Black out');
    await stage.play(1);
    await listen();
    await lookingDown(kind === 'breaker' ? 'handles-tripped-and-on-blackout' : 'handles-both-on-blackout');
    await fromElectrical();
    await walk(places.controller.stand);
    await lookAtPlace('controller');
    await listen();
    await straight(`lamp-${kind}-blackout`);
    await test('Running plant');
    await test(TRIPS[kind]);

    // The wrong one first: it finishes like any other, says nothing and is still offered.
    const [wrong, right]: [Place, Place] = kind === 'overload' ? ['breaker', 'controller'] : ['controller', 'breaker'];
    let at: Place = 'controller';
    const goToPlace = async (place: Place): Promise<void> => {
      if (place !== at) await (place === 'breaker' ? toElectrical() : fromElectrical().then(() => walk(places.controller.stand)));
      at = place;
      await lookAtPlace(place);
    };
    await goToPlace(wrong);
    await reset();
    const panel = (await page.locator('#job').innerText()).trim();
    if (!/Stopped/.test(panel)) errors.push(`A reset at the wrong one said something (${kind}): ${panel}`);
    if (!(await page.getByRole('button', { name: 'Reset pump A', exact: true }).isVisible())) errors.push(`A reset at the wrong one was not offered again (${kind})`);
    await goToPlace(right);
    await reset();
    if (await page.getByRole('button', { name: 'Reset pump A', exact: true }).isVisible()) errors.push(`The right reset did not reset (${kind})`);
    if (right === 'controller' && !(await page.getByRole('button', { name: 'Start pump A', exact: true }).isVisible())) errors.push('A reset drive did not offer to start');
    await straight(`reset-${kind}`);
    heard[kind] = words;
    await stage.close();
  }
  let same = heard.overload.length === heard.breaker.length;
  heard.overload.forEach((words, i) => {
    const [overload, breaker] = comparable(words, heard.breaker[i] ?? '');
    if (overload === breaker) return;
    same = false;
    errors.push(`The words differ between the two trips at stop ${i + 1}:\n${overload}\n---\n${breaker}`);
  });
  // The pump's own alarm is one of the words, so it has to have been there to compare.
  for (const [kind, words] of Object.entries(heard)) if (!words[0]?.includes(ALARM_TEXT.feedPumpTripped)) errors.push(`The ${kind} trip raised no "${ALARM_TEXT.feedPumpTripped}"`);
  if (same) say(`Tripped pump A by its overload and by its breaker: ${heard.overload.length} stops, the same words on screen at each but for the live readings.`);
}

/** A feed pump's discharge gauge from where it is started: running, stopped, held back by a stuck valve and in the dark. */
async function gauges(say: Say): Promise<void> {
  const stage = await open(`${RUNNING}&at=24.6,10.3,0,-44,-12`);
  const test = async (name: string): Promise<void> => {
    await toggleTestMenu(stage);
    await tap(stage, name);
    await toggleTestMenu(stage);
    await stage.play(2);
  };
  await stage.picture('gauge-running');
  await test('Trip feed pump');
  await stage.picture('gauge-stopped');
  await test('Running plant');
  await test('Stick valve');
  await stage.picture('gauge-valve-stuck');
  await test('Black out');
  await stage.picture('gauge-blackout');
  say('Pictured pump A’s discharge gauge running, tripped, with the valve stuck and in a blackout.');
  await stage.close();

  // A drive's door seen straight on, with nothing over it.
  const door = await open(`${RUNNING}&at=8.05,2,0,0,-22`);
  await door.page.addStyleTag({ content: '#job, #handheld, #fullscreen, #use { display: none !important }' });
  await door.picture('drive-door');
  say('Pictured a drive’s door straight on.');
  await door.close();
}

/**
 * The longest way round for a tripped breaker: from the board to the drive, on
 * to the breaker, back to the drive to start it and then to the board, walking.
 */
async function worst(say: Say): Promise<void> {
  const places = pumpPlaces();
  const stage = await open(`${RUNNING}&at=24.5,23.5,4,-90,0`);
  const { page } = stage;
  const { goTo, face } = walkerOn(stage, say);
  const clock = () => page.evaluate(() => performance.now() / 1000);
  const walk = async (...path: (readonly [number, number])[]): Promise<void> => {
    for (const [x, z] of path) await goTo(x, z);
  };
  const toPumps = [[27, 19], [30, 19], [30, 16], [30, 8], [30, 4], [26, 4], [24.2, 6]] as const;
  await toggleTestMenu(stage);
  await tap(stage, 'Trip pump breaker');
  await toggleTestMenu(stage);
  const began = await clock();
  const lap = async (): Promise<number> => Math.round((await clock()) - began);
  await walk(...toPumps, [24.2, 12], places.controller.stand);
  await face(...places.controller.face);
  await tap(stage, 'Reset pump A');
  await stage.play(4.5);
  const controller = await lap();
  await walk([24.2, 12], [24, 13], [24, 16.5], [18.2, 16.5], places.breaker.stand);
  await face(...places.breaker.face);
  await tap(stage, 'Reset pump A');
  await stage.play(4.5);
  const reset = await lap();
  await walk([18.2, 16.5], [24, 16.5], [24, 13], [24.2, 12], places.controller.stand);
  await face(...places.controller.face);
  await tap(stage, 'Start pump A');
  await stage.play(2.5);
  await tap(stage, 'Switch to REMOTE');
  await stage.play(1.5);
  const started = await lap();
  await walk([24.2, 12], ...[...toPumps].reverse(), [24.5, 23.5]);
  await face(26.5, 23.5);
  const back = await lap();
  say(`Worst case for a tripped breaker, walking: controller reset at ${controller} s, breaker reset at ${reset} s, started at the drive and back in REMOTE at ${started} s, back at the board at ${back} s.`);
  await stage.close();
}

/**
 * One breakdown nobody asked for, from its sign on the handheld to its fix by
 * thumb. With this seed the first to go is the chute above feeder A. The feeder
 * is stopped and started at the board, and the chute cleared under it.
 */
async function casualty(say: Say): Promise<void> {
  const stage = await open(`${RUNNING}&seed=170&at=24.5,23.5,4,-90,0`, { breakdowns: true, step: 0.1 });
  const { page } = stage;
  const { goTo, face } = walkerOn(stage, say);
  const panel = page.locator('#job .words');
  const sign = page.locator('#handheld').getByText(ALARM_TEXT.fuelNotReachingFurnace);
  const says = async (words: string): Promise<void> => {
    if (!(await stage.until(async () => (await panel.isVisible()) && (await panel.textContent()) === words, 30)))
      throw new Error(`The job panel never said "${words}": ${await panel.textContent()}`);
  };
  // Switched off in the test menu, nothing breaks, however long it is left.
  const toggle = async (): Promise<void> => {
    await toggleTestMenu(stage);
    await page.getByRole('checkbox', { name: 'Random breakdowns' }).tap();
    await toggleTestMenu(stage);
  };
  await toggle();
  await stage.play(140);
  const quiet = (await page.locator('#handheld').textContent()) ?? '';
  if (!quiet.includes('No alarms')) errors.push(`Something broke down with random breakdowns off: ${quiet}`);
  await toggle();
  let waited = 0;
  for (; !(await sign.isVisible()); waited += 5) {
    if (waited > 140) throw new Error('Nothing broke down');
    await stage.play(5);
  }
  const toFeeder = async (): Promise<void> => {
    for (const [x, z] of [[21, 17], [21, 12], [21, 7], [17, 7], [14, 7], [13.8, 12], [10.6, 12]] as const) await goTo(x, z);
    await face(9, 12);
  };
  /** Back to the board, to stop the feeder or start it. Stopping asks for a second press. */
  const atBoard = async (presses: number, then: 'Stopped' | 'Running', name: string): Promise<void> => {
    for (const [x, z] of [[13.8, 12], [14, 7], [17, 7], [21, 7], [21, 12], [21, 17], [24.5, 23.5]] as const) await goTo(x, z);
    await face(26.5, 23.5);
    await tap(stage, 'Use board');
    await tap(stage, 'Machines');
    const feeder = page.locator('#board button.switch', { hasText: 'Feeder A' });
    await feeder.tap();
    await stage.pictures(1);
    // A stop asks first, and the button says that in place of its name.
    if (presses === 2) {
      await page.locator('#board button.switch', { hasText: 'Press again to stop' }).tap();
      await stage.pictures(1);
    }
    if (!(await stage.until(async () => ((await feeder.textContent()) ?? '').includes(then), 10))) errors.push(`Feeder A never said ${then} on the board: ${await feeder.textContent()}`);
    await stage.picture(name);
    await tap(stage, 'Leave');
  };
  await toFeeder();
  await says('Turning, but no fuel is coming down');
  await stage.picture('casualty-sign');
  await tap(stage, 'Clear chute A');
  await says('Stop feeder A first, at its drive or the board.');
  await stage.picture('casualty-refused');
  await atBoard(2, 'Stopped', 'casualty-stopped');
  await toFeeder();
  await says('Stopped. Its chute is plugged');
  await tap(stage, 'Clear chute A');
  await says('Stopped');
  await atBoard(1, 'Running', 'casualty-fixed');
  say(`A chute plugged by itself after about ${waited} s, and was cleared by thumb.`);
  await stage.close();
}

/** Every drive from in front, with its button, stopped and running. Nothing is offered at the machines. */
async function drives(say: Say): Promise<void> {
  const motors = [
    { name: 'Feed pump A', label: 'pump A', runs: true },
    { name: 'Feed pump B', label: 'pump B', runs: false },
    { name: 'ID fan', label: 'fan', runs: true },
    { name: 'Primary air fan', label: 'fan', runs: true },
  ];
  for (const { name, label, runs } of motors) {
    const cabinet = STATION.EQUIPMENT.find((e) => e.name === `${name} controller`)!;
    const south = cabinet.faces === 'south';
    const x = (cabinet.minX + cabinet.maxX) / 2;
    const z = south ? cabinet.maxZ + 1.4 : cabinet.minZ - 1.4;
    const stage = await open(`${RUNNING}&at=${x},${z},0,${south ? 0 : 180},-7`);
    const slug = name.toLowerCase().replaceAll(' ', '-');
    const [first, second] = runs ? (['Stop', 'Start'] as const) : (['Start', 'Stop'] as const);
    /** Waits for just these buttons, then pictures the door with them. */
    const offers = async (buttons: string[], picture: string): Promise<void> => {
      for (const button of buttons) {
        if (!(await stage.until(() => stage.page.getByRole('button', { name: button, exact: true }).isVisible(), 20))) throw new Error(`The ${name} drive never offered "${button}"`);
      }
      if ((await stage.page.locator('.use:visible').count()) !== buttons.length) errors.push(`The ${name} drive offered more than ${buttons.join(' and ')}`);
      for (const problem of await crowded(stage.page)) errors.push(`At the ${name} drive: ${problem}`);
      await stage.play(0.5);
      await stage.picture(`drive-${slug}-${picture}`);
    };
    await offers([`${first} ${label}`], 'remote');
    await tap(stage, `${first} ${label}`);
    await offers([`${second} ${label}`, 'Switch to REMOTE'], `local-${second.toLowerCase()}`);
    await tap(stage, `${second} ${label}`);
    await offers([`${first} ${label}`, 'Switch to REMOTE'], `local-${first.toLowerCase()}`);
    await tap(stage, 'Switch to REMOTE');
    await offers([`${first} ${label}`], 'remote-again');
    await stage.close();
  }
  say('Stopped and started every motor at its drive.');
}

/**
 * A tripped pump from start to finish: reset at its drive, refused at the board,
 * started at the drive, refused again and then turned back to REMOTE.
 */
async function local(say: Say): Promise<void> {
  const places = pumpPlaces();
  const drive = `${places.controller.stand[0]},${places.controller.stand[1]},0,180,-7`;
  const desk = '24.5,23.5,4,-90,0';
  const stage = await open(`${RUNNING}&at=${drive}`);
  const { page } = stage;
  const { face } = walkerOn(stage, say);
  const stand = async (place: string): Promise<void> => {
    await page.evaluate((at) => (window as unknown as Game).standAt(at), place);
    await stage.play(0.5);
  };
  const button = page.locator('#board button.switch', { hasText: 'Feed pump A' });
  /** Presses pump A on the board, which has to answer with these words and change nothing. */
  const refused = async (words: RegExp, state: RegExp, picture: string): Promise<void> => {
    await stand(desk);
    await face(26.5, 23.5);
    await tap(stage, 'Use board');
    await tap(stage, 'Machines');
    await button.tap();
    await stage.pictures(1);
    if (!(await stage.until(() => page.locator('#board').getByText(words).isVisible(), 3))) errors.push(`The board never said ${words}`);
    const said = (await button.textContent()) ?? '';
    if (!state.test(said)) errors.push(`Pump A on the board said "${said}", not ${state}`);
    await stage.picture(picture);
    // Its words stay inside it on every size of phone.
    for (const [width, height] of SIZES) {
      await stage.resize(width, height);
      const spills = await button.evaluate((el) => el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight);
      if (spills) errors.push(`Pump A’s words spill out of its button on a screen ${width} by ${height}`);
    }
    await stage.resize(FULL.width, FULL.height);
    await tap(stage, 'Leave');
    await stand(drive);
  };
  await toggleTestMenu(stage);
  await tap(stage, 'Trip feed pump');
  await toggleTestMenu(stage);
  await tap(stage, 'Reset pump A');
  await stage.play(4.5);
  await refused(/Start it at its drive/, /Stopped/, 'local-board-refused');
  await stage.picture('local-drive-reset');
  await tap(stage, 'Start pump A');
  await stage.play(2.5);
  await stage.picture('local-drive-local');
  await refused(/REMOTE at its drive/, /Running\sin local/, 'local-board-in-local');
  await tap(stage, 'Switch to REMOTE');
  await stage.play(1.5);
  await stage.picture('local-drive-remote');
  // The board has it again.
  await stand(desk);
  await face(26.5, 23.5);
  await tap(stage, 'Use board');
  await tap(stage, 'Machines');
  await button.tap();
  await stage.pictures(1);
  await page.locator('#board button.switch', { hasText: 'Press again to stop' }).tap();
  if (!(await stage.until(async () => /Stopped/.test((await button.textContent()) ?? ''), 5))) errors.push(`The board did not stop pump A in REMOTE: ${await button.textContent()}`);
  say('Reset pump A, was refused at the board, started it at its drive, was refused again, turned it to REMOTE and stopped it from the board.');
  await stage.close();
}

/** The floor plans, and the notice on a phone held upright. */
async function plans(): Promise<void> {
  for (const [name, level] of [['ground', 0], ['upper', 4], ['drum', 13.2]] as const) {
    const above = await open(`?sharp&running&overhead&level=${level}`);
    await above.picture(`overhead-${name}`);
    await above.close();
  }
  const upright = await open(RUNNING, { width: 390, height: 844 });
  await upright.picture('portrait');
  await upright.close();
}

/** One of the dead, as main.ts reports it for scripts. */
interface Walker {
  x: number;
  y: number;
  z: number;
  doing: string;
  seen: number;
  /** How far it is into anything solid. */
  sunk: number;
}
const theDead = (page: Page): Promise<Walker[]> => page.evaluate(() => (window as unknown as { deadWalkers(): Walker[] }).deadWalkers());
const howMany = async (page: Page): Promise<number> => (await theDead(page)).length;

/** What is watched for all the time the dead are followed. */
interface Watch {
  trails: [number, number, number][][];
  stuck: string[];
  sunk: string[];
}

/**
 * Looks at them every tenth of a second of the game. One that is after the
 * player, far from them and not beating on anything, must get somewhere.
 */
const watch = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const game = window as unknown as Game & { deadWalkers(): Walker[]; watch: Watch };
    const seen: Watch = (game.watch = { trails: [], stuck: [], sunk: [] });
    /** Where each was when it last got somewhere, and how many looks ago that was. */
    const since: { x: number; y: number; z: number; looks: number }[] = [];
    let looks = 0;
    const look = (): void => {
      const player = game.deadLoad();
      game.deadWalkers().forEach((w, i) => {
        const at = `${i} at ${w.x.toFixed(2)}, ${w.y.toFixed(2)}, ${w.z.toFixed(2)}`;
        if (w.sunk > 1e-6 && seen.sunk.length < 20) seen.sunk.push(`${at}, ${w.sunk.toFixed(3)} m in`);
        if (looks % 5 === 0) (seen.trails[i] ??= []).push([w.x, w.y, w.z]);
        const was = (since[i] ??= { x: w.x, y: w.y, z: w.z, looks: 0 });
        // Those near the player wait behind each other, and that is not being stuck.
        const held = w.doing !== 'beat' && w.doing !== 'reach' && Math.hypot(w.x - player.x, w.y - player.y, w.z - player.z) > 6;
        if (!held || Math.hypot(w.x - was.x, w.y - was.y, w.z - was.z) > 1) since[i] = { x: w.x, y: w.y, z: w.z, looks: 0 };
        else if (++was.looks === 80 && seen.stuck.length < 20) seen.stuck.push(`${at} (${w.doing})`);
      });
      looks++;
      window.setTimeout(look, 100);
    };
    look();
  });

/** Draws the ways they took over the plan of the station from above. */
async function ways(open_: typeof open, trails: Watch['trails']): Promise<void> {
  const above = await open_('?sharp&running&overhead&level=0');
  await above.page.evaluate(
    ([paths, bounds]) => {
      // As the plan's camera frames it: see floor-plan.ts.
      const [width, depth] = [bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ];
      const half = Math.max((depth + 3) / 2, ((width + 3) / 2) * (innerHeight / innerWidth));
      const scale = innerHeight / 2 / half;
      const x = (at: number) => innerWidth / 2 + (at - (bounds.minX + bounds.maxX) / 2) * scale;
      const z = (at: number) => innerHeight / 2 + (at - (bounds.minZ + bounds.maxZ) / 2) * scale;
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('style', 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none');
      // Each floor in its own color.
      const colors = ['#ff6a3d', '#ffd23d', '#4de0ff'];
      for (const path of paths) {
        for (let i = 1; i < path.length; i++) {
          const [a, b] = [path[i - 1]!, path[i]!];
          const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
          for (const [key, value] of Object.entries({ x1: x(a[0]), y1: z(a[2]), x2: x(b[0]), y2: z(b[2]), stroke: colors[Math.min(2, Math.round(b[1] / 4))]!, 'stroke-width': 1, 'stroke-opacity': 0.7 })) line.setAttribute(key, String(value));
          svg.append(line);
        }
      }
      document.body.append(svg);
    },
    [trails, BOUNDS] as const,
  );
  await above.picture('overhead-dead');
  await above.close();
}

/**
 * The dead come in from outside and follow the player through the turbine hall,
 * the pump room and the boiler house, up to the drum and round to the control
 * room. None may stand in a wall or get stuck, and all have to get there.
 */
async function chased(say: Say): Promise<void> {
  const stage = await open(`${RUNNING}&dead=20&hunt&at=62,13,0,-90,-4`, { step: 0.1 });
  const { page } = stage;
  const { send, goTo, face, visit, picture } = walkerOn(stage, say);
  /** Drags the right thumb up or down, to look down the stair and back. */
  const tilt = async (from: number, to: number): Promise<void> => {
    await send('touchStart', [640, from]);
    await send('touchMove', [640, to]);
    await send('touchEnd');
    await stage.pictures(1);
  };
  await watch(page);
  const walk = async (...path: (readonly [number, number])[]): Promise<void> => {
    for (const [x, z] of path) await goTo(x, z);
  };
  /** Waits until this many of them have come within so far of the player, on the same floor. */
  const gathered = async (count: number, far: number, seconds: number, where: string): Promise<void> => {
    const near = async (): Promise<number> => {
      const player = await stage.state();
      return (await theDead(page)).filter((w) => Math.abs(w.y - player.y) < 1 && Math.hypot(w.x - player.x, w.z - player.z) < far).length;
    };
    if (!(await stage.until(async () => (await near()) >= count, seconds))) errors.push(`Only ${await near()} of the dead got to the ${where}: ${JSON.stringify(await theDead(page))}`);
  };
  await stage.play(1.5);
  await picture('dead-fence', 72, 11);
  await walk([48, 15], [43, 15]);
  await face(47, 15);
  await stage.play(2.5);
  await stage.picture('dead-doorway');
  await walk([43, 4], [30, 4], [26, 4], [18, 3], [14, 3], [10.5, 3], [10.5, 12.5], [5, 12.5], [5, 15], [1, 15]);
  // The door to the fuel yard: those from the west have been beating on it.
  await face(-3, 15);
  await stage.play(0.5);
  if (await page.getByRole('button', { name: 'Open door', exact: true }).isVisible()) await tap(stage, 'Open door');
  await stage.play(0.5);
  if (!(await page.getByRole('button', { name: 'Shut door', exact: true }).isVisible())) errors.push('The fuel yard door did not open');
  await walk([5, 15]);
  await gathered(14, 9, 60, 'boiler house');
  await walk([14, 15], [14, 20], [12, 20], [12, 28], [9, 28], [9, 20]);
  await visit('drum platform, followed', 13.2, [6, 21]);
  await face(12, 21);
  await tilt(100, 190);
  await stage.play(2.5);
  await stage.picture('dead-stair');
  await tilt(190, 100);
  await visit('drum platform, further on', 13.2, [6, 9]);
  await visit('control room, followed', 4, [9, 9], [9, 1], [12, 1], [12, 9], [14, 9], [14, 7], [17, 7], [21, 7], [21, 12], [21, 17], [24.5, 23.5]);
  await gathered(20, 12, 120, 'control room');
  // Down again to the turbine hall, and the lights out.
  await walk([27, 19], [30, 19], [30, 16], [30, 8]);
  await toggleTestMenu(stage);
  await tap(stage, 'Black out');
  await toggleTestMenu(stage);
  await walk([33, 8]);
  await gathered(20, 9, 90, 'turbine hall');
  // Off down the hall ahead of them, and turn to see them coming.
  await walk([33, 4], [43, 4], [43, 24]);
  await face(42, 6);
  await stage.play(1.5);
  await stage.picture('dead-dark-hall');
  await gathered(20, 8, 90, 'turbine hall again');
  const { trails, stuck, sunk } = await page.evaluate(() => (window as unknown as { watch: Watch }).watch);
  for (const one of stuck) errors.push(`One of the dead was stuck: ${one}`);
  for (const one of sunk) errors.push(`One of the dead stood in something: ${one}`);
  if (trails.length !== 20) errors.push(`${trails.length} of the dead were watched, not 20`);
  await stage.close();
  await ways(open, trails);
  say('Twenty of the dead came in through the fence and followed the player through the station, up to the drum, to the control room and into a dark turbine hall.');
}

/** Three taps on the frame counter open the test menu, which can bring in the dead. */
async function menu(say: Say): Promise<void> {
  const stage = await open('?running');
  const { page } = stage;
  if (await page.locator('#sliders').isVisible()) errors.push('The test menu was open at the start');
  await toggleTestMenu(stage);
  if (!(await page.locator('#sliders').isVisible())) errors.push('Three taps did not open the test menu');
  const breakdowns = page.getByRole('checkbox', { name: 'Random breakdowns' });
  if (await breakdowns.isChecked()) errors.push('?calm did not start with random breakdowns off');
  const row = await page.locator('#testPlant .breakdowns').boundingBox();
  if (!row || row.height < 44 || row.y + row.height > FULL.height) errors.push(`The breakdowns switch does not fit: ${JSON.stringify(row)}`);
  await breakdowns.check();
  await breakdowns.uncheck();
  // The buttons under the menu still have to work, so step up to the board and back.
  await tap(stage, 'Use board');
  if (!(await page.locator('#board').isVisible())) errors.push('The test menu covers the Use button');
  await tap(stage, 'Leave');
  await stage.play(3);
  await stage.picture('test-menu');
  say(`Test menu: ${await page.locator('#stats').textContent()}`);
  // The dead can be brought in while playing.
  if ((await howMany(page)) !== 0) errors.push('There were dead without being asked for');
  await page.locator('#dead').fill('20');
  await page.locator('#dead').dispatchEvent('change');
  await stage.play(2);
  if ((await howMany(page)) !== 20) errors.push(`Asking for 20 of the dead brought ${await howMany(page)}`);
  await stage.picture('test-menu-new');
  say(`With the dead: ${await page.locator('#stats').textContent()}`);
  // The longest the numbers can get, which must not take a second line: that would cover the buttons.
  const lines = await page.locator('#stats').evaluate((stats) => {
    const was = stats.textContent;
    const tall = (text: string) => {
      stats.textContent = text;
      return stats.getBoundingClientRect().height;
    };
    const taken = tall('100% size · 999 calls · 999999 triangles · dead 99.9 ms') / tall('0');
    stats.textContent = was;
    return taken;
  });
  if (lines > 1.5) errors.push(`The longest frame numbers take ${lines.toFixed(1)} lines in the test menu`);
  await page.locator('#dead').fill('0');
  await page.locator('#dead').dispatchEvent('change');
  await stage.play(1);
  if ((await howMany(page)) !== 0) errors.push('Asking for none of the dead did not send them away');
  await stage.close();
}

/** The game starts without the dead, behind a loading screen. The night waits until that is gone. */
async function start(say: Say): Promise<void> {
  const stage = await open('', { ready: false });
  const { page } = stage;
  const cover = page.locator('#loading');
  if (!(await cover.isVisible())) errors.push('There was no loading screen');
  if ((await stage.state()).station !== 'loading') errors.push('The station was not loading at the start');
  await stage.fine(true);
  await stage.snap('loading');
  await stage.fine(false);
  await cover.waitFor({ state: 'hidden', timeout: 90000 });
  if ((await stage.state()).station !== 'ready') errors.push('The loading screen went before the station was ready');
  if ((await howMany(page)) !== 0) errors.push('There were dead at the start');
  await stage.play(1);
  await stage.picture('start');
  say('Started behind the loading screen, then in the station.');
  await stage.close();
}

/** If a model can't be loaded, the loading screen says so and offers to try again. There is never an empty world. */
async function broken(say: Say): Promise<void> {
  const stage = await open('?running', { ready: false, block: '**/pump-room*.glb' });
  const { page } = stage;
  const retry = page.getByRole('button', { name: 'Try again', exact: true });
  await retry.waitFor({ timeout: 90000 });
  await stage.pictures(5);
  if (!(await page.locator('#loading').isVisible()) || !(await page.getByText('The station couldn’t load.').isVisible())) errors.push('A model that would not load was not said on the loading screen');
  const size = (await retry.boundingBox())!;
  const others = (await page.locator('#fullscreen').boundingBox())!;
  if (size.width < others.width || size.height < others.height) errors.push(`"Try again" is only ${size.width} by ${size.height}`);
  await stage.fine(true);
  await stage.snap('load-failed');
  await stage.fine(false);
  await page.unrouteAll();
  await Promise.all([page.waitForEvent('load'), retry.tap()]);
  await page.waitForFunction(() => (window as unknown as Partial<Game>).deadLoad?.().station !== 'loading', undefined, { timeout: 90000 });
  await stage.play(1);
  if ((await stage.state()).station !== 'ready' || (await page.locator('#loading').isVisible())) errors.push('Trying again did not load the station');
  say('Blocked a model, was told so on the loading screen, and got in by trying again.');
  await stage.close();
}

/**
 * Everything the station needs is made ready while it loads. Making it when a
 * door opens or steam starts would stop the game for a moment.
 */
async function doors(say: Say): Promise<void> {
  const stage = await open('?running&dead=20');
  const { page } = stage;
  const goStand = async (place: string): Promise<void> => {
    await page.evaluate((at) => (window as unknown as Game).standAt(at), place);
    await stage.play(1);
  };
  for (const [door, at] of [['boiler house', '17.2,7,4,90,0'], ['pump room', '21,16.2,4,0,0'], ['turbine hall', '27.2,26,0,-90,0']] as const) {
    await goStand(at);
    const ready = (await stage.state()).prepared;
    await tap(stage, 'Open door');
    await stage.play(2);
    const late = (await stage.state()).prepared - ready;
    if (late !== 0) errors.push(`Opening the ${door} door had to get ${late} more things ready`);
    if (!(await page.getByRole('button', { name: 'Shut door', exact: true }).isVisible())) errors.push(`The ${door} door did not open`);
    say(`Opened the ${door} door, with ${late} things left to get ready.`);
  }

  // Steam starts and stops with the safety valves.
  await goStand('6.9,8.2,13.2,138,14');
  const calm = await stage.state();
  if (calm.puffs > 0) errors.push('There was steam with the safety valves shut');
  await toggleTestMenu(stage);
  await tap(stage, 'Trip turbine');
  if (!(await stage.until(async () => (await stage.state()).puffs > 0, 60))) throw new Error('Tripping the turbine made no steam');
  await stage.play(1);
  const extra = (await stage.state()).prepared - calm.prepared;
  if (extra !== 0) errors.push(`Starting the steam had to get ${extra} more things ready`);
  await tap(stage, 'Running plant');
  if (!(await stage.until(async () => (await stage.state()).puffs === 0, 60))) throw new Error('The steam never stopped');
  say(`Tripping the turbine lifted the safety valves, with ${extra} things left to get ready for the steam. It stopped once they shut.`);
  await stage.close();
}

/**
 * A session starts cold and dark, with the steam isolation valve shut. Opens it
 * by hand, then tries the breaker with nothing to match.
 */
async function cold(say: Say): Promise<void> {
  const colder = await open('?sharp&at=35,10,4,0,-10');
  const reads = async (stage: Stage, wanted: RegExp, seconds = 40): Promise<void> => {
    const words = stage.page.locator('#job .words');
    if (!(await stage.until(async () => (await words.isVisible()) && wanted.test((await words.textContent()) ?? ''), seconds)))
      throw new Error(`The job panel never said ${wanted}: ${await words.textContent()}`);
  };
  await reads(colder, /^Shut$/);
  await colder.picture('cold-valve');
  await tap(colder, 'Open valve');
  await reads(colder, /^\d+% open$/);
  await reads(colder, /^Open$/);
  await colder.pictures(1);
  if (!(await colder.page.getByRole('button', { name: 'Close valve', exact: true }).isVisible())) errors.push('An open steam valve could not be shut again');
  await colder.close();
  const breaker = await open('?sharp&at=37.5,19.8,4,-90,-6');
  await tap(breaker, 'Close breaker');
  await reads(breaker, /backup generator/, 10);
  await breaker.picture('cold-breaker');
  say('Started cold and dark, opened the steam isolation valve by hand and was refused at the breaker.');
  await breaker.close();
}

// The longest first, so that none is left running alone at the end.
const PARTS = { doors, chased, indoors, gauges, breakers, jobs, drives, local, worst, menu, outdoors, start, broken, operate, board, sprint, casualty, cold, thumbs, plans };
type Part = keyof typeof PARTS;
/** The order to report them in. */
const ORDER: Part[] = ['thumbs', 'board', 'operate', 'sprint', 'indoors', 'jobs', 'drives', 'local', 'gauges', 'breakers', 'worst', 'casualty', 'outdoors', 'chased', 'plans', 'menu', 'start', 'broken', 'doors', 'cold'];
const TOGETHER = 4;

const asked = process.argv.slice(2);
const unknown = asked.filter((name) => !(name in PARTS));
if (unknown.length > 0) errors.push(`No part is called ${unknown.join(' or ')}. The parts are ${ORDER.join(', ')}`);
const queue = unknown.length > 0 ? [] : (Object.keys(PARTS) as Part[]).filter((name) => asked.length === 0 || asked.includes(name));
const heard = new Map<Part, string[]>();
try {
  await Promise.all(
    Array.from({ length: TOGETHER }, async () => {
      for (let name = queue.shift(); name; name = queue.shift()) {
        const lines: string[] = [];
        heard.set(name, lines);
        // One that can't go on doesn't stop the others.
        await PARTS[name]((words) => lines.push(words)).catch((e: unknown) => errors.push(`${name} stopped: ${e instanceof Error ? e.message : String(e)}`));
      }
    }),
  );
} finally {
  await theatre.close();
}
for (const name of ORDER) for (const line of heard.get(name) ?? []) console.log(line);
if (errors.length > 0) {
  console.error(`Problems:\n${errors.join('\n')}`);
  process.exit(1);
}
console.log(`Everything did what it should, in ${Math.round((performance.now() - began) / 1000)} s. The pictures are in shots/.`);
