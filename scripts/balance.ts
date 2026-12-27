// Plays many nights and shifts at the plant without a screen, and prints a short
// summary.
// Usage: npm run balance -- 5000
import { createWorld, isDawn, step } from '../src/sim/world.ts';
import { runShift, type Shift } from './operator.ts';

const SHIFT_MINUTES = 10;
const SHIFTS_WITH_CASUALTIES = 100;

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

// Only casualties are random, so without them every shift is the same.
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

const shifts = Array.from({ length: SHIFTS_WITH_CASUALTIES }, (_, i) => runShift(SHIFT_MINUTES * 60, i + 1));
const average = (pick: (s: Shift) => number): number => shifts.reduce((sum, s) => sum + pick(s), 0) / shifts.length;
console.log(
  `With casualties, average of ${SHIFTS_WITH_CASUALTIES} shifts. Casualties: ${average((s) => s.casualties).toFixed(1)}. ` +
    `Trips: ${average((s) => s.trips).toFixed(1)}. Power sent: ${Math.round(average((s) => s.powerSent))} ` +
    `(worst ${Math.round(Math.min(...shifts.map((s) => s.powerSent)))}).`,
);
