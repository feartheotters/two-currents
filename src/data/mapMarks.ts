/* ================================================================== */
/*  What is written and drawn on the map. Adding a kind of object to   */
/*  the map is a row in MAP_MARKS.                                     */
/* ================================================================== */

import { BLUFF, ISLAND, PORT } from './places';
import { REGIONS } from './regions';
import type { ObjectType } from '../sim/types';

/** Names painted on the map. `big` ones show at every zoom. One with a `flag` is written once that has been set: a place has to be found first. */
export const MAP_LABELS: ReadonlyArray<{ text: string; x: number; z: number; big?: boolean; flag?: string }> = [
  { text: 'Itá-Mirim', x: BLUFF.x, z: BLUFF.z - 34, big: true },
  { text: 'Igapó-Açu', x: PORT.x, z: PORT.z - 22, big: true },
  { text: 'Great Samaúma', x: ISLAND.x, z: ISLAND.z - 22, big: true },
  { text: 'Old causeway', x: -128, z: 30 },
  { text: 'Ridge trail', x: 20, z: -152 },
  { text: 'Gravel ford', x: 112, z: 128 },
  { text: 'Portage flats', x: 0, z: 136 },
  { text: 'Blackwater', x: 10, z: 262 },
  ...REGIONS.map(({ id, title, x, z }) => ({ text: title, x, z: z - 20, big: true, flag: `found_${id}` })),
];

export interface MapMark {
  type: ObjectType;
  /** One character drawn on the map. */
  glyph: string;
  label: string;
  color: string;
}

/** Kinds of thing that are drawn once the ground they stand on has been walked. */
export const MAP_MARKS: readonly MapMark[] = [
  { type: 'hearth', glyph: '♨', label: 'Fire to rest by', color: '#b3401f' },
  { type: 'canoe', glyph: '⛵', label: 'Canoe', color: '#2c4c57' },
  { type: 'flood_marker', glyph: '≈', label: 'Flood marker', color: '#2c4c57' },
  { type: 'post', glyph: '·', label: 'Post for signs', color: '#4a3423' },
  { type: 'fishing_spot', glyph: '∝', label: 'Fishing stake', color: '#1f4a5a' },
  { type: 'shell_bed', glyph: '◗', label: 'Mussel bed', color: '#1f4a5a' },
  { type: 'shell_pen', glyph: '⊚', label: 'Mussel pen', color: '#1f4a5a' },
  { type: 'clay_bank', glyph: '▱', label: 'Clay bank', color: '#7a4a2a' },
  { type: 'aruma', glyph: '⫴', label: 'Arumã cane, for baskets', color: '#3f5a26' },
  { type: 'kiln', glyph: '◒', label: 'Kiln', color: '#7a4a2a' },
  { type: 'copaiba', glyph: '◊', label: 'Copaíba tree, for oil', color: '#3f5a26' },
];

/** Stands for the pin in the key, which is drawn and not written. */
export const GOAL_PIN = 'pin';

export const MAP_LEGEND: ReadonlyArray<{ glyph: string; label: string }> = [
  { glyph: '▲', label: 'You' },
  { glyph: '⚑', label: 'Your mark. Tap the map to set it, tap it again to lift it' },
  { glyph: '◆', label: 'A sign left or read' },
  { glyph: '?', label: 'Where they were last seen' },
  { glyph: GOAL_PIN, label: 'Where your goal is. The dotted line leads to it; an arrow on the edge means it is farther that way' },
  ...MAP_MARKS.map(({ glyph, label }) => ({ glyph, label })),
  { glyph: '◎', label: 'A hearth you have stood at. Choose Travel at any fire to go there' },
  { glyph: '╌', label: 'Trail. Orange is wading, red is cut by water' },
  { glyph: '▒', label: 'Ground the flood will still take' },
];
