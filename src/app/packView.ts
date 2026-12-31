/* Remembers how the pack is shown in this browser: a slim bar of icons on screen, or only the full pack with words. */

import type { StorageLike } from '../sim/save';

export const PACK_VIEWS = ['icons', 'words'] as const;
export type PackView = (typeof PACK_VIEWS)[number];

const KEY = 'two-currents-3d/pack-view';

export function readPackView(storage: StorageLike): PackView {
  const kept = storage.getItem(KEY);
  return PACK_VIEWS.find((view) => view === kept) ?? 'icons';
}

export function keepPackView(storage: StorageLike, view: PackView): void {
  try {
    storage.setItem(KEY, view);
  } catch {
    // Storage is full or refused. The setting still holds until the page closes.
  }
}
