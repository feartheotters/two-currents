/* What is said about the animals: what they do, what they give, and how the dangerous ones are met. */

import type { ProseEntry } from './types';

const line = (id: string, mood: ProseEntry['mood'], text: string): ProseEntry => ({ id, act: 0, beat: 'wildlife', mood, text });

const entries: ProseEntry[] = [
  /* Jaguar. */
  line('watch_jaguar', 'tense', 'She has not decided about you. If she comes: do not run. Stand still, face her, and make yourself tall. Fire keeps her off, and so does a fish thrown to her.'),
  line('toast_jaguar_stalks', 'tense', 'A jaguar is hunting you. Do not run! Stand still, or stand tall.'),
  line('toast_jaguar_chases', 'tense', 'You ran, and she is coming!'),
  line('toast_jaguar_springs', 'tense', 'She springs!'),
  line('toast_jaguar_tall', 'tense', 'You spread your arms and shout. She stops, and her ears go back.'),
  line('toast_jaguar_leaves', 'hopeful', 'She has thought better of it. The forest closes behind her.'),
  line('toast_jaguar_lost', 'calm', 'She has given you up.'),
  line('journal_jaguar', 'tense', 'I met a jaguar and did not run. I stood as tall as I could until she looked away first.'),
  /* Black caiman. */
  line('watch_caiman', 'tense', 'It lies like a log and misses nothing. It takes people who swim or wade near it. A canoe is safe, and a thrown fish keeps it busy.'),
  line('toast_caiman_water', 'tense', 'A caiman is sliding toward you. Get out of the water, or throw it a fish!'),
  line('toast_caiman_bank', 'tense', 'The caiman opens its jaws and hisses. Step back!'),
  line('toast_caiman_leaves', 'calm', 'The caiman sinks out of sight.'),
  line('toast_caiman_otters', 'hopeful', 'The otters go for the caiman, screaming. It leaves.'),
  line('toast_thrown_food', 'hopeful', 'You throw it the {item}. It has no more use for you.'),
  line('journal_caiman', 'calm', 'A caiman with a fish in its mouth lets you by.'),
  /* Giant otters. */
  line('watch_otter', 'calm', 'A family, never far from each other. They know where the fish are. Share one with them and they may show you.'),
  line('toast_otters_lead', 'hopeful', 'The otters take the {item} and turn to look at you. Follow them!'),
  line('toast_otters_eat', 'calm', 'The otters share out the {item}, squabbling. There is no good fishing they can lead you to from here.'),
  line('toast_otters_wait', 'calm', 'The otters have stopped to wait for you.'),
  line('toast_otters_gone', 'calm', 'The otters have gone on without you.'),
  line('toast_otters_shoal', 'hopeful', 'The otters drive a shoal in to the fishing stake here. For some hours the fish will bite fast.'),
  line('toast_otters_gift', 'hopeful', 'The otters drive a shoal in to the fishing stake here, and leave you a {item}. For some hours the fish will bite fast.'),
  line('journal_otters', 'hopeful', 'I gave the otters a fish and they took me to a hundred. Where they swim with you, no caiman comes.'),
  /* Macaws. */
  line('watch_tame_macaw', 'calm', 'It belongs to the house and to nobody. It would come down for fruit: açaí, peach-palm or cacao.'),
  line('toast_macaw_comes', 'hopeful', 'It cocks its head at the fruit, and opens its wings.'),
  line('toast_macaw_busy', 'calm', 'You already have a bird on your shoulder.'),
  line('toast_macaw_landed', 'hopeful', 'The macaw settles on your shoulder. While it is there it will scream at any jaguar or caiman before you see it.'),
  line('toast_macaw_feather', 'hopeful', 'A red feather comes loose as it settles. You keep it.'),
  line('toast_macaw_says', 'wistful', '“{partner}! {partner}!” says the macaw, in somebody else’s voice. Then: “{where}!”'),
  line('toast_macaw_screams', 'tense', 'The macaw screams! {animal}, to the {way}.'),
  line('toast_macaw_home', 'calm', 'The macaw has had enough, and flies home to its roof.'),
  line('journal_macaw', 'hopeful', 'A house macaw came down to my shoulder for a bit of fruit. It says what it hears, and it sees danger before I do.'),
  line('toast_macaws_far', 'hopeful', 'They are flying {way}, toward {where}. You have never been there.'),
  line('toast_macaws_pin', 'hopeful', 'They are flying {way}, toward {where}. You have never been there. You mark it on your map.'),
  line('toast_macaws_clay', 'calm', 'They are flying {way}, to a bank where they eat the clay. You could dig there for your pots.'),
  /* Howler monkeys. */
  line('toast_howlers_jaguar', 'tense', 'The howlers see far from up there, and they are all looking {way}. A jaguar keeps her ground {far} from here. You mark it in your mind.'),
  line('toast_howlers_near', 'ominous', 'The howlers are staring straight down past you and coughing with fear. A jaguar’s ground begins right here.'),
  line('toast_howlers_fruit', 'hopeful', 'They are messy eaters. {item} comes down through the leaves.'),
  line('toast_howlers_dung', 'calm', 'Something warm lands on your shoulder. It is not fruit. High above, somebody is very pleased.'),
  line('toast_howlers_done', 'calm', 'They have eaten this tree bare. Come back later.'),
  line('journal_howlers', 'calm', 'The howlers look toward the jaguar long before anyone on the ground knows of her. It is worth stopping to listen.'),
  /* Blue morpho. */
  line('toast_morpho_leads', 'hopeful', 'The morpho drifts off between the trees, blue and gone and blue again. Follow it.'),
  line('toast_morpho_idle', 'calm', 'It goes nowhere, and comes back. It has fed already.'),
  line('toast_morpho_gone', 'calm', 'You have lost sight of the butterfly.'),
  line('toast_morpho_fruit', 'hopeful', 'The morpho settles where ripe fruit has fallen: {item}.'),
  line('journal_morpho', 'hopeful', 'The blue butterflies drink from fallen fruit. Follow one, and there is something to eat at the end of it.'),
];

export default entries;
