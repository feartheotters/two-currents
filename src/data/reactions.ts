/* ================================================================== */
/*  How people react to what a player does near them. All of it is     */
/*  data: what can be noticed and from how far, what each kind of      */
/*  person does about it, and what each reaction is made of. The rules */
/*  that read it are in sim/reactions.ts, the poses in                 */
/*  view/reactPose.ts, and the words in prose/reactions.prose.ts.      */
/*                                                                     */
/*  Where the manners come from, and which are guesses, is in          */
/*  HANDOFF.md under "How people react".                               */
/* ================================================================== */

import type { AnimKey } from '../sim/types';

/* ------------------------------ Manners ---------------------------- */

/** What someone is like when something happens in front of them. Each runs from 0 to 1. */
export interface Manner {
  /** 0 runs, 1 stands their ground. */
  nerve: number;
  /** How easily they laugh. */
  mirth: number;
  /** How quickly they go to someone who is hurt. */
  care: number;
}

export const MANNERS: Record<string, Manner> = {
  taina: { nerve: 0.75, mirth: 0.2, care: 0.55 },
  moacir: { nerve: 0.7, mirth: 0.1, care: 0.3 },
  jaci: { nerve: 0.5, mirth: 0.65, care: 0.8 },
  ubirajara: { nerve: 0.6, mirth: 0.4, care: 1 },
  iracema: { nerve: 0.95, mirth: 0.15, care: 0.4 },
  raoni: { nerve: 0.5, mirth: 0.9, care: 0.65 },
  potira: { nerve: 0.1, mirth: 0.45, care: 0.6 },
  caua: { nerve: 0.3, mirth: 0.85, care: 0.5 },
  jurema: { nerve: 0.8, mirth: 0.4, care: 0.5 },
  aritana: { nerve: 0.6, mirth: 0.3, care: 0.35 },
  kaya: { nerve: 0.85, mirth: 0.9, care: 0.65 },
  piata: { nerve: 0.35, mirth: 0.5, care: 0.85 },
  anahi: { nerve: 0.7, mirth: 0.5, care: 0.25 },
  ubirata: { nerve: 0.45, mirth: 1, care: 0.45 },
  yacy: { nerve: 0.55, mirth: 0.55, care: 0.95 },
};

/** For anyone without a row of their own. */
export const PLAIN_MANNER: Manner = { nerve: 0.5, mirth: 0.5, care: 0.5 };

/* ----------------------------- Reactions --------------------------- */

export type ResponseId =
  | 'glance' | 'smirk' | 'watch' | 'gawk' | 'laugh' | 'admire' | 'startle' | 'recoil' | 'flee' | 'scold' | 'plead' | 'shun' | 'guard' | 'help' | 'tend' | 'dread' | 'beckon' | 'aside' | 'concern';

/** What the upper body does, on top of the animation. */
export type Gesture = 'none' | 'shade' | 'laugh' | 'flinch' | 'palms' | 'point' | 'mouth' | 'beckon' | 'offer';
export type FaceKey = 'plain' | 'smile' | 'laugh' | 'gasp' | 'afraid' | 'stern' | 'sad';

export interface ResponseDef {
  /**
   * What the feet do.
   *  none   carries on with what they were doing, and only looks
   *  hold   stops and turns to face it
   *  back   steps back, still facing it
   *  aside  steps out of the way
   *  flee   goes a good way off, then turns to look
   *  come   goes to the player
   *  tend   goes to the person who is hurt and kneels by them
   *  turn   turns their back
   */
  feet: 'none' | 'hold' | 'back' | 'aside' | 'flee' | 'come' | 'tend' | 'turn';
  seconds: number;
  gesture: Gesture;
  face: FaceKey;
  /** Held once they have stopped moving. */
  anim: AnimKey;
}

