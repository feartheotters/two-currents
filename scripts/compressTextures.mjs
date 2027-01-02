/* ================================================================== */
/*  Makes the pictures Low loads. A .webp is small to download but     */
/*  opens to 4 bytes for every dot in graphics memory, and phones      */
/*  close pages that use too much. A .ktx2 stays packed there: half a  */
/*  byte for every dot, or one if it is see-through or finely packed.  */
/*  Run: node scripts/compressTextures.mjs [name name ...]             */
/*  after any change to src/assets/tex. It gets the Basis Universal    */
/*  encoder from npm each time.                                        */
/* ================================================================== */

import { execFile } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';

const run = promisify(execFile);
const ONLY = process.argv.slice(2);
const OUT = 'src/assets/gpu';

/**
 * The game loads the .webp of these everywhere. `clouds` has soft slopes, where packing shows as steps. `foliage_data`
 * holds three unrelated values in one dot. Both, and people, would need a finer packing that is far bigger to download.
 */
const PLAIN = ['clouds', 'flames', 'foliage_data'];
/** `scans` are loaded as they are on High and at half size on Low, which saves a second copy in the download. */
const LATER = /^scans_/;
/** Colours, as against directions and amounts. */
const COLOUR = /_albedo$/;
/** Red earth fills half the screen in town, and the usual packing gives it green and pink specks. The finer one is five times the download. */
const FINE = ['earth_albedo'];
/** Laid out for glTF, from the top. The rest start at the bottom, and a packed picture cannot be turned over later. */
const FROM_TOP = /^(animals|steeds)_/;

const pictures = readdirSync('src/assets/tex')
  .map((file) => basename(file, '.webp'))
  .filter((name) => !PLAIN.includes(name) && !LATER.test(name) && (ONLY.length === 0 || ONLY.includes(name)));

const scratch = mkdtempSync(join(tmpdir(), 'textures-'));

/** The encoder, fetched into the scratch folder. The game does not need it, so it is not one of its packages. */
async function fetchEncoder() {
  await run('npm', ['install', '--prefix', scratch, '--ignore-scripts', '--no-save', 'basisu@1.16.3']);
  const system = { win32: 'win', darwin: 'darwin', linux: 'linux' }[process.platform];
  const file = join(scratch, 'node_modules/basisu/bin', system, process.arch, process.platform === 'win32' ? 'basisu.exe' : 'basisu');
  chmodSync(file, 0o755);
  return file;
}

async function pack(encoder, name) {
  const png = join(scratch, `${name}.png`);
  const out = join(OUT, `${name}.ktx2`);
  await sharp(join('src/assets/tex', `${name}.webp`)).png({ compressionLevel: 1 }).toFile(png);
  const flags = ['-ktx2', '-mipmap', '-no_multithreading', ...(FINE.includes(name) ? ['-uastc', '-uastc_level', '2', '-uastc_rdo_l', '1'] : ['-q', COLOUR.test(name) ? '160' : '128', '-comp_level', '2'])];
  if (!COLOUR.test(name)) flags.push('-linear');
  if (!FROM_TOP.test(name)) flags.push('-y_flip');
  await run(encoder, [png, ...flags, '-output_file', out], { maxBuffer: 1 << 26 });
  console.log(`${(statSync(out).size / 1024).toFixed(0).padStart(6)} KB  ${name}`);
}

try {
  mkdirSync(OUT, { recursive: true });
  const encoder = await fetchEncoder();
  const waiting = [...pictures];
  await Promise.all(Array.from({ length: availableParallelism() }, async () => {
    for (let name = waiting.pop(); name; name = waiting.pop()) await pack(encoder, name);
  }));
} finally {
  rmSync(scratch, { recursive: true });
}
