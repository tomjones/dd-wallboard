#!/usr/bin/env node
// Rasterizes the app icon with the Chromium that Playwright has cached:
//   build/icon.svg        -> build/icon.png (1024 px) and the 128 and 256 px icon sizes
//   build/icon-small.svg  -> the 16-64 px sizes, drawn on a 32 px grid so 16, 32, 48 and 64 are sharp
// and packs the sizes into build/icon.ico for Windows.
//
//   node build/make-icons.mjs
import { existsSync, readdirSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url));
const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const SMALL_MAX = 64;

function findChromium() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const cache = join(homedir(), '.cache', 'ms-playwright');
  const builds = existsSync(cache)
    ? readdirSync(cache)
        .filter((d) => /^chromium-\d+$/.test(d))
        .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
    : [];
  for (const build of builds) {
    for (const dir of ['chrome-linux64', 'chrome-linux', 'chrome-win64', 'chrome-win']) {
      const name = dir.startsWith('chrome-win') ? 'chrome.exe' : 'chrome';
      const candidate = join(cache, build, dir, name);
      if (existsSync(candidate)) return candidate;
    }
  }
  throw new Error('No cached Chromium found. Set CHROMIUM_PATH.');
}

/** An .ico whose entries are PNG images (supported since Windows Vista). */
function packIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const entries = [];
  let offset = 6 + 16 * images.length;
  for (const { size, png } of images) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += png.length;
  }
  return Buffer.concat([header, ...entries, ...images.map((i) => i.png)]);
}

const large = await readFile(join(here, 'icon.svg'), 'utf8');
const small = await readFile(join(here, 'icon-small.svg'), 'utf8');

const browser = await chromium.launch({
  executablePath: findChromium(),
  args: ['--force-color-profile=srgb'],
});
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const render = async (svg, size) => {
    await page.setViewportSize({ width: size, height: size });
    const sized = svg.replace(/width="\d+" height="\d+"/, `width="${size}" height="${size}"`);
    await page.setContent(
      `<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block}</style>${sized}`,
    );
    return page.screenshot({
      omitBackground: true,
      clip: { x: 0, y: 0, width: size, height: size },
    });
  };

  await writeFile(join(here, 'icon.png'), await render(large, 1024));
  const images = [];
  for (const size of ICO_SIZES) {
    images.push({ size, png: await render(size <= SMALL_MAX ? small : large, size) });
  }
  await writeFile(join(here, 'icon.ico'), packIco(images));
  console.log(`Wrote build/icon.png (1024 px) and build/icon.ico (${ICO_SIZES.join(', ')} px)`);
} finally {
  await browser.close();
}
