/* ================================================================== */
/*  Registers the game's content with the engine's registries:         */
/*  affordances from the data table, the built-in interactions, and    */
/*  every scene file. Import this once before running a world.         */
/* ================================================================== */

import { AFFORDANCE_TABLE } from '../data/affordances';
import '../data/scenes';
import { registerAffordance } from './affordances';
import { registerBuiltInInteractions } from './interactions';
import { registerDealings } from './dealings';
import { registerUses } from './uses';
import { registerStory } from './story';
import { registerCombat } from './combat';
import { registerDolphins } from './dolphins';
import { registerHerd } from './herd';
import { registerWildlife } from './wildlife';
import { registerDrops } from './drops';
import { registerHearths } from './hearths';
import { registerTorches } from './torches';

let registered = false;

export function registerContent(): void {
  if (registered) return;
  registered = true;
  AFFORDANCE_TABLE.forEach(registerAffordance);
  registerBuiltInInteractions();
  registerUses();
  registerDealings();
  registerStory();
  registerCombat();
  registerDrops();
  registerTorches();
  registerHearths();
  registerDolphins();
  registerHerd();
  registerWildlife();
}

registerContent();
