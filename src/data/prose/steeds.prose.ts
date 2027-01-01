/* What is said about riding tapirs and the giant eagle, taming them, calling them, and leaping from one to the other. */

import type { ProseEntry } from './types';

const line = (id: string, mood: ProseEntry['mood'], text: string): ProseEntry => ({ id, act: 0, beat: 'steeds', mood, text });

const entries: ProseEntry[] = [
  line('toast_tapir_seen', 'hopeful', 'A tapir, big enough to carry you. It is wild, but not afraid. Walk up to it and choose Ride, or climb a tree beside it and leap onto its back.'),
  line('toast_eagle_seen', 'hopeful', 'An uiraçu: a harpy eagle with wings as long as a canoe. It watches you, and does not fly. Walk up to it and choose Ride, if you dare.'),
  line('hint_ride_tapir', 'tense', 'It bolts! Push the way the arrow points to stay on. It calms a little each time you ride it.'),
  line('hint_ride_eagle', 'tense', 'It takes to the air with you! Push the way the arrow points to hold on. If you lose your grip it comes down before you fall.'),
  line('hint_fly', 'hopeful', 'It will go where you ask. {fly}'),
  line('toast_steed_quick', 'calm', 'It keeps ahead of you. Wait until it stops to feed.'),
  line('toast_too_high', 'tense', 'Too high to jump off here. Go lower, or fly over your tapir and leap onto its back.'),
  line('toast_thrown_tapir', 'tense', 'You slide off its back. It has not gone far. Climb on again: it gets used to you.'),
  line('toast_thrown_eagle', 'tense', 'It comes down low and tips you off, then flies back to where it stands. It will let you try again.'),
  line('toast_tapir_tame', 'hopeful', 'It has stopped fighting you. You call it {name}, and from now on it goes where you ask. {how} and it will come to you, wherever you are.'),
  line('toast_eagle_tame', 'hopeful', 'It has stopped fighting you. You call it {name}. {fly} {how} and it will come to you, wherever there is room to land.'),
  line('journal_tapir_tame', 'hopeful', 'A tapir I have ridden until it no longer minds me. I call it {name}. It comes when I whistle.'),
  line('journal_eagle_tame', 'hopeful', 'I have flown. The great eagle lets me sit on its back now, and turns where I lean. I call it {name}. It comes when I whistle.'),
  line('toast_tapir_here', 'hopeful', '{name} pushes out of the leaves and waits for you.'),
  line('toast_eagle_here', 'hopeful', '{name} folds its wings and waits for you.'),
  line('toast_eagle_no_room', 'calm', '{name} circles above, but there is no room to land. Whistle where the ground is open.'),
  line('toast_tapir_no_way', 'calm', '{name} whistles back from far off, but there is no way through to you here. Whistle where the ground is open.'),
  line('toast_whistle_under', 'hopeful', '{name} answers. You are already on its back. Get off, go where you like, and whistle: it will come to you.'),
  line('toast_leapt_tame', 'hopeful', 'You land on {name}\'s back, and it hardly stumbles.'),
  line('toast_leapt_wild', 'tense', 'You land on the tapir\'s back, and it runs! Hold on.'),
  line('journal_leapt', 'hopeful', 'I leapt from high up onto a tapir\'s back, and stayed there. Nobody at home will believe it.'),
  line('hint_swoop', 'hopeful', 'It can take things in its feet. {swoop} and it swoops down on what the ring marks: an animal, a person, or something lying on the ground. The same again lets go.'),
  line('toast_swoop_wild', 'calm', 'It does not trust you enough to hunt for you yet. Ride it until it does.'),
  line('toast_swoop_nothing', 'calm', 'Nothing in the open down there that it could take.'),
  line('toast_swoop_missed', 'calm', 'It could not get at that. Try from somewhere more open.'),
  line('toast_snatched', 'hopeful', 'Got it: {what}. {drop} to let go.'),
  line('toast_let_fall', 'calm', 'Let go: {what}.'),
  line('toast_set_down', 'calm', 'Set down: {what}.'),
  line('toast_dropped_down', 'tense', '{who} hits the ground hard, and will need a moment.'),
  line('talon_cry_1', 'tense', 'No! No! Put me down!'),
  line('talon_cry_2', 'tense', 'It has me! It has me!'),
  line('talon_cry_3', 'tense', 'My feet! Where is the ground?'),
  line('talon_cry_4', 'tense', 'Do not let go! Do NOT let go!'),
  line('talon_lover', 'hopeful', 'You could have just asked!'),
  line('toast_hunt_eagle', 'ominous', 'The great eagle folds up and is still. The forest goes quiet, and stays quiet.'),
  line('toast_hunt_leave_eagle', 'ominous', 'Nobody has a right to these feathers. You leave it where it lies.'),
];

export default entries;
