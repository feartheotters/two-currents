/* ================================================================== */
/*  The seven goals of the journey: the knots in the cord. They are    */
/*  open from the first morning, in any order. Each can be reached by  */
/*  more than one road, and a road is a run of steps. Tying KNOTS.     */
/*  needed of them brings both councils to the island, and that feast  */
/*  finishes the game.                                                 */
/*                                                                     */
/*  To add a road: a row here, `route_<id>` (its name), `knot_<id>`    */
/*  (the journal line when it ties the knot) and `step_<id>` for each  */
/*  new step in prose/goals.prose.ts. To add a goal, also              */
/*  `goal_<id>_title`, `goal_<id>` and `joining_knot_<id>`, and a beat */
/*  for it in the scene `joining`. The rules are in sim/goals.ts.      */
/* ================================================================== */

import { BUILD_STAGES, KNOTS_NEEDED, type Step } from './chapters';
import type { CharId } from '../sim/types';

export const KNOTS = {
  /** How many of the goals finish the story. */
  needed: KNOTS_NEEDED,
  /** Endurance given back by tying one. */
  endurance: 10,
} as const;

/** When a road can be walked, if not always. */
export interface Season {
  /** 'crested': once an ending has been reached and the flood has crested. 'fever': once the fever has come. */
  from?: 'crested' | 'fever';
  /** Closes as the flood crests. */
  until?: 'crest';
}

export interface RouteStep extends Step {
  /** Places to go that depend on who is walking. */
  marksFor?: Record<CharId, readonly string[]>;
  /** When this holds, the steps before it no longer matter. */
  settles?: true;
}

export interface Route extends Season {
  id: string;
  steps: readonly RouteStep[];
  /** Scene played when this road ties the knot, once the lovers are together. */
  closes?: string;
}

export interface GoalDef {
  id: string;
  routes: readonly Route[];
}

/** On-screen words for these feelings are in REGARD (data/temperaments.ts). */
const FRIENDLY = 35;
const TRUSTS = 65;

