/* ================================================================== */
/*  One-off texture pipeline. Turns the raw CC0 downloads into the       */
/*  small files the game embeds. Run: node scripts/buildAssets.mjs     */
/*  <rawDir>.  Sources and licences are listed in CREDITS.md. People   */
/*  come from tools/ and scripts/packBodies.mjs instead.               */
/* ================================================================== */

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const RAW = process.argv[2] ?? '/tmp/assets';
const OUT_TEX = 'src/assets/tex';

/* ------------------------------ Textures --------------------------- */

const TEXTURES = [
  { out: 'earth', src: 'red_laterite_soil_stones' },
  { out: 'forest', src: 'forest_leaves_03' },
  { out: 'mud', src: 'brown_mud_leaves_01' },
  { out: 'thatch', src: 'thatch_roof_angled', tint: { r: 176, g: 140, b: 88 }, brightness: 1.35 },
  { out: 'bark', src: 'bark_brown_02' },
  { out: 'planks', src: 'dark_planks', tint: { r: 150, g: 112, b: 78 }, brightness: 1.15 },
];

async function buildTextures() {
  for (const tex of TEXTURES) {
    const base = join(RAW, 'tex', tex.src);
    let albedo = sharp(`${base}_diff.jpg`).resize(1024, 1024);
    if (tex.tint) albedo = albedo.modulate({ brightness: tex.brightness ?? 1 }).tint(tex.tint);
    await albedo.webp({ quality: 72 }).toFile(join(OUT_TEX, `${tex.out}_albedo.webp`));
    await sharp(`${base}_nor_gl.jpg`).resize(1024, 1024).webp({ quality: 52 }).toFile(join(OUT_TEX, `${tex.out}_normal.webp`));
    await sharp(`${base}_arm.jpg`).resize(1024, 1024).webp({ quality: 55 }).toFile(join(OUT_TEX, `${tex.out}_arm.webp`));
  }
}

mkdirSync(OUT_TEX, { recursive: true });
await buildTextures();
console.log('assets built');
