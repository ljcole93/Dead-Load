// Photographs the same spots in the plain look and the new one, and counts the
// drawing work in each. Name spots or looks after the command to do only those.
// Steam is only in the new look, once the turbine trips and the safety valves lift.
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
  'zombie-crowd': '10.4,30,0,4,-8',
  'zombie-stoker': '9.95,9.2,0,-160,-12',
  'zombie-fitter': '11.1,19.4,0,157,-10',
  'zombie-ashman': '7,11.3,0,-150,-12',
  'zombie-yardman': '3.3,19.1,0,57,-11',
  'control-room': '24.5,23.5,4,-90,-6',
  'safe-room': '20,29,4,30,10',
  'pump-room': '17.2,2.6,0,-125,6',
  'pump-valve': '18.8,13,0,56,-6',
  'pump-station': '21.5,8.6,0,115,2',
  'boiler-feed': '12.6,14.6,4,48,14',
  'boiler-drain': '11.8,5.8,0,68,2',
  'boiler-drain-wheel': '10,7.9,0,82,-18',
  'drum-sight': '4.6,21.3,8,20,-32',
  'drum-gauge': '6.4,14.3,8,90,-22',
  'boiler-feeder': '11.2,12,4,90,-14',
  'pump-machines': '24.2,10.6,0,-38,-16',
  'pump-standby': '24.2,10.2,0,-139,-10',
  'pump-wheel': '17.9,11.4,0,90,-12',
  'pump-deaerator': '18.6,9.4,4,-84,22',
  'pump-walkway': '17,7.2,4,-60,-12',
  'electrical-room': '24,15.8,0,150,-4',
  'electrical-gear': '18.4,27.6,0,28,2',
  'electrical-generator': '21.7,20.6,0,90,-14',
  'electrical-panels': '25.7,23.4,0,-28,2',
  'electrical-motors': '22.4,23.6,0,-32,-2',
  'electrical-supply': '18.8,16.6,0,80,-4',
  'electrical-spare': '25.7,17.3,0,-40,-14',
  'electrical-batteries': '23.2,26.8,0,165,-4',
  'electrical-fuel': '26.4,27.2,0,190,-10',
  'turbine-foot': '37,29,0,82,4',
  'turbine-hall': '43.8,28.5,0,40,6',
  'turbine-north': '43.5,4.6,0,145,2',
  'turbine-under': '32.6,5.6,0,-125,4',
  'turbine-condenser': '33,14.6,0,-55,2',
  'turbine-oil': '39.6,21.4,0,60,-6',
  'turbine-gallery': '31.8,18.7,4,-58,-6',
  'turbine-floor': '34.6,19.4,4,-24,-4',
  'turbine-inlet': '34.7,8.6,4,-128,-6',
  'turbine-valve': '34.9,9.6,4,-8,2',
  'turbine-breaker': '36,21.3,4,-18,-10',
  'turbine-dial': '37.5,19.8,4,-90,-6',
  'turbine-stop': '35,10,4,0,-10',
  'turbine-window': '27.2,25,4,-70,-10',
  'steam-platform': '6.9,8.2,8,138,14',
  'steam-stair': '14,4,4,125,26',
  'steam-yard': '-15,2,0,-114,26',
  'gate-door': '47,15,0,90',
  'fuel-door': '-2,15,0,-90',
  'gate-yard': '70.5,30,0,55',
  'fuel-yard': '-15,30,0,-50',
  'from-gate': '70,15,0,90',
  'north-strip': '22,-10,0,180',
  'south-strip': '22,40,0,0',
  'gate-out': '47,15,0,-90',
  'fuel-piles': '-4,24.5,0,90,-10',
};
const steamy = (spot: string) => spot.startsWith('steam-');
// No zombies can be seen from these.
const EMPTY = /^(control|safe|pump|electrical|turbine|steam)-/;
// In the last two the station has no power, and in the very last its batteries are flat too.
const LOOKS: Record<string, string> = { old: '&plain', new: '', zombies: '&zombies', crowd: '&crowd', dark: '&dark', flat: '&dark=0' };

// Counting needs no detail, so it is done small and only the picture is full size.
const FULL = { width: 844, height: 390 };
const SMALL = { width: FULL.width / 4, height: Math.round(FULL.height / 4) };

const asked = process.argv.slice(2);
const chosen = (all: string[]) => (all.some((a) => asked.includes(a)) ? all.filter((a) => asked.includes(a)) : all);
const spots = chosen(Object.keys(SPOTS));
const shots = spots.flatMap((spot) => chosen(Object.keys(LOOKS)).filter((l) => (!['zombies', 'crowd'].includes(l) || !EMPTY.test(spot)) && (l !== 'old' || !steamy(spot))).map((look) => ({ spot, look })));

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
  puffs: number;
}

async function photograph({ spot, look }: (typeof shots)[number]): Promise<void> {
  const page = await browser.newPage({ viewport: SMALL, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  page.on('pageerror', (e) => errors.push(`${spot} ${look}: ${e.message}`));
  page.on('console', (m) => {
    // The browser remarks on being slowed down by the pictures themselves.
    if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('ReadPixels')) errors.push(`${spot} ${look}: ${m.text()}`);
  });
  // This machine draws a few frames a second, which would leave gaps in the
  // steam. So each frame counts as a thirtieth of a second, the slowest a phone
  // should run, and the frame counter is hidden, as it would be wrong.
  if (steamy(spot)) {
    await page.addInitScript(() => {
      const draw = window.requestAnimationFrame.bind(window);
      let frames = 0;
      draw(function count() {
        frames++;
        draw(count);
      });
      window.requestAnimationFrame = (next) => draw(() => next((frames * 1000) / 30));
      performance.now = () => (frames * 1000) / 30;
    });
  }
  // A lit, running plant, as a session starts cold and dark.
  await page.goto(`${url}?sharp&running&at=${SPOTS[spot]}${LOOKS[look]}`);
  await page.waitForFunction((want) => (window as unknown as { deadLoad?: () => State }).deadLoad?.().look === want, look === 'old' ? 'plain' : 'new', { timeout: 60000 });
  if (steamy(spot)) {
    await page.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>('#testPlant button')].find((b) => b.textContent === 'Trip turbine')!.click());
    await page.addStyleTag({ content: '#fps { visibility: hidden; }' });
    // Enough for it to have risen all the way.
    await page.waitForFunction(() => (window as unknown as { deadLoad: () => State }).deadLoad().puffs > 200, undefined, { timeout: 120000, polling: 'raf' });
  }
  await page.waitForTimeout(700);
  // Shadows of moving things are redrawn on some frames only, so watch a few.
  const most = await page.evaluate(
    () =>
      new Promise<{ calls: number; triangles: number; puffs: number }>((done) => {
        const best = { calls: 0, triangles: 0, puffs: 0 };
        let frames = 0;
        const watch = (): void => {
          const now = (window as unknown as { deadLoad: () => State }).deadLoad();
          if (now.triangles > best.triangles) Object.assign(best, { calls: now.calls, triangles: now.triangles, puffs: now.puffs });
          if (++frames < 12) requestAnimationFrame(watch);
          else done(best);
        };
        requestAnimationFrame(watch);
      }),
  );
  await page.setViewportSize(FULL);
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => done())))));
  await page.screenshot({ path: `shots/look-${spot}-${look}.png` });
  rows.set(`${spot} ${look}`, `${spot.padEnd(16)} ${look.padEnd(8)} ${String(most.calls).padStart(4)} draw calls ${String(most.triangles).padStart(7)} triangles${steamy(spot) ? `, ${most.puffs} puffs` : ''}`);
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
