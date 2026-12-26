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

/** The id to render for a base prose id at a heat level. Falls back to the base id. */
export function resolveVariant(baseId: string, heat: Heat): string {
  return VARIANTS.get(variantKey(baseId, heat)) ?? baseId;
}

/** Fills {tokens} in a line of prose. Unknown ids come back flagged, never thrown. */
export function renderProse(proseId: string, vars: Record<string, string> = {}, heat: Heat = 'plain'): string {
  const entry = getProse(resolveVariant(proseId, heat));
  if (!entry) return `[missing prose: ${proseId}]`;
  return entry.text.replace(/\{(\w+)\}/g, (token, name: string) => vars[name] ?? token);
}
