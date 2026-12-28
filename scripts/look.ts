// Photographs the same spots in the plain look and the new one, and counts the
// drawing work in each. Name spots or looks after the command to do only those.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

// x, z, height, turn and tilt. A turn of 0 looks north, 90 west and -90 east.
const SPOTS: Record<string, string> = {
  'boiler-entrance': '0.7,14.7,0,-86,4',
  'boiler-east': '11.6,28.6,0,14,6',
  'boiler-fan': '9.6,1.4,0,84,14',
  'boiler-air': '5.6,26.2,0,62,2',
  'boiler-chemicals': '11.6,7.6,0,-100,-8',
  'boiler-sample': '10.4,11.6,0,58,-10',
  'firing-floor': '14.3,18.6,4,48,2',
  'drum-platform': '6.9,23.6,8,14,-6',
  'drum-valves': '6.9,14.2,8,12,4',
  'drum-gauges': '6.3,15.2,8,55,-14',
  'drum-steam': '7.3,4.8,8,118,-4',
  'boiler-zombies': '11.6,17.2,0,152,2',
  'control-room': '24.5,23.5,4,-90,-6',
  'safe-room': '20,29,4,30,10',
  'pump-room': '17.2,2.6,0,-125,6',
  'pump-valve': '18.8,13,0,56,-6',
  'pump-station': '21.5,8.6,0,115,2',
  'boiler-feed': '12.6,14.6,4,48,14',
  'boiler-drain': '11.8,5.8,0,68,2',
  'pump-machines': '24.2,10.6,0,-38,-16',
  'pump-deaerator': '18.6,9.4,4,-84,22',
  'pump-walkway': '17,7.2,4,-60,-12',
};
// No zombies can be seen from these.
const EMPTY = /^(control|safe|pump)-/;
const LOOKS: Record<string, string> = { old: '', new: '&new', zombies: '&new&zombies' };

// Counting needs no detail, so it is done small and only the picture is full size.
const FULL = { width: 844, height: 390 };
const SMALL = { width: FULL.width / 4, height: Math.round(FULL.height / 4) };

const asked = process.argv.slice(2);
const chosen = (all: string[]) => (all.some((a) => asked.includes(a)) ? all.filter((a) => asked.includes(a)) : all);
const spots = chosen(Object.keys(SPOTS));
const shots = spots.flatMap((spot) => chosen(Object.keys(LOOKS)).filter((l) => l !== 'zombies' || !EMPTY.test(spot)).map((look) => ({ spot, look })));

mkdirSync('shots', { recursive: true });
const server = await preview({ preview: { port: 0 }, logLevel: 'error' });
const url = server.resolvedUrls?.local[0];
if (!url) throw new Error('Preview server did not start');
const chrome = process.env['CHROME_PATH'];
const browser = await chromium.launch(chrome ? { executablePath: chrome } : { channel: 'chrome' });
const errors: string[] = [];
const rows = new Map<string, string>();

interface State {
  calls: number;
  triangles: number;
  look: string;
}

async function photograph({ spot, look }: (typeof shots)[number]): Promise<void> {
  const page = await browser.newPage({ viewport: SMALL, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  page.on('pageerror', (e) => errors.push(`${spot} ${look}: ${e.message}`));
  page.on('console', (m) => {
    // The browser remarks on being slowed down by the pictures themselves.
    if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('ReadPixels')) errors.push(`${spot} ${look}: ${m.text()}`);
  });
  await page.goto(`${url}?sharp&at=${SPOTS[spot]}${LOOKS[look]}`);
  await page.waitForFunction((want) => (window as unknown as { deadLoad?: () => State }).deadLoad?.().look === want, look === 'old' ? 'plain' : 'new', { timeout: 60000 });
  await page.waitForTimeout(700);
  // Shadows of moving things are redrawn on some frames only, so watch a few.
  const most = await page.evaluate(
    () =>
      new Promise<{ calls: number; triangles: number }>((done) => {
        const best = { calls: 0, triangles: 0 };
        let frames = 0;
        const watch = (): void => {
          const now = (window as unknown as { deadLoad: () => State }).deadLoad();
          if (now.triangles > best.triangles) Object.assign(best, { calls: now.calls, triangles: now.triangles });
          if (++frames < 12) requestAnimationFrame(watch);
          else done(best);
        };
        requestAnimationFrame(watch);
      }),
  );
  await page.setViewportSize(FULL);
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => done())))));
  await page.screenshot({ path: `shots/look-${spot}-${look}.png` });
  rows.set(`${spot} ${look}`, `${spot.padEnd(16)} ${look.padEnd(8)} ${String(most.calls).padStart(4)} draw calls ${String(most.triangles).padStart(7)} triangles`);
  await page.close();
}

try {
  const queue = [...shots];
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) await photograph(next);
    }),
  );
  for (const { spot, look } of shots) console.log(rows.get(`${spot} ${look}`));
} finally {
  await browser.close();
  await server.close();
}
if (errors.length > 0) {
  console.error(`Page errors:\n${[...new Set(errors)].join('\n')}`);
  process.exit(1);
}
