/* ================================================================== */
/*  Weapons, what each one does to whom, who in the towns fights with  */
/*  what, and how the animals take being attacked. All the balance of  */
/*  a fight is in this file. Health runs from 0 to 100.                */
/* ================================================================== */

import type { AnimalDef } from './species';

export type WeaponId = 'fists' | 'club' | 'stone_axe' | 'spear' | 'bow' | 'spear_thrower' | 'blowgun';
export type ShotKind = 'arrow' | 'long_dart' | 'small_dart';
/** What a blow lands on: skin, fur and feathers, or a caiman's plates. */
export type Hide = 'person' | 'animal' | 'armoured';

export interface WeaponDef {
  id: WeaponId;
  /** Health taken by a clean hit, before `against`. */
  damage: number;
  /** Multiplies the damage by what was hit. */
  against: Record<Hide, number>;
  /** Metres from body to body at which it lands, or at which a shot is worth taking. */
  reach: number;
  /** Seconds from starting to the blow or the loose, and from there until the next can start. */
  windup: number;
  recover: number;
  /** Endurance one use costs. */
  effort: number;
  /** Metres someone hit is knocked back. */
  push: number;
  /** For things that fly. Speed in m/s; spread in radians. */
  shot?: { kind: ShotKind; speed: number; gravity: number; spread: number };
  /** Goes on hurting: health a second, for this many seconds. It also slows. */
  poison?: { perSecond: number; seconds: number };
}

const EVEN: Record<Hide, number> = { person: 1, animal: 1, armoured: 0.6 };

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  fists: { id: 'fists', damage: 7, against: { person: 1, animal: 0.6, armoured: 0.1 }, reach: 1.15, windup: 0.18, recover: 0.32, effort: 0.05, push: 0.15 },
  club: { id: 'club', damage: 28, against: { person: 1, animal: 1, armoured: 0.7 }, reach: 1.75, windup: 0.42, recover: 0.5, effort: 0.16, push: 0.7 },
  stone_axe: { id: 'stone_axe', damage: 38, against: { person: 1, animal: 1.1, armoured: 0.95 }, reach: 1.5, windup: 0.6, recover: 0.65, effort: 0.24, push: 0.4 },
  spear: { id: 'spear', damage: 30, against: { person: 1, animal: 1.25, armoured: 0.8 }, reach: 2.5, windup: 0.36, recover: 0.46, effort: 0.14, push: 0.3 },
  bow: { id: 'bow', damage: 32, against: { person: 1, animal: 1.15, armoured: 0.45 }, reach: 38, windup: 0.85, recover: 0.45, effort: 0.1, push: 0.1, shot: { kind: 'arrow', speed: 36, gravity: 9.8, spread: 0.012 } },
  spear_thrower: { id: 'spear_thrower', damage: 44, against: EVEN, reach: 28, windup: 0.7, recover: 0.95, effort: 0.22, push: 0.6, shot: { kind: 'long_dart', speed: 27, gravity: 9.8, spread: 0.022 } },
  blowgun: { id: 'blowgun', damage: 3, against: { person: 1, animal: 1, armoured: 0.2 }, reach: 20, windup: 0.6, recover: 0.7, effort: 0.04, push: 0, shot: { kind: 'small_dart', speed: 30, gravity: 6, spread: 0.01 }, poison: { perSecond: 5, seconds: 9 } },
};

/** Weapons that are kept with the tools, in the order the player cycles through them. */
export const CARRIED: readonly WeaponId[] = ['club', 'stone_axe', 'spear', 'bow', 'spear_thrower', 'blowgun'];

export function isWeapon(id: string | null | undefined): id is WeaponId {
  return typeof id === 'string' && id in WEAPONS;
}

/* ------------------------------- People ---------------------------- */

export interface Fighter {
  /** Best first for the distance: something thrown or shot if they have it, then something for close to. */
  arms: readonly WeaponId[];
  health: number;
  /** 0 to 1. Better fighters hit harder and wait less between blows. */
  skill: number;
}

/** What each person takes up when attacked. Anyone not listed uses their hands. */
export const FIGHTERS: Record<string, Fighter> = {
  taina: { arms: ['club'], health: 70, skill: 0.35 },
  moacir: { arms: ['club'], health: 70, skill: 0.4 },
  jaci: { arms: ['club'], health: 95, skill: 0.4 },
  ubirajara: { arms: ['blowgun', 'fists'], health: 95, skill: 0.55 },
  iracema: { arms: ['bow', 'club'], health: 120, skill: 0.95 },
  raoni: { arms: ['stone_axe'], health: 115, skill: 0.5 },
  potira: { arms: ['spear'], health: 90, skill: 0.4 },
  caua: { arms: ['fists'], health: 90, skill: 0.5 },
  jurema: { arms: ['stone_axe'], health: 110, skill: 0.6 },
  aritana: { arms: ['club'], health: 120, skill: 0.6 },
  kaya: { arms: ['spear'], health: 100, skill: 0.75 },
  piata: { arms: ['fists'], health: 95, skill: 0.5 },
  anahi: { arms: ['spear_thrower', 'club'], health: 105, skill: 0.75 },
  ubirata: { arms: ['spear'], health: 105, skill: 0.55 },
  yacy: { arms: ['club'], health: 65, skill: 0.3 },
};

