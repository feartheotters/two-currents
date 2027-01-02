import { closeSync, openSync, readdirSync, readFileSync, readSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

const TEX = new URL('../src/assets/tex/', import.meta.url);
const GPU = new URL('../src/assets/gpu/', import.meta.url);
/** These are loaded plain everywhere (scripts/compressTextures.mjs says why). */
const PLAIN = ['clouds', 'flames', 'foliage_data', 'scans_albedo', 'scans_data'];

const names = (folder: URL, kind: string): string[] => readdirSync(folder).filter((file) => file.endsWith(kind)).map((file) => file.slice(0, -kind.length)).sort();

/** Width, height and how many smaller copies, from the head of a KTX2 file. */
function headOf(name: string): { width: number; height: number; copies: number } {
  const file = openSync(new URL(`${name}.ktx2`, GPU), 'r');
  const head = Buffer.alloc(48);
  readSync(file, head, 0, 48, 0);
  closeSync(file);
  expect(head.subarray(1, 7).toString('latin1'), name).toBe('KTX 20');
  return { width: head.readUInt32LE(20), height: head.readUInt32LE(24), copies: head.readUInt32LE(40) };
}

describe('packed pictures for Low', () => {
  it('there is one for every surface picture, and none left over', () => {
    expect(names(GPU, '.ktx2')).toEqual(names(TEX, '.webp').filter((name) => !PLAIN.includes(name)));
  });

  it('have the size of the picture they stand in for, and every smaller copy', async () => {
    for (const name of names(GPU, '.ktx2')) {
      const { width, height } = await sharp(readFileSync(new URL(`${name}.webp`, TEX))).metadata();
      const head = headOf(name);
      expect(head, name).toEqual({ width, height, copies: Math.floor(Math.log2(Math.max(width ?? 0, height ?? 0))) + 1 });
      // Packed pictures are made of 4 x 4 blocks. Graphics chips refuse the full-size one otherwise.
      expect([head.width % 4, head.height % 4], name).toEqual([0, 0]);
    }
  });
});
