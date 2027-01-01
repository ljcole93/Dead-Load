// Part of the walkthrough in shot.ts: works the plant from the control room
// board with real taps. It holds a control down, is refused, stops short of a
// trip, trips the boiler and relights it. It also checks at four phone sizes
// that every button is big enough to press and its words fit.
import type { Page } from 'playwright-core';
import data from '../src/data/board.json' with { type: 'json' };
import { FULL, type Stage } from './stage.ts';

/** Phone screens held sideways, the last being the one most pictures are taken at. */
export const SIZES = [[640, 360], [667, 375], [780, 360], [844, 390]] as const;
/** In screen pixels. About the width of a fingertip. */
const SMALLEST_BUTTON = 44;
const PAGES = ['Alarms', 'Boiler', 'Controls', 'Machines'] as const;

/** The longest each reading can be, by the word over it. The rest read a percentage. */
const LONGEST: Record<string, string> = {
  'Drum level': '100%',
  'Steam pressure': '720 psi',
  Pressure: '720 psi',
  Load: '3.0 MW',
  'Bed temp': '2000°F',
  Draft: '-0.8 in',
  Steam: '44 klb/h',
  Feedwater: '53 klb/h',
  'To the town': '2.5 MW',
};

/** Fills every reading on the board and the handheld with the most it can say, and lists those cut off, touching or on top of other words. */
export const crowdedReadings = (page: Page): Promise<string[]> =>
  page.evaluate((longest) => {
    const found: string[] = [];
    const sent = document.querySelector<HTMLElement>('#board .town .label:last-child');
    if (sent) sent.textContent = '30.0 MWh sent';
    for (const box of document.querySelectorAll<HTMLElement>('#board .gauge, #board .reading, #board .town, #handheld .readout')) {
      if (box.offsetParent === null) continue;
      const label = box.querySelector<HTMLElement>('.label')!;
      const value = box.querySelector<HTMLElement>('.value')!;
      value.textContent = longest[label.textContent!] ?? '100%';
    }
    /** Where the letters themselves are, which the elements round them need not show. */
    const inked = (el: Element): DOMRect => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect();
    };
    const words = [...document.querySelectorAll<HTMLElement>('#board .label, #board .value, #board .chart span, #board #fps, #handheld .label, #handheld .value')].filter(
      (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && el.textContent !== '',
    );
    words.forEach((el, i) => {
      const a = inked(el);
      const box = el.closest('.panel, #handheld')?.getBoundingClientRect();
      if (box && (a.left < box.left + 2 || a.right > box.right - 2)) found.push(`"${el.textContent}" runs out of its box`);
      for (const other of words.slice(i + 1)) {
        const b = inked(other);
        // A line's box has room above and below its letters, so only side by side needs a gap.
        const across = Math.max(a.left - b.right, b.left - a.right);
        const down = Math.max(a.top - b.bottom, b.top - a.bottom);
        if (across < 3 && down < -2) found.push(`"${el.textContent}" touches "${other.textContent}"`);
      }
    });
    return found;
  }, LONGEST);

/** What is too small to press, too close to its neighbor or cut off on the page now open. */
const badFits = (page: Page): Promise<string[]> =>
  page.evaluate((smallest) => {
    const shown = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].filter((el) => el.offsetParent !== null);
    const name = (el: HTMLElement) => el.ariaLabel ?? el.textContent;
    const found: string[] = [];
    // The longest each can say. The game puts them back within a second.
    for (const value of shown('#board .setting .value')) value.textContent = value.textContent!.replace(/\d+%/, value.closest('.boiler') ? '100%' : '150%');
    const buttons = shown('#board button');
    const boxes = buttons.map((button) => button.getBoundingClientRect());
    boxes.forEach((a, i) => {
      if (a.width < smallest || a.height < smallest) found.push(`"${name(buttons[i]!)}" is only ${a.width} by ${a.height}`);
      boxes.slice(i + 1).forEach((b, j) => {
        const apart = Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom);
        if (apart < 4) found.push(`"${name(buttons[i]!)}" is ${apart} from "${name(buttons[i + 1 + j]!)}"`);
      });
    });
    const spills = () => {
      for (const el of shown('#board button, #board .setting, #board .switch, #board .town, #board .gauge .label, #board .gauge .value')) {
        if (el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight) found.push(`The words of "${name(el)}" are cut off`);
      }
      // A setting's name and its figure sit side by side, and need space between them.
      for (const setting of shown('#board .setting')) {
        const [label, value] = [setting.querySelector('.label'), setting.querySelector('.value')!];
        if (!label) continue;
        // The words themselves, as the label's own box reaches right up to the figure.
        const words = document.createRange();
        words.selectNodeContents(label);
        if (value.getBoundingClientRect().left - words.getBoundingClientRect().right < 4) found.push(`"${label.textContent}" touches its figure`);
      }
    };
    spills();
    for (const button of shown('#board button.switch')) {
      button.classList.add('asking');
      button.querySelector('span')!.textContent = 'Press again to stop';
    }
    spills();
    return found;
  }, SMALLEST_BUTTON);

