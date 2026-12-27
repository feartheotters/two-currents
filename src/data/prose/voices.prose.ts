/* ================================================================== */
/*  Each resident's own way of speaking. Ids are by convention:        */
/*    greet_<id>_warm, greet_<id>_cool   seeing the player             */
/*    chat_<id>_3      said only to someone they trust                 */
/*    no_<id>          turning down talk, a question, a trade, a favour */
/*    tell_<id>        where the other lover is. The same words whether */
/*                     it is so or not: who says it is the only clue.  */
/*    deal_<id>        a trade made     favour_<id>  a favour done     */
/*    mutter_<id>      in passing       caught_<id>  after a false word */
/* ================================================================== */

import type { ProseEntry, ProseMood } from './types';

type Line = readonly [ProseMood, string];

interface Voice {
  warm: Line;
  cool: Line;
  confides: Line;
  no: Line;
  tell: Line;
  deal: Line;
  favour: Line;
  mutter: Line;
  caught?: Line;
}

const VOICES: Record<string, Voice> = {
  taina: {
    warm: ['calm', '{name}. Stand where I can see you. Good. You look well.'],
    cool: ['tense', 'You come from across the water. Say what you want, and say it plainly.'],
    confides: ['wistful', 'I voted to close the ways, {name}. I have not slept a whole night since. Do not repeat that on the bench.'],
    no: ['tense', 'Not yet. I speak for a whole town. Show me first what kind of person is asking.'],
    tell: ['calm', '{partner} was near {where}, {when}. I tell you because you have earned it, not because I approve.'],
    deal: ['calm', 'An even trade. That is how it should be done, on both banks.'],
    favour: ['tender', 'This was my mother\'s, from before the quarrel. Whoever sees you with it will know whose word you carry.'],
    mutter: ['calm', 'Everyone gets a turn to speak. Then everyone gets a turn to be quiet.'],
  },
  moacir: {
    warm: ['calm', 'So, {name}. Still taking the long way to every answer?'],
    cool: ['tense', 'The ways are closed. I closed them. What are you doing here?'],
    confides: ['wistful', 'My brother drowned going over in a flood like this one. That is why I voted as I did. It was never about salt.'],
    no: ['tense', 'I do not discuss that. Go home before the water makes the choice for you.'],
    tell: ['calm', '{partner}? Near {where}, {when}. Go and look, if you must.'],
    deal: ['calm', 'Hm. You drive a harder bargain than your face suggests.'],
    favour: ['calm', 'Sixty floods I have watched. Listen, then, and do not argue.'],
    mutter: ['tense', 'A rule nobody likes is still a rule.'],
    caught: ['wistful', 'I sent you wrong, {name}. I thought a day lost was better than a life. It was not mine to decide. Ask me again and I will say what I saw.'],
  },
  jaci: {
    warm: ['tender', '{name}! Come in, mind the wet pots. Have you eaten?'],
    cool: ['calm', 'You are not from here. No matter. Clay does not ask, and neither do I.'],
    confides: ['tender', 'I put a little of the port\'s clay in every pot I fire. It holds better mixed. I have told nobody else that.'],
    no: ['calm', 'Not with my hands in the clay, dear. Come back when we know each other better.'],
    tell: ['hopeful', '{partner}! Yes, near {where}, {when}. I would have called out, but my hands were full.'],
    deal: ['calm', 'Look at the rim before you say yes. Good. Now we are both pleased.'],
    favour: ['tender', 'Take this one. The line wavers on one side, and I like it better for that.'],
    mutter: ['calm', 'Too much sand. It will crack, and then you will all say it was the fire.'],
  },
  ubirajara: {
    warm: ['calm', '{name}. Let me see your eyes. Tired. Sit a moment.'],
    cool: ['calm', 'Hurt people have no town. Are you hurt? Then you are welcome.'],
    confides: ['tense', 'There is a fever some years, after the water. I keep oil and herbs by for it. Remember that, if it comes.'],
    no: ['calm', 'I will not say yes and mean no. So: no, not today.'],
    tell: ['calm', 'I saw {partner} near {where}, {when}. Walking well. No limp. I look at such things.'],
    deal: ['calm', 'That is fair. I would have told you if it was not.'],
    favour: ['tender', 'Hold still. This stings, and then it does not. There. Breathe. You will walk easier.'],
    mutter: ['calm', 'Boil it first. I say it every year. Boil it first.'],
  },
  iracema: {
    warm: ['calm', '{name}. You walk loud. I heard you at the second house.'],
    cool: ['tense', 'That is close enough. Hands where I can see them.'],
    confides: ['calm', 'I saw the two of you by the water last season. I told nobody. My arrows are for jaguars.'],
    no: ['tense', 'No. I watch. I do not chatter.'],
    tell: ['calm', '{partner}. Near {where}, {when}. You did not get that from me.'],
    deal: ['calm', 'Done. Do not make a speech about it.'],
    favour: ['hopeful', 'Heel deep, toe light. In a hurry, and not hiding it. {partner} is near {where} now. Go.'],
    mutter: ['tense', 'Two sets of tracks by the east gate. Neither of them ours.'],
  },
  raoni: {
    warm: ['hopeful', 'Ho, {name}! Or was it... no, {name}, I had it right. Sit, sit.'],
    cool: ['calm', 'A new face! Well, new to me. Most things are, by noon.'],
    confides: ['wistful', 'I leave a basket by the south path for the port children. If the council asks, I forgot it there. I forget a lot.'],
    no: ['calm', 'Ah, not now, friend. I had something to do. It will come to me.'],
    tell: ['hopeful', '{partner}, yes! By {where}, I think, {when}. Good walker, that one.'],
    deal: ['hopeful', 'For that? Take it, take it. I grow more every time I turn round.'],
    favour: ['tender', 'Here, flour, ground this morning. Or yesterday. It is good either way.'],
    mutter: ['calm', 'Now where did I leave that digging stick?'],
  },
  potira: {
    warm: ['tender', 'Oh. {name}. I am glad it is you.'],
    cool: ['wistful', 'I... good day. I was only looking at the trees.'],
    confides: ['tender', 'I named the peach palms. That tall one is called {partner}. Please do not laugh.'],
    no: ['wistful', 'I would rather not. I am sorry. I do not know you well enough yet.'],
    tell: ['hopeful', 'I saw {partner} near {where}, {when}. I hid behind the cacao. I always do.'],
    deal: ['calm', 'Is that all right? I can add another if it is not enough.'],
    favour: ['tender', 'I kept the best ones back. I was hoping you would come by.'],
    mutter: ['calm', 'Shh. The little green ones are nesting in this one.'],
  },
  caua: {
    warm: ['hopeful', '{name}! Tell me everything. No, first let me tell you.'],
    cool: ['hopeful', 'Someone from across the water! In the middle of the quarrel! Oh, this is wonderful.'],
    confides: ['tender', 'The man at the port, the one I wove the hammock for? I put a knot in it that means come back. He never said if he found it.'],
    no: ['calm', 'Some things even I do not say. Yet.'],
    tell: ['hopeful', '{partner}! They say near {where}, {when}, all alone, with the look of someone in love. I may have added that last part.'],
    deal: ['calm', 'You have an eye for it. Everyone will ask you where you got this.'],
    favour: ['tender', 'I made it with the two of you in mind. See, two threads, one pattern. Too much? No. Take it.'],
    mutter: ['hopeful', 'I am not saying it is true. I am saying that people are saying it.'],
  },
  jurema: {
    warm: ['calm', '{name}. Your hands are dry. Is there no work today?'],
    cool: ['tense', 'Touch a canoe without asking and you swim home. Otherwise, good day.'],
    confides: ['wistful', 'This hull is the last cedar I will cut. I want it to carry people across, not turn them back.'],
    no: ['tense', 'I give my word once I know who I am giving it to. That is not you, yet.'],
    tell: ['calm', '{partner} was near {where}, {when}. I say what I see. Nothing more.'],
    deal: ['calm', 'Agreed. I do not go back on it, and neither do you.'],
    favour: ['hopeful', 'Carved for my own hand. Dip, do not dig. Bring yourself back in one piece.'],
    mutter: ['calm', 'Measure it again. The river will.'],
  },
  aritana: {
    warm: ['calm', 'Oh, it is you, {name}. It could have been worse.'],
    cool: ['tense', 'Another mouth. If you want fish, trade. If you want a smile, try next door.'],
    confides: ['wistful', 'I kept back a jar of their salt. The last one. I open it to smell it. Do not tell Ubiratã, he would make a song of it.'],
    no: ['tense', 'No. Do I look like I have the time? I have flies to argue with.'],
    tell: ['calm', '{partner}? Near {where}, {when}. In my light, as usual.'],
    deal: ['calm', 'Fair weight for fair weight. See? It is not hard. Tell the councils.'],
    favour: ['tender', 'Take a fish. You are thin, and it annoys me.'],
    mutter: ['tense', 'Too wet to dry, too dry to grow. What is a day like this even for?'],
  },
  kaya: {
    warm: ['hopeful', '{name}! The water is wide awake today. Are you?'],
    cool: ['hopeful', 'From the other side? In this? Good for you! Sit, tell me how deep it was.'],
    confides: ['hopeful', 'When the ban came down I went over the same night, just to see if I could. I left a fish on the elder\'s bench.'],
    no: ['calm', 'Ha! Not this time. Ask me when I have a fish on.'],
    tell: ['hopeful', '{partner}? Near {where}, {when}! I waved. Go on, run!'],
    deal: ['hopeful', 'Done! Best trade today. Only trade today.'],
    favour: ['hopeful', 'You cannot live on this river with empty hands. Here, and do not say I never taught you anything.'],
    mutter: ['hopeful', 'Did you see that one jump? As long as my arm!'],
  },
  piata: {
    warm: ['tender', 'Good water, {name}. You remind me of my girl when you walk like that.'],
    cool: ['wistful', 'You are from the bluff? Do you know my daughter? No. No, of course. Sit anyway.'],
    confides: ['wistful', 'There is a grandchild up there I have not met. Six moons old. I have made a very small hammock.'],
    no: ['wistful', 'Forgive me. Not today. My head is on the other side of the water.'],
    tell: ['hopeful', '{partner} went by {where}, {when}. I am glad somebody is still crossing.'],
    deal: ['calm', 'That will do nicely. Both ends of the knot hold.'],
    favour: ['tender', 'It was meant for my son-in-law, when the ways open. You will use it sooner.'],
    mutter: ['wistful', 'Over, under, and pull. She used to do this part.'],
  },
  anahi: {
    warm: ['calm', '{name}. A pleasure, and I hope a profitable one.'],
    cool: ['calm', 'A stranger with a full pack. My favourite kind. What have you got?'],
    confides: ['calm', 'I will tell you a trade secret. The ones who need it most never haggle. I charge those the least. Usually.'],
    no: ['calm', 'That has a price, and we have not got there yet.'],
    tell: ['calm', '{partner}? Near {where}, {when}. That is good word. You may thank me with something later.'],
    deal: ['calm', 'We both think we won. That is a good trade.'],
    favour: ['hopeful', 'For a customer worth keeping. Carry more, trade more, come back to me.'],
    mutter: ['calm', 'Salt is up. Feathers are down. Gossip holds steady.'],
    caught: ['wistful', 'Ah. You went and looked. You got what you paid for, {name}. That was poor trade, and I do not make the same poor trade twice. True word from now on.'],
  },
  ubirata: {
    warm: ['hopeful', '{name}! Did I tell you about the fish that paddled my canoe?'],
    cool: ['hopeful', 'A stranger! Careful, the last one who stood there turned into a dolphin.'],
    confides: ['wistful', 'When it is quiet I hear how high the water is. So I am not often quiet. Now you know the trick of me.'],
    no: ['hopeful', 'I would, but I swore an oath to a catfish.'],
    tell: ['hopeful', '{partner}! Near {where}, {when}, riding a tapir. All right, not the tapir.'],
    deal: ['hopeful', 'Sold! It once belonged to a king of otters. No? Well, it is still a good one.'],
    favour: ['hopeful', 'I caught this with one hand and my eyes shut. Take it before it corrects me.'],
    mutter: ['hopeful', 'This big! No, bigger. It had a beard!'],
    caught: ['wistful', 'You walked all that way? On my word? Oh, {name}. It was only meant to be funny. No more tales about that one, I promise.'],
  },
  yacy: {
    warm: ['tender', 'There you are, {name}. The day is better for it.'],
    cool: ['tender', 'Come closer, child. My eyes are old. Ah. You have walked a long way.'],
    confides: ['tender', 'I loved someone from the bluff, before there was a quarrel to stop me. I stopped myself. Do not do that.'],
    no: ['calm', 'Not that, child. Not yet. Some things are ripe when they are ripe.'],
    tell: ['tender', '{partner} was near {where}, {when}. Go gently, and go.'],
    deal: ['calm', 'You gave more than you took. I noticed.'],
    favour: ['calm', 'Give me your hand. Feel the post? The river is speaking through it. This is what it says.'],
    mutter: ['calm', 'Slowly, slowly. The water does it all slowly.'],
  },
};

