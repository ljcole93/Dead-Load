// Plays many nights without a screen and prints a short summary.
// Usage: npm run balance -- 5000
import { createWorld, isDawn, step } from '../src/sim/world.ts';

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
