/* ================================================================== */
/*  Gallery: a scene unlocks the first time it is played to the end,   */
/*  and can then be replayed from the journal.                         */
/* ================================================================== */

import { getScene } from './scenes';
import type { ActNumber, GameState } from './types';

export interface GalleryEntry {
  sceneId: string;
  title: string;
  act: ActNumber;
}

export function unlockScene(state: GameState, sceneId: string): void {
  const scene = getScene(sceneId);
  if (scene && scene.gallery !== false && !state.gallery.includes(sceneId)) state.gallery.push(sceneId);
}

export function listGallery(state: GameState): GalleryEntry[] {
  const entries: GalleryEntry[] = [];
  for (const sceneId of state.gallery) {
    const scene = getScene(sceneId);
    if (scene) entries.push({ sceneId, title: scene.title, act: scene.act });
  }
  return entries.sort((a, b) => a.act - b.act);
}
