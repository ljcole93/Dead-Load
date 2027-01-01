// The sign kit: every painted sign is drawn here, into its cell of a room's one
// picture. What each says is in src/data/safety-signs.json, and art/parts.py lays
// the cells out the same way. Our own drawings, made from what a sign means.
import kit from '../data/safety-signs.json' with { type: 'json' };

interface SignPlan {
  shape: string;
  picture?: string;
  signal?: string;
  back?: string;
  title?: string;
  words: string[];
}

const SHAPES = kit.shapes as unknown as Record<string, [number, number]>;
const SIGNS = kit.signs as Record<string, SignPlan>;
/** How high a row of gauges is, and how many are in one. */
const DIAL_ROW = 256;
const DIALS_ACROSS = 4;
/** How wide a room's picture is. */
const ACROSS = 1024;

/** A cell of a room's picture: left, top, width and height in pixels. */
export type Cell = [x: number, y: number, wide: number, tall: number];

export function signPlan(name: string): SignPlan {
  const plan = SIGNS[name];
  if (!plan) throw new Error(`No sign is called ${name}`);
  return plan;
}

/** How many times taller than wide a sign is. */
export const signTall = (name: string): number => {
  const [w, h] = SHAPES[signPlan(name).shape]!;
  return h / w;
};

/**
 * Where each of a room's signs is in its picture, shape by shape in the kit's
 * order and row by row, and where the nameplates start under them.
 */
export function signCells(names: readonly string[], dials = DIALS_ACROSS): { cells: Map<string, Cell>; end: number } {
  const cells = new Map<string, Cell>();
  // The signs start under the gauges, which take a row for every four.
  let top = Math.max(1, Math.ceil(dials / DIALS_ACROSS)) * DIAL_ROW;
  for (const [shape, [w, h]] of Object.entries(SHAPES)) {
    const some = names.filter((name) => signPlan(name).shape === shape);
    const inRow = Math.floor(ACROSS / w);
    some.forEach((name, i) => cells.set(name, [(i % inRow) * w, top + Math.floor(i / inRow) * h, w, h]));
    top += Math.ceil(some.length / inRow) * h;
  }
  return { cells, end: Math.max(512, top) };
}

// Painted, not lit: muted, and nothing as bright as a lamp.
const PALE = '#d3d1c4';
const INK = '#1b1d1e';
const RED = '#8e3129';
const GREEN = '#2f6a4b';
/** Each signal word's band, and the letters on it. DANGER is always on red. */
const SIGNALS: Record<string, [band: string, letters: string]> = {
  DANGER: [RED, '#e4e2d6'],
  WARNING: ['#bd7233', INK],
  CAUTION: ['#c2a544', INK],
  NOTICE: ['#35577a', '#e4e2d6'],
};

type Pen = CanvasRenderingContext2D;

/** Writes a line as large as fits, up to a size. */
function write(pen: Pen, text: string, x: number, y: number, wide: number, size: number): void {
  pen.font = `bold ${size}px sans-serif`;
  const fits = Math.min(size, (size * wide) / pen.measureText(text).width);
  pen.font = `bold ${fits}px sans-serif`;
  pen.fillText(text, x, y);
}

const dot = (pen: Pen, x: number, y: number, r: number): void => {
  pen.beginPath();
  pen.arc(x, y, r, 0, Math.PI * 2);
  pen.fill();
};

/** A closed shape through points, filled. */
const fill = (pen: Pen, ...points: [number, number][]): void => {
  pen.beginPath();
  for (const [x, y] of points) pen.lineTo(x, y);
  pen.closePath();
  pen.fill();
};

/** An open line through points. */
const line = (pen: Pen, wide: number, ...points: [number, number][]): void => {
  pen.lineWidth = wide;
  pen.beginPath();
  for (const [x, y] of points) pen.lineTo(x, y);
  pen.stroke();
};

/** A drop of liquid, its point at the top. */
const drop = (pen: Pen, x: number, y: number, r: number): void => {
  pen.beginPath();
  pen.moveTo(x, y - r * 2);
  pen.quadraticCurveTo(x + r * 1.3, y + r * 0.2, x, y + r);
  pen.quadraticCurveTo(x - r * 1.3, y + r * 0.2, x, y - r * 2);
  pen.fill();
};

/**
 * The pictures, each drawn about the middle of a square from -100 to 100, in the
 * ink already set. `back` is what is behind it, for gaps in a shape.
 */
