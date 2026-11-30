#!/usr/bin/env node
// Screenshot a page with the Chromium that Playwright has cached.
//
//   node scripts/shot.mjs <url> <out.png> [--width 1920] [--height 1080] [--wait 1500] [--full] [--move]
//
// --full captures the whole scrolling page. --move wiggles the pointer first,
// which reveals the wallboard controls.
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index === -1 ? fallback : args[index + 1];
};
const [url, out] = args.filter(
  (a, i) => !a.startsWith('--') && !(args[i - 1] ?? '').match(/^--(width|height|wait)$/),
);
if (!url || !out) {
  console.error(
    'usage: shot.mjs <url> <out.png> [--width N] [--height N] [--wait ms] [--full] [--move]',
  );
  process.exit(2);
}

function findChromium() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const cache = join(homedir(), '.cache', 'ms-playwright');
  const builds = existsSync(cache)
    ? readdirSync(cache)
        .filter((d) => /^chromium-\d+$/.test(d))
        .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
    : [];
  for (const build of builds) {
    for (const dir of ['chrome-linux64', 'chrome-linux']) {
      const candidate = join(cache, build, dir, 'chrome');
      if (existsSync(candidate)) return candidate;
    }
  }
  throw new Error('No cached Chromium found. Set CHROMIUM_PATH.');
}

const browser = await chromium.launch({
  executablePath: findChromium(),
  args: ['--force-color-profile=srgb'],
});
try {
  const page = await browser.newPage({
    viewport: { width: Number(flag('width', 1920)), height: Number(flag('height', 1080)) },
    deviceScaleFactor: 1,
  });
  page.on('pageerror', (error) => console.error('[page error]', error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') console.error('[console error]', message.text());
  });
  await page
    .goto(url, { waitUntil: 'networkidle', timeout: 30000 })
    .catch((error) => console.error('[goto]', error.message));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(Number(flag('wait', 1500)));
  if (args.includes('--move')) {
    await page.mouse.move(400, 400);
    await page.mouse.move(420, 420);
    await page.waitForTimeout(500);
  }
  await page.screenshot({ path: out, fullPage: args.includes('--full') });
  console.log(`wrote ${out}`);
} finally {
  await browser.close();
}
