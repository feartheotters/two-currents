/* What is said about the snakes, and what they say. What they tell is always true. */

import type { ProseEntry } from './types';

const line = (id: string, mood: ProseEntry['mood'], text: string): ProseEntry => ({ id, act: 0, beat: 'snakes', mood, text });

const entries: ProseEntry[] = [
  /* Boa constrictor. */
  line('watch_boa', 'tense', 'A boa, with her tail round the bough and her head hanging. She waits for something to walk under her, and lets go. Stand back, and she may have other things to say.'),
  line('toast_boa_above', 'tense', 'Look up! A boa is letting herself down from the bough. Do not stop under her.'),
  line('toast_boa_drops', 'tense', 'She lets go!'),
  line('toast_boa_misses', 'hopeful', 'The boa hits the leaves beside you with a thump, and makes off.'),
  line('toast_boa_holds', 'tense', 'She has you in her coils! Fight free of them!'),
  line('journal_boa', 'tense', 'A boa fell on me out of a tree. Each time I breathed out she held tighter. I look up now, where a bough crosses the path.'),
  /* Green anaconda. */
  line('watch_anaconda', 'tense', 'An anaconda. On land she is heavy and slow. In the water you see a head, and not the rest of her. Nobody swims here while she does.'),
  line('toast_anaconda_water', 'tense', 'Something very long is swimming toward you. Get out of the water!'),
  line('toast_anaconda_bank', 'tense', 'The anaconda lifts her head and hisses. Step back!'),
  line('toast_anaconda_leaves', 'calm', 'The anaconda sinks, and the water closes over her.'),
  line('toast_anaconda_holds', 'tense', 'The anaconda throws her coils round you! Fight free of them!'),
  line('journal_anaconda', 'tense', 'An anaconda had me in the shallows. I have never been held like that. I go by canoe where she swims.'),
  /* Lancehead. */
  line('watch_viper', 'tense', 'A lancehead, the colour of the leaves it lies in. By day it will not move until you tread on it. By night it hunts. If its tail buzzes, stop where you are.'),
  line('toast_viper_warns', 'tense', 'Dry leaves buzz by your feet. A lancehead! Stand still, or back away.'),
  line('toast_viper_bites', 'tense', 'It strikes! The venom burns up your leg. A remedy, herbs or copaíba oil will stop it.'),
  line('journal_viper', 'tense', 'A lancehead bit me. It had warned me first, with its tail in the leaves. I walk slower in the litter now, and carry a remedy.'),
  /* Coral snake. */
  line('watch_coral', 'calm', 'Red, black, yellow. It is small and it is afraid of you, and nothing else in the litter has such venom. It hides its head and holds up its tail so that you will look at the wrong end.'),
  line('toast_coral_shows', 'tense', 'A coral snake hides its head and waves its tail at you. Keep your feet away from it.'),
  line('toast_coral_bites', 'tense', 'You trod on it, and it bit. There is hardly any pain, and that is the bad sign. You need a remedy, herbs or copaíba oil.'),
  line('journal_coral', 'tense', 'I trod on a coral snake and it bit me. It was only frightened. I should have looked.'),
  line('toast_hunt_leave_coral', 'calm', 'There is nothing on it to eat. You leave it in the leaves.'),
  /* Held. */
  line('toast_snake_thrown', 'hopeful', 'You drag the coils off you. It lets go, and is gone.'),
  line('toast_snake_lets_go', 'calm', 'The coils go slack. You are too big to swallow, and it has found that out.'),

  /* Listening. */
  line('snake_listening', 'calm', 'You stand still and listen.'),
  line('snake_moved', 'calm', 'You moved, and it has stopped.'),
  line('snake_too_near', 'tense', 'Not from here. Step back first.'),
  line('snake_done', 'calm', 'It has said all that it will say for now.'),
  line('snake_feud', 'ominous', 'It looks at you and says nothing. They know about the one you killed.'),
  line('snake_silent_boa', 'calm', 'Her tongue goes in and out. If that was a word, it was not for you.'),
  line('snake_silent_anaconda', 'calm', 'She breathes out over the water, once. That is all.'),
  line('snake_silent_viper', 'calm', 'It watches you, and says nothing. That is better than the other thing.'),
  line('snake_silent_coral', 'calm', 'It hides its head deeper. Not today.'),
  /* What they tell. */
  line('snake_cache', 'hopeful', '“Somebody hid a thing and did not come back. {item}. To the {way}, {far} paces, on the ground. I have slept on it.”'),
  line('snake_cache_pin', 'hopeful', '“Somebody hid a thing and did not come back. {item}. To the {way}, {far} paces, on the ground. I have slept on it.” You mark the place on your map.'),
  line('snake_liar', 'ominous', '“I lie still over the paths, and I hear them all. {who} does not tell you the truth. Say that I said so.” {who} will answer you plainly now.'),
  line('snake_likes', 'calm', '“People talk, and do not look to see who is lying near. {who} wants {things}, and is too proud to ask.”'),
  line('snake_river', 'ominous', '“I feel the water through my belly. It will stand highest on day {day}, at {hour}. {left} hours. Be where you mean to be by then.”'),
  line('snake_place', 'hopeful', '“I have been all round the world by water. To the {way} is {where}. You have never been there, and you should go.”'),
  line('snake_place_pin', 'hopeful', '“I have been all round the world by water. To the {way} is {where}. You have never been there, and you should go.” You mark it on your map.'),
  line('snake_heart', 'tender', '“I lie with my ear on the ground. {partner} is near {where}. I know the step. It is the step of somebody who is thinking about you.”'),
  line('snake_fever', 'ominous', '“When the water goes down, sickness comes up out of the mud. I have seen it each time. Have remedy standing ready in both towns before then.”'),
  line('snake_lore_1', 'calm', '“You ask how I walk with no feet. I ask how you hear with your feet in the air.”'),
  line('snake_lore_2', 'calm', '“I have taken off my whole skin eleven times. You should try it. You would forgive more people.”'),
  line('snake_lore_3', 'calm', '“The jaguar is loud about what she kills. Ask yourself who is quiet.”'),
  line('snake_mother', 'hopeful', '“I was the canoe. Your people sat in me, all of them, in a row, and I carried them up from the lake of milk at the mouth of the river. At one bend some got out, and at the next bend the others. That is all the difference there is between your two towns. Go and tell them.” After this every snake knows you.'),
];

export default entries;
