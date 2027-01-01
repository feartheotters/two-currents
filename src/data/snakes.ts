/* ================================================================== */
/*  The four snakes of the valley: what each is like to meet, and how  */
/*  each is built. Every number of theirs is here. Where they live is  */
/*  in data/species.ts, the rules in sim/snakes.ts, and how they move  */
/*  in view/snakes.ts.                                                 */
/* ================================================================== */

import { ANIMALS, WILD_ANIMALS } from './species';

export type SnakeKind = 'boa' | 'anaconda' | 'viper' | 'coral';
export const SNAKE_KINDS: readonly SnakeKind[] = ['boa', 'anaconda', 'viper', 'coral'];
export const isSnake = (species: string): species is SnakeKind => (SNAKE_KINDS as readonly string[]).includes(species);

/** Metres, and metres round the middle from the spine to the skin. */
export const BUILD: Record<SnakeKind, { length: number; girth: number }> = {
  boa: { length: 3.9, girth: 0.07 },
  anaconda: { length: 5.4, girth: 0.14 },
  viper: { length: 1.35, girth: 0.03 },
  coral: { length: 0.95, girth: 0.014 },
};

/** All of them, by the number each goes by among its kind. */
export const SNAKES = SNAKE_KINDS.flatMap((kind) =>
  [...ANIMALS, ...WILD_ANIMALS].filter(({ species }) => species === kind).flatMap((def) => Array.from({ length: def.count }, () => def)).map((def, i) => ({ id: `${kind}_${i + 1}`, kind, ...def })),
);

/** The oldest anaconda. She keeps the Deep Lake, and hunts nobody. */
export const MOTHER = { id: SNAKES.find(({ name }) => name === 'Mother of the River')?.id ?? '', size: 1.75 } as const;

/* Metres, seconds and game hours. */

export const BOA = {
  /** She feels someone on the ground from this far off, and lets herself down a little to see. */
  notices: 6,
  /** At least this far over their head, or there is no fall in it. */
  above: 2.2,
  /** This near to being under her, for this long, and she drops. */
  under: 1.9,
  waits: 0.55,
  loses: 8,
  /** How far below her bough her head hangs at rest, and when she has seen someone. */
  hangs: 0.9,
  lowers: 2.5,
  /** How fast she can swing toward someone as she falls. */
  reaches: 1.5,
  lands: 0.8,
  /** Between two bouts of interest in people. */
  bored: 0.5,
} as const;

export const ANACONDA = {
  notices: 12,
  /** On land she leaves people be, unless they come this near. */
  bank: 2.4,
  glide: 1.5,
  /** Seconds between the first sight of her and the rush, and how near she has to be for it. */
  warns: 4,
  springs: 6,
  rush: 3.7,
  rushes: 5,
  loses: 15,
  reach: 1.1,
  rests: 5,
} as const;

export const VIPER = {
  /** She shakes her tail at whoever comes this near, and is calm again once they are this far. */
  warns: 3.4,
  calms: 4.6,
  /** Closer than this she strikes. She strikes at someone who runs from further. */
  strikes: 1.35,
  strikesRunner: 2.3,
  running: 2.4,
  /** Time enough to stop. */
  grace: 0.4,
  /** A strike falls short beyond this. */
  reach: 1.7,
  bite: 8,
  venom: { perSecond: 0.42, seconds: 70 },
} as const;

export const CORAL = {
  /** Within this she hides her head and holds up her tail. She bites only someone who treads on her. */
  shows: 1.9,
  hides: 5,
  calms: 3.2,
  treads: 0.5,
  bite: 3,
  venom: { perSecond: 0.55, seconds: 80 },
} as const;

/** Being squeezed. `grip` goes from 1 to 0. */
export const SQUEEZE: Record<'boa' | 'anaconda', { every: number; damage: number; times: number; pull: number; tightens: number }> = {
  boa: { every: 1.3, damage: 6, times: 5, pull: 0.17, tightens: 0.08 },
  anaconda: { every: 1.3, damage: 8, times: 6, pull: 0.14, tightens: 0.09 },
};
/** Seconds between two heaves that count, and the wound that loosens her altogether. */
export const HEAVE = { every: 0.22, wound: 45, armed: 1.7 } as const;

export const LISTEN = {
  /** How near someone has to be to hear. */
  range: { boa: 9, anaconda: 12, viper: 5, coral: 5 } satisfies Record<SnakeKind, number>,
  /** How often each has something to say. */
  tells: { boa: 0.6, anaconda: 0.6, viper: 0.5, coral: 0.75 } satisfies Record<SnakeKind, number>,
  /** Seconds of standing still that it takes. */
  takes: 3.4,
  /** Faster than this is not standing still. */
  still: 0.5,
  /** Hours before the same snake will say anything more, after speaking and after saying nothing. */
  rests: 10,
  sulks: 2,
  /** Whoever kills one is not spoken to for this long. */
  feud: 24,
} as const;

export const CRAWL: Record<SnakeKind, number> = { boa: 1.3, anaconda: 2.3, viper: 1.7, coral: 1.5 };

/** What may lie hidden where a snake says something does, and how far off. */
export const CACHE = { least: 14, most: 42, things: ['copaiba_oil', 'greenstone_bead', 'remedy', 'macaw_feather', 'painted_pot', 'herbs'] } as const;
