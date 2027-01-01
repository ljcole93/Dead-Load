// Counts the drawing work at named spots, and takes their pictures if asked to:
//   npm run look -- pump-room pump-valve lit
//   npm run look -- pump-room dark pictures
// Words for the address can follow, and go with every look: weapon puts the
// shotgun out, weapon=fire:0.5 holds it at one moment, pose=FallChest stands the dead
// side by side in that movement (seen from pose-row), and far gives them the
// light body:
//   npm run look -- control-room lit dark weapon=fire:0.04 pictures
//   npm run look -- pose-row pose=Hit far pictures
// Without spots it does them all, and without looks only the lit one. The station
// is loaded once for each look, and the player is moved from spot to spot.
import { mkdirSync } from 'node:fs';
import { type Page, chromium } from 'playwright-core';
import { preview } from 'vite';

// x, z, height, turn and tilt. A turn of 0 looks north, 90 west and -90 east.
// Steam blows at those called steam, and those that end in open have their door open.
const SPOTS: Record<string, string> = {
  'boiler-entrance': '0.7,14.7,0,-86,4',
  // The burners from the aisle under the boiler's middle, the oil pump and its pipe.
  'burner-a': '4.2,14,0,-22,30',
  'burner-b': '6,14.8,0,147,30',
  'oil-pump': '13,27.4,0,-153,-24',
  'oil-pipe': '18.6,27.6,0,-100,22',
  'oil-tank': '24.6,26.6,0,-142,14',
  'boiler-east': '11.6,28.6,0,14,6',
  'boiler-fan': '9.6,1.4,0,84,14',
  'boiler-air': '5.6,26.2,0,62,2',
  'boiler-chemicals': '11.6,7.6,0,-100,-8',
  'boiler-sample': '10.4,11.6,0,58,-10',
  'firing-floor': '14.3,18.6,4,48,2',
  'drum-platform': '6.9,23.6,13.2,14,-6',
  'drum-valves': '6.9,14.2,13.2,12,4',
  'drum-gauges': '6.3,15.2,13.2,55,-14',
  'drum-steam': '7.3,4.8,13.2,118,-4',
  'control-room': '24.5,23.5,4,-90,-6',
  'safe-room': '20,29,4,30,10',
  'pump-room': '17.2,2.6,0,-125,6',
  'pump-valve': '18.8,13,0,56,-6',
  'pump-station': '21.5,8.6,0,115,2',
  'boiler-feed': '12.6,14.6,4,48,14',
  'boiler-drain': '11.8,5.8,0,68,2',
  'boiler-drain-wheel': '10,7.9,0,82,-18',
  'drum-sight': '4.6,21.3,13.2,20,-32',
  'drum-gauge': '6.4,14.3,13.2,90,-22',
  'boiler-feeder': '11.2,12,4,90,-14',
  'pump-machines': '24.2,10.6,0,-38,-16',
  'gauge-a': '24.6,10.3,0,-44,-12',
  'gauge-a-end': '23.9,8.7,0,-90,-12',
  'gauge-b': '24.6,10,0,-137,-12',
  'gauge-b-end': '23.9,11.7,0,-90,-18',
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
  'steam-platform': '6.9,8.2,13.2,138,14',
  'steam-stair': '14,4,4,125,26',
  // The boiler from all round: over the walls from both yards and the gate, and from below.
  'boiler-yard-west': '-15,15,0,-90,28',
  'boiler-yard-east': '70,29,0,66,10',
  'boiler-walkway': '14.6,15,4,90,28',
  'boiler-walkway-south': '14.4,26.4,4,40,28',
  'boiler-floor-north': '13.6,1.4,0,128,32',
  'boiler-floor-south': '13.6,28.6,0,52,32',
  'boiler-aisle': '12.6,14.6,0,90,30',
  // The ways up: the foot of one, the landings and the tops.
  'stair-foot': '14.2,10.4,4,30,16',
  'landing': '12.4,0.8,8.4,100,16',
  'landing-south': '12.4,28.2,8.4,80,-14',
  'stair-top': '9,8.9,13.2,180,-24',
  // Over the walls from the drum platform.
  'platform-east': '7.4,15,13.2,-90,-14',
  'platform-west': '2.5,14,13.2,70,-10',
  'platform-south': '7,12,13.2,180,-12',
  // The fuel belt, which goes round the boiler's south end.
  'belt-yard': '-13,20,0,-128,18',
  'belt-inside': '14.3,26,4,70,28',
  'platform-lamps': '6.8,13,13.2,100,8',
  'steam-yard': '-15,2,0,-114,26',
  'gate-door': '47,15,0,90',
  'gate-door-open': '47,15,0,90',
  'gate-out': '47,15,0,-90',
  'gate-back': '70,15,0,90',
  'gate-corner': '70.5,30,0,55',
  'fuel-door-open': '-2,15,0,-90',
  'fuel-out': '-2,15,0,90',
  'fuel-corner': '-15,30,0,-50',
  'sign-fan': '6.2,28,0,90,-8',
  'sign-fan-inlet': '3.4,29.6,0,8,-14',
  'sign-fan-exhaust': '6.4,2.4,0,95,-6',
  'sign-pump': '25.9,10.3,0,4,-34',
  'sign-pumps': '23,10.4,0,-90,-20',
  'sign-feeder': '10.6,12,4,90,-20',
  'sign-turbine': '34.6,13.6,4,-78,-14',
  'sign-smoke': '-13,19,0,-38,30',
  'sign-town': '50,15,0,-90,3',
  'sign-town-gate': '66,6,0,-100,4',
  'cabinet-pumps': '25.75,10.6,0,180,-8',
  'cabinet-exhaust': '8.05,3.4,0,0,-8',
  'cabinet-air': '5.45,26.6,0,180,-8',
  'cabinet-switchgear': '19.6,19.5,0,90,-6',
  // An arm's length off and looking straight ahead, to see that no panel hides what is worked there.
  'drive-door': '8.05,2,0,0,-22',
  'arm-cabinet': '26.65,12.8,0,180,0',
  'arm-breaker': '17.8,21.5,0,90,0',
  'arm-dc-panel': '25.05,28.8,0,180,-11',
  'arm-charger': '24.2,28.75,0,180,-12',
  'strip-north': '22,-10,0,180',
  'strip-south': '22,40,0,0',
  'fuel-piles': '-4,24.5,0,90,-10',
  // Side on to the row that ?pose stands up.
  'pose-row': '14.4,24,0,90,-20',
  // As near a wall and a shut door as the player can stand.
  'wall-close': '0.4,19,0,90,0',
  'door-close': '46.6,15,0,90,0',
};
const steamy = (spot: string) => spot.startsWith('steam-');
// In dark and flat the station has no power, and in flat its batteries are flat too.
// dead stands all twenty of them in front of the player, near and far, which is
// the most they can cost, and dead-dark does it with the power off.
const LOOKS: Record<string, string> = { lit: '', dark: '&dark', flat: '&dark=0', dead: '&dead=20', 'dead-dark': '&dead=20&dark' };
const LIMITS = { calls: 100, triangles: 100_000 };

