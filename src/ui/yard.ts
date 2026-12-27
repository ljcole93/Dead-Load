import { NIGHT_TICKS, type World } from '../sim/world.ts';

/** Draws the station yard at night. Replaced by the 3D station in milestone 2. */
export function drawYard(ctx: CanvasRenderingContext2D, w: number, h: number, world: World): void {
  const progress = world.tick / NIGHT_TICKS;
  const dawn = Math.max(0, (progress - 0.8) / 0.2);
  const ground = h * 0.72;

  const sky = ctx.createLinearGradient(0, 0, 0, ground);
  sky.addColorStop(0, mix([9, 13, 18], [44, 62, 84], dawn));
  sky.addColorStop(1, mix([20, 30, 36], [214, 138, 84], dawn));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, ground);

  // Steam drifts with the wind.
  const lean = (world.wind - 0.5) * 90;
  for (let i = 0; i < 7; i++) {
    const age = (world.tick / 60 + i / 7) % 1;
    ctx.fillStyle = `rgba(190, 205, 210, ${0.2 * (1 - age)})`;
    ctx.beginPath();
    ctx.arc(w * 0.69 + lean * age, ground - h * 0.42 - age * h * 0.2, 9 + age * 26, 0, Math.PI * 2);
    ctx.fill();
  }

  // Boiler house, turbine hall and stack.
  ctx.fillStyle = '#0b1115';
  ctx.fillRect(w * 0.65, ground - h * 0.42, w * 0.08, h * 0.42);
  ctx.fillRect(w * 0.36, ground - h * 0.27, w * 0.27, h * 0.27);
  ctx.fillRect(w * 0.12, ground - h * 0.14, w * 0.5, h * 0.14);

  ctx.fillStyle = '#e8a33d';
  for (let i = 0; i < 6; i++) {
    ctx.fillRect(w * (0.155 + i * 0.075), ground - h * 0.09, w * 0.035, h * 0.022);
  }
  ctx.fillStyle = Math.floor(world.tick / 20) % 2 === 0 ? '#e5533d' : '#5a231b';
  ctx.beginPath();
  ctx.arc(w * 0.69, ground - h * 0.425, 3.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#141b1c';
  ctx.fillRect(0, ground, w, h - ground);

  // Perimeter fence.
  const top = h * 0.8;
  const bottom = h * 0.93;
  ctx.strokeStyle = '#5d6b6c';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = w * 0.03; x < w; x += w * 0.094) {
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
  }
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const y = top + ((bottom - top) * (i + 0.5)) / 4;
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();
}

type Rgb = [number, number, number];

function mix(a: Rgb, b: Rgb, t: number): string {
  const at = (i: 0 | 1 | 2) => Math.round(a[i] + (b[i] - a[i]) * t);
  return `rgb(${at(0)}, ${at(1)}, ${at(2)})`;
}
