/* ================================================================== */
/*  What people say about what they have just seen a player do.        */
/*  `re_<what>_<id>` is one person's own line. `re_<what>_1`, `_2` and  */
/*  so on are for anybody. The keys are the `say` of data/reactions.ts. */
/*                                                                     */
/*  "You have come" is how the Tupinambá, the Amahuaca and the         */
/*  Yaminahua are all recorded greeting someone who arrives.           */
/* ================================================================== */

import type { ProseEntry, ProseMood } from './types';

type Lines = readonly [ProseMood, ...string[]];

const ANYBODY: Record<string, Lines> = {
  gift: ['tender', 'That was well given.', 'An open hand. Good. People remember that.'],
  crowd: ['tense', 'Yes? Say it, if there is something to say.', 'You are standing in my air.', 'Did you want something?'],
  crowd_warm: ['tender', 'Are you going to speak, or only look?', 'What? Is there something on my face?'],
  rush: ['tense', 'Mind the pots!', 'Walk! The river is not leaving without you.', 'Eh! Eyes open!'],
  rush_warm: ['hopeful', 'Who is chasing you?', 'Run, run! Is it a jaguar or a wedding?'],
  bump: ['tense', 'Careful!', 'There is room for two on this path.', 'I am standing here.'],
  bump_warm: ['hopeful', 'Ha! I am not a door!', 'Twice more and we are married!'],
  hop: ['hopeful', 'Look at that. A frog with a name.', 'Is the ground hot?', 'Higher! The birds are not worried yet.'],
  wet: ['calm', 'You bathed?', 'You have been in the river.', 'Did you leave any water in it?'],
  wounded: ['tense', 'You are hurt. Sit down before you fall down.', 'That wants herbs, and soon.', 'Who did that to you?'],
  armed: ['tense', 'What is that for?', 'Put it down, and then we can talk.', 'Nobody here is game.'],
  armed_shy: ['tense', 'Please. Point it somewhere else.', 'I have done nothing to you.'],
  swing: ['tense', 'Not near the houses!', 'Do that in the forest, not here.', 'There are people here!'],
  swing_warm: ['hopeful', 'The air has had enough. It gives up.', 'Did you get it?'],
  near_miss: ['tense', 'Are you blind? That nearly had me!', 'Aim that away from people!', 'A hand to the left, and I would be dead!'],
  climb: ['calm', 'Look, up there!', 'What is up there? Fruit, or only sky?', 'That one climbs like a monkey.'],
  climb_care: ['tense', 'Hold with your feet! Your feet!', 'That is high enough, I think.', 'Try each hold before you trust it.'],
  leap: ['hopeful', 'Eh! Did you see that?', 'Straight down like a kingfisher!', 'And landed on two feet!'],
  leap_stern: ['calm', 'One day the ground will be higher than you think.', 'You have only the one neck.'],
  tumble: ['hopeful', 'The ground is still there, I see!', 'Down like a ripe fruit!', 'Did you find what you dropped?'],
  tumble_care: ['tender', 'Can you put weight on it? Good. Then nothing is broken.', 'Slowly. Stand up slowly.'],
  crash: ['tense', 'Somebody come! Quickly!', 'They fell! They fell from up there!'],
  help: ['tender', 'Easy. I have you. Do not get up yet.', 'Breathe. Look at me. Good.', 'Give me your arm. Slowly, now.'],
  violence: ['tense', 'Enough! Leave it!', 'Stop! What did they do to you?', 'Not here! Not between us!'],
  violence_fear: ['tense', 'They are fighting! They are fighting!', 'Somebody call the elders!'],
  felled: ['tender', 'Stay still. I am here.', 'Open your eyes. That is it.', 'Look at what you have done!'],
  snatched: ['tense', 'The uiraçu! It has somebody!', 'Bring them back! Bring them back down!', 'Under the roofs! All of you!'],
  beast: ['tense', 'Jaguar or caiman, get away from it!', 'Behind you! It is coming!', 'Get back! Get back!'],
  shunned: ['tense', 'I have nothing to say to you today.', 'We saw what you did.', 'Go and be angry somewhere else.'],
  kill: ['hopeful', 'Well struck! That will feed more than one house.', 'Good. Share it round, and nobody will forget it.', 'A clean kill. Thank it before you cut.'],
  boto: ['ominous', 'What have you done? That was somebody.', 'You do not kill those. They come asking after their dead.', 'Do not bring that near my house.'],
  theft: ['tense', 'Eh! Whose is that?', 'You could have asked. I would have said yes.', 'Hands that take do not get given to.'],
  labour: ['hopeful', 'Good hands. Come again tomorrow.', 'That goes quicker with two.', 'Look at that. Somebody taught you well.'],
  eat: ['calm', 'What are you eating?', 'Is there enough of that for two?', 'Eat, eat. Nobody thinks well when they are hungry.'],
  catch: ['hopeful', 'That is a good one!', 'The river likes you today.', 'Leave some for the rest of us!'],
  arrive: ['hopeful', 'You have come. Sit. Drink first, talk after.', 'You came! Was the water kind to you?', 'You have come a long way. Have you eaten?'],
  arrive_wary: ['tense', 'You have come. From where, and what for?', 'You came. Stay where people can see you.'],
  arrive_home: ['tender', 'You have come back!', 'There you are. We were counting the days.', 'You came! Tell us everything. Eat first.'],
};

