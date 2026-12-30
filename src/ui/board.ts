// The control room board. The trends and gauges are always in view, and beside
// them is one of four pages: the alarms, the boiler, the controls or the
// machines. It fills the screen while the player stands at it.
import limits from '../data/alarms.json' with { type: 'json' };
import data from '../data/board.json' with { type: 'json' };
import plant from '../data/plant.json' with { type: 'json' };
import { type Alarms, AMBER_ALARMS, readAlarm, RED_ALARMS } from '../sim/alarms.ts';
import type { Readings } from '../sim/plant.ts';
import { ALARM_TEXT, DEAD, percent } from './alarmText.ts';
import type { Press } from './boardActions.ts';
import { createBoiler, createControls, createMachines, createSwitches } from './boardPages.ts';
import { onPress } from './controls.ts';
import { make, write } from './find.ts';
import { degrees, energySent, reading, townShare } from './units.ts';

type Read = (now: Readings) => number;

/** A gauge with its last couple of minutes drawn beside it. */
interface Trend {
  label: string;
  read: Read;
  /** What the bottom and the top of the chart stand for. */
  from: number;
  to: number;
  /** No alarm comes on inside this band. */
  normal?: [number, number];
  /** Words for the edges, where they mean more than a number. */
  edge?: string;
  /** A value of it in words. */
  words: (value: number) => string;
}

const TRENDS: Trend[] = [
  {
    label: 'Drum level',
    read: (now) => now.drumLevel,
    from: plant.lowLevelTrip,
    to: plant.highLevelTrip,
    normal: [plant.normalLevel - limits.levelOffNormalBy, plant.normalLevel + limits.levelOffNormalBy],
    edge: 'Trips at ',
    words: percent,
  },
  {
    label: 'Steam pressure',
    read: (now) => now.steamPressure,
    from: 0,
    to: data.pressureTrendTop,
    normal: [1 - limits.pressureOffNormalBy, 1 + limits.pressureOffNormalBy],
    words: (value) => reading('pressure', value),
  },
  { label: 'Load', read: (now) => now.generatorOutput, from: 0, to: 1, words: (value) => reading('load', value) },
];

/** `read` is how far its bar is filled. It reads that far as a percentage, unless it has words of its own. */
interface Gauge {
  label: string;
  read: Read;
  words?: (now: Readings) => string;
  /** How far along the bar to put a mark. */
  mark?: number;
}

/** A gauge that is read in percent. */
const share = (label: string, read: Read): Gauge => ({ label, read });

/** The other gauges. Each feeder reads as a share of its own most, which is half the fuel. */
const GAUGES: Gauge[] = [
  {
    label: 'Bed temp',
    read: (now) => now.bedTemp / data.bedBarTop,
    words: (now) => degrees(now.bedTemp),
    // Wood lights from here.
    mark: plant.woodLights / data.bedBarTop,
  },
  { label: 'O2', read: (now) => now.oxygen / data.oxygenBarTop, words: (now) => percent(now.oxygen) },
  { label: 'Draft', read: (now) => now.draft / data.draftBarTop, words: (now) => `${now.draft.toFixed(1)} in` },
  share('Air', (now) => now.airFlow),
  share('Smoke', (now) => now.smoke),
  share('Diesel', (now) => now.diesel),
  share('Feeder A', (now) => now.feederFlow.feederA * 2),
  share('Feeder B', (now) => now.feederFlow.feederB * 2),
  share('Fuel bin', (now) => now.fuelBinLevel),
  { label: 'Steam', read: (now) => now.steamFlow, words: (now) => reading('steam', now.steamFlow) },
  { label: 'Feedwater', read: (now) => now.feedwaterFlow, words: (now) => reading('feedwater', now.feedwaterFlow) },
  share('Turbine', (now) => now.turbineSpeed),
];

// Red and amber are kept for alarms, so the trends are drawn in plain light.
const LINE = '#dfe6e3';
const BAND = 'rgb(223 230 227 / 11%)';
const DOT_RADIUS = 4;
const SAMPLES = data.trendSeconds * data.samplesPerSecond;

export interface Board {
  open(): void;
  close(): void;
  /** Keeps the trends going, whether or not anyone is at the board. Call it samplesPerSecond times a second. */
  record(now: Readings): void;
  show(now: Readings, alarms: Alarms): void;
}