export const GOALS: readonly GoalDef[] = [
  {
    // The heart of it: two people who cannot see each other, each knowing the other is coming.
    id: 'trail',
    routes: [
      {
        id: 'read',
        steps: [
          { id: 'read_first', goals: [{ signs: 'read', count: 1 }], marksFor: { yara: ['east_gate_post'], kaue: ['landing_post'] } },
          { id: 'read_more', goals: [{ signs: 'read', count: 2 }], marksFor: { yara: ['ridge_east', 'ford'], kaue: ['pier_post', 'island_root'] } },
        ],
      },
      {
        id: 'leave',
        steps: [
          { id: 'leave_first', goals: [{ signs: 'left', count: 1 }] },
          { id: 'leave_more', goals: [{ signs: 'left', count: 3 }], marksFor: { yara: ['ridge_east', 'ford'], kaue: ['pier_post', 'island_root'] } },
          { id: 'sign_answered', goals: [{ signs: 'answered', count: 1 }], settles: true },
        ],
      },
      {
        id: 'call',
        steps: [
          { id: 'reach_island', goals: [{ at: 'island' }], marks: ['island'] },
          { id: 'feed_beacon', goals: [{ fed: 'island_fire' }], marks: ['island_fire', 'island_driftwood'] },
          { id: 'drum_call', goals: [{ stamp: 'drum' }], marks: ['drum_root'] },
        ],
      },
    ],
  },
  {
    id: 'bluff',
    routes: [
      {
        id: 'bluff_friends',
        steps: [
          { id: 'bluff_three', goals: [{ friends: 'ita_mirim', feeling: FRIENDLY, count: 3 }], marks: ['bluff'] },
          { id: 'bluff_trust', goals: [{ friends: 'ita_mirim', feeling: TRUSTS, count: 1 }], marks: ['bluff'] },
          { id: 'bluff_elder', goals: [{ feels: 'taina', min: FRIENDLY }], marks: ['taina'] },
        ],
      },
      {
        id: 'bluff_hands',
        steps: [
          { id: 'make_craft', goals: [{ did: ['fire_pot', 'weave', 'weave_basket'], count: 1 }] },
          { id: 'craft_to_bluff', goals: [{ gave: ['craft>taina'] }], marks: ['taina'] },
          { id: 'craft_to_moacir', goals: [{ gave: ['craft>moacir'] }], marks: ['moacir'] },
        ],
      },
      {
        id: 'bluff_healer',
        steps: [
          { id: 'healer_gather', goals: [{ carry: ['herbs'], count: 1 }, { carry: ['copaiba_oil'], count: 1 }] },
          { id: 'healer_bring', goals: [{ gave: ['herbs>ubirajara', 'copaiba_oil>ubirajara'] }], marks: ['ubirajara'], settles: true },
          { id: 'healer_pound', goals: [{ did: ['pound'], count: 1 }] },
          { id: 'healer_dose', goals: [{ gave: ['remedy>ubirajara'] }], marks: ['ubirajara'] },
        ],
      },
    ],
  },
  {
    id: 'port',
    routes: [
      {
        id: 'port_friends',
        steps: [
          { id: 'port_three', goals: [{ friends: 'igapo_acu', feeling: FRIENDLY, count: 3 }], marks: ['port'] },
          { id: 'port_trust', goals: [{ friends: 'igapo_acu', feeling: TRUSTS, count: 1 }], marks: ['port'] },
          { id: 'port_elder', goals: [{ feels: 'yacy', min: FRIENDLY }], marks: ['yacy'] },
        ],
      },
      {
        id: 'port_hull',
        steps: [
          { id: 'hull_work', goals: [{ did: ['help_hull'], count: 1 }], marks: ['work_hull'] },
          { id: 'hull_lash', goals: [{ carry: ['palm_fibre'], count: 2 }, { carry: ['copaiba_oil'], count: 1 }] },
          { id: 'hull_give', goals: [{ gave: ['palm_fibre>jurema', 'copaiba_oil>jurema'] }], marks: ['jurema'], settles: true },
        ],
      },
      {
        id: 'port_catch',
        steps: [
          { id: 'catch_three', goals: [{ caught: 3 }], marks: ['fishing_spot_0'] },
          { id: 'catch_dry', goals: [{ did: ['hang_fish'], count: 1 }], marks: ['port'] },
          { id: 'catch_give', goals: [{ gave: ['dried>yacy', 'dried>aritana'] }], marks: ['yacy', 'aritana'] },
        ],
      },
    ],
  },
  {
    // The quarrel is over ash-salt and weirs. It ends in work, at a table, or in trade.
    id: 'quarrel',
    routes: [
      {
        id: 'table',
        steps: [
          { id: 'table_gather', goals: [{ carry: ['farinha'], count: 1 }, { carry: ['dried_fish', 'dried_pirarucu'], count: 1, label: 'Dried fish' }] },
          { id: 'table_share', goals: [{ gave: ['farinha>yacy', 'dried>taina'] }], marks: ['yacy', 'taina'], settles: true },
          { id: 'table_talk', goals: [{ talked: ['yacy', 'taina'], fresh: true }], marks: ['yacy', 'taina'] },
        ],
      },
      {
        id: 'trade',
        steps: [
          { id: 'trade_port', goals: [{ traded: 'igapo_acu', count: 2 }], marks: ['port'] },
          { id: 'trade_bluff', goals: [{ traded: 'ita_mirim', count: 2 }], marks: ['bluff'] },
          { id: 'trade_gifts', goals: [{ gave: ['craft>anahi', 'craft>caua'] }], marks: ['anahi', 'caua'] },
        ],
      },
      {
        id: 'weir',
        from: 'crested',
        closes: 'weir_shared',
        steps: [
          { id: 'water_falls', goals: [{ waterBelow: 1.75 }] },
          { id: 'gather_weir', goals: [{ carry: ['palm_fibre'], count: 3 }, { carry: ['firewood'], count: 3 }] },
          { id: 'build_weir', goals: [{ flag: 'story.weir', min: BUILD_STAGES }], marks: ['ford_weir'], settles: true },
          { id: 'empty_weir', goals: [{ stamp: 'weir_catch' }], marks: ['ford_weir'] },
          { id: 'share_catch', goals: [{ gave: ['fish>taina', 'fish>yacy'], fresh: true }], marks: ['taina', 'yacy'] },
        ],
      },
    ],
  },
  {
    // Fever follows a great flood. It can be met before it comes, cured, or sat through.
    id: 'fever',
    routes: [
      {
        id: 'ready',
        until: 'crest',
        steps: [
          { id: 'ready_herbs', goals: [{ carry: ['herbs', 'remedy'], count: 2, label: 'Herbs' }] },
          { id: 'ready_pound', goals: [{ carry: ['remedy'], count: 2 }] },
          { id: 'ready_leave', goals: [{ gave: ['remedy>ubirajara', 'remedy>yacy'] }], marks: ['ubirajara', 'yacy'], settles: true },
        ],
      },
      {
        id: 'cure',
        from: 'fever',
        closes: 'fever_breaks',
        steps: [
          { id: 'gather_cure', goals: [{ carry: ['herbs', 'remedy'], count: 2, label: 'Herbs' }, { carry: ['copaiba_oil'], count: 1 }] },
          { id: 'pound_cure', goals: [{ carry: ['remedy'], count: 2 }] },
          { id: 'carry_cure', goals: [{ gave: ['remedy>ubirajara', 'copaiba_oil>ubirajara', 'remedy>yacy'], after: 'story.fever' }], marks: ['ubirajara', 'yacy'], settles: true },
        ],
      },
      {
        id: 'nurse',
        from: 'fever',
        steps: [
          { id: 'nurse_cook', goals: [{ did: ['cook'], count: 1, fresh: true }] },
          { id: 'nurse_feed', goals: [{ gave: ['cooked>ubirajara', 'cooked>yacy'], after: 'story.fever' }], marks: ['ubirajara', 'yacy'], settles: true },
          { id: 'nurse_night', goals: [{ dawn: true }] },
          { id: 'nurse_again', goals: [{ gave: ['food>ubirajara', 'food>yacy'], fresh: true }], marks: ['ubirajara', 'yacy'] },
        ],
      },
    ],
  },
  {
    id: 'home',
    routes: [
      {
        id: 'roof',
        closes: 'roof_done',
        steps: [
          { id: 'gather_roof', goals: [{ carry: ['palm_fibre'], count: 3 }, { carry: ['firewood'], count: 3 }], marks: ['island_driftwood'] },
          { id: 'raise_roof', goals: [{ flag: 'story.roof', min: BUILD_STAGES }], marks: ['island_shelter'], settles: true },
          { id: 'seed_pen', goals: [{ flag: 'pen_shell_pen_island', min: 1 }], marks: ['shell_pen_island'] },
          { id: 'first_meal', goals: [{ stamp: 'cook' }], marks: ['island_fire'] },
        ],
      },
      {
        id: 'hearth',
        steps: [
          { id: 'hearth_friends', goals: [{ friends: 'any', feeling: TRUSTS, count: 2 }] },
          { id: 'hearth_meal', goals: [{ gave: ['cooked>anyone'], fresh: true }] },
          { id: 'hearth_rest', goals: [{ did: ['rest'], count: 1, fresh: true }] },
        ],
      },
      {
        id: 'camp',
        steps: [
          { id: 'camp_kit', goals: [{ tools: ['sleeping_mat', 'gourd'] }] },
          { id: 'camp_meal', goals: [{ did: ['cook'], count: 1, fresh: true }] },
          { id: 'camp_night', goals: [{ did: ['make_camp'], count: 1, fresh: true }] },
          { id: 'camp_dawn', goals: [{ dawn: true }] },
        ],
      },
    ],
  },
  {
    id: 'forest',
    routes: [
      {
        id: 'carvings',
        steps: [
          { id: 'carving_first', goals: [{ carvings: 1 }], marks: ['bluff'] },
          { id: 'carving_all', goals: [{ carvings: 4 }], marks: ['bluff'] },
          { id: 'carving_drum', goals: [{ stamp: 'drum' }], marks: ['drum_root'] },
        ],
      },
      {
        id: 'wonders',
        steps: [
          { id: 'wonder_one', goals: [{ wonders: 1 }] },
          { id: 'wonder_three', goals: [{ wonders: 3 }] },
        ],
      },
      {
        id: 'giant',
        steps: [
          { id: 'giant_tackle', goals: [{ anyTool: ['bow', 'hand_line'] }] },
          { id: 'giant_land', goals: [{ flag: 'wonder_giant_fish', min: 1 }], marks: ['fishing_spot_0'], settles: true },
          { id: 'giant_share', goals: [{ gave: ['giant>anyone'], fresh: true }] },
        ],
      },
      {
        // What the snakes know (sim/snakes.ts).
        id: 'serpents',
        steps: [
          { id: 'serpent_first', goals: [{ flag: 'snake.secrets', min: 1 }] },
          { id: 'serpent_three', goals: [{ flag: 'snake.secrets', min: 3 }] },
          { id: 'serpent_mother', goals: [{ flag: 'snake.mother', min: 1 }], marks: ['deep_lake'], settles: true },
        ],
      },
    ],
  },
];

/** Surprises that count as seeing what the forest keeps: the ones a person has to be out there for. */
export const WONDERS: readonly string[] = ['night_glow', 'jaguar_eyes', 'poraque', 'boto_escort', 'macaw_feather', 'curupira', 'stranger', 'samauma_knock', 'giant_fish'];

/** The fever comes this many hours after the crest, unless both towns were ready for it. */
export const FEVER_AFTER_HOURS = 6;
