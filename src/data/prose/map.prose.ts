/* The map: finding it, and the words on it. */

import type { ProseEntry } from './types';

const note = (id: string, text: string): ProseEntry => ({ id, act: 0, beat: 'map', mood: 'calm', text });

const entries: ProseEntry[] = [
  note('hint_map', 'Someone has left a roll of bark cloth hanging on a stake close by. Take it before you set out.'),
  note('toast_map_found', 'A map, painted on bark cloth: both towns, the causeway, the ridge and the island. It will fill in as you walk.'),
  note('journal_map_found', 'I took the bark-cloth map from the stake. The paint is old, but the rivers are where they should be. I will mark it as I go.'),
  note('toast_pin_set', 'Marked on the map.'),
  note('toast_pin_cleared', 'Mark taken off the map.'),
  note('hint_hearth_first', 'You will know this hearth again. Once you have stood at another, you can travel between them in a moment.'),
  note('hint_hearth_second', '{hearth}. You now know two hearths. Choose Travel at either fire to be at the other.'),
  note('toast_hearth_known', 'You can now travel here from any hearth: {hearth}.'),
  note('toast_hearth_arrived', '{hearth}.'),
  note('toast_hearth_unknown', 'You have yet to stand at that hearth.'),
  note('toast_hearth_feet', 'You have to be on your feet beside the fire.'),
  note('toast_hearth_danger', 'Not with danger this close.'),
  note('toast_hearth_flooded', 'The river is over that hearth. Wait for it to fall.'),
];

export default entries;
