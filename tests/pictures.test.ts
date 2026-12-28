import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getSlot, IMAGE_SLOTS, portraitSlotId } from '../src/data/images';
import { CHAR_IDS } from '../src/sim/types';

describe('pictures', () => {
  it('has a file for every slot, and no file without one', () => {
    expect(readdirSync('src/assets/slots').sort()).toEqual(IMAGE_SLOTS.map(({ id }) => `${id}.webp`).sort());
  });

  it('has a portrait of both lovers and a picture for every ending', () => {
    for (const id of [...CHAR_IDS.map(portraitSlotId), 'scene_ending_a', 'scene_ending_b', 'scene_ending_c', 'scene_island']) expect(getSlot(id), id).toBeDefined();
  });
});