export const RESPONSES: Record<ResponseId, ResponseDef> = {
  glance: { feet: 'none', seconds: 2.2, gesture: 'none', face: 'plain', anim: 'idle' },
  smirk: { feet: 'none', seconds: 2.8, gesture: 'none', face: 'smile', anim: 'idle' },
  watch: { feet: 'hold', seconds: 4.2, gesture: 'none', face: 'plain', anim: 'idle' },
  gawk: { feet: 'hold', seconds: 5.5, gesture: 'shade', face: 'gasp', anim: 'idle' },
  laugh: { feet: 'hold', seconds: 3.4, gesture: 'laugh', face: 'laugh', anim: 'idle' },
  admire: { feet: 'hold', seconds: 3, gesture: 'none', face: 'smile', anim: 'gesture' },
  startle: { feet: 'back', seconds: 2.6, gesture: 'flinch', face: 'gasp', anim: 'idle' },
  recoil: { feet: 'back', seconds: 4.2, gesture: 'palms', face: 'afraid', anim: 'idle' },
  flee: { feet: 'flee', seconds: 13, gesture: 'none', face: 'afraid', anim: 'idle' },
  scold: { feet: 'hold', seconds: 3.8, gesture: 'point', face: 'stern', anim: 'idle' },
  plead: { feet: 'hold', seconds: 4, gesture: 'palms', face: 'afraid', anim: 'idle' },
  shun: { feet: 'turn', seconds: 5.5, gesture: 'none', face: 'stern', anim: 'foldArms' },
  guard: { feet: 'hold', seconds: 6, gesture: 'none', face: 'stern', anim: 'idle' },
  help: { feet: 'come', seconds: 12, gesture: 'offer', face: 'sad', anim: 'idle' },
  tend: { feet: 'tend', seconds: 18, gesture: 'none', face: 'sad', anim: 'work' },
  dread: { feet: 'hold', seconds: 4.8, gesture: 'mouth', face: 'gasp', anim: 'idle' },
  beckon: { feet: 'hold', seconds: 3.4, gesture: 'beckon', face: 'smile', anim: 'idle' },
  aside: { feet: 'aside', seconds: 1.7, gesture: 'none', face: 'plain', anim: 'idle' },
  concern: { feet: 'hold', seconds: 3.6, gesture: 'none', face: 'sad', anim: 'idle' },
};

/* ------------------------------- Deeds ----------------------------- */

export type DeedId =
  | 'pass' | 'crowd' | 'rush' | 'bump' | 'hop' | 'wet' | 'wounded' | 'armed' | 'swing' | 'near_miss'
  | 'climb' | 'leap' | 'splash' | 'tumble' | 'crash' | 'violence' | 'felled' | 'beaten' | 'snatched' | 'beast' | 'kill' | 'kill_boto'
  | 'theft' | 'labour' | 'eat' | 'gift' | 'catch' | 'arrive_guest' | 'arrive_home' | 'shunned';

type Range = readonly [from: number, to: number];

/** The first rule that fits a person is what they do. */
export interface Rule {
  nerve?: Range;
  mirth?: Range;
  care?: Range;
  /** Feeling toward the player who did it, -100 to 100. */
  feeling?: Range;
  /** Only people fond of whoever it was done to. */
  bond?: true;
  /** No more than this many people do this about one deed. The rest go on down the list. */
  most?: number;
  do: ResponseId;
  /** What one of them says. See sim/reactions.ts for how a line is found. */
  say?: string;
}

export interface DeedDef {
  /** Metres at which it is seen, with a clear view, and heard, whichever way they face. */
  see: number;
  hear: number;
  /** Seconds before the same person reacts to it again. */
  again: number;
  /** How many may speak about it. */
  voices: number;
  /** It matters more than whatever they are in the middle of, a talk with the player included, and it wakes sleepers. */
  grave?: true;
  /** Seen a few times, it stops being news. */
  dulls?: true;
  /** Moves their feeling toward the player, once in six hours for each deed. */
  regard?: number;
  rules: readonly Rule[];
}

const ANY = {} as const;
const low = (to: number): Range => [0, to];
const high = (from: number): Range => [from, 1];
const warm: Range = [35, 100];
const cold: Range = [-100, -0.001];

