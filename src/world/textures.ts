// Surfaces painted by the game itself, the same every time.
import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';
import { nextRandom } from '../sim/rng.ts';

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

/** Round gauge faces side by side, each needle part way round its scale. */
export const dials = (faces: readonly [string, number][] = [['bar', 0.55], ['MW', 0.3], ['kg/s', 0.68], ['°C', 0.45]]) => canvas(faces.length * 256, 256, (pen) => gauges(pen, faces));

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
    gauges(pen, [['Level', 0]]);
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

function gauges(pen: Pen, faces: readonly [string, number][], needles = true): void {
  faces.forEach(([unit, reading], i) => {
    const x = 128 + i * 256;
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
        pen.fillText(way < 0 ? 'SLOW' : 'FAST', x + way * 52, 70);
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
    } else for (let t = 0; t <= 40; t++) {
      // Where the level should stand, and under the ticks.
      if (unit === 'Level' && t === 0) {
        pen.strokeStyle = '#3f6b4f';
        pen.lineWidth = 16;
        pen.beginPath();
        pen.arc(x, 128, 104, Math.PI * 1.35, Math.PI * 1.65);
        pen.stroke();
        pen.strokeStyle = '#1d1d1b';
      }
      const a = Math.PI * (0.75 + (t / 40) * 1.5);
      const long = t % 5 === 0;
      pen.lineWidth = long ? 5 : 2;
      pen.beginPath();
      pen.moveTo(x + Math.cos(a) * (long ? 88 : 98), 128 + Math.sin(a) * (long ? 88 : 98));
      pen.lineTo(x + Math.cos(a) * 112, 128 + Math.sin(a) * 112);
      pen.stroke();
      if (t % 10 === 0) pen.fillText(String(t * (unit === 'Level' ? 2.5 : 5)), x + Math.cos(a) * 66, 128 + Math.sin(a) * 66);
    }
    if (unit === 'Match') return;
    // Under the ends of the scale on a level gauge, where it is clear of the numbers.
    pen.fillText(unit === 'Level' ? 'LEVEL %' : unit, x, unit === 'Level' ? 212 : 180);
    if (unit === 'Level' || !needles) return;
    const needle = Math.PI * (0.75 + reading * 1.5);
    pen.lineWidth = 6;
    pen.beginPath();
    pen.moveTo(x - Math.cos(needle) * 20, 128 - Math.sin(needle) * 20);
    pen.lineTo(x + Math.cos(needle) * 98, 128 + Math.sin(needle) * 98);
    pen.stroke();
    pen.beginPath();
    pen.arc(x, 128, 11, 0, Math.PI * 2);
    pen.fill();
  });
}

/**
 * What is written on a motor controller: its name plate, the ammeter's face, the
 * lamp's name, and what its screen and needle are drawn from. Each part is where
 * CONTROLLER_PARTS says.
 */
export const controllerFace = (name: string) =>
  canvas(512, 512, (pen) => {
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    const plate = (x: number, y: number, wide: number, tall: number, words: string) => {
      pen.fillStyle = '#d8d5c8';
      pen.fillRect(x, y, wide, tall);
      pen.strokeStyle = '#8b897f';
      pen.lineWidth = 4;
      pen.strokeRect(x + 3, y + 3, wide - 6, tall - 6);
      pen.fillStyle = '#1c1d1d';
      const size = tall * 0.66;
      pen.font = `bold ${size}px sans-serif`;
      pen.font = `bold ${Math.min(size, (size * (wide - 28)) / pen.measureText(words).width)}px sans-serif`;
      pen.fillText(words, x + wide / 2, y + tall / 2 + 2);
    };
    const { ammeter, lamp, needle, dead, glyphs } = CONTROLLER_PARTS;
    plate(...CONTROLLER_PARTS.name, name);
    plate(...lamp, 'Overload');
    pen.save();
    pen.translate(ammeter[0], ammeter[1]);
    gauges(pen, [['A', 0]], false);
    pen.restore();
    for (const [color, part] of [['#151513', needle], ['#131716', dead]] as const) {
      pen.fillStyle = color;
      pen.fillRect(part[0], part[1], part[2], part[3]);
    }
    // The screen's figures, four to a row, pale on a dim green. The one after the
    // percent sign is left blank.
    const [left, top, wide, tall] = glyphs;
    pen.fillStyle = SCREEN_ON;
    pen.fillRect(left, top, wide * 4, tall * 3);
    pen.fillStyle = '#d3ecc8';
    pen.font = `bold ${tall * 0.86}px monospace`;
    [...SCREEN_GLYPHS].forEach((glyph, i) => pen.fillText(glyph, left + ((i % 4) + 0.5) * wide, top + (Math.floor(i / 4) + 0.55) * tall));
  });

