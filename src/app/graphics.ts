/* ================================================================== */
/*  Remembers the graphics setting for this browser. It is about the   */
/*  device, not the journey, so it is kept apart from the saves.       */
/* ================================================================== */

import type { StorageLike } from '../sim/save';
import { GRAPHICS_CHOICES, levelFor, type Device, type GraphicsChoice, type QualityLevel } from '../view/quality';

const CHOICE_KEY = 'two-currents-3d/graphics';
/** The graphics chip on which High turned out too slow, so Auto does not try it again there. */
const SLOW_KEY = 'two-currents-3d/graphics-slow';

export function readChoice(storage: StorageLike): GraphicsChoice {
  const kept = storage.getItem(CHOICE_KEY);
  return GRAPHICS_CHOICES.find((choice) => choice === kept) ?? 'auto';
}

function keep(storage: StorageLike, key: string, value: string): void {
  try {
    storage.setItem(key, value);
  } catch {
    // Storage is full or refused. The setting still holds until the page closes.
  }
}

export function keepChoice(storage: StorageLike, choice: GraphicsChoice): void {
  keep(storage, CHOICE_KEY, choice);
}

export function markSlow(storage: StorageLike, gpu: string): void {
  keep(storage, SLOW_KEY, gpu);
}

export function resolveLevel(storage: StorageLike, choice: GraphicsChoice, device: Device): QualityLevel {
  if (choice !== 'auto') return choice;
  return storage.getItem(SLOW_KEY) === device.gpu ? 'low' : levelFor(device);
}
