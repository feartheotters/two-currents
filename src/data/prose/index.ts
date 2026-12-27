/* ================================================================== */
/*  Prose registry. Every file named *.prose.ts in this folder is      */
/*  loaded automatically; its default export is a list of entries.     */
/* ================================================================== */

import type { Heat } from '../../sim/types';
import type { ProseEntry } from './types';

export type { ProseEntry, ProseMood } from './types';

const FILES = import.meta.glob<ProseEntry[]>('./*.prose.ts', { eager: true, import: 'default' });

export const PROSE = new Map<string, ProseEntry>();
const VARIANTS = new Map<string, string>();

function variantKey(baseId: string, heat: Heat): string {
  return `${baseId}|${heat}`;
}

export function registerProse(entry: ProseEntry): void {
  PROSE.set(entry.id, entry);
  if (entry.variantOf && entry.heat) VARIANTS.set(variantKey(entry.variantOf, entry.heat), entry.id);
}

Object.values(FILES).forEach((entries) => entries.forEach(registerProse));

export function getProse(id: string): ProseEntry | undefined {
  return PROSE.get(id);
}

/** Where to look for a line at each level, in order. The base line stands behind all of them. */
const FALLBACK: Record<Heat, readonly Heat[]> = {
  explicit: ['explicit', 'warm', 'plain'],
  warm: ['warm', 'plain'],
  plain: ['plain'],
};

/**
 * The id to render for a base prose id at a heat level. A level with no variant falls to the next one down,
 * and in the end to the base id. A variant with no words in it counts as missing.
 */
export function resolveVariant(baseId: string, heat: Heat): string {
  // A damaged save could hold a level that does not exist.
  for (const level of FALLBACK[heat] ?? FALLBACK.plain) {
    const id = VARIANTS.get(variantKey(baseId, level));
    if (id && PROSE.get(id)?.text.trim()) return id;
  }
  return baseId;
}

/** Fills {tokens} in a line of prose. Unknown ids come back flagged, never thrown. */
export function renderProse(proseId: string, vars: Record<string, string> = {}, heat: Heat = 'plain'): string {
  const entry = getProse(resolveVariant(proseId, heat));
  if (!entry) return `[missing prose: ${proseId}]`;
  return entry.text.replace(/\{(\w+)\}/g, (token, name: string) => vars[name] ?? token);
}