const SCREEN_ON = '#2b4436';
/** What a drive's screen can show, in the order they are in the picture. */
export const SCREEN_GLYPHS = '0123456789% ';
/** Where each part is in that picture: left, top, width and height in pixels. For glyphs it is where the first is, and its size. */
export const CONTROLLER_PARTS = {
  name: [0, 0, 512, 128],
  ammeter: [0, 128, 256, 256],
  lamp: [256, 128, 256, 64],
  needle: [272, 200, 32, 32],
  dead: [336, 200, 32, 32],
  glyphs: [256, 256, 64, 80],
} as const;

/** What a room's machines have written on them. */
export interface PlateList {
  /** Gauge faces: a unit, and how far round its scale the needle is. Four at most. */
  dials: readonly { unit: string; reading: number }[];
  /** Square signs with a picture. Four at most. */
  signs: readonly string[];
  /**
   * Names engraved on plates, with "|" between lines. A plate is four times as
   * wide as it is tall, unless its entry is [words, how many times wider].
   */
  words: readonly (string | readonly (string | number)[])[];
}

/** The pictures on the signs, each drawn about the middle of a square from -100 to 100. */
const PICTURES: Record<string, { back: string; ink: string; draw(pen: Pen): void }> = {
  'Eye wash': {
    back: '#2f6a4b',
    ink: '#e4e6dc',
    draw(pen) {
      pen.lineWidth = 9;
      pen.beginPath();
      pen.moveTo(-74, 0);
      pen.quadraticCurveTo(0, -62, 74, 0);
      pen.quadraticCurveTo(0, 62, -74, 0);
      pen.stroke();
      pen.beginPath();
      pen.arc(0, 0, 17, 0, Math.PI * 2);
      pen.fill();
      for (const [x, y] of [[-52, 62], [-26, 50], [26, 50], [52, 62]] as const) {
        pen.beginPath();
        pen.moveTo(x, y - 14);
        pen.quadraticCurveTo(x + 13, y + 10, x, y + 12);
        pen.quadraticCurveTo(x - 13, y + 10, x, y - 14);
        pen.fill();
      }
    },
  },
  'Fire extinguisher': {
    back: '#d3d1c4',
    ink: '#24282a',
    draw(pen) {
      pen.beginPath();
      pen.roundRect(-26, -34, 46, 112, 14);
      pen.fill();
      pen.fillRect(-11, -54, 16, 24);
      pen.lineWidth = 9;
      pen.beginPath();
      pen.moveTo(-34, -66);
      pen.lineTo(30, -58);
      pen.moveTo(3, -46);
      pen.quadraticCurveTo(52, -46, 48, 8);
      pen.lineTo(44, 34);
      pen.stroke();
      pen.beginPath();
      pen.moveTo(34, 30);
      pen.lineTo(54, 32);
      pen.lineTo(64, 74);
      pen.lineTo(26, 72);
      pen.fill();
    },
  },
  'Live parts': {
    back: '#d3d1c4',
    ink: '#1b1d1e',
    draw(pen) {
      pen.lineWidth = 11;
      pen.lineJoin = 'round';
      pen.beginPath();
      pen.moveTo(0, -76);
      pen.lineTo(84, 70);
      pen.lineTo(-84, 70);
      pen.closePath();
      pen.stroke();
      pen.beginPath();
      for (const [x, y] of [[8, -40], [-24, 18], [-2, 14], [-12, 58], [24, -4], [2, 0]] as const) pen.lineTo(x, y);
      pen.fill();
    },
  },
  'No flames': {
    back: '#d3d1c4',
    ink: '#1b1d1e',
    draw(pen) {
      pen.beginPath();
      pen.moveTo(4, -56);
      pen.bezierCurveTo(10, -20, 44, -8, 38, 30);
      pen.bezierCurveTo(34, 58, -34, 60, -38, 26);
      pen.bezierCurveTo(-40, 4, -20, -4, -22, -26);
      pen.bezierCurveTo(-6, -18, -2, -34, 4, -56);
      pen.fill();
      pen.lineWidth = 12;
      pen.beginPath();
      pen.arc(0, 4, 74, 0, Math.PI * 2);
      pen.moveTo(-52, -48);
      pen.lineTo(52, 56);
      pen.stroke();
    },
  },
};

