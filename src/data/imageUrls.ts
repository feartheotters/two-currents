/* ================================================================== */
/*  Maps slot ids to bundled files. The build inlines every file, so   */
/*  the game never makes a network request for art.                    */
/* ================================================================== */

const FILES = import.meta.glob<string>('../assets/slots/*.svg', { eager: true, import: 'default' });

const URL_BY_SLOT = new Map<string, string>(
  Object.entries(FILES).map(([path, url]) => [path.replace(/^.*\/([^/]+)\.svg$/, '$1'), url]),
);

/** Returns the bundled URL for a slot, or null so the caller can fall back. */
export function slotUrl(slotId: string): string | null {
  return URL_BY_SLOT.get(slotId) ?? null;
}
