/* What is said when it comes to blows, and what the world says about it. */

import type { ProseEntry } from './types';

const line = (id: string, mood: ProseEntry['mood'], text: string): ProseEntry => ({ id, act: 0, beat: 'fight', mood, text });

const entries: ProseEntry[] = [
  line('fight_roused_1', 'tense', 'You would raise a hand to me? Then stand and be answered!'),
  line('fight_roused_2', 'tense', 'Have you lost your mind, {name}? Come on, then!'),
  line('fight_roused_3', 'tense', 'You will be sorry for that one.'),
  line('fight_roused_4', 'tense', 'So that is how it is. Good.'),
  line('fight_help_1', 'tense', 'Get away from them, {name}!'),
  line('fight_help_2', 'tense', 'Not while I am standing here!'),
  line('fight_rose_1', 'wistful', 'Enough. Whatever you wanted from me, you will not get it like that.'),
  line('fight_rose_2', 'tense', 'I will live. I will also remember.'),
  line('toast_fight_trust', 'ominous', 'Word of this will go round the town. Trust falls.'),
  line('toast_fight_won', 'tense', '{who} goes down, hurt but breathing. Give them time to get up.'),
  line('toast_fight_beaten', 'ominous', 'You go down. They stand over you a moment, then let you be.'),
  line('toast_hunt_down', 'calm', 'The {animal} is down. Go close to dress it.'),
  line('toast_hunt_boto', 'ominous', 'The boto rolls over and is still. The old people say they are someone\'s kin.'),
  line('toast_hunt_leave_boto', 'ominous', 'Nobody eats boto. You leave it to the river.'),
  line('toast_hunt_dressed', 'calm', 'You take what can be used, and leave the rest to the forest.'),
  line('toast_no_remedy', 'calm', 'You need herbs, copaíba oil or a remedy for that.'),
  line('toast_tended', 'hopeful', 'You clean the wounds and bind them. That is better.'),
  line('hint_weapon', 'calm', 'It is in your hand. {how}'),
  line('look_weapon_rack', 'calm', 'Clubs, axes, spears, darts. Kept oiled, and mostly kept here. Take one and people will see you carrying it.'),
];

export default entries;