export const PLAIN_FIGHTER: Fighter = { arms: ['fists'], health: 100, skill: 0.45 };

export function fighterOf(id: string): Fighter {
  return FIGHTERS[id] ?? PLAIN_FIGHTER;
}

export const FIGHT = {
  /** A resident's blow does this share of the weapon's damage at no skill, and this much more at full skill. */
  residentShare: 0.38,
  residentSkill: 0.3,
  /** Seconds a resident waits between blows, unskilled and skilled. */
  pause: [1.5, 0.55],
  /** They run at the player this fast: a run gets away slowly, a sprint quickly. */
  chaseSpeed: 3.4,
  /** They let the player go beyond this, or after this many seconds with no blow landed. */
  letGo: 24,
  patience: 16,
  /** Friends this near come to help. Never more than this many against the player at once. */
  helpRange: 14,
  helpRegard: 20,
  mostFoes: 2,
  /** Nobody dies: they lie where they fell for a while, then get up, hurt. */
  downSeconds: 40,
  upHealth: 45,
  playerDownSeconds: 5,
  playerUpHealth: 40,
  riseSeconds: 1.4,
  /** Nobody can hurt the player for this long after they get up. */
  graceSeconds: 4,
  /** A resident's health comes back this fast, once this long has gone by without being hurt. A player's does not. */
  healPerSecond: 0.8,
  healAfter: 8,
  /** What the first blow costs with the person hit, and with anyone of their town who sees it. */
  regardVictim: -35,
  regardWitness: -8,
  witnessRange: 18,
  /** Hours before the same town thinks less of you again. */
  trustHours: 12,
  /** How much slower a body moves in the middle of a blow, and when poisoned. */
  strikingPace: 0.4,
  poisonedPace: 0.6,
} as const;

/** What tending a wound gives back. */
export const REMEDIES: Record<string, number> = { remedy: 70, copaiba_oil: 45, herbs: 25 };

/* ------------------------------ Animals ---------------------------- */

export type Quarry = Exclude<AnimalDef['species'], 'morpho'>;

export interface QuarryDef {
  health: number;
  hide: Hide;
  /** Size of the body a blow has to find, in metres, and how high its middle is above its root. */
  radius: number;
  middle: number;
  /** What it does when hurt: comes at you, goes under, takes wing, runs, or clings on where it is. */
  temper: 'charge' | 'dive' | 'fly' | 'cling' | 'run';
  speed: number;
  /** Health its own bite takes, how near it must be, and seconds between bites. */
  bite: { damage: number; reach: number; every: number } | null;
  /** It will not follow further than this from where it was hurt. */
  leash: number;
  /** What it leaves for whoever dresses it. */
  yields: readonly string[];
}

export const QUARRY: Record<Quarry, QuarryDef> = {
  jaguar: { health: 130, hide: 'animal', radius: 0.55, middle: 0.5, temper: 'charge', speed: 5.4, bite: { damage: 21, reach: 1.7, every: 1.7 }, leash: 45, yields: ['jaguar_pelt', 'game_meat', 'game_meat'] },
  caiman: { health: 120, hide: 'armoured', radius: 0.6, middle: 0.1, temper: 'charge', speed: 2.7, bite: { damage: 26, reach: 1.8, every: 2.2 }, leash: 9, yields: ['caiman_hide', 'game_meat', 'game_meat'] },
  otter: { health: 45, hide: 'animal', radius: 0.45, middle: 0, temper: 'dive', speed: 3.4, bite: null, leash: 0, yields: ['game_meat'] },
  boto: { health: 110, hide: 'animal', radius: 0.6, middle: 0, temper: 'dive', speed: 5, bite: null, leash: 0, yields: [] },
  howler: { health: 34, hide: 'animal', radius: 0.4, middle: 0.35, temper: 'cling', speed: 0, bite: null, leash: 0, yields: ['game_meat'] },
  macaw: { health: 10, hide: 'animal', radius: 0.42, middle: 0, temper: 'fly', speed: 8, bite: null, leash: 0, yields: ['macaw_feather'] },
  tapir: { health: 160, hide: 'animal', radius: 0.7, middle: 0.75, temper: 'run', speed: 7, bite: null, leash: 0, yields: ['game_meat', 'game_meat', 'game_meat'] },
  boa: { health: 55, hide: 'animal', radius: 0.5, middle: 0, temper: 'run', speed: 1.3, bite: null, leash: 0, yields: ['game_meat'] },
  anaconda: { health: 150, hide: 'animal', radius: 0.65, middle: 0.05, temper: 'run', speed: 2.3, bite: null, leash: 0, yields: ['game_meat', 'game_meat', 'game_meat'] },
  viper: { health: 16, hide: 'animal', radius: 0.38, middle: 0.06, temper: 'run', speed: 1.7, bite: null, leash: 0, yields: ['game_meat'] },
  coral: { health: 8, hide: 'animal', radius: 0.32, middle: 0.04, temper: 'run', speed: 1.5, bite: null, leash: 0, yields: [] },
  eagle: { health: 150, hide: 'animal', radius: 0.9, middle: 0.2, temper: 'fly', speed: 12, bite: null, leash: 0, yields: [] },
};

/** Hours a body lies before the forest takes it, before another of its kind comes, and before one that fled is back. */
export const ANIMAL_HOURS = { lies: 5, another: 20, fled: 3 } as const;