export const DEEDS: Record<DeedId, DeedDef> = {
  /* ------------------------- In passing ------------------------- */
  pass: { see: 5.5, hear: 0, again: 22, voices: 0, rules: [{ feeling: warm, do: 'smirk' }, { ...ANY, do: 'glance' }] },
  crowd: { see: 1.3, hear: 1.3, again: 30, voices: 1, dulls: true, rules: [{ feeling: warm, mirth: high(0.5), do: 'smirk', say: 'crowd_warm' }, { nerve: low(0.4), do: 'aside', say: 'crowd' }, { ...ANY, do: 'watch', say: 'crowd' }] },
  rush: { see: 3, hear: 3, again: 9, voices: 1, dulls: true, rules: [{ nerve: low(0.4), do: 'startle', say: 'rush' }, { mirth: high(0.8), feeling: [0, 100], do: 'smirk', say: 'rush_warm' }, { ...ANY, do: 'aside', say: 'rush' }] },
  bump: { see: 1.5, hear: 1.5, again: 6, voices: 1, rules: [{ mirth: high(0.8), feeling: [10, 100], do: 'laugh', say: 'bump_warm' }, { nerve: low(0.4), do: 'startle' }, { feeling: warm, do: 'aside', say: 'bump' }, { ...ANY, do: 'scold', say: 'bump' }] },
  hop: { see: 10, hear: 0, again: 25, voices: 1, dulls: true, rules: [{ mirth: high(0.6), do: 'laugh', say: 'hop' }, { mirth: low(0.2), do: 'watch' }, { ...ANY, do: 'smirk' }] },
  wet: { see: 7, hear: 0, again: 90, voices: 1, rules: [{ mirth: high(0.4), do: 'smirk', say: 'wet' }, { ...ANY, do: 'glance', say: 'wet' }] },
  wounded: { see: 7, hear: 0, again: 60, voices: 1, rules: [{ feeling: cold, care: low(0.7), do: 'glance' }, { care: high(0.5), do: 'concern', say: 'wounded' }, { ...ANY, do: 'glance' }] },

  /* -------------------------- Weapons --------------------------- */
  armed: { see: 7.5, hear: 0, again: 70, voices: 1, dulls: true, rules: [{ feeling: [30, 100], do: 'glance' }, { nerve: high(0.7), do: 'guard', say: 'armed' }, { nerve: low(0.4), do: 'recoil', say: 'armed_shy' }, { ...ANY, do: 'watch', say: 'armed' }] },
  swing: { see: 9, hear: 5, again: 7, voices: 1, dulls: true, rules: [{ nerve: low(0.4), do: 'recoil', say: 'swing' }, { nerve: high(0.7), feeling: [-100, 30], do: 'guard', say: 'swing' }, { mirth: high(0.8), do: 'smirk', say: 'swing_warm' }, { ...ANY, do: 'watch', say: 'swing' }] },
  near_miss: { see: 4, hear: 4, again: 5, voices: 1, grave: true, regard: -5, rules: [{ nerve: low(0.4), do: 'flee', say: 'near_miss' }, { nerve: high(0.8), do: 'scold', say: 'near_miss' }, { ...ANY, do: 'startle', say: 'near_miss' }] },

  /* -------------------- Up, down and in the river --------------- */
  climb: { see: 24, hear: 0, again: 40, voices: 1, dulls: true, rules: [{ mirth: low(0.2), do: 'watch' }, { care: high(0.8), do: 'gawk', say: 'climb_care' }, { ...ANY, do: 'gawk', say: 'climb' }] },
  leap: { see: 22, hear: 6, again: 8, voices: 1, dulls: true, rules: [{ nerve: low(0.2), do: 'dread' }, { mirth: high(0.4), do: 'admire', say: 'leap' }, { ...ANY, do: 'watch', say: 'leap_stern' }] },
  splash: { see: 12, hear: 9, again: 20, voices: 0, dulls: true, rules: [{ mirth: high(0.5), do: 'smirk' }, { ...ANY, do: 'glance' }] },
  tumble: { see: 20, hear: 8, again: 7, voices: 1, rules: [{ care: high(0.94), do: 'concern', say: 'tumble_care' }, { mirth: high(0.4), do: 'laugh', say: 'tumble' }, { ...ANY, do: 'smirk' }] },
  crash: { see: 24, hear: 14, again: 8, voices: 2, grave: true, rules: [{ care: high(0.45), feeling: [-20, 100], most: 2, do: 'help', say: 'help' }, { nerve: low(0.5), do: 'dread', say: 'crash' }, { ...ANY, do: 'watch' }] },

  /* -------------------------- Violence -------------------------- */
  violence: { see: 24, hear: 18, again: 6, voices: 1, grave: true, rules: [{ nerve: low(0.36), do: 'flee', say: 'violence_fear' }, { bond: true, do: 'plead', say: 'violence' }, { nerve: high(0.7), do: 'guard', say: 'violence' }, { ...ANY, do: 'recoil', say: 'violence' }] },
  felled: { see: 24, hear: 10, again: 12, voices: 1, grave: true, rules: [{ bond: true, care: high(0.4), most: 1, do: 'tend', say: 'felled' }, { care: high(0.6), most: 1, do: 'tend', say: 'felled' }, { nerve: low(0.4), do: 'flee' }, { ...ANY, do: 'dread' }] },
  beaten: { see: 20, hear: 10, again: 12, voices: 1, grave: true, rules: [{ feeling: [20, 100], care: high(0.45), most: 1, do: 'help', say: 'help' }, { care: high(0.9), most: 1, do: 'help', say: 'help' }, { ...ANY, do: 'watch' }] },
  snatched: { see: 45, hear: 30, again: 10, voices: 2, grave: true, regard: -4, rules: [{ nerve: low(0.36), do: 'flee', say: 'snatched' }, { bond: true, do: 'plead', say: 'snatched' }, { mirth: high(0.85), do: 'gawk', say: 'snatched' }, { ...ANY, do: 'dread', say: 'snatched' }] },
  beast: { see: 20, hear: 20, again: 14, voices: 1, grave: true, rules: [{ nerve: high(0.7), do: 'guard', say: 'beast' }, { ...ANY, do: 'flee', say: 'beast' }] },
  shunned: { see: 5, hear: 0, again: 16, voices: 1, dulls: true, rules: [{ ...ANY, do: 'shun', say: 'shunned' }] },

  /* ------------------------- Daily life ------------------------- */
  kill: { see: 26, hear: 12, again: 20, voices: 1, rules: [{ nerve: low(0.2), do: 'dread' }, { ...ANY, do: 'admire', say: 'kill' }] },
  kill_boto: { see: 40, hear: 20, again: 30, voices: 1, grave: true, regard: -8, rules: [{ ...ANY, do: 'dread', say: 'boto' }] },
  theft: { see: 13, hear: 3, again: 12, voices: 1, regard: -4, rules: [{ nerve: low(0.3), do: 'shun' }, { ...ANY, do: 'scold', say: 'theft' }] },
  labour: { see: 9, hear: 0, again: 60, voices: 1, regard: 2, rules: [{ feeling: [-100, -20], do: 'glance' }, { ...ANY, do: 'admire', say: 'labour' }] },
  eat: { see: 5, hear: 0, again: 90, voices: 1, rules: [{ mirth: high(0.4), do: 'smirk', say: 'eat' }, { ...ANY, do: 'glance' }] },
  gift: { see: 8, hear: 0, again: 60, voices: 1, regard: 1, rules: [{ mirth: high(0.4), do: 'smirk', say: 'gift' }, { ...ANY, do: 'smirk' }] },
  catch: { see: 15, hear: 0, again: 45, voices: 1, dulls: true, rules: [{ mirth: high(0.3), do: 'admire', say: 'catch' }, { ...ANY, do: 'glance' }] },
  arrive_guest: { see: 13, hear: 0, again: 60, voices: 1, rules: [{ nerve: high(0.9), feeling: [-100, 20], do: 'guard', say: 'arrive_wary' }, { feeling: [-100, -10], do: 'watch', say: 'arrive_wary' }, { nerve: low(0.2), do: 'watch' }, { ...ANY, most: 2, do: 'beckon', say: 'arrive' }, { ...ANY, do: 'watch' }] },
  arrive_home: { see: 13, hear: 0, again: 60, voices: 1, rules: [{ feeling: [0, 100], most: 2, do: 'beckon', say: 'arrive_home' }, { ...ANY, do: 'glance' }] },
};