const PICTURES: Record<string, (pen: Pen, back: string) => void> = {
  eyeWash(pen) {
    pen.lineWidth = 9;
    pen.beginPath();
    pen.moveTo(-74, -10);
    pen.quadraticCurveTo(0, -72, 74, -10);
    pen.quadraticCurveTo(0, 52, -74, -10);
    pen.stroke();
    dot(pen, 0, -10, 17);
    for (const [x, y] of [[-52, 56], [-26, 46], [26, 46], [52, 56]] as const) drop(pen, x, y + 6, 11);
  },
  extinguisher(pen) {
    pen.beginPath();
    pen.roundRect(-26, -34, 46, 112, 14);
    pen.fill();
    pen.fillRect(-11, -54, 16, 24);
    line(pen, 9, [-34, -66], [30, -58]);
    pen.beginPath();
    pen.moveTo(3, -46);
    pen.quadraticCurveTo(52, -46, 48, 8);
    pen.lineTo(44, 34);
    pen.stroke();
    fill(pen, [34, 30], [54, 32], [64, 74], [26, 72]);
  },
  // A lit match lying across, its flame standing up from the head, ringed and struck through.
  match(pen) {
    pen.save();
    pen.lineCap = 'round';
    // The wooden stick, square cut, and its head.
    pen.lineCap = 'butt';
    line(pen, 13, [-58, 40], [16, 14]);
    pen.beginPath();
    pen.ellipse(22, 12, 15, 11, -0.34, 0, Math.PI * 2);
    pen.fill();
    // The flame, two tongues, well above the head.
    pen.beginPath();
    pen.moveTo(22, -2);
    pen.bezierCurveTo(-4, -8, 0, -32, 8, -40);
    pen.bezierCurveTo(10, -30, 16, -28, 18, -30);
    pen.bezierCurveTo(12, -46, 24, -56, 22, -70);
    pen.bezierCurveTo(44, -54, 40, -40, 38, -34);
    pen.bezierCurveTo(44, -36, 46, -42, 46, -46);
    pen.bezierCurveTo(56, -24, 46, -6, 22, -2);
    pen.fill();
    pen.strokeStyle = RED;
    pen.lineWidth = 13;
    pen.beginPath();
    pen.arc(0, 0, 84, 0, Math.PI * 2);
    pen.moveTo(-59, -59);
    pen.lineTo(59, 59);
    pen.stroke();
    pen.restore();
  },
  bolt(pen) {
    pen.lineJoin = 'round';
    pen.lineWidth = 12;
    pen.beginPath();
    pen.moveTo(0, -84);
    pen.lineTo(92, 74);
    pen.lineTo(-92, 74);
    pen.closePath();
    pen.stroke();
    fill(pen, [-5, -28], [10, -28], [1, 4], [19, 0], [-11, 52], [-4, 16], [-21, 20]);
  },
  // A burst between a part and a person leaning away from it.
  arc(pen) {
    const burst: [number, number][] = [];
    const reach = [58, 24, 46, 20, 66, 26, 50, 22, 60, 24, 44, 20, 62, 26];
    reach.forEach((r, i) => {
      const a = (i / reach.length) * Math.PI * 2;
      burst.push([28 + Math.cos(a) * r, -8 + Math.sin(a) * r]);
    });
    fill(pen, ...burst);
    pen.fillRect(93, -80, 11, 160);
    dot(pen, -62, -46, 18);
    pen.lineCap = 'round';
    line(pen, 24, [-64, -14], [-48, 28]);
    line(pen, 13, [-62, -10], [-30, -18], [-20, -40]);
    line(pen, 15, [-48, 28], [-72, 74]);
    line(pen, 15, [-48, 28], [-26, 50], [-28, 76]);
  },
  // A person standing, a palm held out.
  person(pen, back) {
    dot(pen, -16, -64, 20);
    pen.beginPath();
    pen.roundRect(-46, -40, 60, 70, 12);
    pen.fill();
    pen.fillRect(-42, 24, 22, 62);
    pen.fillRect(-12, 24, 22, 62);
    pen.lineCap = 'round';
    line(pen, 17, [6, -26], [42, -4]);
    pen.beginPath();
    pen.roundRect(38, -40, 36, 40, 8);
    pen.fill();
    for (let i = 0; i < 4; i++) line(pen, 7, [42 + i * 9.4, -38], [42 + i * 9.4, -62]);
    line(pen, 8, [40, -14], [28, -30]);
    pen.strokeStyle = back;
    line(pen, 4, [-31, -24], [-31, 24]);
  },
  // Acid dripping from a tilted tube on to the back of a hand, which it eats into.
  acid(pen, back) {
    pen.save();
    pen.translate(-34, -54);
    pen.rotate(2.05);
    pen.lineWidth = 8;
    pen.beginPath();
    pen.roundRect(-14, -40, 28, 70, [2, 2, 14, 14]);
    pen.stroke();
    pen.fillRect(-14, -8, 28, 36);
    pen.restore();
    for (const [x, y, r] of [[-2, -10, 8], [10, 8, 9], [38, -10, 7]] as const) drop(pen, x, y, r);
    // The hand, palm down, fingers to the left.
    pen.beginPath();
    pen.roundRect(-30, 34, 80, 40, 12);
    pen.fill();
    pen.fillRect(50, 40, 44, 34);
    pen.lineCap = 'round';
    for (const [y, x] of [[39, -72], [51, -82], [63, -76]] as const) line(pen, 10, [-28, y], [x, y + 3]);
    line(pen, 12, [2, 68], [-30, 80]);
    pen.fillStyle = back;
    dot(pen, 6, 34, 14);
    dot(pen, 20, 37, 8);
  },
  goggles(pen, back) {
    line(pen, 16, [-94, -16], [-72, -6]);
    line(pen, 16, [94, -16], [72, -6]);
    pen.beginPath();
    pen.roundRect(-78, -40, 156, 82, 34);
    pen.fill();
    pen.fillStyle = back;
    for (const x of [-66, 10]) {
      pen.beginPath();
      pen.roundRect(x, -28, 56, 50, 20);
      pen.fill();
    }
    // The notch for the nose.
    fill(pen, [-18, 44], [0, 20], [18, 44]);
    pen.fillStyle = pen.strokeStyle;
    line(pen, 6, [-52, 6], [-36, -14]);
    line(pen, 6, [24, 6], [40, -14]);
  },
  earMuffs(pen, back) {
    // A head from in front, with a cup over each ear and the band over the top.
    pen.beginPath();
    pen.ellipse(0, 10, 46, 60, 0, 0, Math.PI * 2);
    pen.fill();
    pen.fillRect(-22, 58, 44, 28);
    pen.lineWidth = 12;
    pen.beginPath();
    pen.arc(0, -6, 70, Math.PI, 0);
    pen.stroke();
    for (const x of [-84, 40]) {
      pen.fillStyle = back;
      pen.beginPath();
      pen.roundRect(x - 6, -20, 56, 72, 22);
      pen.fill();
      pen.fillStyle = pen.strokeStyle;
      pen.beginPath();
      pen.roundRect(x, -14, 44, 60, 18);
      pen.fill();
    }
  },
  // A hand drawn in between two rollers that turn toward each other.
  pinch(pen, back) {
    for (const y of [-46, 46]) {
      dot(pen, 38, y, 40);
      pen.save();
      pen.fillStyle = back;
      dot(pen, 38, y, 9);
      pen.restore();
    }
    // The hand, its fingers already between them.
    pen.beginPath();
    pen.roundRect(-92, -20, 58, 40, 10);
    pen.fill();
    pen.lineCap = 'round';
    for (const [y, x] of [[-12, 22], [1, 34], [13, 20]] as const) line(pen, 10, [-40, y], [x, y * 0.35]);
    line(pen, 12, [-66, -14], [-36, -40]);
  },
  // A toothed wheel with an arrow round it: it turns, and may at any time.
  gear(pen, back) {
    for (let i = 0; i < 8; i++) {
      pen.save();
      pen.rotate((i / 8) * Math.PI * 2);
      pen.fillRect(-9, -52, 18, 18);
      pen.restore();
    }
    dot(pen, 0, 0, 40);
    pen.save();
    pen.fillStyle = back;
    dot(pen, 0, 0, 14);
    pen.restore();
    pen.lineWidth = 12;
    pen.beginPath();
    pen.arc(0, 0, 74, -0.4, Math.PI * 1.35);
    pen.stroke();
    const a = Math.PI * 1.35;
    const [x, y] = [Math.cos(a) * 74, Math.sin(a) * 74];
    fill(pen, [x + 30, y - 16], [x - 6, y - 26], [x + 6, y + 12]);
  },
  // A hand pulling down on a wire strung between two posts.
  pullCord(pen, back) {
    pen.fillRect(-92, -42, 12, 124);
    pen.fillRect(80, -42, 12, 124);
    line(pen, 8, [-86, -34], [0, 2], [86, -34]);
    // The fist round the wire, the arm below it.
    pen.beginPath();
    pen.roundRect(-30, -14, 60, 46, 16);
    pen.fill();
    pen.fillRect(-18, 24, 36, 62);
    pen.save();
    pen.strokeStyle = back;
    for (const x of [-14, 0, 14]) line(pen, 4, [x, -12], [x, 12]);
    pen.restore();
  },
  // A hot plate with the heat rising off it.
  // A jet bursting from a crack in a pipe.
  steam(pen) {
    pen.fillRect(-88, 40, 64, 30);
    pen.fillRect(10, 40, 78, 30);
    fill(pen, [-24, 40], [-12, 58], [-2, 44], [10, 40]);
    pen.lineCap = 'round';
    pen.lineWidth = 11;
    for (const [x, y] of [[-52, -54], [-14, -76], [30, -66], [62, -30]] as const) {
      pen.beginPath();
      pen.moveTo(-7 + x * 0.12, 30 + y * 0.06);
      pen.quadraticCurveTo(x * 0.3 - 6, y * 0.5 + 8, x, y);
      pen.stroke();
    }
    for (const [x, y, r] of [[-56, -60, 13], [-14, -76, 16], [34, -68, 14], [64, -30, 11]] as const) dot(pen, x, y, r);
  },
  hot(pen) {
    pen.fillRect(-82, 50, 164, 24);
    pen.lineCap = 'round';
    pen.lineWidth = 14;
    for (const x of [-50, 0, 50]) {
      pen.beginPath();
      pen.moveTo(x, 28);
      pen.bezierCurveTo(x - 30, 2, x + 30, -28, x, -68);
      pen.stroke();
    }
  },
};

