// The board's two working pages: the controls, which are set by degrees, and
// the machines, which are on or off. boardActions.ts has what each button does.
import data from '../data/board.json' with { type: 'json' };
import type { Readings } from '../sim/plant.ts';
import { DEAD, percent } from './alarmText.ts';
import { CONTROLS, type Press, type Switch, SWITCHES } from './boardActions.ts';
import { onHold, onPress } from './controls.ts';
import { make, write } from './find.ts';

/** Returns false if the plant refused. */
type Work = (what: Press) => boolean;

/** Less on the left and more on the right, with the setting between to keep them apart. */
export function createControls(page: HTMLElement, work: Work): (now: Readings) => void {
  page.classList.add('controls');
  let latest: Readings | undefined;
  const shows = CONTROLS.map(({ label, read, most, move, auto }) => {
    const row = make(page, 'div', 'control');
    const less = make(row, 'button', 'press', '−');
    const panel = make(row, 'div', 'panel setting');
    // Its button goes here, so that every + stays in one column.
    const handOver = auto && make(row, 'button', 'press auto', 'Auto');
    const more = make(row, 'button', 'press', '+');
    make(panel, 'span', 'label', label);
    const value = make(panel, 'b', 'value');
    const bar = make(panel, 'div', 'bar');
    const fill = make(bar, 'div', 'fill');
    if (most > 1) {
      // Everything past the mark is spare.
      make(bar, 'div', 'mark').style.left = percent(1 / most);
      make(bar, 'span', 'full', 'Full load').style.left = percent(1 / most);
    }
    less.ariaLabel = `Less ${label.toLowerCase()}`;
    more.ariaLabel = `More ${label.toLowerCase()}`;
    onHold(less, () => work(move(-1)));
    onHold(more, () => work(move(1)));
    if (auto && handOver) {
      handOver.ariaLabel = `Automatic ${label.toLowerCase()}`;
      onPress(handOver, () => latest && work(auto.press(latest)));
    }
    return (now: Readings) => {
      write(value, percent(read(now)));
      fill.style.width = percent(read(now) / most);
      if (auto && handOver) handOver.ariaPressed = String(auto.on(now));
    };
  });
  return (now) => {
    latest = now;
    for (const show of shows) show(now);
  };
}

/** Three across. The pairs are on the left, and what is done once a restart is on the right, in order. */
const LAYOUT: (Switch | 'breaker')[] = [
  SWITCHES.feedPumpA, SWITCHES.feedPumpB, SWITCHES.boiler,
  SWITCHES.primaryAirFan, SWITCHES.idFan, SWITCHES.purge,
  SWITCHES.feederA, SWITCHES.feederB, SWITCHES.light,
  SWITCHES.conveyor, 'breaker', SWITCHES.turbine,
];

export interface Machines {
  show(now: Readings): void;
  /** Forgets a first press that is still waiting for its second. */
  cancel(): void;
}

/** `asks` is called when a button starts waiting for its second press. */
export function createMachines(page: HTMLElement, work: Work, asks: () => void): Machines {
  page.classList.add('machines');
  let latest: Readings | undefined;
  /** The button waiting for its second press, and what it asked. */
  let asking: { item: Switch; ask: string } | undefined;
  let timer = 0;
  const shows: ((now: Readings) => void)[] = [];

  function cancel(): void {
    clearTimeout(timer);
    asking = undefined;
    if (latest) for (const show of shows) show(latest);
  }
  function onSwitch(item: Switch): void {
    if (!latest) return;
    const what = item.press(latest);
    const sure = what.ask === undefined || (asking?.item === item && asking.ask === what.ask);
    cancel();
    if (sure) {
      work(what);
      return;
    }
    asks();
    asking = { item, ask: what.ask! };
    timer = window.setTimeout(cancel, data.askSeconds * 1000);
    for (const show of shows) show(latest);
  }

  for (const item of LAYOUT) {
    if (item === 'breaker') {
      // Only a reading. It is thrown by hand, on the turbine floor.
      const breaker = make(page, 'div', 'panel switch');
      make(breaker, 'span', 'label', 'Breaker');
      const state = make(breaker, 'b', '');
      shows.push((now) => write(state, !now.gaugesLive ? DEAD : now.breakerClosed ? 'Closed' : 'Open'));
      continue;
    }
    const button = make(page, 'button', 'press switch');
    const label = make(button, 'span', '');
    const state = make(button, 'b', item.lamp ? 'lamp' : '');
    onPress(button, () => onSwitch(item));
    shows.push((now) => {
      // If the plant has moved on, the question no longer fits.
      if (asking?.item === item && item.press(now).ask !== asking.ask) asking = undefined;
      const ask = asking?.item === item ? asking.ask : undefined;
      button.classList.toggle('asking', ask !== undefined);
      button.classList.toggle('on', now.gaugesLive && item.on(now));
      write(label, ask ?? item.label(now));
      write(state, ask ? '' : now.gaugesLive ? item.state(now) : DEAD);
    });
  }
  return {
    show(now) {
      latest = now;
      for (const show of shows) show(now);
    },
    cancel,
  };
}