/* ------------------------------ Numbers ---------------------------- */

export const REACT = {
  /** Seconds from the deed to the first sign of having noticed: up close, and at the edge of seeing it. */
  delay: [0.18, 0.55],
  /** How far round from straight ahead someone sees, in radians. */
  sideways: 1.9,
  /** Nobody speaks within this many seconds of the last thing said about something else. */
  hush: 2.4,
  /** Times someone reacts in full to a thing that dulls, before it only gets a glance, and before it gets nothing. */
  glanceAfter: 2,
  ignoreAfter: 4,
  /** Hours before it is news again. */
  forget: 6,
  /** Feeling toward someone from which they count as dear. Fellow townspeople start at 35. */
  bond: 45,
  fleeMetres: [15, 11, 8],
  fleeSpeed: 3.6,
  hurrySpeed: 3.4,
  backSpeed: 1.1,
  backMetres: 0.8,
  /** Health and endurance given by whoever helps a player up. */
  helpHealth: 15,
  helpEndurance: 1,
  /** Away from a town this many hours, a player is greeted as having come. The other town also greets a first visit. */
  awayHours: 10,
  /** Below this health they are seen to be hurt. */
  woundedBelow: 40,
  /** Metres up a trunk before anybody looks up. */
  climbHeight: 2.2,
  /** A drop with no harm in it is worth a look from here, and one that takes this much health brings help. */
  leapDrop: 2,
  crashHarm: 24,
  /** Standing this long, this close, without a word. */
  crowdSeconds: 4.5,
  /** Below this feeling, people of a town turn their backs on someone who has drawn blood there. */
  shunBelow: 40,
} as const;

/** Work that people are glad to see done, by affordance. */
export const LABOURS: readonly string[] = ['help_hull', 'feed_fire', 'light_fire', 'pound', 'cook', 'weave', 'weave_basket', 'shape_pot', 'fire_pot', 'build_shelter', 'build_weir', 'lay_feast', 'seed_pen'];
export const MEALS: readonly string[] = ['eat', 'eat_here'];
