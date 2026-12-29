// The board's three working pages: the boiler's fans and burners, the controls,
// which are set by degrees, and the machines, which are on or off.
// boardActions.ts has what each button does.
import data from '../data/board.json' with { type: 'json' };
import type { Readings } from '../sim/plant.ts';
import { DEAD, percent } from './alarmText.ts';
import { type Control, CONTROLS, type Press, type Switch, SWITCHES } from './boardActions.ts';
import { onHold, onPress } from './controls.ts';
import { make, write } from './find.ts';

/** Returns false if the plant refused. */
type Work = (what: Press) => boolean;

type Show = (now: Readings) => void;

/**
 * A control: less, the setting and more, and whatever can work it instead. On
 * the boiler page the fan's own button goes first, and says what is being set.
 */
function createControl(row: HTMLElement, { label, read, most, move, auto, boiler }: Control, work: Work, latest: () => Readings | undefined): Show {
  const less = make(row, 'button', 'press step', '−');
  const panel = make(row, 'div', 'panel setting');
  // Its button goes here, so that every + stays in one column.
  const handOver = auto && make(row, 'button', 'press auto', 'Auto');
  const more = make(row, 'button', 'press step', '+');
  if (!boiler) make(panel, 'span', 'label', label);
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
    onPress(handOver, () => {
      const now = latest();
      if (now) work(auto.press(now));
    });
  }
  return (now) => {
    write(value, `${boiler ? `${boiler} ` : ''}${percent(read(now))}`);
    fill.style.width = percent(read(now) / most);
    if (auto && handOver) handOver.ariaPressed = String(auto.on(now));
  };
}

export function createControls(page: HTMLElement, work: Work): Show {
  page.classList.add('controls');
  let latest: Readings | undefined;
  const shows = CONTROLS.filter((c) => !c.boiler).map((c) => createControl(make(page, 'div', 'control'), c, work, () => latest));
  return (now) => {
    latest = now;
    for (const show of shows) show(now);
  };
}

export interface Switches {
  /** Makes this switch's button inside another element. */
  add(parent: HTMLElement, item: Switch): void;
  show(now: Readings): void;
  /** Forgets a first press that is still waiting for its second. */
  cancel(): void;
}

/** The buttons for machines and steps, on whichever page. `asks` is called when one starts waiting for its second press. */
export function createSwitches(work: Work, asks: () => void): Switches {
  let latest: Readings | undefined;
  /** The button waiting for its second press, and what it asked. */
  let asking: { item: Switch; ask: string } | undefined;
  let timer = 0;
  const shows: Show[] = [];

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

  return {
    add(parent, item) {
      const button = make(parent, 'button', 'press switch');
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
    },
    show(now) {
      latest = now;
      for (const show of shows) show(now);
    },
    cancel,
  };
}

/** The fan each of the boiler page's settings works, in the order they are on it. */
const FANS: [Switch, string][] = [
  [SWITCHES.primaryAirFan, 'Air'],
  [SWITCHES.secondaryAirFan, 'Secondary air'],
  [SWITCHES.fgrFan, 'FGR'],
];
/** And along the bottom, left to right as they are started. */
const FIRING: Switch[] = [SWITCHES.idFan, SWITCHES.purge, SWITCHES.burnerA, SWITCHES.burnerB];

export function createBoiler(page: HTMLElement, work: Work, switches: Switches): Show {
  page.classList.add('boiler');
  let latest: Readings | undefined;
  const shows = FANS.map(([fan, name]) => {
    const row = make(page, 'div', 'row fan');
    switches.add(row, fan);
    return createControl(row, CONTROLS.find((c) => c.label === name)!, work, () => latest);
  });
  const firing = make(page, 'div', 'row four');
  for (const item of FIRING) switches.add(firing, item);
  return (now) => {
    latest = now;
    for (const show of shows) show(now);
  };
}

/** Three across: the pumps, the fuel, and what trips and resets. */
const LAYOUT: (Switch | 'breaker')[] = [
  SWITCHES.feedPumpA, SWITCHES.feedPumpB, SWITCHES.oilPump,
  SWITCHES.feederA, SWITCHES.feederB, SWITCHES.conveyor,
  SWITCHES.boiler, 'breaker', SWITCHES.turbine,
];

export function createMachines(page: HTMLElement, switches: Switches): Show {
  page.classList.add('machines');
  const shows: Show[] = [];
  for (const item of LAYOUT) {
    if (item === 'breaker') {
      // Only a reading. It is thrown by hand, on the turbine floor.
      const breaker = make(page, 'div', 'panel switch');
      make(breaker, 'span', 'label', 'Breaker');
      const state = make(breaker, 'b', '');
      shows.push((now) => write(state, !now.gaugesLive ? DEAD : now.breakerClosed ? 'Closed' : 'Open'));
      continue;
    }
    switches.add(page, item);
  }
  return (now) => {
    for (const show of shows) show(now);
  };
}