const line = (id: string, beat: string, [mood, text]: Line): ProseEntry => ({ id, act: 2, beat, mood, text });
const note = (id: string, text: string, mood: ProseMood = 'calm'): ProseEntry => ({ id, act: 0, beat: 'people', mood, text });

const entries: ProseEntry[] = [
  ...Object.entries(VOICES).flatMap(([id, voice]) => [
    line(`greet_${id}_warm`, 'greet', voice.warm),
    line(`greet_${id}_cool`, 'greet', voice.cool),
    line(`chat_${id}_3`, 'chat', voice.confides),
    line(`no_${id}`, 'refuse', voice.no),
    line(`tell_${id}`, 'ask', voice.tell),
    line(`deal_${id}`, 'trade', voice.deal),
    line(`favour_${id}`, 'favour', voice.favour),
    line(`mutter_${id}`, 'ambient', voice.mutter),
    ...(voice.caught ? [line(`caught_${id}`, 'ask', voice.caught)] : []),
  ]),

  /* What anyone may say. The first few also stand in for residents with no voice of their own. */
  line('no_anyone', 'refuse', ['calm', 'Not today. We hardly know each other.']),
  line('deal_anyone', 'trade', ['calm', 'A fair trade.']),
  line('favour_anyone', 'favour', ['tender', 'Here. You would do the same for me.']),
  line('favour_wait', 'favour', ['calm', 'I have done what I can for now, {name}. Ask me again another day.']),
  line('favour_beside', 'favour', ['tender', 'You need no tracker for that. {partner} is close enough to hear you.']),
  line('fever_low', 'refuse', ['wistful', 'Forgive me. The fever has my legs. I can do nothing for anyone until it breaks.']),
  line('barter_low', 'trade', ['calm', 'For that? I have nothing so small to give back.']),
  line('give_loved', 'give', ['tender', '{item}! How did you know? There is nothing I like better. I will not forget it, {name}.']),

  /* How long ago, inside a `tell` line. */
  note('when_recent', 'not an hour gone'),
  note('when_earlier', 'some {ago} hours back'),
  note('when_unsure', 'today, or it may have been yesterday'),

  note('journal_told', '{teller} says: {partner} was near {where}, {when}.'),
  note('journal_misled', '{teller} told you wrong about {partner}. You took the mark off your map.', 'tense'),
  note('toast_misled', '{partner} was never where {teller} said. You were told wrong.', 'tense'),
  note('toast_given', '{giver} gives you: {item}.'),
  note('toast_bartered', 'You give {gave}. {giver} gives you: {item}.'),
  note('toast_tended', 'The ache goes out of your legs.', 'tender'),
  note('crossing_all', 'The causeway and the gravel ford can both still be walked. So can the ridge, as always.'),
  note('crossing_causeway', 'The causeway can still be walked between the towns. The ford is too deep: for the island you want a canoe.'),
  note('crossing_ford', 'The causeway is cut. The ridge trail and the gravel ford are open on foot.'),
  note('crossing_none', 'The causeway and the ford are both cut. The ridge stays dry, and past it you want a canoe.', 'tense'),
];

export default entries;
