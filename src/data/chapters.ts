/* ================================================================== */
/*  The story after the solstice. Each of the three endings leads on:  */
/*  a chapter is a run of steps, and a step is done when all of its    */
/*  goals hold. What the player chooses to do, and when, is not here   */
/*  but in goals.ts. To add a chapter, add a row here, its lines in     */
/*  prose/chapters.prose.ts (`chapter_<id>`, `step_<id>`), and any     */
/*  scene it opens or closes with in scenes/chapters.scene.ts.         */
/* ================================================================== */

import type { EndingId, Settlement } from '../sim/types';
import { DISHES } from './dishes';

/** Something that must be true for a step to be done. */
export type Goal =
  /** Standing on the island. */
  | { at: 'island' }
  /** Carrying this many of any of these. `label` names them when there is more than one kind. */
  | { carry: readonly string[]; count: number; label?: string }
  /** A counter in `state.flags` has reached this. */
  | { flag: string; min: number }
  /** This fire has been fed and is still burning high. */
  | { fed: string }
  /** Something done since the step began: `stamp(state, name)` marks it. */
  | { stamp: string }
  /** A sunrise has come since the step began. */
  | { dawn: true }
  /** Resting at this thing. */
  | { resting: string }
  /** The flood has crested, and the river has fallen back below this many metres. */
  | { waterBelow: number }
  /**
   * Given: each is `item>resident`. A name from GIFT_GROUPS stands for any of its items, and `anyone` for any resident.
   * With `fresh`, only what was given since the step began. With `after`, only since the hour kept in that flag.
   */
  | { gave: readonly string[]; fresh?: true; after?: string }
  /** This many goals of the journey are done (data/goals.ts). */
  | { knots: number }
  /** Signs of the other lover's that were read, signs left for them, or signs of one's own that they found. */
  | { signs: 'read' | 'left' | 'answered'; count: number }
  /** This many residents of a town feel at least this much for the player. */
  | { friends: Settlement | 'any'; feeling: number; count: number }
  /** This resident does. */
  | { feels: string; min: number }
  /** One of these actions (ids from data/affordances.ts) was done, and came to something. */
  | { did: readonly string[]; count: number; fresh?: true }
  /** A real talk was had with each of these. */
  | { talked: readonly string[]; fresh?: true }
  /** Traded with this many different residents of a town. */
  | { traded: Settlement; count: number }
  /** Fish landed. */
  | { caught: number }
  /** Tools had: all of them, or any one. */
  | { tools: readonly string[] }
  | { anyTool: readonly string[] }
  /** Different house posts read, and surprises met. */
  | { carvings: number }
  | { wonders: number };

export interface Step {
  id: string;
  goals: readonly Goal[];
  /** Where to go for it: object ids, resident ids, or 'island'. Shown on the map. */
  marks?: readonly string[];
}

export interface Chapter {
  id: string;
  /** The endings this chapter follows from. */
  paths: readonly EndingId[];
  /** Scene played as it begins, and as it ends. */
  opens?: string;
  closes?: string;
  steps: readonly Step[];
}

export const GRILLED = ['grilled_piaba', 'grilled_tucunare', 'grilled_surubim', 'grilled_pirarucu'] as const;
export const FISH = ['piaba', 'tucunare', 'surubim', 'pirarucu', ...GRILLED, 'dried_fish', 'dried_pirarucu'] as const;
export const GARDEN = ['farinha', 'acai_berries', 'peach_palm_fruit', 'cacao_pods'] as const;

/** Names a `gave` goal can use for any of several things. */
export const GIFT_GROUPS: Record<string, readonly string[]> = {
  fish: FISH,
  dried: ['dried_fish', 'dried_pirarucu'],
  cooked: [...GRILLED, 'steamed_mussels', 'roast_meat', ...DISHES.map(({ id }) => id)],
  food: [...FISH, ...GARDEN, 'steamed_mussels', 'mussels', 'roast_meat', 'game_meat', 'manioc_root', ...DISHES.map(({ id }) => id)],
  giant: ['pirarucu', 'grilled_pirarucu', 'dried_pirarucu'],
  /** Made by hand: a pot, a band, a basket. */
  craft: ['painted_pot', 'woven_band', 'carry_basket'],
};

/** What a shelter or a weir takes at each of its three stages. */
export const BUILD_COST = [['firewood', 1], ['palm_fibre', 1]] as const;
export const BUILD_STAGES = 3;

/** The weir fills again this many hours after it is emptied, and holds this many fish. */
export const WEIR = { hours: 5, fish: 3, catch: ['piaba', 'tucunare', 'surubim', 'tucunare', 'piaba'] } as const;

/** A fever broken within this many hours of the news counts as swift. */
export const FEVER_SWIFT_HOURS = 30;

/** How many of the seven goals finish the story: more than half. */
export const KNOTS_NEEDED = 4;

const ALL: readonly EndingId[] = ['ending_a', 'ending_b', 'ending_c'];

export const CHAPTERS: readonly Chapter[] = [
  {
    // They came on different tides. One of them keeps the fire until the other finds it.
    id: 'other_tide',
    paths: ['ending_c'],
    opens: 'other_tide_opens',
    closes: 'reunion',
    steps: [
      { id: 'reach_island', goals: [{ at: 'island' }], marks: ['island'] },
      { id: 'feed_beacon', goals: [{ fed: 'island_fire' }], marks: ['island_fire', 'island_driftwood'] },
      { id: 'drum_call', goals: [{ stamp: 'drum' }], marks: ['drum_root'] },
      { id: 'keep_watch', goals: [{ dawn: true }, { at: 'island' }], marks: ['island_fire'] },
    ],
  },
  {
    // The rest of the journey is the player's to choose. The councils come once enough of it is done.
    id: 'cord',
    paths: ALL,
    opens: 'cord_opens',
    closes: 'cord_full',
    steps: [{ id: 'tie_knots', goals: [{ knots: KNOTS_NEEDED }] }],
  },
  {
    // One night of their own before the feast.
    id: 'quiet',
    paths: ALL,
    closes: 'river_night',
    steps: [{ id: 'come_home', goals: [{ at: 'island' }, { resting: 'island_fire' }], marks: ['island_fire'] }],
  },
  {
    // Both councils will walk to the island for a feast worth the walk.
    id: 'joining',
    paths: ALL,
    opens: 'joining_opens',
    closes: 'joining',
    steps: [
      { id: 'gather_feast', goals: [{ carry: GRILLED, count: 1, label: 'Grilled fish' }, { carry: ['steamed_mussels'], count: 1 }, { carry: GARDEN, count: 1, label: 'Garden or forest' }, { at: 'island' }], marks: ['island_feast'] },
      { id: 'lay_feast', goals: [{ flag: 'story.feast', min: 1 }], marks: ['island_feast'] },
    ],
  },
];

/** The chapter that marks the story as told. */
export const AFTER = 'after';
