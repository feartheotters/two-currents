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
  { path: 'endurance', scope: 'character', label: 'Endurance', hint: 'Spent swimming, climbing rocks and sprinting. Comes back slowly, and faster with rest or food.', min: 0, max: 10, initial: 8 },
  { path: 'health', scope: 'character', label: 'Health', hint: 'Lost in fights and falls. Comes back with a remedy or a strengthening dish, not with time.', min: 0, max: 100, initial: 100 },
  { path: 'personal.longing', scope: 'personal', label: 'Longing', hint: 'The ache of distance.', min: 0, max: 10, initial: 4 },
  { path: 'personal.warmth', scope: 'personal', label: 'Warmth', hint: 'The certainty of being loved.', min: 0, max: 10, initial: 3 },
  { path: 'personal.arousal', scope: 'personal', label: 'Arousal', hint: 'Rises with closeness and time apart.', min: 0, max: 10, initial: 1 },
  { path: 'personal.intimacy', scope: 'personal', label: 'Intimacy', hint: 'What has been shared and not taken back.', min: 0, max: 10, initial: 0 },
  { path: 'personal.exposure', scope: 'personal', label: 'Exposure', hint: 'How much of you the world can see.', min: 0, max: 10, initial: 0 },
];

/** Stats that describe this moment, not the story so far. A save leaves them out, and loading starts them afresh. */
export const MOMENTARY: readonly string[] = ['personal.exposure'];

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
