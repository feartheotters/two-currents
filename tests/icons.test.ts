import { describe, expect, it } from 'vitest';
import { keepPackView, readPackView } from '../src/app/packView';
import { GARMENTS } from '../src/data/garments';
import { ICON_COLUMNS, ICON_IDS } from '../src/data/icons';
import { ITEMS, TOOLS } from '../src/data/items';
import sharp from 'sharp';

describe('icons', () => {
  it('has a picture for everything that can be carried or worn', async () => {
    // Anything missing here needs `npm run icons`.
    const ids = [...ITEMS, ...TOOLS, ...GARMENTS].map(({ id }) => id);
    expect(ids.filter((id) => !ICON_IDS.includes(id))).toEqual([]);
    const { width, height } = await sharp('src/assets/icons.webp').metadata();
    expect([width, height]).toEqual([ICON_COLUMNS * 96, Math.ceil(ICON_IDS.length / ICON_COLUMNS) * 96]);
  });

  it('remembers how the pack is shown, and starts with the bar', () => {
    const kept = new Map<string, string>();
    const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) };
    expect(readPackView(storage)).toBe('icons');
    keepPackView(storage, 'words');
    expect(readPackView(storage)).toBe('words');
  });
});