// Counting needs no detail, only the shape of the screen, so it is done small.
const FULL = { width: 844, height: 390 };
const SMALL = { width: 132, height: 61 };
const PAGES = 3;
/** Pictures drawn before counting, enough for the lamps to have followed the player and for a door to have opened. */
const SETTLE = 26;
/** Pictures counted. The three lamps take turns to have their shadows worked out again, so this sees each of them twice. */
const WATCH = 7;

const asked = new Set(process.argv.slice(2));
const pictures = asked.delete('pictures');
// What goes on to the address as it is.
const extra = [...asked].filter((word) => /^(weapon|pose|far)($|=)/.test(word));
for (const word of extra) asked.delete(word);
const added = extra.map((word) => `&${word}`).join('');
const named = extra.map((word) => `-${word.replace(/[=:.]/g, '-')}`).join('');
const unknown = [...asked].filter((word) => !(word in SPOTS) && !(word in LOOKS));
if (unknown.length > 0) {
  console.error(`No spot or look is called ${unknown.join(' or ')}.\nSpots: ${Object.keys(SPOTS).join(', ')}\nLooks: ${Object.keys(LOOKS).join(', ')}`);
  process.exit(1);
}
const spotsAsked = Object.keys(SPOTS).filter((s) => asked.has(s));
const looksAsked = Object.keys(LOOKS).filter((l) => asked.has(l));
const spots = spotsAsked.length > 0 ? spotsAsked : Object.keys(SPOTS);
const looks = looksAsked.length > 0 ? looksAsked : ['lit'];

