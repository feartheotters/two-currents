/* Surprises: what the forest and the river do when nobody has asked them to. */

import type { ProseEntry, ProseMood } from './types';

const line = (id: string, mood: ProseMood, text: string): ProseEntry => ({ id, act: 2, beat: 'surprise', mood, text });

const entries: ProseEntry[] = [
  line('wonder_night_glow', 'tender', 'Away from the fires, the forest floor is alight. Every fallen branch is edged in cold green, as if the stars had come down to lie on the leaf litter. You stand in it for a long moment.'),
  line('wonder_jaguar_eyes', 'tense', 'Two green coins hang in the dark at the height of your waist, and do not blink. She is only looking. You keep your face toward her until the coins go out.'),
  line('wonder_jaguar_took', 'tense', 'Two green coins in the dark, and then a weight gone from your pack: {item}, taken so neatly you never felt it. Next time you carry fresh fish at night, you will sleep by a fed fire.'),
  line('wonder_poraque', 'tense', 'Something in the brown water strikes your leg like a thrown stone made of lightning. The poraquê. You get out shaking, and remember what the old ones say: in flooded forest, shuffle your feet.'),
  line('wonder_boto_escort', 'hopeful', 'A breath beside the canoe, and another. Pink backs roll in the last of the light, three of them, keeping pace. When they turn, all together, they turn toward the island.'),
  line('wonder_macaw_feather', 'hopeful', 'The macaws leave the samaúma all at once, a red shout going up into the morning. One long tail feather comes down after them, turning, and lands at your feet.'),
  line('wonder_rain', 'ominous', 'The light goes yellow, then grey. The first drops hit the leaves like thrown gravel, and then the afternoon rain of the flood season is on you all at once. A roof would be a kindness.'),
  line('wonder_samauma_knock', 'wistful', 'You beat the root at the dead of night. When the sound has died, three knocks come back, slow and clear, from inside the tree.'),
  line('wonder_giant_fish', 'hopeful', 'The line burns through your palms and then, somehow, it is on the bank beside you: a pirarucu as long as you are tall, armoured in scales the size of your hand, each one edged in red. It will feed a longhouse.'),
  line('wonder_curupira_gift', 'tender', 'You set down what you can best spare: {item}. When you look back from the turn of the trail the stump is bare, and your legs feel as if you had slept a night.'),
  line('wonder_curupira_followed', 'wistful', 'You follow the tracks for an hour, sure of your way, and come out of the trees exactly where you went in. Somewhere behind you, someone small is laughing.'),
  line('wonder_stranger_hat', 'hopeful', 'He laughs, tips the hat, and for a breath you see the hole in the crown of his head. Then he walks down the pier and steps off the end without a splash. Out in the dark, a dolphin blows.'),
  line('wonder_stranger_followed', 'wistful', 'You wake on the bank at first light, wet to the neck and tired to the bone. But you remember what he showed you, out there in the black water: where {partner} is, right now.'),

  line('curupira_1', 'tense', 'The trail is soft here, and there are tracks in it: small bare feet, a child\'s, pressed deep. They are walking toward you. They are also, you see when you kneel, walking away. The heels are in front.'),
  line('curupira_2', 'tense', 'Everyone knows whose feet are put on backwards. He keeps the forest, and he does not care for people who take from it and leave nothing. A stump stands beside the trail, flat as a table.'),
  line('curupira_choice_gift', 'calm', 'Leave something on the stump.'),
  line('curupira_choice_follow', 'calm', 'Follow the tracks.'),
  line('curupira_choice_leave', 'calm', 'Walk on, and do not look back.'),
  line('curupira_gift', 'tender', 'You choose something from your pack and set it on the stump with both hands, the way you would hand it to an elder.'),
  line('curupira_followed', 'ominous', 'The tracks are clear. You tell yourself you are only curious.'),
  line('curupira_left', 'calm', 'You step over the tracks without touching them and keep to the trail. The back of your neck prickles for a long way.'),

  line('urn_1', 'ominous', 'The digging stick stops against something that rings. Not stone. You clear the clay away with your hands, and a painted shoulder comes out of the bank: an urn, old beyond counting, its lid sealed with resin.'),
  line('urn_2', 'wistful', 'The flood has cut the bank back to where someone was laid to rest, long before there were two towns to quarrel. Through a crack in the lid, something green catches the light.'),
  line('urn_choice_cover', 'calm', 'Pack the clay back over it, and say the words.'),
  line('urn_choice_take', 'calm', 'Reach in for the greenstone.'),
  line('urn_covered', 'tender', 'You cover the urn, and press the clay down, and say what is said over the dead of either town. It is the same in both. Somebody should know that.'),
  line('urn_took', 'wistful', 'The bead is cold and very smooth. It would buy a great deal. You close the lid as well as you can, and it sits heavy in your pack all the same.'),

  line('stranger_1', 'calm', 'You wake, or think you do. A man is sitting across the fire who was not there before: well made, smiling, in a hat woven of green leaves that he has not taken off.'),
  line('stranger_2', 'tense', 'He says he knows the river better than anyone living. He says he has seen the one you are looking for. He holds out his hand, and nods toward the water.'),
  line('stranger_choice_hat', 'calm', 'Ask him, politely, to take off his hat by the fire.'),
  line('stranger_choice_follow', 'calm', 'Take his hand.'),
  line('stranger_choice_watch', 'calm', 'Say nothing, and watch the fire until morning.'),
  line('stranger_hat', 'hopeful', 'It is only good manners, you say. Everyone takes their hat off by a fire.'),
  line('stranger_followed', 'ominous', 'His hand is cool and very smooth. The water is warm. It closes over your head so gently.'),
  line('stranger_watched', 'calm', 'You look into the coals and do not look up. When the sky begins to grey, there is nobody there, and a wet place on the boards where he was sitting.'),
];

export default entries;
