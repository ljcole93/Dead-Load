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
export const dials = (faces: readonly [string, number][] = [['bar', 0.55], ['MW', 0.3], ['kg/s', 0.68], ['°C', 0.45]]) =>
  canvas(faces.length * 256, 256, (pen) => {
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
      for (let t = 0; t <= 40; t++) {
        const a = Math.PI * (0.75 + (t / 40) * 1.5);
        const long = t % 5 === 0;
        pen.lineWidth = long ? 5 : 2;
        pen.beginPath();
        pen.moveTo(x + Math.cos(a) * (long ? 88 : 98), 128 + Math.sin(a) * (long ? 88 : 98));
        pen.lineTo(x + Math.cos(a) * 112, 128 + Math.sin(a) * 112);
        pen.stroke();
        if (t % 10 === 0) pen.fillText(String(t * 5), x + Math.cos(a) * 66, 128 + Math.sin(a) * 66);
      }
      pen.fillText(unit, x, 180);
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
  });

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