/** Paints one sign to fill its cell. */
export function paintSign(pen: Pen, name: string, [left, top, wide, tall]: Cell): void {
  const { shape, picture, signal, back: behind, title, words } = signPlan(name);
  const back = behind === 'red' ? RED : behind === 'green' ? GREEN : PALE;
  const ink = behind ? '#e4e6dc' : INK;
  pen.save();
  pen.translate(left, top);
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillStyle = back;
  pen.fillRect(0, 0, wide, tall);
  pen.strokeStyle = ink;
  pen.lineWidth = 4;
  pen.strokeRect(9, 9, wide - 18, tall - 18);
  const drawPicture = (y: number, scale: number): void => {
    pen.save();
    pen.fillStyle = pen.strokeStyle = ink;
    pen.translate(wide / 2, y);
    pen.scale(scale, scale);
    PICTURES[picture!]!(pen, back);
    pen.restore();
  };

  if (shape === 'card') {
    pen.fillStyle = ink;
    write(pen, title!, wide / 2, 32, wide - 30, 24);
    pen.fillRect(16, 49, wide - 32, 3);
    pen.textAlign = 'left';
    const pitch = (tall - 68) / words.length;
    words.forEach((word, i) => {
      const y = 56 + (i + 0.5) * pitch;
      pen.textAlign = 'right';
      write(pen, `${i + 1}`, 44, y, 28, 20);
      pen.textAlign = 'left';
      write(pen, word, 54, y, wide - 70, 21);
      if (i < words.length - 1) pen.fillRect(16, y + pitch / 2 - 1, wide - 32, 1);
    });
  } else {
    if (signal) {
      const [band, letters] = SIGNALS[signal]!;
      pen.fillStyle = band;
      pen.fillRect(17, 17, wide - 34, 58);
      pen.fillStyle = letters;
      write(pen, signal, wide / 2, 48, wide - 48, 44);
    }
    // The words stand at the foot, and the picture has what is left above them.
    const size = words.length > 1 ? 29 : 33;
    const foot = tall - 20;
    const head = foot - words.length * size;
    pen.fillStyle = ink;
    words.forEach((word, i) => write(pen, word, wide / 2, head + (i + 0.5) * size, wide - 30, size));
    const from = signal ? 82 : 18;
    drawPicture((from + head) / 2, Math.min(0.92, (head - from - 8) / 180));
  }
  pen.restore();
}
