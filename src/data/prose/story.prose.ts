/* Title, opening, arrival and the three endings. */

import type { ProseEntry } from './types';

const SIGNS = 'Two knots tied close, wave-lines on a potsherd, a spiral cut against the sun: I go by water. Three knots spaced apart, stepped lines, a spiral cut with the sun: I keep to the high ground. An open loop, the painted frog, a double spiral: I will wait at the samaúma.';

const entries: ProseEntry[] = [
  { id: 'title_tagline', act: 0, beat: 'title', mood: 'wistful', text: 'Two towns, one rising river, and a promise carved in greenstone.' },
  { id: 'title_setting', act: 0, beat: 'title', mood: 'calm', text: 'The Amazon basin, around the year 1300. Walk it as Yara or as Kauê.' },
  { id: 'journal_sign_code', act: 0, beat: 'journal', mood: 'calm', text: 'Our signs. By water: two close knots, wave-lines, a spiral against the sun. By high ground: three spaced knots, stepped lines, a spiral with the sun. Waiting at the samaúma: an open loop, the painted frog, a double spiral.' },

  /* ------------------------------ Opening -------------------------- */
  { id: 'open_flood', act: 1, beat: 'opening', mood: 'ominous', text: 'The flood has come a full moon early. Where the raised causeway ran between Itá-Mirim on its bluff and Igapó-Açu on its stilts, the water is already licking at the stones.' },
  { id: 'open_dispute', act: 1, beat: 'opening', mood: 'tense', text: 'The quarrel came with it. The port says the bluff is hoarding ash-salt. The bluff says the port has staked fish weirs across water that belongs to no one. Both councils have closed the ways between the towns.' },
  { id: 'open_yara_1', act: 1, beat: 'opening', mood: 'calm', text: 'Igapó-Açu creaks on its stilts. You are Yara, river-scout, nineteen floods old, and you have read these channels by starlight since you could hold a paddle.' },
  { id: 'open_yara_2', act: 1, beat: 'opening', mood: 'wistful', text: 'Half of a greenstone frog hangs at your throat. Kauê wears the other half, up on the bluff, on the far side of the rising water.' },
  { id: 'open_kaue_1', act: 1, beat: 'opening', mood: 'calm', text: 'Itá-Mirim wakes inside its ring of longhouses. You are Kauê, potter, healer\'s apprentice and archer, twenty floods old. Your kiln is banked and your bundle is tied.' },
  { id: 'open_kaue_2', act: 1, beat: 'opening', mood: 'wistful', text: 'Half of a greenstone frog rests against your breastbone. Yara wears the other half, down at the port, on the far side of the rising water.' },
  { id: 'open_amulet__warm', act: 1, beat: 'opening', mood: 'tender', variantOf: 'open_yara_2', heat: 'warm', text: 'Half of a greenstone frog hangs at your throat, split along the spine on the night you and Kauê lay awake until the macaws called. Sometimes it still seems to hold the warmth of his skin.' },
  { id: 'open_signs', act: 1, beat: 'opening', mood: 'hopeful', text: `If the ways were ever closed, you both agreed, you would leave signs on posts and doorframes. ${SIGNS}` },
  { id: 'open_goal', act: 1, beat: 'opening', mood: 'hopeful', text: 'Meet at the Island of the Great Samaúma, where the two currents join, before the solstice flood crests at dusk on the third day. Leave signs. Read the ones you find. How you treat both towns on the way will be remembered.' },

  /* -------------------------- Flood and arrival -------------------- */
  { id: 'causeway_drowns_1', act: 2, beat: 'flood', mood: 'ominous', text: 'The old causeway goes under. First the low stones, then the whole grey line of it, until only ripples show where the road between the towns used to be.' },
  { id: 'causeway_drowns_2', act: 2, beat: 'flood', mood: 'tense', text: 'It can still be waded for a while. After that, the only ways across are a canoe, or the long ridge.' },
  { id: 'arrive_island_1', act: 3, beat: 'arrival', mood: 'hopeful', text: 'Sand under your feet at last. The Great Samaúma rises overhead, its buttress roots taller than a longhouse door. Macaws wheel and mutter in the crown.' },
  { id: 'arrive_island_2', act: 3, beat: 'arrival', mood: 'calm', text: 'On one side of the island the water runs clear as tea. On the other, black as fired clay. The two currents travel side by side, touching and not mixing.' },
  { id: 'arrive_island_warm', act: 3, beat: 'arrival', mood: 'tender', text: 'Whatever you find here, you are less afraid than when you set out. You have felt {partner} on the trail the whole way.' },
  { id: 'arrive_island_longing', act: 3, beat: 'arrival', mood: 'wistful', text: 'Your hand has gone to the greenstone half at your chest without your telling it to.' },

  /* ----------------------- A: The Joined Greenstone ---------------- */
  { id: 'end_a_1', act: 3, beat: 'ending_a', mood: 'hopeful', text: 'Before the solstice flood crests, two travellers stand on the island from two directions. Each stops at the sight of the other, as if a wrong step might wake them.' },
  { id: 'end_a_2', act: 3, beat: 'ending_a', mood: 'tender', text: 'They fit the halves of the greenstone frog together. The break closes so cleanly that neither can find it with a fingertip.' },
  { id: 'end_a_2__warm', act: 3, beat: 'ending_a', mood: 'tender', variantOf: 'end_a_2', heat: 'warm', text: 'They stand with their foreheads together, breathing each other\'s breath, until Yara laughs and Kauê\'s hands stop shaking. Then they fit the halves of the greenstone frog together. The break closes so cleanly that neither can find it with a fingertip. They stop looking for it, and hold each other instead.' },
  { id: 'end_a_3', act: 3, beat: 'ending_a', mood: 'hopeful', text: 'They are not alone for long. The people they fed, the people they greeted across the quarrel: word of two young ones who crossed a closed river with open hands has outrun the water.' },
  { id: 'end_a_4', act: 3, beat: 'ending_a', mood: 'calm', text: 'At the solstice both councils come to the samaúma, because nobody wishes to be the town that stayed away. Under the old tree the ash-salt is measured out and the weirs are moved.' },
  { id: 'end_a_tender', act: 3, beat: 'ending_a', mood: 'tender', text: 'Afterward, people will say the peace began with a carved frog. Yara and Kauê will say it began with a knot on a post, and someone who knew how to read it.' },
  { id: 'end_a_aching', act: 3, beat: 'ending_a', mood: 'wistful', text: 'It was not easy, and they will not pretend it was. The days apart left marks. But they are marks like the seam in the greenstone: the place where it was joined.' },
  { id: 'ending_a_summary', act: 3, beat: 'ending_a', mood: 'hopeful', text: 'Reunited before the flood crested. Their journey brought both towns to make peace beneath the Great Samaúma.' },

  /* ----------------------- B: Shelter in the Storm ----------------- */
  { id: 'end_b_1', act: 3, beat: 'ending_b', mood: 'tender', text: 'Rain is falling into the meeting of the currents when they find each other under the samaúma\'s roots: soaked, laughing, unable for a moment to speak.' },
  { id: 'end_b_2', act: 3, beat: 'ending_b', mood: 'tender', text: 'The halves of the frog go together in Kauê\'s palm, and Yara closes his fingers over them.' },
  { id: 'end_b_2__warm', act: 3, beat: 'ending_b', mood: 'tender', variantOf: 'end_b_2', heat: 'warm', text: 'They hold each other under the buttress roots while the rain comes down, her face against his neck, his hands learning again the shape of her shoulders. When at last the halves of the frog go together in Kauê\'s palm, Yara closes his fingers over them and kisses his knuckles.' },
  { id: 'end_b_3', act: 3, beat: 'ending_b', mood: 'ominous', text: 'But the way here was paid for in closed doors. Orchards stripped, a canoe taken, no gift left behind. Both councils have named them breakers of the ban, and neither town will open its palisade or its moorings to them now.' },
  { id: 'end_b_4', act: 3, beat: 'ending_b', mood: 'hopeful', text: 'So they load one canoe with what two people can carry and turn its bow upriver, toward headwaters neither town has named. Ahead there is high ground somewhere, and clay, and fish, and time.' },
  { id: 'end_b_tender', act: 3, beat: 'ending_b', mood: 'tender', text: 'They paddle in the same rhythm without having to find it. Whatever they build, they will build it the way they made this journey: reading each other\'s signs.' },
  { id: 'end_b_aching', act: 3, beat: 'ending_b', mood: 'wistful', text: 'Yara looks back once, at the smoke of the port. Kauê does not look back at all, which is its own kind of looking.' },
  { id: 'ending_b_summary', act: 3, beat: 'ending_b', mood: 'wistful', text: 'Reunited at the confluence. With both towns closed to them, they paddled upriver to start a new life together.' },

  /* ----------------------- C: Echoes on the Water ------------------ */
  { id: 'end_c_1', act: 3, beat: 'ending_c', mood: 'ominous', text: 'The flood crests at the solstice. For one night, the island of the Great Samaúma is the only dry ground between the towns.' },
  { id: 'end_c_2', act: 3, beat: 'ending_c', mood: 'wistful', text: 'One of them comes to it and finds a camp already cold: a hearth ring of river stones, a bed of palm fronds pressed flat in the shape of one sleeper.' },
  { id: 'end_c_3', act: 3, beat: 'ending_c', mood: 'wistful', text: 'On a buttress root, where a searching eye would fall, lies half a greenstone frog, set down with care, facing the water. The trail between them was never truly read, and they have come on different tides.' },
  { id: 'end_c_4', act: 3, beat: 'ending_c', mood: 'tender', text: 'The one who arrives sets the other half beside it, so that the break lines up, and sits through the night with a hand over both.' },
  { id: 'end_c_tender', act: 3, beat: 'ending_c', mood: 'hopeful', text: 'In the morning there is a fresh knot tied in the cord around the token. The flood will fall. This is not the end of the trail, only the widest part of the river.' },
  { id: 'end_c_aching', act: 3, beat: 'ending_c', mood: 'wistful', text: 'In the morning the water has begun, very slowly, to go down. There will be another crossing, in another season. But not this flood.' },
  { id: 'ending_c_summary', act: 3, beat: 'ending_c', mood: 'wistful', text: 'They came to the island on different tides, and found only the other\'s camp and a carved token.' },
];

export default entries;
