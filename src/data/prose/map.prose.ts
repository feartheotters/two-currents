/* The map: finding it, and the words on it. */

import type { ProseEntry } from './types';

const note = (id: string, text: string): ProseEntry => ({ id, act: 0, beat: 'map', mood: 'calm', text });

const entries: ProseEntry[] = [
  note('hint_map', 'Someone has left a roll of bark cloth hanging on a stake close by. Take it before you set out.'),
  note('toast_map_found', 'A map, painted on bark cloth: both towns, the causeway, the ridge and the island. It will fill in as you walk.'),
  note('journal_map_found', 'I took the bark-cloth map from the stake. The paint is old, but the rivers are where they should be. I will mark it as I go.'),
  note('toast_pin_set', 'Marked on the map.'),
  note('toast_pin_cleared', 'Mark taken off the map.'),
];

export default entries;
