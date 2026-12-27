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
  { id: 'read_sign', label: 'Read Sign', glyph: '◆', targets: ['post', 'doorframe'], rule: { clue: 'unread' }, interaction: 'read_sign' },
  { id: 'leave_clue', label: 'Leave Clue', glyph: '✎', targets: ['post', 'doorframe'], rule: { clue: 'free' }, interaction: 'leave_clue', ask: 'meaning' },
  { id: 'enter', label: 'Enter', glyph: '⌂', targets: ['doorframe'], interaction: 'enter' },
  { id: 'rest', label: 'Rest', glyph: '☾', targets: ['hammock', 'hearth'], interaction: 'rest' },
  { id: 'eat', label: 'Eat', glyph: '◉', targets: ['hearth'], rule: { anyItem: true, tired: true }, interaction: 'eat', ask: 'item' },
  { id: 'forage', label: 'Forage', glyph: '❦', targets: ['acai', 'cacao', 'peach_palm', 'manioc'], interaction: 'forage' },
  { id: 'board', label: 'Board', glyph: '⛵', targets: ['canoe'], rule: { aboard: false, afloat: true }, interaction: 'board', range: 5.5 },
  { id: 'land', label: 'Land', glyph: '⚓', targets: ['canoe'], rule: { aboard: true }, interaction: 'land', range: 99 },
  { id: 'take_map', label: 'Take the map', glyph: '▤', targets: ['map_roll'], rule: { lacksTool: 'bark_map' }, interaction: 'take_map' },
  { id: 'read_flood', label: 'Read Marks', glyph: '≈', targets: ['flood_marker'], interaction: 'read_flood' },
];
