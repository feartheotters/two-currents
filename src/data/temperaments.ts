/* ================================================================== */
/*  What each resident is like: how they take to people, what loosens  */
/*  their tongue, whether their word can be trusted, what they carry   */
/*  to trade, and what they are good at. All of it is data. The rules  */
/*  that read it are in sim/temperament.ts and sim/dealings.ts, and    */
/*  what they say is in prose/voices.prose.ts.                         */
/*                                                                     */
/*  Feelings run from -100 to 100. Someone of the same town starts     */
/*  near 35 and someone from across the water near -5, moved by        */
/*  `regard`.                                                          */
/* ================================================================== */

/**
 * How someone answers when asked where the other lover is, until they trust the asker.
 *  plain     says what they saw, to anyone
 *  guarded   will not say, and says that they will not
 *  muddled   means well, but is vague about the place and the hour
 *  misleads  names the wrong place
 */
export type Honesty = 'plain' | 'guarded' | 'muddled' | 'misleads';

/** What someone will do for a friend. One of these, and `hours` before they will do it again. */
export type Favour = { from: number; hours: number } & (
  /** Hands over a tool, or `otherwise` if the friend already has one. */
  | { tool: string; otherwise: string }
  | { item: string }
  /** Tends the friend's tiredness and hurts. */
  | { endurance: number }
  /** Says which way across is open right now. Always true. */
  | { crossings: true }
  /** Reads the trail: where the other lover is at this moment. Always true. */
  | { track: true }
);

export interface Temperament {
  /** Two or three words, shown once the player has talked with them. */
  nature: string;
  /** Added to the first feeling toward a lover of their own town, and of the other town. */
  regard: readonly [own: number, across: number];
  /** How fast kindness counts with them. 1 is ordinary. */
  warms: number;
  /** 0 keeps to themselves, 1 calls out to everyone. Greeting, chatting and how far off they do it. */
  outgoing: number;
  /** The least feeling at which they will sit and talk. */
  talks: number;
  honesty: Honesty;
  /** From this feeling up, they say what they saw, whatever their honesty. */
  trusts: number;
  trade: {
    /** The least feeling at which they will trade. */
    from: number;
    /** How generous they are. Below 1 they want more than a thing is worth. */
    rate: number;
    goods: readonly string[];
  };
  /** Things they prize: worth half as much again to them, as a gift or in trade. */
  likes: readonly string[];
  favour: Favour;
  /** Residents they seek out. */
  close?: readonly string[];
}

const NEVER_AGAIN = 1e6;