/** Why a spot can't be done in a look, if it can't. */
function pointless(spot: string, look: string): string | undefined {
  return steamy(spot) && look !== 'lit' ? 'steam is only counted in the lit look' : undefined;
}

/** Spots that one page can do, one after the other. */
interface Round {
  look: string;
  spots: string[];
}
const rounds: Round[] = looks.flatMap((look) => {
  const able = spots.filter((spot) => !pointless(spot, look));
  return [able.filter((spot) => !steamy(spot)), able.filter(steamy)].filter((some) => some.length > 0).map((some) => ({ look, spots: some }));
});
// Loading takes as long as counting several spots, so only long rounds are worth sharing out.
while (rounds.length < PAGES) {
  const longest = [...rounds].sort((a, b) => b.spots.length - a.spots.length)[0];
  if (!longest || longest.spots.length < 8) break;
  rounds.push({ look: longest.look, spots: longest.spots.splice(Math.ceil(longest.spots.length / 2)) });
}

const began = performance.now();
if (pictures) mkdirSync('shots', { recursive: true });
const server = await preview({ preview: { port: 0 }, logLevel: 'error' });
const url = server.resolvedUrls?.local[0];
if (!url) throw new Error('Preview server did not start');
const chrome = process.env['CHROME_PATH'];
const browser = await chromium.launch(chrome ? { executablePath: chrome } : { channel: 'chrome' });
const errors: string[] = [];

interface Count {
  calls: number;
  triangles: number;
  puffs: number;
}
interface Game {
  deadLoad: () => Count & { station: string };
  standAt: (place: string) => void;
  stir: () => void;
  gatherDead: () => void;
  /** Not the game's own: go() adds it. */
  hold: (on: boolean) => void;
}
const counted = new Map<string, Count>();

/** Waits for the game to draw this many pictures. */
const drawn = (page: Page, frames: number): Promise<void> =>
  page.evaluate(
    (n) =>
      new Promise<void>((done) => {
        const next = (): void => void (n-- > 0 ? requestAnimationFrame(next) : done());
        next();
      }),
    frames,
  );

/** Presses a button of the game by the words on it. */
const pressButton = (page: Page, words: string): Promise<void> =>
  page.evaluate((text) => {
    const button = [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === text && !b.hidden);
    if (!button) throw new Error(`There is no "${text}" button`);
    button.click();
  }, words);

/** The most work in any of the next few pictures, with shadows being worked out again in all of them. */
const most = (page: Page): Promise<Count> =>
  page.evaluate(
    (frames) =>
      new Promise<Count>((done) => {
        const game = window as unknown as Game;
        const best = { calls: 0, triangles: 0, puffs: 0 };
        game.stir();
        const watch = (): void => {
          const now = game.deadLoad();
          for (const key of ['calls', 'triangles', 'puffs'] as const) best[key] = Math.max(best[key], now[key]);
          game.stir();
          if (--frames > 0) requestAnimationFrame(watch);
          else done(best);
        };
        requestAnimationFrame(() => requestAnimationFrame(watch));
      }),
    WATCH,
  );