/** Their own words, for the moments people notice most. */
const OWN: Record<string, Partial<Record<string, readonly [ProseMood, string]>>> = {
  taina: { violence: ['tense', 'Enough. Both of you. This will be answered on the bench, not here.'], theft: ['tense', 'Put it back, or ask for it. Those are the two ways.'], arrive: ['calm', 'You have come. Then sit, and be counted as a guest.'], near_miss: ['tense', 'I am too old to be shot at. Lower it.'] },
  moacir: { violence: ['tense', 'There. This is what crossing the water brings us.'], climb: ['tense', 'Grown people do not live in trees.'], arrive_wary: ['tense', 'You have come. I had hoped the water would stop you.'], theft: ['tense', 'I see a hand in a basket that is not its own.'] },
  jaci: { rush: ['tense', 'The pots! The pots! They are still wet!'], tumble: ['hopeful', 'Oh! Ha! I have dropped pots more gently than that.'], arrive: ['tender', 'You have come! In, in. Mind the clay. Have you eaten?'], help: ['tender', 'Oh, dear one. No, do not move. Let me see.'] },
  ubirajara: { help: ['calm', 'Lie still. I have mended worse than this before breakfast.'], tumble_care: ['calm', 'Wrist? Ankle? Pride? Only the last. Good.'], wounded: ['calm', 'That is open. Come to me, or get herbs on it. Now, not later.'], climb_care: ['calm', 'I set two legs last season. I do not need a third.'], felled: ['calm', 'Let me through. Everybody back. Let me through.'], wet: ['calm', 'You bathed? Dry your hair before the wind finds you.'] },
  iracema: { armed: ['tense', 'Lower it. I will not say it twice.'], swing: ['tense', 'You are leading with your shoulder. And you are doing it too near my gate.'], near_miss: ['tense', 'If I had shot that, it would not have missed. Remember it.'], violence: ['tense', 'Stop there. My bow is already strung.'], arrive_wary: ['tense', 'You have come. I heard you long before that. Stand there.'], kill: ['calm', 'Clean. You waited for the breath. Good.'] },
  raoni: { tumble: ['hopeful', 'Ha! Ha! Even the manioc comes up more gracefully!'], climb: ['hopeful', 'If you see my digging stick up there, throw it down!'], arrive: ['hopeful', 'You have come! Or did you never leave? Sit, sit!'], eat: ['hopeful', 'Is that mine? No. No, it looks better than mine.'] },
  potira: { armed_shy: ['tense', 'Oh. I will just... I will go round.'], climb: ['hopeful', 'Mind the nest. On the left. Please.'], violence_fear: ['tense', 'No, no, no. Please stop!'], bump: ['wistful', 'Sorry! I am sorry. Was that me?'] },
  caua: { leap: ['hopeful', 'Everyone will hear of this! I will make it one branch higher.'], violence_fear: ['tense', 'They are fighting! Come and see! No, do not come! Fetch someone!'], gift: ['tender', 'Oh, did you see that? Did you see?'], tumble: ['hopeful', 'Again! I was looking the other way! Do it again!'], arrive: ['hopeful', 'You have come! Say nothing until I have found a seat!'] },
  jurema: { labour: ['calm', 'With the grain. Yes. The hull will remember that.'], theft: ['tense', 'On this pier we ask. Then we take.'], leap: ['calm', 'Feet together. Better than most.'], armed: ['tense', 'That stays pointed at the boards while you are on my pier.'] },
  aritana: { rush: ['tense', 'Always running. Shaking my racks, always.'], eat: ['calm', 'You eat, I dry. That is how it goes here.'], catch: ['calm', 'Hm. I have seen bigger. Not today, though.'], bump: ['tense', 'Of course. Walk through me. Everybody does.'] },
  kaya: { leap: ['hopeful', 'Ha! Do it again, and I will come with you!'], catch: ['hopeful', 'Look at the back on it! Where? Tell me where!'], swing_warm: ['hopeful', 'You missed! What was it? A fly?'], tumble: ['hopeful', 'Ha! Up, up! It only hurts if you lie there!'], beast: ['tense', 'Get behind me! It minds a spear!'], wet: ['hopeful', 'You swam? Without me?'] },
  piata: { help: ['tender', 'I have you, child. I have you. Up you come, slowly.'], violence_fear: ['wistful', 'Stop it. Please. Everybody here is somebody\'s child.'], climb: ['tender', 'My girl used to go up that high. Hold on tight.'], arrive: ['tender', 'You have come. Good. Somebody ought to, now and then.'] },
  anahi: { theft: ['tense', 'That has a price. So does taking it.'], eat: ['calm', 'I would give you a feather for half of that.'], armed: ['tense', 'Selling it, or using it? Say which.'], arrive: ['calm', 'You have come. With something to trade, I hope.'] },
  ubirata: { tumble: ['hopeful', 'I saw a tapir fall like that once. The tapir was prettier.'], climb: ['hopeful', 'I climbed that one with a paddle in my teeth. And a fish.'], catch: ['hopeful', 'Mine was twice that. It ate the canoe.'], beast: ['tense', 'That one is real! I am not joking this time! Run!'], hop: ['hopeful', 'Once I jumped so high I missed supper.'] },
  yacy: { violence: ['wistful', 'Put your hands down, both of you. I have buried enough.'], boto: ['ominous', 'That was a person, once, or will be. Go to the water tonight and say that you are sorry.'], help: ['tender', 'Hush. The world is still here. Come back to it slowly.'], arrive: ['tender', 'You have come. The river said somebody would.'], wounded: ['tender', 'Come here. Let me look at that.'] },
  /* The other lover, on the road. */
  yara: { tumble: ['tender', 'Kauê! Are you... oh, stop. Now I cannot stop laughing.'], climb: ['hopeful', 'What can you see from up there? Can you see the bend?'], crash: ['tense', 'Kauê! Do not move. I am here.'], leap: ['hopeful', 'Next time warn me. My heart went down with you.'], violence: ['tense', 'Kauê, stop. This is not you.'], wounded: ['tender', 'You are bleeding. Let me see it. No, let me see.'] },
  kaue: { tumble: ['tender', 'Yara! Is anything broken? Then I am allowed to laugh.'], climb: ['hopeful', 'I will stand here and catch you. Or be landed on.'], crash: ['tense', 'Yara! Lie still. I know what to do. Lie still.'], leap: ['hopeful', 'You did not even look first. You never look first.'], violence: ['tense', 'Yara, leave it. Please. Come away.'], wounded: ['tender', 'That needs copaíba on it. Sit. I am serious.'] },
};

const line = (id: string, mood: ProseMood, text: string): ProseEntry => ({ id, act: 0, beat: 'reaction', mood, text });

const entries: ProseEntry[] = [
  ...Object.entries(ANYBODY).flatMap(([key, [mood, ...texts]]) => texts.map((text, i) => line(`re_${key}_${i + 1}`, mood, text))),
  ...Object.entries(OWN).flatMap(([id, lines]) => Object.entries(lines).flatMap(([key, said]) => (said ? [line(`re_${key}_${id}`, said[0], said[1])] : []))),
  line('toast_helped_up', 'tender', '{who} helps you up. You feel a little stronger.'),
];

export default entries;