export const TEMPERAMENTS: Record<string, Temperament> = {
  /* ---------------------------- Itá-Mirim -------------------------- */
  taina: {
    nature: 'stern but fair', regard: [0, 0], warms: 0.8, outgoing: 0.4, talks: -20, honesty: 'guarded', trusts: 20,
    trade: { from: 30, rate: 1, goods: ['woven_band', 'farinha'] }, likes: ['macaw_feather', 'dried_pirarucu'],
    favour: { from: 60, hours: NEVER_AGAIN, item: 'greenstone_bead' }, close: ['jaci'],
  },
  moacir: {
    nature: 'proud, set in the ban', regard: [-10, -10], warms: 0.6, outgoing: 0.3, talks: 0, honesty: 'misleads', trusts: 50,
    trade: { from: 40, rate: 0.8, goods: ['cacao_pods', 'painted_pot'] }, likes: ['cacao_pods', 'greenstone_bead'],
    favour: { from: 50, hours: 6, crossings: true }, close: ['ubirajara'],
  },
  jaci: {
    nature: 'warm, exacting about clay', regard: [10, 10], warms: 1.3, outgoing: 0.7, talks: -40, honesty: 'plain', trusts: -100,
    trade: { from: -10, rate: 1.1, goods: ['painted_pot', 'unfired_pot'] }, likes: ['clay', 'firewood'],
    favour: { from: 55, hours: 24, item: 'painted_pot' }, close: ['caua'],
  },
  ubirajara: {
    nature: 'patient, honest to a fault', regard: [5, 15], warms: 1, outgoing: 0.5, talks: -60, honesty: 'plain', trusts: -100,
    trade: { from: -20, rate: 1, goods: ['herbs', 'copaiba_oil'] }, likes: ['herbs', 'copaiba_oil'],
    favour: { from: 10, hours: 8, endurance: 6 },
  },
  iracema: {
    nature: 'blunt and watchful', regard: [-5, -10], warms: 0.8, outgoing: 0.2, talks: 0, honesty: 'guarded', trusts: 40,
    trade: { from: 25, rate: 1, goods: ['dried_fish', 'palm_fibre'] }, likes: ['woven_band', 'macaw_feather'],
    favour: { from: 55, hours: 10, track: true },
  },
  raoni: {
    nature: 'easy-going, forgetful', regard: [10, 10], warms: 1.4, outgoing: 0.8, talks: -50, honesty: 'muddled', trusts: 65,
    trade: { from: -20, rate: 1.5, goods: ['farinha', 'manioc_root', 'peach_palm_fruit'] }, likes: ['grilled_tucunare', 'grilled_piaba', 'dried_fish'],
    favour: { from: 30, hours: 12, item: 'farinha' }, close: ['potira'],
  },
  potira: {
    nature: 'shy, kind once she knows you', regard: [-5, -5], warms: 1.5, outgoing: 0.1, talks: 5, honesty: 'guarded', trusts: 15,
    trade: { from: 15, rate: 1.3, goods: ['cacao_pods', 'acai_berries', 'peach_palm_fruit'] }, likes: ['painted_pot', 'macaw_feather'],
    favour: { from: 40, hours: 12, item: 'cacao_pods' }, close: ['raoni'],
  },
  caua: {
    nature: 'a romantic and a gossip', regard: [5, 5], warms: 1.2, outgoing: 1, talks: -60, honesty: 'muddled', trusts: 70,
    trade: { from: -10, rate: 0.9, goods: ['carry_basket', 'woven_band', 'palm_fibre'] }, likes: ['aruma_cane', 'palm_fibre', 'macaw_feather'],
    favour: { from: 50, hours: 24, item: 'woven_band' }, close: ['jaci'],
  },
  /* ---------------------------- Igapó-Açu -------------------------- */
  jurema: {
    nature: 'proud, keeps her word', regard: [0, -5], warms: 0.8, outgoing: 0.5, talks: -20, honesty: 'plain', trusts: -100,
    trade: { from: 10, rate: 1, goods: ['copaiba_oil', 'firewood'] }, likes: ['palm_fibre', 'copaiba_oil'],
    favour: { from: 50, hours: 24, tool: 'paddle', otherwise: 'copaiba_oil' }, close: ['kaya'],
  },
  aritana: {
    nature: 'a grumbler, fair in a trade', regard: [-10, -5], warms: 0.7, outgoing: 0.3, talks: -5, honesty: 'guarded', trusts: 30,
    trade: { from: -20, rate: 1.1, goods: ['dried_pirarucu', 'dried_fish'] }, likes: ['pirarucu', 'surubim', 'farinha'],
    favour: { from: 40, hours: 12, item: 'dried_fish' }, close: ['ubirata'],
  },
  kaya: {
    nature: 'bold and cheerful', regard: [10, 15], warms: 1.3, outgoing: 0.9, talks: -60, honesty: 'plain', trusts: -100,
    trade: { from: -20, rate: 1.2, goods: ['tucunare', 'mussels', 'bait'] }, likes: ['bait', 'acai_berries'],
    favour: { from: 50, hours: 12, tool: 'hand_line', otherwise: 'tucunare' }, close: ['jurema'],
  },
  piata: {
    nature: 'gentle, misses his daughter', regard: [5, 15], warms: 1.2, outgoing: 0.5, talks: -40, honesty: 'plain', trusts: -100,
    trade: { from: 0, rate: 1.1, goods: ['palm_fibre', 'piaba'] }, likes: ['painted_pot', 'palm_fibre', 'manioc_root'],
    favour: { from: 50, hours: 12, tool: 'cast_net', otherwise: 'palm_fibre' }, close: ['yacy'],
  },
  anahi: {
    nature: 'shrewd, nothing for nothing', regard: [0, 5], warms: 0.7, outgoing: 0.8, talks: -30, honesty: 'misleads', trusts: 45,
    trade: { from: -60, rate: 0.8, goods: ['macaw_feather', 'painted_pot', 'woven_band', 'copaiba_oil', 'cacao_pods', 'farinha'] }, likes: ['greenstone_bead', 'painted_pot', 'cacao_pods'],
    favour: { from: 45, hours: 24, item: 'carry_basket' },
  },
  ubirata: {
    nature: 'a joker with tall tales', regard: [5, 5], warms: 1.2, outgoing: 0.9, talks: -60, honesty: 'misleads', trusts: 55,
    trade: { from: -20, rate: 1, goods: ['surubim', 'bait', 'dried_fish'] }, likes: ['steamed_mussels', 'cacao_pods'],
    favour: { from: 45, hours: 12, item: 'surubim' }, close: ['aritana'],
  },
  yacy: {
    nature: 'wise and tender', regard: [10, 20], warms: 1, outgoing: 0.4, talks: -80, honesty: 'plain', trusts: -100,
    trade: { from: 0, rate: 1.2, goods: ['dried_fish', 'herbs'] }, likes: ['acai_berries', 'steamed_mussels', 'herbs'],
    favour: { from: 25, hours: 6, crossings: true }, close: ['piata'],
  },
};

/** For residents with no row of their own, such as ones added from the dev panel. */
export const PLAIN_FOLK: Temperament = {
  nature: '', regard: [0, 0], warms: 1, outgoing: 0.6, talks: -30, honesty: 'plain', trusts: -100,
  trade: { from: 0, rate: 1, goods: ['farinha', 'dried_fish'] }, likes: [],
  favour: { from: 40, hours: 12, item: 'farinha' },
};

/** What a feeling is called on screen, highest first. */
export const REGARD: ReadonlyArray<{ from: number; label: string }> = [
  { from: 65, label: 'trusts you' },
  { from: 35, label: 'friendly' },
  { from: 10, label: 'civil' },
  { from: -30, label: 'wary of you' },
  { from: -100, label: 'wants no part of you' },
];

export const DEALINGS = {
  /** Feeling from which someone tells what they do not tell everyone. */
  confides: 60,
  /** How much more a prized thing counts for. */
  prized: 1.5,
  /** Hours before someone has another of a thing they traded away. */
  restockHours: 24,
  tradeWarmth: 2,
  /** Turned away, but noticed. Coming back does count, a little. */
  persistence: 2,
  /** A false place is at least this far from the asker and from the truth. */
  falseBy: 60,
  /** Standing this near a false place shows it to be false. */
  seenThrough: 20,
  /** A muddled teller's mark is off by up to this much each way. */
  muddle: 28,
} as const;
