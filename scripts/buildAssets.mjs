/* ================================================================== */
/*  Texture pipeline. Turns the raw CC0 downloads, and the pictures    */
/*  tools/draw_textures.py and tools/draw_foliage.py draw, into the    */
/*  small files the game loads.                                        */
/*  Run: node scripts/buildAssets.mjs <rawDir> [name name ...]         */
/*  <rawDir>/tex holds the downloads, <rawDir>/drawn the drawings.     */
/*  Sources and licences are listed in CREDITS.md. People come from    */
/*  tools/ and scripts/packBodies.mjs instead.                         */
/* ================================================================== */

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const RAW = process.argv[2] ?? '/tmp/assets';
const ONLY = process.argv.slice(3);
const OUT_TEX = 'src/assets/tex';

/* ------------------------------ Textures --------------------------- */

const wants = (name) => ONLY.length === 0 || ONLY.includes(name);
const save = (image, name, quality) => image.webp({ quality, effort: 6 }).toFile(join(OUT_TEX, `${name}.webp`));

/**
 * One entry per surface. `size` is the colour and normal map, `arm` the AO / roughness / metalness map
 * (left out where a flat roughness will do). `crop` cuts a part out of the photograph first, as shares of it.
 */
const TEXTURES = [
  { out: 'earth', src: 'red_laterite_soil_stones', size: [1024, 1024], arm: 1024 },
  { out: 'forest', src: 'forest_leaves_03', size: [1024, 1024], arm: 1024 },
  { out: 'mud', src: 'brown_mud_leaves_01', size: [1024, 1024], arm: 1024 },
  { out: 'thatch', src: 'thatch_roof_angled', size: [1024, 1024], arm: 1024, brightness: 1.35, tint: { r: 176, g: 140, b: 88 } },
  { out: 'bark', src: 'bark_brown_02', size: [1024, 1024], arm: 1024 },
  { out: 'trunk', src: 'chinese_hackberry_bark', size: [1024, 1024], brightness: 1.5, saturation: 0.8 },
  { out: 'palm', src: 'palm_tree_bark', size: [512, 512], saturation: 0.7 },
  { out: 'cane', src: 'bamboo_wall', size: [1024, 1024], arm: 512, brightness: 1.12 },
  { out: 'mat', src: 'bamboo_wall_02', size: [1024, 1024], arm: 512 },
  { out: 'timber', src: 'rough_wood', size: [1024, 1024], arm: 512, brightness: 1.55, saturation: 0.8 },
  // One panel of plain weave, between two battens.
  { out: 'weave', src: 'bamboo_wall_03', size: [1024, 288], crop: [0, 0.385, 1, 0.285] },
  { out: 'cloth', src: 'hessian_380', size: [512, 512], brightness: 1.2 },
  { out: 'clay', src: 'patterned_clay_plaster', size: [512, 512], brightness: 1.2, saturation: 0.25 },
  { out: 'floor', src: 'dirt_floor', size: [512, 512] },
  { out: 'ash', src: 'burned_ground_01', size: [512, 512] },
  { out: 'rock', src: 'rock_2', size: [512, 512], saturation: 0.55 },
];

async function cropped(file, crop) {
  const image = sharp(file);
  if (!crop) return image;
  const { width, height } = await image.metadata();
  return image.extract({ left: Math.round(crop[0] * width), top: Math.round(crop[1] * height), width: Math.round(crop[2] * width), height: Math.round(crop[3] * height) });
}

async function buildTextures() {
  for (const tex of TEXTURES.filter((entry) => wants(entry.out))) {
    const base = join(RAW, 'tex', tex.src);
    let albedo = (await cropped(`${base}_diff.jpg`, tex.crop)).resize(...tex.size, { fit: 'fill' });
    if (tex.brightness || tex.saturation) albedo = albedo.modulate({ brightness: tex.brightness ?? 1, saturation: tex.saturation ?? 1 });
    if (tex.tint) albedo = albedo.tint(tex.tint);
    await save(albedo, `${tex.out}_albedo`, 72);
    await save((await cropped(`${base}_nor_gl.jpg`, tex.crop)).resize(...tex.size, { fit: 'fill' }), `${tex.out}_normal`, 52);
    if (tex.arm) await save(sharp(`${base}_arm.jpg`).resize(tex.arm, tex.arm), `${tex.out}_arm`, 55);
  }
}

/* ------------------------ Rope, net and drawings -------------------- */

async function buildSmallParts() {
  if (wants('rope')) {
    await save(sharp(join(RAW, 'tex', 'Rope001_Color.jpg')).resize(256, 128, { fit: 'fill' }).modulate({ brightness: 1.25 }), 'rope_albedo', 74);
    await save(sharp(join(RAW, 'tex', 'Rope001_NormalGL.jpg')).resize(256, 128, { fit: 'fill' }), 'rope_normal', 60);
  }
  if (wants('net')) await save(sharp(join(RAW, 'tex', 'Net001A_Opacity.jpg')).resize(512, 512).greyscale(), 'net_alpha', 80);
  if (wants('fringe')) {
    await save(sharp(join(RAW, 'drawn', 'fringe_albedo.png')).modulate({ brightness: 1.2 }), 'fringe_albedo', 74);
    await save(sharp(join(RAW, 'drawn', 'fringe_normal.png')), 'fringe_normal', 58);
    await save(sharp(join(RAW, 'drawn', 'fringe_alpha.png')).greyscale(), 'fringe_alpha', 85);
  }
  if (wants('foliage')) {
    await save(sharp(join(RAW, 'drawn', 'foliage_albedo.png')), 'foliage_albedo', 84);
    await save(sharp(join(RAW, 'drawn', 'foliage_data.png')), 'foliage_data', 74);
  }
  if (wants('animals')) {
    // From tools/gen_animals.py. The first has cut-outs for feathers and wings.
    await save(sharp(join(RAW, 'drawn', 'animals_albedo.png')), 'animals_albedo', 84);
    await save(sharp(join(RAW, 'drawn', 'animals_data.png')), 'animals_data', 80);
  }
  if (wants('steeds')) {
    // From tools/gen_steeds.py: the tapir and the giant eagle.
    await save(sharp(join(RAW, 'drawn', 'steeds_albedo.png')), 'steeds_albedo', 84);
    await save(sharp(join(RAW, 'drawn', 'steeds_data.png')), 'steeds_data', 80);
  }
  if (wants('clouds')) await save(sharp(join(RAW, 'drawn', 'clouds.png')), 'clouds', 72);
  if (wants('pottery')) await save(sharp(join(RAW, 'drawn', 'pottery.png')), 'pottery_albedo', 76);
}

mkdirSync(OUT_TEX, { recursive: true });
await buildTextures();
await buildSmallParts();
console.log('textures built');