/** Draws from the right edge, which is now, back to the oldest sample. */
function drawTrend(canvas: HTMLCanvasElement, trend: Trend, samples: readonly number[]): void {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const [width, height] = [canvas.clientWidth, canvas.clientHeight];
  const [pixelsWide, pixelsHigh] = [Math.round(width * ratio), Math.round(height * ratio)];
  if (canvas.width !== pixelsWide || canvas.height !== pixelsHigh) {
    canvas.width = pixelsWide;
    canvas.height = pixelsHigh;
  }
  const c = canvas.getContext('2d');
  if (!c) return;
  c.setTransform(ratio, 0, 0, ratio, 0, 0);
  c.clearRect(0, 0, width, height);
  const y = (value: number): number => {
    const share = Math.min(1, Math.max(0, (value - trend.from) / (trend.to - trend.from)));
    return height - DOT_RADIUS - share * (height - DOT_RADIUS * 2);
  };
  if (trend.normal) {
    const [low, high] = trend.normal;
    c.fillStyle = BAND;
    c.fillRect(0, y(high), width, y(low) - y(high));
  }
  const right = width - DOT_RADIUS - 1;
  c.strokeStyle = c.fillStyle = LINE;
  c.lineWidth = 2;
  c.lineJoin = 'round';
  c.beginPath();
  let drawing = false;
  samples.forEach((value, i) => {
    // There is a gap in the line for any time the gauges were dead.
    if (Number.isNaN(value)) {
      drawing = false;
      return;
    }
    const x = right - ((samples.length - 1 - i) * right) / (SAMPLES - 1);
    if (drawing) c.lineTo(x, y(value));
    else c.moveTo(x, y(value));
    drawing = true;
  });
  c.stroke();
  const newest = samples.at(-1);
  if (newest === undefined || Number.isNaN(newest)) return;
  c.beginPath();
  c.arc(right, y(newest), DOT_RADIUS, 0, Math.PI * 2);
  c.fill();
}

export interface BoardActions {
  /** Works the plant, or gives its reason for refusing. */
  press(what: Press): string | undefined;
  acknowledge(): void;
  leave(): void;
}

