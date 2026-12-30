/* ================================================================== */
/*  What each lover alone knows how to make. Each step is one action:  */
/*  its id is the affordance and the interaction. To add a craft, add  */
/*  a step here, a row in data/affordances.ts with `lover`, and the    */
/*  words for the pack in data/ui.ts.                                  */
/* ================================================================== */

import type { CharId } from '../sim/types';
import type { HandlingId } from './handling';

export interface CraftStep {
  id: string;
  /** Short name for the button in the pack. */
  label: string;
  /** What it uses up. The first is what is seen in the hands. */
  needs: ReadonlyArray<readonly [itemId: string, count: number]>;
  makes: string;
  /** Where it is done, in words. Null: anywhere dry, straight from the pack. */
  place: string | null;
  move: HandlingId;
}

export interface Skill {
  name: string;
  /** Where the materials come from. */
  hint: string;
  steps: readonly CraftStep[];
}

export const SKILLS: Record<CharId, Skill> = {
  yara: {
    name: 'Basket weaving',
    hint: 'Arumã cane grows in wet ground near the river. Palm fibre is cut from açaí and peach palms.',
    steps: [{ id: 'weave_basket', label: 'Weave', needs: [['aruma_cane', 3], ['palm_fibre', 1]], makes: 'carry_basket', place: null, move: 'shape' }],
  },
  kaue: {
    name: 'Pottery',
    hint: 'Clay is dug from the clay banks. Firewood lies by the houses. The kiln stands on the east side of Itá-Mirim.',
    steps: [
      { id: 'shape_pot', label: 'Shape', needs: [['clay', 2]], makes: 'unfired_pot', place: 'at the kiln', move: 'shape' },
      { id: 'fire_pot', label: 'Fire', needs: [['unfired_pot', 1], ['firewood', 1]], makes: 'painted_pot', place: 'at the kiln', move: 'cook' },
    ],
  },
};
