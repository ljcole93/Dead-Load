// Plays many nights and one shift at the plant without a screen, and prints a
// short summary.
// Usage: npm run balance -- 5000
import { createWorld, isDawn, step } from '../src/sim/world.ts';
import { runShift } from './operator.ts';

const SHIFT_MINUTES = 10;

const nights = Number(process.argv[2] ?? 1000);
if (!Number.isInteger(nights) || nights < 1) {
  console.error('Give a whole number of nights, such as: npm run balance -- 1000');
  process.exit(1);
}

const started = performance.now();
let survived = 0;
for (let seed = 1; seed <= nights; seed++) {
  let world = createWorld(seed);
  while (!isDawn(world)) world = step(world);
  survived++;
}
const seconds = (performance.now() - started) / 1000;
console.log(`${nights} nights in ${seconds.toFixed(1)}s. Survived: ${survived} (nothing can kill you yet).`);

// Nothing in the plant is random yet, so every shift would be the same.
const shift = runShift(SHIFT_MINUTES * 60);
const at = (s: number): string =>
  s === Infinity ? 'never' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const percent = (value: number): string => `${Math.round(value * 100)}%`;
console.log(
  `Scripted operator, ${SHIFT_MINUTES} minutes from cold. Town powered: ${at(shift.townPowered)}. ` +
    `Full load: ${at(shift.fullLoad)}. Trips: ${shift.trips}. ` +
    `Drum level: ${percent(shift.lowestLevel)} to ${percent(shift.highestLevel)}. ` +
    `Wear: ${percent(shift.wear)}. Power sent: ${Math.round(shift.powerSent)} seconds of full output.`,
);
