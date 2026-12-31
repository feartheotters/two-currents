/* ================================================================== */
/*  Draws the pack's icons: one picture of each item, tool and         */
/*  garment, taken from the game's own models (scripts/icons/draw.ts), */
/*  laid out on one sheet. Run it after adding a thing or changing how */
/*  one looks: npm run icons. It needs Playwright and its Chromium,    */
/*  which are not among the game's own dependencies.                   */
/* ================================================================== */

import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import { createServer } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const CELL = 96;
const COLUMNS = 8;

const server = await createServer({ server: { port: 0 }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage();
  page.on('pageerror', (error) => console.error(error.message));
  await page.goto(`${server.resolvedUrls.local[0]}scripts/icons/index.html`);
  await page.waitForFunction(() => window.icons, null, { timeout: 60000 });
  const pictures = await page.evaluate(() => window.icons);
  const ids = Object.keys(pictures);
  const cells = await Promise.all(
    ids.map(async (id, index) => ({
      input: await sharp(Buffer.from(pictures[id].split(',')[1], 'base64')).resize(CELL, CELL).toBuffer(),
      left: (index % COLUMNS) * CELL,
      top: Math.floor(index / COLUMNS) * CELL,
    })),
  );
  const rows = Math.ceil(ids.length / COLUMNS);
  await sharp({ create: { width: COLUMNS * CELL, height: rows * CELL, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(cells).webp({ quality: 86 }).toFile('src/assets/icons.webp');
  writeFileSync('src/data/icons.ts', `/* Written by scripts/drawIcons.mjs. What is where on src/assets/icons.webp, row by row. */\n\nexport const ICON_COLUMNS = ${COLUMNS};\nexport const ICON_IDS: readonly string[] = [\n${ids.map((id) => `  '${id}',\n`).join('')}];\n`);
  console.log(`${ids.length} icons, ${rows} rows`);
} finally {
  await browser.close();
  await server.close();
}
