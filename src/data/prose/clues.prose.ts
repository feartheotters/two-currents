/* Trail signs: how each one looks, and the lines around reading it. */

import type { ProseEntry } from './types';

const entries: ProseEntry[] = [
  /* ---------------------------- Leaving one ------------------------ */
  { id: 'clue_leave_by_water', act: 0, beat: 'clue', mood: 'calm', text: 'I go by water' },
  { id: 'clue_leave_by_ridge', act: 0, beat: 'clue', mood: 'calm', text: 'I keep to the high ground' },
  { id: 'clue_leave_wait_samauma', act: 0, beat: 'clue', mood: 'tender', text: 'I will wait at the samaúma' },

  /* ---------------------------- Finding one ------------------------ */
  { id: 'clue_found_intro', act: 2, beat: 'clue', mood: 'hopeful', text: 'Something here was made by a hand you know. {partner} left a sign.' },
  { id: 'clue_desc_buriti_knot_by_water', act: 2, beat: 'clue', mood: 'calm', text: 'A length of buriti cord tied to a low branch: two knots, drawn tight against each other.' },
  { id: 'clue_desc_buriti_knot_by_ridge', act: 2, beat: 'clue', mood: 'calm', text: 'A length of buriti cord tied to a low branch: three knots, a finger\'s width between each.' },
  { id: 'clue_desc_buriti_knot_wait_samauma', act: 2, beat: 'clue', mood: 'calm', text: 'A length of buriti cord tied to a low branch, ending in a loop left deliberately open.' },
  { id: 'clue_desc_painted_potsherd_by_water', act: 2, beat: 'clue', mood: 'calm', text: 'A potsherd wedged in a root-fork, painted with rows of rolling wave-lines.' },
  { id: 'clue_desc_painted_potsherd_by_ridge', act: 2, beat: 'clue', mood: 'calm', text: 'A potsherd wedged in a root-fork, painted with stepped lines climbing like a ridge.' },
  { id: 'clue_desc_painted_potsherd_wait_samauma', act: 2, beat: 'clue', mood: 'calm', text: 'A potsherd wedged in a root-fork, painted with a small squatting frog.' },
  { id: 'clue_desc_bark_spiral_by_water', act: 2, beat: 'clue', mood: 'calm', text: 'A spiral cut fresh into the bark, winding against the sun\'s path.' },
  { id: 'clue_desc_bark_spiral_by_ridge', act: 2, beat: 'clue', mood: 'calm', text: 'A spiral cut fresh into the bark, winding with the sun\'s path.' },
  { id: 'clue_desc_bark_spiral_wait_samauma', act: 2, beat: 'clue', mood: 'calm', text: 'Two spirals cut fresh into the bark, one inside the other.' },

  /* ---------------------------- Reading one ------------------------ */
  { id: 'clue_guess_by_water', act: 2, beat: 'clue', mood: 'calm', text: '{partner} is travelling by the water roads' },
  { id: 'clue_guess_by_ridge', act: 2, beat: 'clue', mood: 'calm', text: '{partner} is keeping to the high ground' },
  { id: 'clue_guess_wait_samauma', act: 2, beat: 'clue', mood: 'calm', text: '{partner} will wait at the samaúma' },
  { id: 'clue_read_right', act: 2, beat: 'clue', mood: 'tender', text: 'Yes. You can almost see the hands that made it. The path between you feels shorter.' },
  { id: 'clue_read_wrong', act: 2, beat: 'clue', mood: 'wistful', text: 'You turn it over and over, and choose. But as you walk on, doubt walks with you. The sign does not sit right in your memory.' },
];

export default entries;
