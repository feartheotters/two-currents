import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error A plain script, without types.
import { playerDownload } from '../scripts/playerDownload.mjs';

const SCRIPT = fileURLToPath(new URL('../scripts/checkSize.mjs', import.meta.url));
const MB = 1e6;
const folders: string[] = [];

/** Runs the size check on a made-up web build. The files are empty inside, so they take no room. */
function check(files: Record<string, number>): { passed: boolean; said: string } {
  const folder = mkdtempSync(join(tmpdir(), 'size-'));
  folders.push(folder);
  mkdirSync(join(folder, 'dist/assets'), { recursive: true });
  for (const [name, bytes] of Object.entries(files)) {
    const file = join(folder, 'dist/assets', name);
    writeFileSync(file, '');
    truncateSync(file, bytes);
  }
  const { status, stdout } = spawnSync(process.execPath, [SCRIPT], { cwd: folder, encoding: 'utf8' });
  return { passed: status === 0, said: stdout };
}

afterEach(() => folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true })));

describe('what one player downloads', () => {
  it('counts one copy of a picture that is there twice', () => {
    // Real names: the bundler's eight characters can hold dashes and underscores.
    const files = [['earth_albedo-Dur6erux.ktx2', 50], ['earth_albedo-DH2v4c-f.webp', 30], ['fringe_normal-l9Zad30G.ktx2', 5], ['fringe_normal--hPtM_97.webp', 9]];
    expect(playerDownload(files)).toEqual({ low: 55, high: 39, most: 55 });
  });

  it('counts everything else on both settings, also what loads late', () => {
    const files = [['index-cofcwhgQ.js', 1], ['masc-CPCrR4Rw.glb', 2], ['leaf_0-CzDOVsgW.mp3', 4], ['scene_ending_a-BJudm0iP.webp', 8], ['clouds-CtEH_2or.webp', 16], ['palm_normal-a9XhpxKt.ktx2', 32], ['index.html', 64]];
    expect(playerDownload(files)).toEqual({ low: 127, high: 127, most: 127 });
  });

  it('counts what opens packed pictures on Low only', () => {
    const files = [['packed-YUUbtBSu.js', 1], ['basis_transcoder-VXdx5NbI.wasm', 2], ['basis_transcoder-o4Hde_L7.js', 4]];
    expect(playerDownload(files)).toEqual({ low: 7, high: 0, most: 7 });
  });

  it('two pictures that start alike are not one picture twice', () => {
    expect(playerDownload([['fem_normal-8P1Fe_Pk.webp', 1], ['fem_old_normal-Dpzkhrk4.ktx2', 2]]).most).toBe(3);
  });

  it('every packed picture has the name of the plain one it stands in for', () => {
    const names = (folder: string) => readdirSync(new URL(`../src/assets/${folder}/`, import.meta.url)).map((file) => file.replace(/\.\w+$/, ''));
    const plain = names('tex');
    expect(names('gpu').filter((name) => !plain.includes(name))).toEqual([]);
  });
});

describe('the size check', () => {
  it('passes a build over 25 MB when no player downloads that much', () => {
    const { passed, said } = check({ 'earth-aaaaaaaa.ktx2': 14 * MB, 'earth-bbbbbbbb.webp': 12 * MB, 'index-cccccccc.js': 10 * MB });
    expect(said).toContain("One player's download: 24.00 MB, limit 25.00 MB, headroom 1.00 MB");
    expect(said).toContain('Low 24.00 MB, High 22.00 MB');
    expect(passed).toBe(true);
  });

  it.each(['ktx2', 'webp'])('fails when the .%s set is too much for one player', (kind) => {
    const other = kind === 'ktx2' ? 'webp' : 'ktx2';
    expect(check({ [`earth-aaaaaaaa.${kind}`]: 16 * MB, [`earth-bbbbbbbb.${other}`]: MB, 'index-cccccccc.js': 10 * MB }).passed).toBe(false);
  });

  it('fails a single file that Cloudflare would refuse, whoever downloads it', () => {
    const { passed, said } = check({ 'earth-aaaaaaaa.ktx2': MB, 'earth-bbbbbbbb.webp': 25 * 1024 * 1024 + 1 });
    expect(said).toContain('One file is too big for the host');
    expect(passed).toBe(false);
  });
});
