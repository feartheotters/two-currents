/* ================================================================== */
/*  What each kind of animal is to the people of the valley: which     */
/*  ones are dangerous and how they are faced, and which ones help and  */
/*  how they are asked. Every number of it is here. The dolphins have   */
/*  a file of their own (data/dolphins.ts).                            */
/* ================================================================== */

import { REGIONS } from './regions';
import type { AnimalDef } from './species';
import { ANIMALS, WILD_ANIMALS } from './species';

/** Kinds told apart by what can be done with them. A tame macaw on a roof is not a wild one in the air. */
export type Beast = Exclude<AnimalDef['species'], 'macaw'> | 'tame_macaw' | 'wild_macaw';

export function beastOf(species: string, id: string): Beast {
  if (species !== 'macaw') return species as Beast;
  return id.startsWith('macaw_perched') ? 'tame_macaw' : 'wild_macaw';
}

/** Metres, seconds and game hours. */
export const JAGUAR = {
  /** Awake, she takes an interest from this far off. By day only someone who walks into her bed wakes her. */
  notices: 19,
  woken: 5.5,
  /** Seconds before anything someone does counts, so there is time to read what is happening. */
  grace: 2.5,
  /** Time enough to stop running. */
  startled: 1.2,
  creep: 1.35,
  /** After someone who runs. */
  lope: 4.6,
  /** Nobody outruns her. */
  chase: 9,
  leash: 90,
  /** She keeps this far from someone who stands and faces her. */
  holds: 7,
  /** This near to someone who is not facing her, she springs. */
  springs: 3.6,
  /** How bold she is to begin with, and how bold she has to be to give chase. At 0 she turns away. */
  nerve: 3,
  chases: 6,
  /** A macaw that has screamed has spoiled the surprise. */
  warned: 2,
  /** Seconds between two changes of heart. */
  beat: 0.8,
  stillFor: 2,
  /** Faster than this counts as running. */
  running: 2.4,
  tallEvery: 1.4,
  loses: 48,
  patience: 50,
  /** Fire keeps her this far off. */
  fire: 10,
  bites: 2,
  rests: 6,
} as const;

export const CAIMAN = {
  /** Someone in water this deep, this near, is prey. */
  depth: 0.4,
  notices: 9.5,
  /** On the bank it lies still until somebody all but treads on it. */
  bank: 3.2,
  /** Seconds between the warning and the rush. */
  warns: 3.4,
  glide: 0.9,
  loses: 12,
  bites: 1,
  rests: 5,
  /** Otters that have made friends keep caimans this far off. */
  otters: 16,
} as const;

export const FEED = { throws: 14, seconds: 7 } as const;

export const OTTER = {
  asks: 11,
  family: 22,
  /** The place they lead to is at least this far off, and at most this far by water. */
  least: 14,
  most: 320,
  speed: 3.4,
  slow: 1.7,
  /** They look back for whoever is following from this far ahead, and give up on them at this. */
  waits: 13,
  loses: 60,
  patience: 240,
  plays: 24,
  /** Hours the shoal stays, how much sooner the fish bite, and how many more come up. */
  shoal: 8,
  bites: 0.35,
  more: 1,
} as const;

export const MORPHO = {
  seen: 13,
  asks: 13,
  least: 14,
  most: 95,
  speed: 3.3,
  waits: 9,
  loses: 40,
  patience: 120,
  /** Hours before another one leads to fruit. */
  rests: 3,
  fruit: 2,
} as const;

export const MACAW = {
  asks: 18,
  /** How it flies to a shoulder and home to its roof: see sim/perching.ts. */
  flies: { cruise: 11, high: 7, slope: 0.3, dips: 0.8, near: 0.45, wide: false },
  /** Seconds it stays on a shoulder: half a day. */
  stays: 300,
  /** It sees a hunter from this far off, and screams of each one once. */
  sees: 32,
  /** Hours before the same bird drops another feather. */
  moults: 24,
  watched: 60,
} as const;

export const HOWLER = {
  hears: 24,
  /** Hours before the same monkey drops fruit again, and its share of drops that are not fruit. */
  feeds: 8,
  dung: 0.3,
} as const;

/** What an animal will take from a hand. */
export const TREATS: Record<'fish' | 'fruit', readonly string[]> = {
  fish: ['piaba', 'game_meat', 'tucunare', 'surubim', 'pirarucu'],
  fruit: ['acai_berries', 'peach_palm_fruit', 'cacao_pods'],
};

/** Where the jaguars live, by the number each goes by. */
export const JAGUAR_GROUNDS: ReadonlyArray<{ id: string; x: number; z: number; range: number }> = [...ANIMALS, ...WILD_ANIMALS]
  .filter(({ species }) => species === 'jaguar')
  .map(({ x, z, range }, i) => ({ id: `jaguar_${i + 1}`, x, z, range }));

/** Places the wild macaws fly to and from. */
export const FLYWAYS = REGIONS.map(({ id, x, z }) => ({ id, x, z }));
