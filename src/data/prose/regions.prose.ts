/* The places beyond the first valley: what you see when you first come to each. A new place needs a line called found_<its id>. */

import type { ProseEntry, ProseMood } from './types';

const line = (id: string, mood: ProseMood, text: string): ProseEntry => ({ id, act: 2, beat: 'found', mood, text });

const entries: ProseEntry[] = [
  line('found_carved_rock', 'hopeful', 'The Painted Rock. It stands out of the forest like the back of some great animal, and red hands and deer and dancing people run along its foot. The easy way up is from the east.'),
  line('found_earthworks', 'wistful', 'The ground drops away into a ditch, and rises, and drops again: a square as wide as a town, with a ring inside it. Somebody dug this, basket by basket, before anyone your grandmother could name.'),
  line('found_deep_lake', 'calm', 'The Deep Lake. A bend the river left behind, black and still and deeper than any pole. Something very large rolls at the surface, breathes, and is gone.'),
  line('found_cove', 'tender', 'The still cove. High ground on both sides, a beach, and water with no current in it. You catch yourself working out where a house would stand.'),
  line('found_salt_pans', 'calm', 'The salt pans. Nothing grows here. The old ones burned water plants to ash and washed the salt from it, and the ground has been white ever since.'),
  line('found_healers_grove', 'hopeful', 'Someone planted this. Copaíba in a ring, cacao inside the ring, and one longhouse with nobody in it. The healers’ grove: medicine for whoever has the sense to ask the trees politely.'),
  line('found_old_mounds', 'wistful', 'The old mounds, higher than any flood has ever come. A whole people lived up here once. The fruit trees they planted are still bearing.'),
  line('found_white_sands', 'calm', 'The forest thins, and shrinks, and lets in the sky. White sand, soft as ash, and in the middle of it a pool as black as an eye.'),
  line('found_turtle_beach', 'hopeful', 'The turtle beach. Wide tracks go up from the water and down again, dozens of them. Some nights, they say, you could cross the sand on their backs.'),
  line('went_round', 'wistful', 'You know this ground. You set out from it one way, never once turned back, and have come to it from the other. The world is round, then, like a gourd, and home is on the far side of everything.'),
  line('look_cold_fire', 'calm', 'Cold ash and old charcoal. Nobody has sat here for a long time. An armful of firewood would wake it.'),
];

export default entries;
