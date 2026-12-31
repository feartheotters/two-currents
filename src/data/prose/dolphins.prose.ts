/* What is said about riding dolphins, taming them, and calling them. */

import type { ProseEntry } from './types';

const line = (id: string, mood: ProseEntry['mood'], text: string): ProseEntry => ({ id, act: 0, beat: 'dolphins', mood, text });

const entries: ProseEntry[] = [
  line('hint_ride', 'tense', 'It is wild! Push the way the arrow points to keep hold.'),
  line('toast_thrown_wild', 'tense', 'It throws you off! It has not gone far. Take hold again: it gets used to you a little each time.'),
  line('toast_thrown', 'tense', 'You lose your hold. It waits a little way off, watching you.'),
  line('toast_dolphin_quick', 'calm', 'It keeps ahead of you. Wait for it to come round again.'),
  line('toast_dolphin_closer', 'calm', 'Too far to reach from the canoe. Paddle closer.'),
  line('toast_dolphin_tame', 'hopeful', 'It has stopped fighting you. You call it {name}, and from now on it goes where you ask. {how} near its river and it will come.'),
  line('journal_dolphin_tame', 'hopeful', 'A dolphin I have ridden until it no longer minds me. I call it {name}. When I whistle by the water where it lives, it comes.'),
  line('toast_dolphin_here', 'hopeful', '{name} comes up beside you.'),
  line('toast_whistle_nobody', 'calm', 'You whistle across the water. Nothing answers: no dolphin knows you well enough yet.'),
  line('toast_whistle_dry', 'calm', 'No dolphin could hear that. Whistle in the river, or right beside deep water.'),
  line('toast_whistle_cut_off', 'calm', '{name} cannot get to this water. Whistle where the river it lives in runs.'),
  line('toast_whistle_busy', 'calm', '{name} does not come. It is with someone else, or keeping away.'),
];

export default entries;