/** `counter` is the frame counter, which moves onto the board so the test menu still opens there. */
export function createBoard(root: HTMLElement, counter: HTMLElement, { press, acknowledge, leave }: BoardActions): Board {
  const trends = make(root, 'div', 'trends');
  const strips = TRENDS.map((trend) => {
    const strip = make(trends, 'div', 'panel trend');
    const reading = make(strip, 'div', 'reading');
    make(reading, 'span', 'label', trend.label);
    const value = make(reading, 'b', 'value', DEAD);
    const chart = make(strip, 'div', 'chart');
    const canvas = make(chart, 'canvas', '');
    make(chart, 'span', 'top', `${trend.edge ?? ''}${trend.words(trend.to)}`);
    make(chart, 'span', 'bottom', `${trend.edge ?? ''}${trend.words(trend.from)}`);
    return { trend, reading, value, canvas, samples: [] as number[] };
  });
  const minutes = data.trendSeconds / 60;
  make(strips[0]!.canvas.parentElement!, 'span', 'time', `Last ${minutes} minutes`);

  // Why the plant refused a press, for a few seconds or until one goes ahead.
  const notice = make(trends, 'div', 'notice');
  notice.role = 'status';
  notice.hidden = true;
  let noticeTimer = 0;
  function tell(reason: string | undefined): void {
    clearTimeout(noticeTimer);
    notice.hidden = reason === undefined;
    if (reason === undefined) return;
    write(notice, reason);
    noticeTimer = window.setTimeout(() => (notice.hidden = true), data.reasonSeconds * 1000);
  }
  function work(what: Press): boolean {
    const reason = press(what);
    tell(reason);
    return reason === undefined;
  }

  const side = make(root, 'div', 'side');
  const alarmPage = make(side, 'div', 'page');
  const panel = make(alarmPage, 'div', 'alarms');
  const tiles = [...RED_ALARMS, ...AMBER_ALARMS].map((alarm) => {
    const tile = make(panel, 'div', `alarm ${RED_ALARMS.includes(alarm) ? 'red' : 'amber'}`);
    make(tile, 'span', '', ALARM_TEXT[alarm]);
    make(tile, 'b', 'first', 'First');
    return { alarm, tile };
  });
  const foot = make(alarmPage, 'div', 'foot');
  const town = make(foot, 'div', 'panel town');
  make(town, 'span', 'label', 'To the town');
  const townPower = make(town, 'b', 'value', DEAD);
  const sent = make(town, 'span', 'label', '');
  onPress(make(foot, 'button', 'press', 'Acknowledge'), acknowledge);

  const switches = createSwitches(work, () => tell(undefined));
  const boilerPage = make(side, 'div', 'page');
  const showBoiler = createBoiler(boilerPage, work, switches);
  const controlPage = make(side, 'div', 'page');
  const showControls = createControls(controlPage, work);
  const machinePage = make(side, 'div', 'page');
  const showMachines = createMachines(machinePage, switches);

  const tabs = make(side, 'div', 'tabs');
  const PAGES = [['Alarms', alarmPage], ['Boiler', boilerPage], ['Controls', controlPage], ['Machines', machinePage]] as const;
  const pages = PAGES.map(([label, page]) => {
    const tab = make(tabs, 'button', 'press tab', label);
    onPress(tab, () => turnTo(page));
    return { tab, page };
  });
  const alarmTab = pages[0]!.tab;
  onPress(make(tabs, 'button', 'press', 'Leave'), leave);
  function turnTo(to: HTMLElement): void {
    switches.cancel();
    for (const { tab, page } of pages) {
      page.hidden = page !== to;
      tab.ariaPressed = String(page === to);
    }
  }
  turnTo(alarmPage);

  const row = make(root, 'div', 'gauges');
  const gauges = GAUGES.map(({ label, read, words, mark }) => {
    const gauge = make(row, 'div', 'panel gauge');
    make(gauge, 'span', 'label', label);
    const value = make(gauge, 'b', 'value', DEAD);
    const bar = make(gauge, 'div', 'bar');
    const fill = make(bar, 'div', 'fill');
    if (mark !== undefined) make(bar, 'div', 'need').style.left = percent(mark);
    return { read, words: words ?? ((now: Readings) => percent(read(now))), value, fill };
  });

  return {
    open() {
      root.hidden = false;
      document.body.classList.add('atBoard');
      strips[0]!.reading.append(counter);
    },
    close() {
      root.hidden = true;
      switches.cancel();
      tell(undefined);
      document.body.classList.remove('atBoard');
      document.body.append(counter);
    },
    record(now) {
      for (const { trend, samples } of strips) {
        samples.push(now.gaugesLive ? trend.read(now) : NaN);
        if (samples.length > SAMPLES) samples.shift();
      }
    },
    show(now, alarms) {
      if (root.hidden) return;
      const live = now.gaugesLive;
      for (const { trend, value, canvas, samples } of strips) {
        write(value, live ? trend.words(trend.read(now)) : DEAD);
        drawTrend(canvas, trend, samples);
      }
      for (const { read, words, value, fill } of gauges) {
        write(value, live ? words(now) : DEAD);
        fill.style.width = percent(live ? Math.min(1, read(now)) : 0);
      }
      write(townPower, live ? reading('town', townShare(now.townPower)) : DEAD);
      write(sent, live ? `${energySent(now.powerSent)} sent` : '');
      for (const { alarm, tile } of tiles) {
        const { lit, sounding, first } = readAlarm(alarms, alarm);
        tile.classList.toggle('lit', live && lit);
        tile.classList.toggle('sounding', live && sounding);
        tile.classList.toggle('isFirst', live && first);
      }
      // The alarms' own button lights with them, for whoever is on another page.
      const red = alarms.lit.some(({ alarm }) => RED_ALARMS.includes(alarm));
      alarmTab.classList.toggle('red', red);
      alarmTab.classList.toggle('amber', !red);
      alarmTab.classList.toggle('lit', live && alarms.lit.length > 0);
      alarmTab.classList.toggle('sounding', live && alarms.lit.some(({ sounding }) => sounding));
      showBoiler(now);
      showControls(now);
      showMachines(now);
      switches.show(now);
    },
  };
}
