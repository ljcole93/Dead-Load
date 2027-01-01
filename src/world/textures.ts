// Surfaces painted by the game itself, the same every time.
import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';
import { nextRandom } from '../sim/rng.ts';
import { paintSign, signCells } from './signs-paint.ts';
import type { DriveReadout } from './signs.ts';

type Pen = CanvasRenderingContext2D;

function random(seed: number): () => number {
  let state = seed;
  return () => {
    const next = nextRandom(state);
    state = next.state;
    return next.value;
  };
}

function canvas(width: number, height: number, draw: (pen: Pen) => void): CanvasTexture {
  const board = document.createElement('canvas');
  board.width = width;
  board.height = height;
  draw(board.getContext('2d')!);
  const texture = new CanvasTexture(board);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

/** Fine speckle and soft stains, which stop a flat color looking like plastic. */
function wear(pen: Pen, seed: number, stains: number, strength: number): void {
  const { width, height } = pen.canvas;
  const next = random(seed);
  for (let i = 0; i < (width * height) / 24; i++) {
    pen.fillStyle = next() < 0.5 ? `rgba(0,0,0,${next() * strength})` : `rgba(255,255,255,${next() * strength * 0.6})`;
    pen.fillRect(next() * width, next() * height, 1 + next() * 2, 1 + next() * 2);
  }
  for (let i = 0; i < stains; i++) {
    const [x, y, r] = [next() * width, next() * height, 8 + next() * 60];
    const blot = pen.createRadialGradient(x, y, 0, x, y, r);
    blot.addColorStop(0, `rgba(40,30,20,${next() * strength})`);
    blot.addColorStop(1, 'rgba(40,30,20,0)');
    pen.fillStyle = blot;
    pen.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

/** Vinyl floor tiles, four by four to a square of 2 m. */
export const floorTiles = () =>
  canvas(512, 512, (pen) => {
    const next = random(11);
    for (let i = 0; i < 16; i++) {
      const shade = 112 + next() * 14;
      pen.fillStyle = `rgb(${shade},${shade + 3},${shade - 6})`;
      pen.fillRect((i % 4) * 128, Math.floor(i / 4) * 128, 128, 128);
    }
    wear(pen, 12, 45, 0.11);
    pen.strokeStyle = 'rgba(25,25,20,0.55)';
    pen.lineWidth = 2;
    for (let i = 0; i <= 4; i++) {
      pen.strokeRect(i * 128, -2, 0.1, 516);
      pen.strokeRect(-2, i * 128, 516, 0.1);
    }
  });

/** A painted wall from floor to ceiling: a darker band below, scuffed near the floor. */
export const wallPaint = (height: number) =>
  canvas(512, 768, (pen) => {
    const at = (metres: number) => 768 * (1 - metres / height);
    pen.fillStyle = '#b9b8a6';
    pen.fillRect(0, 0, 512, 768);
    pen.fillStyle = '#6f7d70';
    pen.fillRect(0, at(1.15), 512, 768 - at(1.15));
    pen.fillStyle = '#4c5248';
    pen.fillRect(0, at(1.19), 512, at(1.15) - at(1.19));
    pen.fillStyle = '#2f302d';
    pen.fillRect(0, at(0.1), 512, 768 - at(0.1));
    wear(pen, 21, 22, 0.07);
  });

/** Acoustic ceiling tiles, two by two to a square of 1.2 m. */
export const ceilingTiles = () =>
  canvas(256, 256, (pen) => {
    pen.fillStyle = '#b4b3ab';
    pen.fillRect(0, 0, 256, 256);
    wear(pen, 31, 3, 0.14);
    pen.fillStyle = '#6c6d68';
    for (const at of [0, 128]) {
      pen.fillRect(at, 0, 4, 256);
      pen.fillRect(0, at, 256, 4);
    }
  });

/** Sprayed steel, lightly worn. */
export const paintedSteel = (color: string, seed: number) =>
  canvas(256, 256, (pen) => {
    pen.fillStyle = color;
    pen.fillRect(0, 0, 256, 256);
    wear(pen, seed, 14, 0.12);
  });

/** A gauge face: its unit, the end of its scale, the space between its numbers, the marks to each and where the needle stands. */
export interface DialFace {
  unit: string;
  top: number;
  step: number;
  ticks?: number;
  reading: number;
  /** The game turns its needle, so none is painted. */
  live?: boolean;
  /** Tells this face apart from another with the same unit. */
  key?: string;
  /** Zero is at the top, and the scale runs both ways from it. */
  centerZero?: boolean;
}

const LEVEL: DialFace = { unit: 'Level', top: 100, step: 25, reading: 0 };

/** Round gauge faces side by side, four to a row. */
export const dials = (faces: readonly DialFace[]) =>
  canvas(Math.min(4, faces.length) * 256, Math.ceil(faces.length / 4) * 256, (pen) => gauges(pen, faces));

/** Plain colors kept in the corners of the level gauge's face, outside its circle. */
const SWATCHES = { water: ['#4f7f8c', 0, 0], empty: ['#c9cdc6', 1, 0], needle: ['#151513', 0, 1] } as const;
export type Swatch = keyof typeof SWATCHES;

/** Where in that picture a swatch is, as a shape names it. */
export const swatchAt = (swatch: Swatch): [number, number] => {
  const [, right, down] = SWATCHES[swatch];
  return [right ? 1 - 8 / 256 : 8 / 256, down ? 8 / 256 : 1 - 8 / 256];
};

/** The face of a drum level gauge. Its needle moves, so the game draws that. */
export const levelDial = () =>
  canvas(256, 256, (pen) => {
    gauges(pen, [LEVEL]);
    for (const [color, right, down] of Object.values(SWATCHES)) {
      pen.fillStyle = color;
      pen.fillRect(right * 240, down * 240, 16, 16);
    }
  });

/** Plain colors kept in the corners of a discharge gauge's face, outside its circle. */
const PRESSURE_SWATCHES = { needle: ['#151513', 0, 0], rim: ['#2b2e2f', 1, 0], pipe: ['#5d6260', 0, 1] } as const;
export type PressureSwatch = keyof typeof PRESSURE_SWATCHES;

/** Where in that picture a swatch is, as a shape names it. */
export const pressureSwatchAt = (swatch: PressureSwatch): [number, number] => {
  const [, right, down] = PRESSURE_SWATCHES[swatch];
  return [right ? 1 - 8 / 256 : 8 / 256, down ? 8 / 256 : 1 - 8 / 256];
};

/**
 * The face of a feed pump's discharge gauge: few, heavy marks and no numbers, to
 * read from a few steps off, with a green band from and to these shares of the
 * scale. Its needle moves, so the game draws that.
 */
export const pressureFace = ([from, to]: [number, number]) =>
  canvas(256, 256, (pen) => {
    const at = (share: number) => Math.PI * (0.75 + share * 1.5);
    pen.fillStyle = '#e7e4d6';
    pen.beginPath();
    pen.arc(128, 128, 127, 0, Math.PI * 2);
    pen.fill();
    pen.strokeStyle = '#3f6b4f';
    pen.lineWidth = 30;
    pen.beginPath();
    pen.arc(128, 128, 97, at(from), at(to));
    pen.stroke();
    pen.strokeStyle = pen.fillStyle = '#1d1d1b';
    for (let t = 0; t <= 8; t++) {
      pen.lineWidth = t % 4 === 0 ? 10 : 6;
      pen.beginPath();
      pen.moveTo(128 + Math.cos(at(t / 8)) * 84, 128 + Math.sin(at(t / 8)) * 84);
      pen.lineTo(128 + Math.cos(at(t / 8)) * 116, 128 + Math.sin(at(t / 8)) * 116);
      pen.stroke();
    }
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.font = 'bold 30px sans-serif';
    pen.fillText('OUTLET', 128, 196);
    pen.beginPath();
    pen.arc(128, 128, 13, 0, Math.PI * 2);
    pen.fill();
    for (const [color, right, down] of Object.values(PRESSURE_SWATCHES)) {
      pen.fillStyle = color;
      pen.fillRect(right * 240, down * 240, 16, 16);
    }
  });

function gauges(pen: Pen, faces: readonly DialFace[]): void {
  faces.forEach(({ unit, top, step, ticks = 10, reading, live, centerZero }, i) => {
    const x = 128 + (i % 4) * 256;
    pen.save();
    pen.translate(0, Math.floor(i / 4) * 256);
    pen.fillStyle = '#e7e4d6';
    pen.beginPath();
    pen.arc(x, 128, 126, 0, Math.PI * 2);
    pen.fill();
    pen.strokeStyle = pen.fillStyle = '#1d1d1b';
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.font = 'bold 22px sans-serif';
    // One to match two speeds by has no numbers: the needle goes round while they differ, and stands at the top when they are in step.
    if (unit === 'Match') {
      // The band at the top is where the breaker can be closed. Its needle moves, so the game draws it.
      pen.strokeStyle = '#3f6b4f';
      pen.lineWidth = 16;
      pen.beginPath();
      pen.arc(x, 128, 112, -Math.PI / 2 - Math.PI / 5, -Math.PI / 2 + Math.PI / 5);
      pen.stroke();
      pen.strokeStyle = '#1d1d1b';
      pen.lineWidth = 5;
      for (const way of [-1, 1]) {
        // Inside the arrows, clear of them.
        pen.fillText(way < 0 ? 'SLOW' : 'FAST', x + way * 36, 95);
        const [from, to] = [-Math.PI / 2 + way * 0.34, -Math.PI / 2 + way * 0.95];
        pen.beginPath();
        pen.arc(x, 128, 92, from, to, way < 0);
        pen.stroke();
        const [hx, hy] = [x + Math.cos(to) * 92, 128 + Math.sin(to) * 92];
        const on = to + (way * Math.PI) / 2;
        pen.beginPath();
        pen.moveTo(hx + Math.cos(on) * 16, hy + Math.sin(on) * 16);
        pen.lineTo(hx + Math.cos(to) * 11, hy + Math.sin(to) * 11);
        pen.lineTo(hx - Math.cos(to) * 11, hy - Math.sin(to) * 11);
        pen.fill();
      }
      pen.fillRect(x - 5, 8, 10, 24);
    } else for (let t = 0; t <= Math.round(top / step) * ticks; t++) {
      // Where the level should stand, and under the ticks.
      if (unit === 'Level' && t === 0) {
        pen.strokeStyle = '#3f6b4f';
        pen.lineWidth = 16;
        pen.beginPath();
        pen.arc(x, 128, 104, Math.PI * 1.35, Math.PI * 1.65);
        pen.stroke();
        pen.strokeStyle = '#1d1d1b';
      }
      const share = (t * step) / ticks / top;
      const a = Math.PI * (0.75 + share * 1.5);
      const long = t % ticks === 0 || t % ticks === ticks / 2;
      pen.lineWidth = long ? 5 : 2;
      pen.beginPath();
      pen.moveTo(x + Math.cos(a) * (long ? 88 : 98), 128 + Math.sin(a) * (long ? 88 : 98));
      pen.lineTo(x + Math.cos(a) * 112, 128 + Math.sin(a) * 112);
      pen.stroke();
      if (t % ticks === 0) {
        const number = String(Number(Math.abs((t / ticks) * step - (centerZero ? top / 2 : 0)).toFixed(2)));
        // One that a painted needle would stand on is moved along, clear of it.
        const room = (pen.measureText(number).width / 2 + 6) / 66;
        const off = a - Math.PI * (0.75 + (reading / top) * 1.5);
        const at = live || unit === 'Level' || Math.abs(off) >= room ? a : a - off + (off > 0 || (off === 0 && share <= 0.5) ? room : -room);
        pen.fillText(number, x + Math.cos(at) * 66, 128 + Math.sin(at) * 66);
      }
    }
    if (unit === 'Match') return pen.restore();
    // Under the ends of the scale on a level gauge, where it is clear of the numbers.
    pen.fillText(unit === 'Level' ? 'LEVEL %' : unit, x, unit === 'Level' ? 212 : 198);
    if (unit === 'Level' || live) return pen.restore();
    const needle = Math.PI * (0.75 + (reading / top) * 1.5);
    pen.lineWidth = 6;
    pen.beginPath();
    pen.moveTo(x - Math.cos(needle) * 20, 128 - Math.sin(needle) * 20);
    pen.lineTo(x + Math.cos(needle) * 98, 128 + Math.sin(needle) * 98);
    pen.stroke();
    pen.beginPath();
    pen.arc(x, 128, 11, 0, Math.PI * 2);
    pen.fill();
    pen.restore();
  });
}

/** Pixels of a cabinet's picture to a metre of its door, and the units its parts are drawn in: src/data sizes are 560 of them to a metre. */
const DOOR_PIXELS = 1250;
const DOOR_UNITS = 560;
const INK = '#1b1d1e';
const PALE = '#d5d2c6';
const LCD = '#b9c8b4';
const LCD_INK = '#1d2a22';
const DOOR_PICTURE = [1024, 768] as const;

/** Where each part of a cabinet's picture is: left, top, width and height in pixels. */
export const CONTROLLER_PARTS = {
  keypad: [0, 0, 319, 535],
  screen: [328, 0, 268, 177],
  namePlate: [328, 184, 500, 175],
  warningSign: [328, 366, 275, 338],
  disconnect: [610, 366, 325, 400],
  selectorPlate: [0, 545, 263, 45],
  platePower: [0, 595, 138, 38],
  plateRun: [144, 595, 138, 38],
  plateOverload: [0, 640, 138, 38],
  plateReset: [144, 640, 125, 38],
} as const;

/** Plain colors for the lamps, lit and not, and for the keypad's own light. */
const DOOR_SWATCHES = {
  powerOn: '#efece0', powerOff: '#6b6a62',
  runOn: '#58b67d', runOff: '#2c4535',
  overloadOn: '#ffae1a', overloadOff: '#4a3410',
  ledGreen: '#4fae74', ledRed: '#c2453a', ledOff: '#33383a',
  // The selector's bar, and the mark on the end that points.
  knob: '#8b8f88', knobTip: '#e9e4d6',
} as const;
export type DoorSwatch = keyof typeof DOOR_SWATCHES;
const swatchLeft = (i: number) => 4 + i * 24;
const SWATCH_TOP = 700;

/** The middle of a swatch, as a shape names it. */
export const doorSwatchAt = (swatch: DoorSwatch): [number, number] => [
  (swatchLeft(Object.keys(DOOR_SWATCHES).indexOf(swatch)) + 8) / DOOR_PICTURE[0],
  1 - (SWATCH_TOP + 8) / DOOR_PICTURE[1],
];

/** Writes in drawing units, centered on x unless told otherwise, with y at the foot of the letters. */
function label(pen: Pen, text: string, x: number, y: number, size: number, { color = INK, align = 'center', bold = true }: { color?: string; align?: CanvasTextAlign; bold?: boolean } = {}): void {
  pen.fillStyle = color;
  pen.textAlign = align;
  pen.textBaseline = 'alphabetic';
  pen.font = `${bold ? 'bold ' : ''}${size}px sans-serif`;
  pen.fillText(text, x, y);
}

const fill = (pen: Pen, color: string, x: number, y: number, wide: number, tall: number) => {
  pen.fillStyle = color;
  pen.fillRect(x, y, wide, tall);
};

/** Draws one part of the picture, in drawing units from its top left corner. */
function part(pen: Pen, name: keyof typeof CONTROLLER_PARTS, draw: (wide: number, tall: number) => void): void {
  const [left, top, wide, tall] = CONTROLLER_PARTS[name];
  const k = DOOR_PIXELS / DOOR_UNITS;
  pen.save();
  pen.beginPath();
  pen.rect(left, top, wide, tall);
  pen.clip();
  pen.translate(left, top);
  pen.scale(k, k);
  draw(wide / k, tall / k);
  pen.restore();
}

function plate(pen: Pen, wide: number, tall: number): void {
  fill(pen, PALE, 0, 0, wide, tall);
  pen.strokeStyle = INK;
  pen.lineWidth = 1.5;
  pen.strokeRect(0.75, 0.75, wide - 1.5, tall - 1.5);
}

/** The keypad's case and keys. The screen and the little light are drawn over it. */
function keys(pen: Pen, wide: number, tall: number): void {
  const u = wide / 100;
  fill(pen, '#26292b', 0, 0, wide, tall);
  fill(pen, '#4d5650', 8 * u, 9 * u, 84 * u, 84 * 0.66 * u);
  const key = (x: number, y: number, w: number, h: number, words: string, color = '#767d7e') => {
    pen.fillStyle = color;
    pen.beginPath();
    pen.roundRect(x * u, y * u, w * u, h * u, 2.4 * u);
    pen.fill();
    label(pen, words, (x + w / 2) * u, (y + h / 2 + 2.4) * u, (words.length > 4 ? 5.6 : 7) * u, { color: '#f0efe9' });
  };
  key(8, 80, 24, 13, 'MENU');
  key(68, 80, 24, 13, 'BACK');
  key(38, 80, 24, 13, '▲');
  key(38, 97, 24, 13, 'ENTER');
  key(8, 97, 24, 13, '◀');
  key(68, 97, 24, 13, '▶');
  key(38, 114, 24, 13, '▼');
  key(8, 114, 24, 13, 'HELP');
  key(68, 114, 24, 13, 'LOG');
  key(8, 136, 24, 20, 'START', '#3f7a58');
  key(38, 136, 24, 20, 'LOCAL');
  key(68, 136, 24, 20, 'STOP', '#8a3d36');
}

/** The keypad's screen: dark with no power, the fault it stopped on, or what the motor is doing. */
function screen(pen: Pen, wide: number, tall: number, shown: DriveReadout | undefined, stoppedAt: number): void {
  const u = wide / 100;
  if (!shown) return fill(pen, '#4d5650', 0, 0, wide, tall);
  fill(pen, LCD, 0, 0, wide, tall);
  fill(pen, LCD_INK, 0, 0, wide, 12 * u);
  const fault = shown.state === 'fault';
  const bar = { color: LCD };
  label(pen, shown.from, 3 * u, 8.7 * u, 6.6 * u, { ...bar, align: 'left' });
  label(pen, { run: 'RUNNING', ready: 'READY', fault: 'FAULT' }[shown.state], 58 * u, 8.7 * u, 6.6 * u, bar);
  if (!fault) label(pen, `${shown.percent}%`, 97 * u, 8.7 * u, 6.6 * u, { ...bar, align: 'right' });
  const ink = { color: LCD_INK };
  if (fault) {
    label(pen, 'Motor overload', 50 * u, 27 * u, 11.5 * u, ink);
    if (stoppedAt > 0) label(pen, `Stopped at ${stoppedAt} rpm`, 50 * u, 40 * u, 7.6 * u, { ...ink, bold: false });
    label(pen, 'Press RESET', 50 * u, 57 * u, 8.4 * u, ink);
    return;
  }
  label(pen, String(shown.rpm), 66 * u, 32 * u, 20 * u, { ...ink, align: 'right' });
  label(pen, 'rpm', 70 * u, 32 * u, 8.5 * u, { ...ink, align: 'left', bold: false });
  fill(pen, LCD_INK, 3 * u, 37 * u, 94 * u, 0.5 * u);
  fill(pen, LCD_INK, 3 * u, 50 * u, 94 * u, 0.5 * u);
  fill(pen, LCD_INK, 50 * u, 37 * u, 0.5 * u, 26 * u);
  label(pen, `${shown.hz.toFixed(1)} Hz`, 25 * u, 47 * u, 9.4 * u, ink);
  label(pen, `${shown.ampsText} A`, 75 * u, 47 * u, 9.4 * u, ink);
  label(pen, `Torque ${shown.torque}%`, 25 * u, 60 * u, 6.9 * u, { ...ink, bold: false });
  label(pen, `Bus ${shown.busVolts} V`, 75 * u, 60 * u, 6.9 * u, { ...ink, bold: false });
}

/**
 * What is painted on a drive's door: its tag, the disconnect's and selector's
 * words, the plates, the warning sign and the keypad, each where
 * CONTROLLER_PARTS says. show paints its screen afresh.
 */
export function controllerFace([tag, source]: readonly string[]): { map: CanvasTexture; show(shown: DriveReadout | undefined, stoppedAt: number): void } {
  let pen!: Pen;
  const map = canvas(...DOOR_PICTURE, (p) => {
    pen = p;
    part(pen, 'namePlate', (wide, tall) => {
      plate(pen, wide, tall);
      let size = 25;
      pen.font = `bold ${size}px sans-serif`;
      size *= Math.min(1, (wide - 16) / pen.measureText(tag!).width);
      label(pen, tag!, wide / 2, 35, size);
      label(pen, source!, wide / 2, 66, 13.5, { bold: false });
    });
    part(pen, 'disconnect', (wide, tall) => {
      fill(pen, '#8f9797', 0, 0, wide, tall);
      label(pen, 'ON', 61.6, 26.9, 14);
      label(pen, 'OFF', 124, 100, 12);
      label(pen, 'DISCONNECT', 72.8, 167, 11);
    });
    part(pen, 'selectorPlate', (wide, tall) => {
      plate(pen, wide, tall);
      label(pen, 'LOCAL', 21, 14, 10);
      label(pen, 'OFF', 54, 14, 10);
      label(pen, 'REMOTE', wide - 27, 14, 10);
    });
    for (const [name, words] of [['platePower', 'POWER'], ['plateRun', 'RUN'], ['plateOverload', 'OVERLOAD'], ['plateReset', 'RESET']] as const) {
      part(pen, name, (wide, tall) => {
        plate(pen, wide, tall);
        label(pen, words, wide / 2, tall / 2 + 4, words.length > 6 ? 10 : 11);
      });
    }
    part(pen, 'warningSign', (wide, tall) => {
      plate(pen, wide, tall);
      pen.lineWidth = 2.5;
      pen.strokeRect(1.25, 1.25, wide - 2.5, tall - 2.5);
      fill(pen, '#8c2f28', 3, 3, wide - 6, 32);
      label(pen, 'DANGER', wide / 2, 27, 23, { color: '#e9e4d6' });
      label(pen, 'STORED ENERGY', wide / 2, 62, 12);
      ['Turn off and wait', '5 minutes before', 'opening'].forEach((line, i) => label(pen, line, wide / 2, 92 + i * 17, 12.5, { bold: false }));
    });
    part(pen, 'keypad', (wide, tall) => keys(pen, wide, tall));
    part(pen, 'screen', (wide, tall) => screen(pen, wide, tall, undefined, 0));
    Object.values(DOOR_SWATCHES).forEach((color, i) => fill(pen, color, swatchLeft(i), SWATCH_TOP, 16, 16));
  });
  return {
    map,
    show(shown, stoppedAt) {
      part(pen, 'screen', (wide, tall) => screen(pen, wide, tall, shown, stoppedAt));
      map.needsUpdate = true;
    },
  };
}

/** What a room's machines have written on them. */
export interface PlateList {
  /** Gauge faces, one of each unit. */
  dials: readonly DialFace[];
  /** Painted signs, by their names in src/data/safety-signs.json. */
  signs: readonly string[];
  /**
   * Names engraved on plates, with "|" between lines. A plate is four times as
   * wide as it is tall, unless its entry is [words, how many times wider].
   */
  words: readonly (string | readonly (string | number)[])[];
  /** Out of doors, where rain and dirt have got at them. */
  weathered?: boolean;
}

/** How big each line of a plate is written, in a cell 64 high, for one, two and three lines. */
export const PLATE_LETTERS = [[33], [29, 25], [22, 17, 17]] as const;

/** A line that says what feeds something. */
const SOURCE = /(Fed|Supply) from /;
/** A line that is a tag and nothing else, as P-3A or TG-1. */
const TAG = /^[A-Z]{1,3}-\d+[A-Z]?$/;

/** How high a plate's cell is, and what is left clear above and below its lines. */
export const PLATE_CELL = { tall: 64, clear: 5 } as const;

/**
 * Where a plate's lines are written, in a cell 64 high: each line's size and its
 * middle, and how wide a line may be. measure says how wide a line is at a size.
 * A line is as large as there is room for. On a plate that says its source, that
 * line is never larger than the name or the tag, and under a name with its tag on
 * a line of its own, the tag is biggest.
 */
export function plateLayout(lines: readonly string[], shape: number, rivets: boolean, measure: (line: string, size: number) => number): { sizes: number[]; middles: number[]; wide: number } {
  const across = PLATE_CELL.tall * shape;
  // Room for the two screws, and at least a twentieth of the plate clear at each end.
  const pair = lines.length === 2 && SOURCE.test(lines[1]!);
  const margin = rivets ? Math.max(across * 0.1, Math.min(52, across * 0.18 + (pair ? 10 : 0))) : across * 0.12;
  const wide = across - margin;
  const source = lines.length > 1 && SOURCE.test(lines.at(-1)!);
  const tagged = source && lines.length === 3 && TAG.test(lines[1]!);
  const most: readonly number[] = tagged ? [19, 27, 15] : pair ? [32, 21] : PLATE_LETTERS[lines.length - 1]!;
  const sizes = lines.map((line, i) => Math.min(most[i]!, (most[i]! * wide) / measure(line, most[i]!)));
  if (source) sizes[sizes.length - 1] = Math.min(sizes.at(-1)!, (tagged || pair ? 0.8 : 1) * Math.min(...sizes.slice(0, -1)));

  // All of them together have to fit between the top and the foot.
  const room = PLATE_CELL.tall - 2 * PLATE_CELL.clear;
  const least = 1.5 * (lines.length - 1);
  const sum = sizes.reduce((total, size) => total + size, 0);
  const scale = Math.min(1, (room - least) / sum);
  const between = lines.length > 1 ? Math.min(5, (room - sum * scale) / (lines.length - 1)) : 0;
  let top = (PLATE_CELL.tall - sum * scale - between * (lines.length - 1)) / 2;
  const middles = sizes.map((size, i) => {
    sizes[i] = size * scale;
    const middle = top + sizes[i]! / 2;
    top += sizes[i]! + between;
    return middle;
  });
  return { sizes, middles, wide };
}

/** Everything written in one room, in one picture: gauges along the top, then signs, then nameplates. art/parts.py finds its way round it by the same rules. */
export const plates = ({ dials: faces, signs, words, weathered }: PlateList) => {
  const { cells, end } = signCells(signs, faces.length);
  return canvas(1024, end + 64 * Math.ceil(words.length / 4), (pen) => {
    gauges(pen, faces);
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    for (const [name, cell] of cells) paintSign(pen, name, cell);
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    words.forEach((word, i) => {
      const [text, shape, rivets] = typeof word === 'string' ? [word, 4] : (word as [string, number, string?]);
      const [x, y] = [(i % 4) * 256, end + Math.floor(i / 4) * 64];
      // Drawn as wide as the plate is for its height, then squeezed into the cell, so that the mesh stretches it back.
      const wide = 64 * shape;
      pen.save();
      pen.translate(x, y);
      pen.scale(256 / wide, 1);
      pen.fillStyle = '#d8d5c8';
      pen.fillRect(0, 0, wide, 64);
      pen.strokeStyle = '#8b897f';
      pen.lineWidth = 3;
      pen.strokeRect(3, 3, wide - 6, 58);
      pen.fillStyle = '#5d5c56';
      // A narrow plate has no room for its two screws, and one may go without them for a long word.
      for (const at of shape < 2 || rivets === 'no rivets' ? [] : [13, wide - 13]) {
        pen.beginPath();
        pen.arc(at, 32, 4, 0, Math.PI * 2);
        pen.fill();
      }
      pen.fillStyle = '#1c1d1d';
      const lines = text.split('|');
      const { sizes, middles, wide: most } = plateLayout(lines, shape, shape >= 2 && rivets !== 'no rivets', (line, size) => {
        pen.font = `bold ${size}px sans-serif`;
        return pen.measureText(line).width;
      });
      lines.forEach((line, n) => {
        pen.font = `bold ${sizes[n]}px sans-serif`;
        pen.fillText(line, wide / 2, middles[n]!, most);
      });
      pen.restore();
    });
    if (weathered) wear(pen, 131, 70, 0.28);
  });
};

/** Sprayed steel after some years: smudges, runs and scratches, on white to be tinted. It repeats without a seam. */
export const wornPaint = (metres: number) => {
  const size = 512;
  const map = canvas(size, size, (pen) => {
    pen.fillStyle = '#efefec';
    pen.fillRect(0, 0, size, size);
    const next = random(83);
    /** Draws something again wherever it runs over an edge. */
    const wrapped = (x: number, y: number, reach: number, draw: (x: number, y: number) => void) => {
      for (const dx of [-size, 0, size]) {
        for (const dy of [-size, 0, size]) {
          if (x + dx > -reach && x + dx < size + reach && y + dy > -reach && y + dy < size + reach) draw(x + dx, y + dy);
        }
      }
    };
    for (let i = 0; i < 90; i++) {
      const [r, light, strength] = [14 + next() * 80, next() < 0.3, 0.03 + next() * 0.09];
      wrapped(next() * size, next() * size, r, (x, y) => {
        const blot = pen.createRadialGradient(x, y, 0, x, y, r);
        const ink = light ? '255,255,250' : '52,46,38';
        blot.addColorStop(0, `rgba(${ink},${strength})`);
        blot.addColorStop(1, `rgba(${ink},0)`);
        pen.fillStyle = blot;
        pen.fillRect(x - r, y - r, r * 2, r * 2);
      });
    }
    for (let i = 0; i < 34; i++) {
      const [long, wide, strength] = [60 + next() * 220, 1.5 + next() * 7, 0.04 + next() * 0.1];
      wrapped(next() * size, next() * size, long, (x, y) => {
        const run = pen.createLinearGradient(0, y, 0, y + long);
        run.addColorStop(0, `rgba(58,48,36,${strength})`);
        run.addColorStop(1, 'rgba(58,48,36,0)');
        pen.fillStyle = run;
        pen.fillRect(x, y, wide, long);
      });
    }
    for (let i = 0; i < 70; i++) {
      const [turn, long] = [next() * Math.PI, 5 + next() * 34];
      pen.lineWidth = 0.6 + next();
      pen.strokeStyle = next() < 0.6 ? `rgba(30,28,25,${0.12 + next() * 0.22})` : `rgba(255,255,255,${0.2 + next() * 0.3})`;
      wrapped(next() * size, next() * size, long, (x, y) => {
        pen.beginPath();
        pen.moveTo(x, y);
        pen.lineTo(x + Math.cos(turn) * long, y + Math.sin(turn) * long);
        pen.stroke();
      });
    }
    for (let i = 0; i < 5200; i++) {
      pen.fillStyle = next() < 0.6 ? `rgba(30,28,24,${next() * 0.13})` : `rgba(255,255,255,${next() * 0.16})`;
      pen.fillRect(next() * size, next() * size, 1 + next(), 1 + next());
    }
  });
  map.repeat.set(1 / metres, 1 / metres);
  return map;
};

/** Unlit alarm windows, four by four. Amber and red wait for real alarms. */
export const annunciator = (words: string[]) =>
  canvas(1024, 512, (pen) => {
    pen.fillStyle = '#26282a';
    pen.fillRect(0, 0, 1024, 512);
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.font = 'bold 27px sans-serif';
    words.forEach((word, i) => {
      const [x, y] = [(i % 4) * 256, Math.floor(i / 4) * 128];
      pen.fillStyle = '#c9c7b8';
      pen.fillRect(x + 8, y + 8, 240, 112);
      pen.fillStyle = '#232321';
      const parts = word.toUpperCase().split(' ');
      parts.forEach((part, line) => pen.fillText(part, x + 128, y + 64 + (line - (parts.length - 1) / 2) * 32));
    });
    wear(pen, 41, 20, 0.1);
  });

/** A strip chart with its pen trace. */
export const chart = () =>
  canvas(256, 256, (pen) => {
    pen.fillStyle = '#e4e0cd';
    pen.fillRect(0, 0, 256, 256);
    pen.strokeStyle = 'rgba(60,90,80,0.35)';
    for (let i = 0; i <= 256; i += 16) {
      pen.strokeRect(i, 0, 0.1, 256);
      pen.strokeRect(0, i, 256, 0.1);
    }
    const next = random(51);
    for (const [start, ink] of [[80, '#1f3f7a'], [170, '#1f5a35']] as const) {
      let x = start;
      pen.strokeStyle = ink;
      pen.lineWidth = 3;
      pen.beginPath();
      for (let y = 0; y <= 256; y += 6) {
        x += (next() - 0.5) * 12;
        pen.lineTo(x, y);
      }
      pen.stroke();
    }
  });

export const clockFace = () =>
  canvas(256, 256, (pen) => {
    pen.fillStyle = '#ebe9df';
    pen.fillRect(0, 0, 256, 256);
    pen.strokeStyle = '#1d1d1b';
    const hand = (turn: number, length: number, width: number) => {
      pen.lineWidth = width;
      pen.beginPath();
      pen.moveTo(128, 128);
      pen.lineTo(128 + Math.sin(turn * Math.PI * 2) * length, 128 - Math.cos(turn * Math.PI * 2) * length);
      pen.stroke();
    };
    for (let i = 0; i < 12; i++) {
      pen.save();
      pen.translate(128, 128);
      pen.rotate((i * Math.PI) / 6);
      pen.fillStyle = '#1d1d1b';
      pen.fillRect(-4, -116, 8, 22);
      pen.restore();
    }
    hand(0.84, 62, 10);
    hand(0.11, 96, 7);
  });

/**
 * Where the marks are in a panel of concrete, in pixels of its picture: how wide
 * the seam along its top and left is, and the tie holes' middles and size.
 */
export const FORMWORK = { size: 512, seam: 5, across: [96, 416], down: [128, 384], hole: 5 } as const;

/** Concrete cast against boards: one panel with its seams, tie holes and streaks. Light, to be tinted. */
export const formwork = (metres: number) => {
  const map = canvas(512, 512, (pen) => {
    pen.fillStyle = '#d6d6d2';
    pen.fillRect(0, 0, 512, 512);
    const next = random(71);
    for (let i = 0; i < 8; i++) {
      pen.fillStyle = `rgba(${next() < 0.5 ? '0,0,0' : '255,255,255'},${next() * 0.05})`;
      pen.fillRect(0, i * 64, 512, 64);
    }
    wear(pen, 72, 40, 0.08);
    // Rain and rust run down from the seam above.
    for (let i = 0; i < 26; i++) {
      const [x, long, wide] = [next() * 512, 120 + next() * 380, 3 + next() * 16];
      const run = pen.createLinearGradient(0, 0, 0, long);
      run.addColorStop(0, `rgba(40,36,30,${0.05 + next() * 0.13})`);
      run.addColorStop(1, 'rgba(40,36,30,0)');
      pen.fillStyle = run;
      pen.fillRect(x, 0, wide, long);
    }
    pen.fillStyle = 'rgba(20,20,18,0.5)';
    pen.fillRect(0, 0, 512, 3);
    pen.fillRect(0, 0, 3, 512);
    pen.fillStyle = 'rgba(255,255,255,0.12)';
    pen.fillRect(0, 3, 512, 2);
    for (const x of FORMWORK.across) {
      for (const y of FORMWORK.down) {
        pen.fillStyle = 'rgba(15,15,14,0.6)';
        pen.beginPath();
        pen.arc(x, y, FORMWORK.hole, 0, Math.PI * 2);
        pen.fill();
      }
    }
  });
  map.repeat.set(1 / metres, 1 / metres);
  return map;
};

/** Four soft puffs of steam, each a heap of smaller ones that thins out toward its edge. */
export const puffs = () =>
  canvas(256, 256, (pen) => {
    const next = random(71);
    for (let i = 0; i < 4; i++) {
      const [x, y] = [64 + (i % 2) * 128, 64 + Math.floor(i / 2) * 128];
      for (let j = 0; j < 60; j++) {
        const [turn, out] = [next() * Math.PI * 2, next() ** 0.7];
        const r = 8 + (1 - out) * 22 + next() * 8;
        const [px, py] = [x + Math.cos(turn) * out * (58 - r), y + Math.sin(turn) * out * (58 - r)];
        const wisp = pen.createRadialGradient(px, py, 0, px, py, r);
        const tone = 205 + Math.round(next() * 50);
        wisp.addColorStop(0, `rgba(${tone},${tone},${tone},${0.1 + next() * 0.14})`);
        wisp.addColorStop(1, `rgba(${tone},${tone},${tone},0)`);
        pen.fillStyle = wisp;
        pen.fillRect(px - r, py - r, r * 2, r * 2);
      }
    }
  });

/** Profiled steel sheet on the outside walls: upright ribs, a joint between sheets and years of rain. Light, to be tinted. It covers a square of so many metres. */
export const cladding = (metres: number) => {
  const map = canvas(512, 512, (pen) => {
    pen.fillStyle = '#d2d3cf';
    pen.fillRect(0, 0, 512, 512);
    // A rib catches the light on one side and throws a shadow on the other.
    for (let x = 0; x < 512; x += 32) {
      pen.fillStyle = 'rgba(255,255,255,0.4)';
      pen.fillRect(x, 0, 6, 512);
      pen.fillStyle = 'rgba(0,0,0,0.36)';
      pen.fillRect(x + 11, 0, 5, 512);
      pen.fillStyle = 'rgba(0,0,0,0.12)';
      pen.fillRect(x + 16, 0, 4, 512);
    }
    wear(pen, 91, 34, 0.11);
    const next = random(92);
    for (let i = 0; i < 40; i++) {
      const [x, long, wide] = [next() * 512, 90 + next() * 400, 2 + next() * 12];
      const run = pen.createLinearGradient(0, 0, 0, long);
      run.addColorStop(0, `rgba(48,40,30,${0.06 + next() * 0.16})`);
      run.addColorStop(1, 'rgba(48,40,30,0)');
      pen.fillStyle = run;
      pen.fillRect(x, 0, wide, long);
    }
    // The lap between two sheets, with its screws.
    pen.fillStyle = 'rgba(0,0,0,0.4)';
    pen.fillRect(0, 0, 512, 4);
    pen.fillStyle = 'rgba(255,255,255,0.3)';
    pen.fillRect(0, 4, 512, 3);
    pen.fillStyle = 'rgba(20,20,18,0.65)';
    for (let x = 3; x < 512; x += 32) pen.fillRect(x, 14, 4, 4);
  });
  map.repeat.set(1 / metres, 1 / metres);
  return map;
};

/** Chipped wood: splinters lying over one another, on white to be tinted. It repeats without a seam. */
export const woodChips = (metres: number) => {
  const size = 512;
  const map = canvas(size, size, (pen) => {
    pen.fillStyle = '#5b5650';
    pen.fillRect(0, 0, size, size);
    const next = random(97);
    for (let i = 0; i < 2600; i++) {
      const [x, y, turn] = [next() * size, next() * size, next() * Math.PI];
      const [long, wide, tone] = [10 + next() * 30, 4 + next() * 9, 110 + next() * 145];
      for (const dx of [-size, 0, size]) {
        for (const dy of [-size, 0, size]) {
          if (x + dx < -40 || x + dx > size + 40 || y + dy < -40 || y + dy > size + 40) continue;
          pen.save();
          pen.translate(x + dx, y + dy);
          pen.rotate(turn);
          pen.fillStyle = 'rgba(0,0,0,0.45)';
          pen.fillRect(-long / 2 + 2, -wide / 2 + 3, long, wide);
          pen.fillStyle = `rgb(${tone},${tone * 0.96},${tone * 0.9})`;
          pen.fillRect(-long / 2, -wide / 2, long, wide);
          pen.restore();
        }
      }
    }
  });
  map.repeat.set(1 / metres, 1 / metres);
  return map;
};

/** A fence panel of chain link, about 3 m by 2.4 m, with nothing between the wires. The foot of the picture is solid, for the rails. */
export const chainLink = () =>
  canvas(512, 512, (pen) => {
    pen.strokeStyle = '#d0d3d2';
    pen.lineWidth = 2.4;
    const across = 512 / 26;
    pen.save();
    pen.beginPath();
    pen.rect(0, 0, 512, 480);
    pen.clip();
    for (let i = -20; i < 48; i++) {
      for (const way of [1, -1]) {
        pen.beginPath();
        pen.moveTo(i * across, 0);
        pen.lineTo(i * across + way * 18 * across, 480);
        pen.stroke();
      }
    }
    pen.restore();
    pen.fillStyle = '#d0d3d2';
    pen.fillRect(0, 488, 512, 24);
  });