/** How big each line of a plate is written, in a cell 64 high, for one, two and three lines. */
export const PLATE_LETTERS = [[33], [29, 25], [22, 17, 17]] as const;

/** Everything written in one room, in one picture: gauges along the top, then signs, then nameplates. art/parts.py finds its way round it by the same rules. */
export const plates = ({ dials: faces, signs, words }: PlateList) =>
  canvas(1024, 512 + 64 * Math.ceil(words.length / 4), (pen) => {
    gauges(pen, faces.map(({ unit, reading }) => [unit, reading]));
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    /** Writes a line as large as fits, up to a size. */
    const write = (text: string, x: number, y: number, wide: number, size: number) => {
      pen.font = `bold ${size}px sans-serif`;
      const fits = Math.min(size, (size * wide) / pen.measureText(text).width);
      pen.font = `bold ${fits}px sans-serif`;
      pen.fillText(text, x, y);
    };
    signs.forEach((name, i) => {
      const { back, ink, draw } = PICTURES[name]!;
      pen.fillStyle = back;
      pen.fillRect(i * 256, 256, 256, 256);
      pen.strokeStyle = pen.fillStyle = ink;
      pen.lineWidth = 4;
      pen.strokeRect(i * 256 + 9, 265, 238, 238);
      pen.save();
      pen.translate(i * 256 + 128, 364);
      pen.scale(0.9, 0.9);
      draw(pen);
      pen.restore();
      write(name, i * 256 + 128, 474, 214, 30);
    });
    words.forEach((word, i) => {
      const [text, shape] = typeof word === 'string' ? [word, 4] : (word as [string, number]);
      const [x, y] = [(i % 4) * 256, 512 + Math.floor(i / 4) * 64];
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
      // A narrow plate has no room for its two screws.
      for (const at of shape < 2 ? [] : [13, wide - 13]) {
        pen.beginPath();
        pen.arc(at, 32, 4, 0, Math.PI * 2);
        pen.fill();
      }
      pen.fillStyle = '#1c1d1d';
      // The name is the biggest line; what stands under it is a little smaller.
      const lines = text.split('|');
      const sizes = PLATE_LETTERS[lines.length - 1]!;
      const room = sizes.reduce((sum, size) => sum + size, 0);
      let top = 32 - room / 2;
      lines.forEach((line, n) => {
        write(line, wide / 2, top + sizes[n]! / 2 + 1, wide - Math.min(52, wide * 0.18), sizes[n]!);
        top += sizes[n]!;
      });
      pen.restore();
    });
  });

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
    for (const x of [96, 416]) {
      for (const y of [128, 384]) {
        pen.fillStyle = 'rgba(15,15,14,0.6)';
        pen.beginPath();
        pen.arc(x, y, 5, 0, Math.PI * 2);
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
