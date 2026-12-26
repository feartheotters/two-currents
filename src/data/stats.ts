/* ================================================================== */
/*  Stat registry. Adding a stat = adding one entry here.              */
/*  The sim, HUD, dev panel and save code all read this list.          */
/* ================================================================== */

export type StatScope = 'world' | 'character' | 'personal';

export interface StatDefinition {
  /** Path used in data: 'communityTrust', 'endurance', 'personal.warmth'. */
  path: string;
  scope: StatScope;
  label: string;
  hint: string;
  min: number;
  max: number;
  initial: number;
}

export const STATS: readonly StatDefinition[] = [
  { path: 'trailResonance', scope: 'world', label: 'Resonance', hint: 'Grows when signs are found and read rightly.', min: 0, max: 10, initial: 0 },
  { path: 'communityTrust', scope: 'world', label: 'Trust', hint: 'How the two towns see your journey.', min: -5, max: 5, initial: 0 },
  { path: 'endurance', scope: 'character', label: 'Endurance', hint: 'Spent swimming and sprinting. Rest or eat to restore.', min: 0, max: 10, initial: 8 },
  { path: 'personal.longing', scope: 'personal', label: 'Longing', hint: 'The ache of distance.', min: 0, max: 10, initial: 4 },
  { path: 'personal.warmth', scope: 'personal', label: 'Warmth', hint: 'The certainty of being loved.', min: 0, max: 10, initial: 3 },
];

export const OPEN_RANGE = { min: 0, max: 10 } as const;
export const FLAG_RANGE = { min: 0, max: 999 } as const;

export function findStat(path: string): StatDefinition | undefined {
  return STATS.find((stat) => stat.path === path);
}

export function statsOfScope(scope: StatScope): StatDefinition[] {
  return STATS.filter((stat) => stat.scope === scope);
}

/** 'personal.warmth' -> 'warmth'; other paths are their own key. */
export function statKey(path: string): string {
  return path.startsWith('personal.') ? path.slice('personal.'.length) : path;
}
