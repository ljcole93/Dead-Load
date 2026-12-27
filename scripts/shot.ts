// Opens the built game at phone size, starts a shift and saves two pictures.
// Fails if the page reports an error.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

mkdirSync('shots', { recursive: true });
const server = await preview({ preview: { port: 0 }, logLevel: 'error' });
const url = server.resolvedUrls?.local[0];
if (!url) throw new Error('Preview server did not start');

const chrome = process.env['CHROME_PATH'];
const browser = await chromium.launch(chrome ? { executablePath: chrome } : { channel: 'chrome' });
const errors: string[] = [];
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(url);
  await page.screenshot({ path: 'shots/start.png' });
  await page.tap('#action');
  await page.waitForTimeout(3000);
  await page.screenshot({ path: 'shots/running.png' });
  console.log(`Clock after 3s: ${await page.textContent('#clock')}. Saved shots/start.png and shots/running.png`);
} finally {
  await browser.close();
  await server.close();
}
if (errors.length > 0) {
  console.error(`Page errors:\n${errors.join('\n')}`);
  process.exit(1);
}