/** Gives back what it did, in words. */
export async function workBoard(stage: Stage, errors: string[]): Promise<string> {
  const { page, play: wait } = stage;
  const tap = async (name: string): Promise<void> => {
    await page.getByRole('button', { name, exact: true }).tap();
    await stage.pictures(1);
  };
  /** A switch on the boiler or the machines page, by the words on it. */
  const button = (words: string) => page.locator('#board button.switch', { hasText: words });
  const press = async (words: string): Promise<void> => {
    await button(words).tap();
    await stage.pictures(1);
  };
  const notice = page.locator('#board .notice');
  const shot = (name: string) => stage.picture(`board-${name}`);
  const percent = async (panel: string, label: string): Promise<number> => {
    const text = await page.locator(`#board .${panel}`, { has: page.getByText(label, { exact: true }) }).locator('.value').textContent();
    return parseInt(text ?? '', 10);
  };
  const expectThat = (true_: boolean, otherwise: string): void => {
    if (!true_) errors.push(otherwise);
  };
  /** Waits for words on a button, or gives up and says so. */
  async function expectWords(words: string, seconds: number): Promise<void> {
    if (!(await stage.until(() => button(words).isVisible(), seconds))) errors.push(`No machine button said "${words}" within ${seconds} seconds`);
  }

  await tap('Use board');
  for (const [width, height] of SIZES) {
    await stage.resize(width, height);
    for (const name of PAGES) {
      await tap(name);
      for (const problem of [...(await crowdedReadings(page)), ...(await badFits(page))]) errors.push(`On a screen ${width} by ${height}: ${problem}`);
      await stage.picture(`board-${name.toLowerCase()}-${width}`);
      // The smallest phone is where things crowd, so it gets its own pictures.
      if (width === SIZES[0][0]) {
        await wait(1);
        await stage.picture(`board-small-${name.toLowerCase()}`);
      }
    }
  }
  await stage.resize(FULL.width, FULL.height);
  await wait(1);

  // Hold a button down, then slide off it before lifting.
  await tap('Controls');
  const more = (await page.getByRole('button', { name: 'More load', exact: true }).boundingBox())!;
  const thumb = stage.thumbs;
  const [x, y] = [more.x + more.width / 2, more.y + more.height / 2];
  const start = await percent('setting', 'Load');
  await thumb.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, x, y }] });
  await wait(data.holdSeconds + data.repeatSeconds * 2.5);
  await thumb.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ id: 1, x: x - 200, y }] });
  await thumb.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const held = await percent('setting', 'Load');
  expectThat(held >= start + 10, `Holding "More load" only took it from ${start}% to ${held}%`);
  await wait(1);
  expectThat((await percent('setting', 'Load')) === held, 'The load went on climbing after the thumb lifted');
  await tap('More feedwater');
  const auto = page.getByRole('button', { name: 'Automatic feedwater', exact: true });
  expectThat((await auto.getAttribute('aria-pressed')) === 'false', 'Working the feedwater by hand left the automatic control on');
  await tap('Automatic feedwater');
  expectThat((await auto.getAttribute('aria-pressed')) === 'true', 'The automatic control did not take the feedwater');
  await shot('controls');
  for (let load = held; load > start; load -= 5) await tap('Less load');

  // Refused, then stopped short of a trip.
  await tap('Boiler');
  await shot('boiler');
  await press('Burner A');
  expectThat((await notice.textContent())!.includes('wood is alight') && (await notice.isVisible()), 'The refused step gave no reason');
  await shot('refused');
  await tap('Machines');
  await shot('machines');
  await press('Trip boiler');
  expectThat(await button('Press again to trip').isVisible(), 'Tripping the boiler did not ask first');
  expectThat(!(await notice.isVisible()), 'The reason for the last refusal was still up');
  await shot('asks');
  await wait(data.askSeconds + 0.5);
  expectThat(await button('Trip boiler').isVisible(), 'One press tripped the boiler, or it went on asking');

  // Trip it for real and light it again, while the bed is still hot.
  await press('Trip boiler');
  await press('Press again to trip');
  await expectWords('Reset boiler', 2);
  await wait(1);
  expectThat(await page.locator('#board .tab.lit.sounding', { hasText: 'Alarms' }).isVisible(), 'The alarms button did not flash for the trip');
  await shot('boiler-trip');
  await press('Reset boiler');
  await press('Feeder A');
  expectThat((await notice.textContent())!.includes('purge'), 'The wood could be fed with no purge');
  await tap('Boiler');
  await press('Purge');
  await tap('Controls');
  for (let i = 0; i < 10; i++) await tap('More fuel');
  await tap('Boiler');
  await expectWords('Done', 20);
  await tap('Machines');
  await press('Feeder A');
  await press('Feeder B');
  await wait(12);
  const bed = await percent('gauge', 'Bed temp');
  expectThat(bed > 900, `The bed was only at ${bed}°F after the wood went back on`);
  await shot('relit');
  return `Held the load up from ${start}% to ${held}%, was refused, tripped the boiler and put the wood back on the hot bed (${bed}°F) from the board.`;
}
