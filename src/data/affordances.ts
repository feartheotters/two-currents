/* ================================================================== */
/*  Affordance table. To add an action, add a row here and, if it      */
/*  does something new, register an interaction handler for it.        */
/*  Order here is the order on the wheel.                              */
/* ================================================================== */

import type { AffordanceDef } from '../sim/affordances';

export const AFFORDANCE_TABLE: readonly AffordanceDef[] = [
  { id: 'greet', label: 'Greet', glyph: '☀', targets: ['npc'], interaction: 'greet', range: 2.6 },
  { id: 'chat', label: 'Chat', glyph: '❝', targets: ['npc'], rule: { relationshipMin: -30 }, interaction: 'chat', range: 2.2 },
  { id: 'ask', label: 'Ask', glyph: '?', targets: ['npc'], rule: { relationshipMin: -30 }, interaction: 'ask', range: 2.2 },
  { id: 'give', label: 'Give', glyph: '♥', targets: ['npc'], rule: { anyItem: true }, interaction: 'give', ask: 'item', range: 2 },
  { id: 'barter', label: 'Trade', glyph: '⇄', targets: ['npc'], rule: { trades: true, anyItem: true }, interaction: 'barter', ask: 'item', range: 2.2 },
  { id: 'barter_refused', label: 'Trade', glyph: '⇄', targets: ['npc'], rule: { trades: false, anyItem: true }, interaction: 'barter', range: 2.2 },
  { id: 'favour', label: 'Favour', glyph: '✦', targets: ['npc'], rule: { resident: true, relationshipMin: -30 }, interaction: 'favour', range: 2.2 },
  { id: 'read_sign', label: 'Read Sign', glyph: '◆', targets: ['post', 'doorframe'], rule: { clue: 'unread' }, interaction: 'read_sign' },
  { id: 'leave_clue', label: 'Leave Clue', glyph: '✎', targets: ['post', 'doorframe'], rule: { clue: 'free' }, interaction: 'leave_clue', ask: 'meaning' },
  { id: 'enter', label: 'Enter', glyph: '⌂', targets: ['doorframe'], interaction: 'enter' },
  { id: 'rest', label: 'Rest', glyph: '☾', targets: ['hammock', 'hearth', 'platform', 'seat'], interaction: 'rest' },
  { id: 'eat', label: 'Eat', glyph: '◉', targets: ['hearth'], rule: { anyItem: true, tired: true }, interaction: 'eat', ask: 'item' },
  { id: 'forage', label: 'Forage', glyph: '❦', targets: ['acai', 'cacao', 'peach_palm', 'manioc'], interaction: 'forage' },
  { id: 'board', label: 'Board', glyph: '⛵', targets: ['canoe'], rule: { aboard: false, afloat: true }, interaction: 'board', range: 5.5 },
  { id: 'land', label: 'Land', glyph: '⚓', targets: ['canoe'], rule: { aboard: true }, interaction: 'land', range: 99 },
  /* The river. */
  { id: 'cast', label: 'Fish', glyph: '∝', targets: ['fishing_spot'], rule: { fishingHere: false }, interaction: 'cast', range: 3 },
  { id: 'strike', label: 'Strike!', glyph: '!', targets: ['fishing_spot'], rule: { fishingHere: true }, interaction: 'strike', range: 4 },
  { id: 'gather_shellfish', label: 'Gather mussels', glyph: '◗', targets: ['shell_bed'], interaction: 'gather_shellfish' },
  { id: 'seed_pen', label: 'Seed the pen', glyph: '⊚', targets: ['shell_pen'], rule: { noTargetFlag: 'pen' }, interaction: 'seed_pen' },
  { id: 'gather_pen', label: 'Gather the pen', glyph: '⊚', targets: ['shell_pen'], rule: { targetFlag: 'pen' }, interaction: 'gather_pen' },
  { id: 'dig_clay', label: 'Dig clay', glyph: '▱', targets: ['clay_bank'], interaction: 'dig_clay' },
  /* The forest. */
  { id: 'cut_fibre', label: 'Cut fibre', glyph: '≋', targets: ['acai', 'peach_palm'], interaction: 'cut_fibre' },
  { id: 'tap_copaiba', label: 'Tap for oil', glyph: '◊', targets: ['copaiba'], interaction: 'tap_copaiba' },
  { id: 'drum', label: 'Drum on the root', glyph: '♪', targets: ['drum_root'], interaction: 'drum' },
  /* House and yard. */
  { id: 'cook', label: 'Cook', glyph: '♨', targets: ['hearth', 'cook_set'], interaction: 'cook', ask: 'item' },
  { id: 'feed_fire', label: 'Feed the fire', glyph: '✹', targets: ['hearth'], rule: { hasItem: 'firewood' }, interaction: 'feed_fire' },
  { id: 'drink', label: 'Drink', glyph: '◡', targets: ['jar'], interaction: 'drink' },
  { id: 'take_firewood', label: 'Take firewood', glyph: '≡', targets: ['firewood', 'driftwood'], interaction: 'take_firewood' },
  { id: 'pound', label: 'Pound', glyph: '⊥', targets: ['mortar'], interaction: 'pound', ask: 'item' },
  { id: 'take_from_basket', label: 'Take from it', glyph: '◒', targets: ['basket'], interaction: 'take_from_basket' },
  { id: 'take_bait', label: 'Take bait', glyph: '∿', targets: ['fish_basket'], interaction: 'take_bait' },
  { id: 'hang_fish', label: 'Hang fish to dry', glyph: '∝', targets: ['drying'], rule: { noTargetFlag: 'drying' }, interaction: 'hang_fish', ask: 'item' },
  { id: 'take_dried', label: 'Take the dried fish', glyph: '∝', targets: ['drying'], rule: { targetFlag: 'drying' }, interaction: 'take_dried' },
  { id: 'take_mat', label: 'Take a mat', glyph: '▭', targets: ['mats'], rule: { lacksTool: 'sleeping_mat' }, interaction: 'take_mat' },
  { id: 'sit_on_mats', label: 'Rest', glyph: '☾', targets: ['mats'], rule: { hasTool: 'sleeping_mat' }, interaction: 'rest' },
  { id: 'take_paddle', label: 'Take a paddle', glyph: '⟋', targets: ['paddles'], rule: { lacksTool: 'paddle' }, interaction: 'take_paddle' },
  { id: 'take_bow', label: 'Take the bow', glyph: '⌒', targets: ['bow_rack'], rule: { lacksTool: 'bow' }, interaction: 'take_bow' },
  { id: 'take_gourd', label: 'Take a gourd', glyph: '◔', targets: ['gourds'], rule: { lacksTool: 'gourd' }, interaction: 'take_gourd' },
  { id: 'take_net', label: 'Take a net', glyph: '#', targets: ['net_frame'], rule: { lacksTool: 'cast_net' }, interaction: 'take_net' },
  { id: 'look_bow', label: 'Look', glyph: '◌', targets: ['bow_rack'], rule: { hasTool: 'bow' }, interaction: 'look' },
  { id: 'look_net', label: 'Look', glyph: '◌', targets: ['net_frame'], rule: { hasTool: 'cast_net' }, interaction: 'look' },
  { id: 'look_paddles', label: 'Look', glyph: '◌', targets: ['paddles'], rule: { hasTool: 'paddle' }, interaction: 'look' },
  { id: 'look_gourds', label: 'Look', glyph: '◌', targets: ['gourds'], rule: { hasTool: 'gourd' }, interaction: 'look' },
  { id: 'take_herbs', label: 'Take herbs', glyph: '❦', targets: ['herbs'], interaction: 'take_herbs' },
  { id: 'take_pot', label: 'Take a pot', glyph: '◡', targets: ['pots'], interaction: 'take_pot' },
  { id: 'trade', label: 'Trade', glyph: '⇄', targets: ['trade_mat'], interaction: 'trade', ask: 'item' },
  { id: 'weave', label: 'Weave', glyph: '#', targets: ['loom'], interaction: 'weave' },
  { id: 'fire_pot', label: 'Fire a pot', glyph: '♨', targets: ['kiln'], interaction: 'fire_pot' },
  { id: 'help_hull', label: 'Work on the hull', glyph: '⚒', targets: ['hull'], interaction: 'help_hull' },
  { id: 'read_carving', label: 'Read the carving', glyph: '◈', targets: ['carved_post'], interaction: 'read_carving' },
  /* The story after the flood. */
  { id: 'build_shelter', label: 'Raise the shelter', glyph: '⌂', targets: ['shelter_site'], rule: { story: 'raise_roof' }, interaction: 'build_shelter' },
  { id: 'rest_shelter', label: 'Rest under your roof', glyph: '☾', targets: ['shelter_site'], rule: { flagMin: ['story.roof', 3] }, interaction: 'rest' },
  { id: 'look_shelter', label: 'Look', glyph: '◌', targets: ['shelter_site'], rule: { flagMax: ['story.roof', 2], notStory: 'raise_roof' }, interaction: 'look' },
  { id: 'build_weir', label: 'Build the weir', glyph: '#', targets: ['weir_site'], rule: { story: 'build_weir' }, interaction: 'build_weir' },
  { id: 'empty_weir', label: 'Empty the weir', glyph: '∝', targets: ['weir_site'], rule: { flagMin: ['story.weir', 3] }, interaction: 'empty_weir' },
  { id: 'look_weir', label: 'Look', glyph: '◌', targets: ['weir_site'], rule: { flagMax: ['story.weir', 2], notStory: 'build_weir' }, interaction: 'look' },
  { id: 'lay_feast', label: 'Lay the feast', glyph: '❦', targets: ['feast_site'], rule: { story: 'lay_feast' }, interaction: 'lay_feast' },
  { id: 'look_feast', label: 'Look', glyph: '◌', targets: ['feast_site'], rule: { notStory: 'lay_feast' }, interaction: 'look' },
  /* From the pack. */
  { id: 'eat_here', label: 'Eat', glyph: '◉', targets: ['self'], interaction: 'eat_here', ask: 'item' },
  { id: 'drink_gourd', label: 'Drink from the gourd', glyph: '◔', targets: ['self'], rule: { hasTool: 'gourd' }, interaction: 'drink_gourd' },
  { id: 'make_camp', label: 'Unroll the mat and rest', glyph: '☾', targets: ['self'], rule: { hasTool: 'sleeping_mat' }, interaction: 'make_camp' },
  { id: 'take_map', label: 'Take the map', glyph: '▤', targets: ['map_roll'], rule: { lacksTool: 'bark_map' }, interaction: 'take_map' },
  { id: 'read_flood', label: 'Read Marks', glyph: '≈', targets: ['flood_marker'], interaction: 'read_flood' },
];