async function go({ look, spots: stops }: Round): Promise<void> {
  const page = await browser.newPage({ viewport: SMALL, deviceScaleFactor: pictures ? 2 : 1, hasTouch: true, isMobile: true });
  let at = stops[0]!;
  page.on('pageerror', (e) => errors.push(`${at} ${look}: ${e.message}`));
  page.on('console', (m) => {
    // The browser remarks on being slowed down by the pictures themselves.
    if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('ReadPixels')) errors.push(`${at} ${look}: ${m.text()}`);
  });
  // A computer without a graphics chip draws a few pictures a second. So each
  // counts as a thirtieth of a second, the slowest a phone should run. Then the
  // same number of them always does, and steam has no gaps. The frame counter
  // would be wrong, so it is hidden.
  await page.addInitScript(() => {
    const draw = window.requestAnimationFrame.bind(window);
    let frames = 0;
    draw(function count() {
      frames++;
      draw(count);
    });
    let held: FrameRequestCallback[] | undefined;
    window.requestAnimationFrame = (next) => draw(() => (held ? held.push(next) : next((frames * 1000) / 30)));
    performance.now = () => (frames * 1000) / 30;
    // Saving a picture takes as long as drawing several, so the game waits for it.
    const hold = (on: boolean): void => {
      const waiting = held ?? [];
      held = on ? [] : undefined;
      for (const next of waiting) window.requestAnimationFrame(next);
    };
    Object.assign(window, { hold });
  });
  // A lit, running plant, as a session starts cold and dark. Nothing breaks down in it.
  await page.goto(`${url}?calm&sharp&running&at=${SPOTS[at]}${LOOKS[look]}${added}`);
  await page.addStyleTag({ content: '#fps { visibility: hidden; }' });
  await page.waitForFunction(() => (window as unknown as Partial<Game>).deadLoad?.().station === 'ready', undefined, { timeout: 60000 });
  if (steamy(at)) {
    await pressButton(page, 'Trip turbine');
    // Enough for it to have risen all the way.
    await page.waitForFunction(() => (window as unknown as Game).deadLoad().puffs > 200, undefined, { timeout: 120000, polling: 'raf' });
  }
  for (at of stops) {
    await page.evaluate((place) => (window as unknown as Game).standAt(place), SPOTS[at]!);
    if (at.endsWith('-open')) {
      // The button is there once a picture has been drawn from the new place.
      await drawn(page, 2);
      await pressButton(page, 'Open door');
    }
    if (look.startsWith('dead')) {
      // Far enough into the opening for those beyond it to be stood there.
      await drawn(page, at.endsWith('-open') ? SETTLE : 2);
      await page.evaluate(() => (window as unknown as Game).gatherDead());
    }
    await drawn(page, SETTLE);
    counted.set(`${at} ${look}`, await most(page));
    if (pictures) {
      await page.setViewportSize(FULL);
      await drawn(page, 3);
      await page.evaluate(() => (window as unknown as Game).hold(true));
      await page.screenshot({ path: `shots/look-${at}-${look}${named}.png` });
      await page.evaluate(() => (window as unknown as Game).hold(false));
      await page.setViewportSize(SMALL);
    }
    if (at.endsWith('-open')) {
      await drawn(page, 2);
      await pressButton(page, 'Shut door');
      await drawn(page, SETTLE);
    }
  }
  await page.close();
}

try {
  const queue = [...rounds].sort((a, b) => b.spots.length - a.spots.length);
  await Promise.all(
    Array.from({ length: PAGES }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) await go(next);
    }),
  );
} finally {
  await browser.close();
  await server.close();
}

for (const spot of spots) {
  for (const look of looks) {
    const name = `${spot.padEnd(20)} ${look.padEnd(8)}`;
    const count = counted.get(`${spot} ${look}`);
    if (!count) {
      // Only worth saying about a spot that was named.
      if (spotsAsked.length > 0) console.log(`${name} left out: ${pointless(spot, look)}`);
      continue;
    }
    const over = [count.calls > LIMITS.calls && 'draw calls', count.triangles > LIMITS.triangles && 'triangles'].filter(Boolean);
    console.log(`${name} ${String(count.calls).padStart(4)} draw calls ${String(count.triangles).padStart(7)} triangles${steamy(spot) ? `, ${count.puffs} puffs` : ''}${over.length > 0 ? `  OVER in ${over.join(' and ')}` : ''}`);
  }
}
console.log(`${counted.size} views in ${Math.round((performance.now() - began) / 1000)} s${pictures ? ', pictures in shots/' : ''}`);
if (errors.length > 0) {
  console.error(`Page errors:\n${[...new Set(errors)].join('\n')}`);
  process.exit(1);
}
