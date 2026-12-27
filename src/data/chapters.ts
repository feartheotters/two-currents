/* ================================================================== */
/*  The story after the flood crests. Each of the three endings leads  */
/*  on: a chapter is a run of steps, and a step is done when all of    */
/*  its goals hold. To add a chapter, add a row here, its lines in     */
/*  prose/chapters.prose.ts (`chapter_<id>`, `step_<id>`), and any     */
/*  scene it opens or closes with in scenes/chapters.scene.ts.         */
/* ================================================================== */

import type { EndingId } from '../sim/types';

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
  /** The river has fallen below this many metres. */
  | { waterBelow: number }
  /** Given: each is `item>resident`. `fish` stands for any fish, raw, grilled or dried. With `fresh`, only what was given since the step began. */
  | { gave: readonly string[]; fresh?: true };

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

/** What a shelter or a weir takes at each of its three stages. */
export const BUILD_COST = [['firewood', 1], ['palm_fibre', 1]] as const;
export const BUILD_STAGES = 3;

/** The weir fills again this many hours after it is emptied, and holds this many fish. */
export const WEIR = { hours: 5, fish: 3, catch: ['piaba', 'tucunare', 'surubim', 'tucunare', 'piaba'] } as const;

/** Remedies that reach both towns within this many hours of the news count as swift. */
export const FEVER_SWIFT_HOURS = 30;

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
    // With no town to go home to, a roof, food that waits, and a first meal.
    id: 'roof',
    paths: ['ending_b', 'ending_c'],
    opens: 'roof_opens',
    closes: 'roof_done',
    steps: [
      { id: 'gather_roof', goals: [{ carry: ['palm_fibre'], count: 3 }, { carry: ['firewood'], count: 3 }], marks: ['island_driftwood'] },
      { id: 'raise_roof', goals: [{ flag: 'story.roof', min: BUILD_STAGES }], marks: ['island_shelter'] },
      { id: 'seed_pen', goals: [{ flag: 'pen_shell_pen_island', min: 1 }], marks: ['shell_pen_island'] },
      { id: 'first_meal', goals: [{ stamp: 'cook' }], marks: ['island_fire'] },
    ],
  },
  {
    // After the flood, fever in both towns. The healer is down with it himself.
    id: 'fever',
    paths: ALL,
    opens: 'fever_opens',
    closes: 'fever_breaks',
    steps: [
      { id: 'gather_cure', goals: [{ carry: ['herbs', 'remedy'], count: 2, label: 'Herbs' }, { carry: ['copaiba_oil'], count: 1 }] },
      { id: 'pound_cure', goals: [{ carry: ['remedy'], count: 2 }] },
      { id: 'carry_cure', goals: [{ gave: ['remedy>ubirajara', 'copaiba_oil>ubirajara', 'remedy>yacy'] }], marks: ['ubirajara', 'yacy'] },
    ],
  },
  {
    // One night of their own before the next thing.
    id: 'quiet',
    paths: ALL,
    closes: 'river_night',
    steps: [{ id: 'come_home', goals: [{ at: 'island' }, { resting: 'island_fire' }], marks: ['island_fire'] }],
  },
  {
    // The water falls, the fish run back to the channel, and neither town's weir is standing.
    id: 'weir',
    paths: ALL,
    opens: 'weir_opens',
    closes: 'weir_shared',
    steps: [
      { id: 'water_falls', goals: [{ waterBelow: 1.75 }] },
      { id: 'gather_weir', goals: [{ carry: ['palm_fibre'], count: 3 }, { carry: ['firewood'], count: 3 }] },
      { id: 'build_weir', goals: [{ flag: 'story.weir', min: BUILD_STAGES }], marks: ['ford_weir'] },
      { id: 'empty_weir', goals: [{ stamp: 'weir_catch' }], marks: ['ford_weir'] },
      { id: 'share_catch', goals: [{ gave: ['fish>taina', 'fish>yacy'], fresh: true }], marks: ['taina', 'yacy'] },
    ],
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
