/* ================================================================== */
/*  What the bars at the top of the screen mean, and what to do about  */
/*  them. Shown when one is tapped. Every line here has to be true of  */
/*  the game: the numbers come from the rules, and tests/meters.test.ts */
/*  checks the rest. Change a rule, and look here.                     */
/* ================================================================== */

import { ITEMS, type Lift } from './items';
import { RULES, WATER } from './rules';
import { findStat } from './stats';
import { FALL } from './trunks';
import { USES } from './uses';
import { FIGHT, REMEDIES } from './weapons';

export type MeterId = 'river' | 'health' | 'endurance';

export interface MeterGuide {
  title: string;
  glyph: string;
  /** What it is. */
  about: string;
  /** What brings it down. The river has none: nobody moves it. */
  drains: readonly string[];
  /** Heading for the list below. */
  help: string;
  ways: ReadonlyArray<{ lead: string; text: string }>;
  note?: string;
  /** The pack holds something for it. */
  pack: boolean;
}

export const METER_IDS: readonly MeterId[] = ['river', 'health', 'endurance'];

/** Below these the bar changes colour. */
export const METER_LOW = { health: 35, endurance: 3 } as const;

const most = (path: string): number => findStat(path)?.max ?? 1;
const swimSeconds = Math.round(most('endurance') * RULES.swimEnduranceSec);
const climbSeconds = Math.round(most('endurance') * RULES.climbEnduranceSec);
const runSeconds = Math.round(most('endurance') * RULES.sprintEnduranceSec);
const refillMinutes = Math.round((most('endurance') * RULES.recoverEnduranceSec) / 60);
/** What the dishes for one bar do, as a sentence for each. */
const dishes = (stat: Lift['stat']): string =>
  ITEMS.flatMap(({ name, lifts }) => (lifts?.stat === stat ? `${name} adds ${lifts.by} for ${lifts.minutes} minutes.` : [])).join(' ');
const [remedy, oil, herbs] = ['remedy', 'copaiba_oil', 'herbs'].map((id) => REMEDIES[id]);

export const METERS: Record<MeterId, MeterGuide> = {
  river: {
    title: 'The river',
    glyph: '≈',
    about: `How high the river stands. An empty bar is the river at the first dawn, and a full one is the solstice flood. Nobody can raise or lower it. It climbs by day, crests at dusk on day ${WATER.peakDay}, stands for half a day, and then slowly falls.`,
    drains: [],
    help: 'What you can do about it',
    ways: [
      { lead: 'Cross on foot early.', text: 'The ford is cut by midday on day 2, and the causeway by that evening. Both can be waded again once the river has fallen.' },
      { lead: 'Take the ridge trail.', text: 'It stays dry however high the river comes.' },
      { lead: 'Go by canoe.', text: 'From the first afternoon there is water enough to paddle through the flooded forest between the towns.' },
      { lead: 'Keep to higher ground.', text: 'At the port landing the flood puts out the fire and sets things adrift. Rest, and leave what you put down, further up.' },
      { lead: 'Read the flood marker.', text: 'It stands at the port, and says whether the causeway can still be crossed.' },
    ],
    pack: false,
  },
  health: {
    title: 'Health',
    glyph: '✚',
    about: `How whole your body is. It does not come back by itself, however long you wait or rest. If it runs out you fall, lie there a few seconds, and get up with ${FIGHT.playerUpHealth} of ${most('health')}.`,
    drains: ['Blows and poisoned darts in a fight', 'Bites from a jaguar, a caiman or a snake, and the coils of a boa or an anaconda', `Falls of more than ${FALL.safe} metres, unless you land in deep water`],
    help: 'Ways to raise it',
    ways: [
      { lead: 'Tend your wounds.', text: `Open the pack, pick a remedy, and tend your wounds with it. Fever remedy gives back ${remedy}, copaíba oil ${oil} and healing herbs ${herbs}. Any of them stops poison too.` },
      { lead: 'Cook a strengthening dish.', text: `Eating one fills the whole bar and makes it hold more for a while. ${dishes('health')} The food tab of the pack lists what goes in.` },
      { lead: 'Look for herbs and oil.', text: 'Healing herbs hang drying in the houses. Copaíba trees, which give oil, stand beside the trails. The trading mats at the port have both.' },
      { lead: 'Pound your herbs.', text: 'A mortar turns healing herbs into fever remedy, which is far stronger.' },
      { lead: 'Know the animals.', text: 'Never run from a jaguar: stand still and face her. If a caiman or an anaconda comes, get out of the water. Look up for boas, and stop when dry leaves buzz at your feet.' },
    ],
    note: 'Other food gives endurance, not health.',
    pack: true,
  },
  endurance: {
    title: 'Endurance',
    glyph: '⚡',
    about: 'The strength you have for swimming, climbing rocks, swinging on vines, running and fighting. If it runs out while you swim, the current carries you back to where you last stood on dry ground. If it runs out on a rock, you let yourself down and have to get some back before you climb again. If it runs out while you run, you slow down until some is back.',
    drains: [`Swimming: a full bar lasts about ${swimSeconds} seconds`, `Climbing rocks: about ${climbSeconds} seconds going up or across, and longer coming down or holding still`, 'Swinging on vines: half as fast as climbing rocks', `Running, or paddling hard, with Run on: a full bar lasts about ${runSeconds} seconds`, 'Holding on to a dolphin, a tapir or the giant eagle until it is tame', 'Every blow you strike and every shot', 'Rain, while you are out in it'],
    help: 'Ways to raise it',
    ways: [
      { lead: 'Catch your breath.', text: `It comes back slowly by itself while you stand, walk or paddle gently: about ${refillMinutes} minutes for the whole bar. Not in the rain, unless you are under a roof.` },
      { lead: 'Cook a strengthening dish.', text: `Eating one fills the whole bar and makes it hold more for a while. ${dishes('endurance')} The food tab of the pack lists what goes in.` },
      { lead: 'Eat.', text: 'Open the pack, pick some food, and eat it. Of plain food, grilled fish and roast meat give the most, so cook your catch over a fire.' },
      { lead: 'Rest.', text: `Lie in a hammock, on a bed or by a fire. By a fire you have fed with firewood it comes back ${USES.fedFireRest === 2 ? 'twice' : `${USES.fedFireRest} times`} as fast. With a sleeping mat you can rest anywhere dry.` },
      { lead: 'Drink.', text: `The water jars in the houses are for everyone. Take a gourd and you can carry ${USES.gourdDrinks} more drinks.` },
      { lead: 'Gather food.', text: 'Pick açaí, peach palm, cacao and manioc, gather mussels, or fish from a stake.' },
      { lead: 'Ask the healer.', text: 'Once Ubirajara, in Itá-Mirim, thinks well of you, ask for a favour and be tended.' },
      { lead: 'Reach a goal.', text: 'Each goal you finish fills the whole bar.' },
      { lead: 'Spare it.', text: 'Move without Run, cross water in a canoe, or ride. Once an animal is tame, riding it costs nothing, however fast it goes, and your strength comes back on the way.' },
    ],
    pack: true,
  },
};
