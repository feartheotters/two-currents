/* The story after the flood crests: chapter titles, journal lines, what each step asks, and the scenes between. */

import type { ProseEntry, ProseMood } from './types';

const line = (id: string, mood: ProseMood, text: string): ProseEntry => ({ id, act: 3, beat: 'after', mood, text });
const note = (id: string, text: string): ProseEntry => line(id, 'calm', text);

const entries: ProseEntry[] = [
  /* The Other Tide: for those who missed each other at the crest. */
  note('chapter_other_tide_title', 'The Other Tide'),
  line('chapter_other_tide', 'wistful', 'The flood has crested, and you came to the island alone. But there is a fresh knot in the cord. Someone was here, and will look this way again.'),
  line('chapter_other_tide_done', 'hopeful', '{partner} came in on the dawn water, following the fire and the drum.'),
  note('step_reach_island', 'Cross to the Island of the Great Samaúma.'),
  note('step_feed_beacon', 'Feed the fire under the samaúma so it shows from the water. The river has left driftwood on the east side of the island.'),
  note('step_drum_call', 'Drum on the great root. Sound carries where firelight does not.'),
  note('step_keep_watch', 'Keep the fire until dawn. Rest beside it.'),
  line('tide_1', 'wistful', 'The morning after the crest, the river is a lake with one tree standing in it. Whoever slept in that bed of fronds has gone back across the water to search in the wrong place, as you did.'),
  line('tide_2', 'hopeful', 'But a trail can be read from either end. If {partner} cannot find you by your signs, there is the fire, and there is the oldest voice on the river: the roots of the samaúma, beaten like a drum.'),
  line('reunion_1', 'hopeful', 'Dawn comes up grey, then gold. Out on the water something is making straight for the smoke. Then it stops, because the one on the shore has stood up.'),
  line('reunion_2', 'tender', 'Neither of them says anything clever. {partner} wades the last of it. The two halves of the greenstone frog have lain side by side on the root all night. Two hands pick them up at once.'),
  line('reunion_3', 'tender', 'They came on different tides. It turns out an island does not mind.'),

  /* A Place of Your Own: a roof on the island. */
  note('step_gather_roof', 'Gather three lengths of palm fibre and three of wood. Açaí and peach palms give fibre. Driftwood lies on the east side of the island.'),
  note('step_raise_roof', 'Raise the shelter on the level ground between the roots: posts, then rafters, then thatch.'),
  note('step_seed_pen', 'Seed the mussel pen on the island shore, so there is food that waits for you. Gather mussels from a bed in the shallows first.'),
  note('step_first_meal', 'Cook something at your own fire. It takes a piece of firewood.'),
  line('roof_open_b', 'wistful', 'They did not get far. A day upriver the current stood up like a wall, and the only dry ground that belonged to nobody was the island they had left. They turned the bow around.'),
  line('roof_open_c', 'wistful', 'There is still a ban between two towns, and neither will take in the other\'s child. The water would not let them leave in any case.'),
  note('toast_roof_1', 'Two posts stand, footed in the clay and wedged with stones.'),
  note('toast_roof_2', 'Rafters lashed. It has the shape of a roof now, and a roof\'s shadow.'),
  line('toast_roof_3', 'tender', 'The last frond is tied down. It is small, it leaks at one corner, and it is yours.'),
  line('roof_done_1', 'tender', 'Rain comes in the night. They lie listening to it not fall on them.'),
  line('roof_done_2', 'tender', 'In the morning the leak at the corner has made a small clean pool. Kauê says he meant it for washing, and Yara lets him.'),

  /* The Fever. */
  note('step_gather_cure', 'Gather two bundles of healing herbs, and tap a copaíba for its oil. Herbs hang drying in the houses of both towns. Copaíbas stand beside the trails.'),
  note('step_pound_cure', 'Pound the herbs into remedy at a mortar. The mortars are on the bluff. Two doses.'),
  note('step_carry_cure', 'Give a dose and the oil to Ubirajara the healer in Itá-Mirim, and a dose to Yacy, elder of the port.'),
  line('fever_1', 'tense', 'A canoe comes fast across the basin with one paddler in it: Anahí of the port, who has never in her life been seen to hurry.'),
  line('fever_2', 'ominous', 'Fever, she says. It came up out of the drowned ground as it does after every great flood, at the port first and on the bluff a day behind. The children and the old ones are burning. And Ubirajara, who knows the remedy, is in his own hammock with his teeth knocking.'),
  line('fever_3_a', 'tense', 'The peace is a few days old. This is the first weight it has been asked to carry.'),
  line('fever_3_b', 'tense', 'She does not mention that both councils named them breakers of the ban. She says: you two know the way between the towns better than anyone living.'),
  line('fever_4', 'calm', 'Kauê learned the remedy at Ubirajara\'s elbow. The bitter leaf, pounded, two doses to a town. And copaíba oil for a chest that rattles.'),
  line('fever_done_swift', 'hopeful', 'The remedy reaches both towns before the fever has finished choosing. By the second night the children are asking for food, which is how a healer knows.'),
  line('fever_done_slow', 'wistful', 'The remedy comes late for some. An old net-mender at the port does not see the water fall. But the children do, and the fever goes out of both towns like a tide.'),
  line('fever_done_2', 'tender', 'Ubirajara, propped up and grey, asks who pounded it. When he is told, he says: then the bluff owes the port a healer\'s fee, and the port owes the bluff a canoe\'s, and I am too tired to reckon which is more.'),

  /* A Night of Your Own. */
  note('chapter_quiet_title', 'A Night of Your Own'),
  line('chapter_quiet', 'calm', 'Enough for now. The councils can wait one night.'),
  line('chapter_quiet_done', 'tender', 'One night that belonged to nobody else.'),
  note('step_come_home', 'Go home to the island and rest by your own fire.'),

  /* The Shared Weir. */
  note('step_water_falls', 'Wait for the river to fall and uncover the gravel bar at the ford. Resting passes the time.'),
  note('step_gather_weir', 'Gather three lengths of wood for stakes and three of palm fibre for wattle.'),
  note('step_build_weir', 'Build the weir on the gravel bar at the ford: stakes, then wattle, then the basket.'),
  note('step_empty_weir', 'The run has begun. Empty the weir.'),
  note('step_share_catch', 'Give a fish from the weir to Tainá of the bluff\'s council, and one to Yacy, elder of the port.'),
  note('toast_weir_1', 'A row of stakes driven into the gravel, leaning a little upstream, as they should.'),
  note('toast_weir_2', 'Wattle woven between the stakes. The current already sounds different going through it.'),
  line('toast_weir_3', 'hopeful', 'The basket is set in the gap. Now the river does the work.'),
  note('toast_weir_filling', 'The basket is empty. Give the river a few hours.'),
  line('toast_weir_emptied', 'hopeful', 'You lift {count} fish out of the weir\'s basket, still thrashing.'),
  line('weir_done_1', 'calm', 'Tainá turns the fish over in her hands as if it might carry a town\'s mark. It does not. It came out of water that both towns drink.'),
  line('weir_done_2', 'hopeful', 'By evening there are people from the bluff at the ford with stakes of their own, and people from the port with wattle, lengthening the weir from both ends without quite looking at each other.'),
  line('weir_done_3', 'hopeful', 'Nobody has said the ban is lifted. It is only that nobody standing in the same water can remember who is supposed to enforce it.'),

  /* The Joining. */
  note('chapter_joining_title', 'The Joining'),
  line('chapter_joining', 'hopeful', 'Both councils will walk to the island at dusk, if there is a feast worth the walk.'),
  line('chapter_joining_done', 'tender', 'Two councils ate at one fire.'),
  note('step_gather_feast', 'Bring three dishes to the island: a grilled fish, steamed mussels, and something from the gardens or the forest (manioc flour, açaí, peach-palm fruit or cacao).'),
  note('step_lay_feast', 'Lay the feast on the leaves by the fire under the samaúma.'),
  note('toast_feast_short', 'The leaves want three dishes: a grilled fish, steamed mussels, and something from the gardens or the forest.'),
  line('toast_feast_laid', 'hopeful', 'Three dishes on fresh leaves, and the fire built up. Now they only have to come.'),
  line('joining_open_1', 'calm', 'Word comes by two messengers on the same morning, which neither council intended.'),
  line('joining_open_a', 'hopeful', 'The peace made at the solstice was made in a hurry, with the water rising. Both councils would like to make it again, slowly, and eat while they do it.'),
  line('joining_open_b', 'hopeful', 'Itá-Mirim sends that the breakers of the ban may come home. Igapó-Açu sends the same. Yara and Kauê send back that they have a home, and that both councils are welcome to visit it.'),
  line('joining_open_c', 'hopeful', 'Two towns that would not open a door to each other\'s child have each sent to ask whether the island keeps a fire for guests.'),
  line('joining_open_3', 'calm', 'A feast for two councils wants three things on the leaves. Fish from the river, cooked over fire. Mussels from the shore, steamed. And something from the gardens or the forest, so that the bluff has not come empty-handed to its own table.'),
  line('joining_1', 'calm', 'They come at dusk from both shores, the bluff\'s council by the ford and the port\'s by canoe. They stop on opposite sides of the fire, as people do who have forgotten how to stand near each other.'),
  line('joining_2', 'hopeful', 'It is the food that does it. Yacy says the mussels want more smoke. Tainá says the port has never understood smoke. Somebody laughs, and after that there is only one side of the fire.'),
  line('joining_3', 'tender', 'When the eating is done, Yara and Kauê stand under the samaúma and hold up the greenstone frog, whole, so that both councils can see there is no telling where it was broken. Then each ties a knot in the same cord. That is all the ceremony there is. It is enough.'),
  line('joining_a', 'hopeful', 'The towns will quarrel again. Towns do. But there is a fire on the island that both of them have eaten at, a cord with their own knots in it, and two people who know every trail between.'),
  line('joining_b', 'tender', 'They do not go back to live in either town. They stay where the two currents meet, where both towns must come to them. And both towns do.'),
  line('joining_c', 'tender', 'They came on different tides and missed each other by a single night. It took everything tied into that cord to bring two towns to the same fire. Neither would now give up the long way round.'),
  line('joining_summary_a', 'hopeful', 'The peace made in haste at the solstice was made again, slowly, over a feast. The quarrel between the two towns is over.'),
  line('joining_summary_b', 'tender', 'The towns that closed their doors came to the island as guests. The quarrel is over, and Yara and Kauê live between the two.'),
  line('joining_summary_c', 'tender', 'They missed each other at the crest and found each other after it. What they did on the long way round brought two towns to one fire.'),
  line('toast_story_told', 'tender', 'Their story is told, and the quarrel is over. The world is still yours to walk, and any knot still loose is still yours to tie.'),

  /* Looking at the places before their time. */
  note('look_shelter_site', 'Level ground between two buttress roots, dry and out of the wind. Someone could raise a roof here.'),
  note('look_weir_site', 'A bar of gravel at the ford, where the current pinches past when the river is low. People from both towns have argued over this spot for longer than anyone remembers.'),
  note('look_feast_site', 'Broad leaves laid out by the fire ring and weighted with stones. A place to set food down for guests.'),
];

export default entries;
