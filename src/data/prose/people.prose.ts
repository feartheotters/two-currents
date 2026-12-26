/* What residents say: greetings, small talk, answers and thanks. */

import type { ProseEntry } from './types';

function line(id: string, beat: string, mood: ProseEntry['mood'], text: string): ProseEntry {
  return { id, act: 2, beat, mood, text };
}

const entries: ProseEntry[] = [
  /* ----------------------------- Greetings ------------------------- */
  line('greet_warm_1', 'greet', 'calm', 'Good water to you, {name}.'),
  line('greet_warm_2', 'greet', 'calm', '{name}! You are up with the macaws.'),
  line('greet_warm_3', 'greet', 'calm', 'Walk well, {name}.'),
  line('greet_cool_1', 'greet', 'tense', 'You are a long way from your own hearth.'),
  line('greet_cool_2', 'greet', 'tense', 'The council closed the ways. Still, you are here.'),

  /* ------------------------- Residents to each other --------------- */
  line('ambient_1', 'ambient', 'calm', 'The water was at the second notch this morning.'),
  line('ambient_2', 'ambient', 'calm', 'Have you eaten? There is manioc bread by the fire.'),
  line('ambient_3', 'ambient', 'tense', 'If the causeway goes, it goes. We have canoes.'),
  line('ambient_4', 'ambient', 'calm', 'The howlers were loud at dawn. Rain by evening.'),
  line('ambient_5', 'ambient', 'wistful', 'My sister is on the other side. Nobody will carry word.'),
  line('ambient_6', 'ambient', 'calm', 'Peach palm is ripe on the west side. Go before the birds do.'),

  /* --------------------------- Asking after ------------------------ */
  line('ask_not_seen', 'ask', 'wistful', '{partner}? Not since the water started rising. I would tell you if I had.'),
  line('ask_seen_recent', 'ask', 'hopeful', '{partner}? Just now, near {where}. Not an hour gone.'),
  line('ask_seen_earlier', 'ask', 'hopeful', '{partner} came by {where}, some {ago} hours back. Moving like someone with somewhere to be.'),

  /* ------------------------------ Thanks --------------------------- */
  line('give_thanks_food', 'give', 'tender', '{item}? From you? Sit. Eat with us. I will remember this.'),
  line('give_thanks_gift', 'give', 'tender', '{item}. That is no small thing to give away. Thank you, {name}.'),

  /* --------------------------- The other lover --------------------- */
  line('companion_on_trail', 'companion', 'tender', '{name}. Not here, not like this, with patrols on every path. The samaúma. I will be there. Go.'),

  /* -------------------------- Itá-Mirim small talk ----------------- */
  line('chat_taina_1', 'chat', 'calm', 'I hold the bench this moon. Moacir holds it the next. Nobody holds it alone, and that is why the bluff still stands.'),
  line('chat_taina_2', 'chat', 'tense', 'The port says we hoard ash-salt. We say they stake weirs in open water. Both are a little true, which is the trouble.'),
  line('chat_moacir_1', 'chat', 'calm', 'When I was your age the flood came this early once. We walked the ridge to the ford. It is long, but it stays dry.'),
  line('chat_moacir_2', 'chat', 'wistful', 'A closed path is easy to vote for. It is harder to look at the people on the far side of it.'),
  line('chat_jaci_1', 'chat', 'calm', 'Clay remembers every hand that worked it. A potsherd on a doorframe says more than people think.'),
  line('chat_jaci_2', 'chat', 'hopeful', 'Bring something to the port folk if you go down. A gift opens what a council closes.'),
  line('chat_ubirajara_1', 'chat', 'calm', 'Copaíba for wounds, cacao for the heart. A healer walks toward the hurt, not away from it.'),
  line('chat_ubirajara_2', 'chat', 'tense', 'Do not swim the deep water tired. The current gives nothing back.'),
  line('chat_iracema_1', 'chat', 'tense', 'I watch the gate, not the people. If you are going, go by the east gate and the ridge. I did not see you.'),
  line('chat_iracema_2', 'chat', 'calm', 'The ford holds until the water is waist-deep on the gravel. After that you want a canoe.'),
  line('chat_raoni_1', 'chat', 'calm', 'Manioc wants dark earth and patience. This soil was made by our grandmothers\' grandmothers, a basket of ash at a time.'),
  line('chat_raoni_2', 'chat', 'calm', 'Take from our gardens with a friend\'s leave, and nobody minds. Take without, and they count it.'),
  line('chat_potira_1', 'chat', 'calm', 'Peach palm, cacao, açaí at the edge of the wet. An orchard is a promise to people not yet born.'),
  line('chat_potira_2', 'chat', 'hopeful', 'The blue morphos are thick on the ridge this year. They say that means a good crossing.'),
  line('chat_caua_1', 'chat', 'calm', 'Buriti fibre for cord, cotton for cloth. A knot is the oldest writing there is.'),
  line('chat_caua_2', 'chat', 'wistful', 'I wove a hammock for a man at the port once. I would like to know if it still holds.'),

  /* ------------------------- Igapó-Açu small talk ------------------ */
  line('chat_jurema_1', 'chat', 'calm', 'A dugout takes a season to burn and scrape out of a cedar. Borrow one with a friend\'s word and bring it back whole.'),
  line('chat_jurema_2', 'chat', 'hopeful', 'When the creek fills, a canoe can run from our bay through the flooded forest right to the foot of the bluff.'),
  line('chat_aritana_1', 'chat', 'tense', 'Pirarucu spoils without salt. That is all this quarrel is. Fish and salt, and people too proud to trade them.'),
  line('chat_aritana_2', 'chat', 'calm', 'Watch for caimans where the lilies are thick. They are only watching back.'),
  line('chat_kaya_1', 'chat', 'calm', 'The botos were in the bay at dawn. They follow the fish, and the fish follow the flood.'),
  line('chat_kaya_2', 'chat', 'hopeful', 'Down the blackwater, past the last bend, the two rivers meet. You can see the line between them from a canoe.'),
  line('chat_piata_1', 'chat', 'calm', 'A net is all knots. Tie one wrong and the whole thing tells you, sooner or later.'),
  line('chat_piata_2', 'chat', 'wistful', 'My daughter married up to the bluff. I leave a potsherd on the pier post for her, in case anyone is carrying.'),
  line('chat_anahi_1', 'chat', 'calm', 'I have carried greenstone and salt and words between these towns for thirty floods. Words weigh the most.'),
  line('chat_anahi_2', 'chat', 'hopeful', 'People forgive a great deal of someone who arrives with full hands.'),
  line('chat_ubirata_1', 'chat', 'calm', 'Turn the fish at noon, bring them in before the rain. The racks will be an arm above water even at the crest.'),
  line('chat_ubirata_2', 'chat', 'tense', 'By the second day our landing is under. Then it is decks and canoes until the river falls.'),
  line('chat_yacy_1', 'chat', 'calm', 'I have seen forty floods from this deck. The river is not angry. It is only early.'),
  line('chat_yacy_2', 'chat', 'tender', 'Whoever you are walking toward, child, walk. Councils are slow. Hearts are not.'),
];

export default entries;
