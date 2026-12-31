/* ================================================================== */
/*  Fishing. You cast at a fishing stake with whatever you carry: a    */
/*  bow by day, a net, or a baited line. Then you wait. When the fish  */
/*  takes, there is a moment to strike. Too soon scares it off, too    */
/*  late and it is gone. Walking away pulls the line in.               */
/* ================================================================== */

import { gap } from '../data/planet';
import { findItem, findTool } from '../data/items';
import { CLOCK } from '../data/rules';
import { OTTER } from '../data/wildlife';
import { BITE_WAIT, FISHING, type FishingRule } from '../data/uses';
import type { InteractionContext } from './affordances';
import { horizontalSpeed } from './controller';
import { draw } from './rng';
import { handle } from './handling';
import { findObject } from './layout';
import { whatFits } from './pack';
import { flagKey } from './stats';
import { groundHeight } from './terrain';
import { waterOf } from './useObjects';
import type { GameState, WorldEvent } from './types';

/** There must be this much water over the spot to fish it. */
const MIN_DEPTH = 0.3;

export function isDaylight(hours: number): boolean {
  const hour = hours % 24;
  return hour > CLOCK.sunrise && hour < CLOCK.sunset;
}

/** The way of fishing open to someone right now, or the reason there is none. */
export function fishingMethod(state: GameState, charId: InteractionContext['charId']): FishingRule | 'no_tool' | 'too_dark' | 'no_bait' {
  const { tools, inventory } = state.characters[charId];
  const carried = FISHING.filter((rule) => tools.includes(rule.tool));
  if (carried.length === 0) return 'no_tool';
  const day = isDaylight(state.clock.hours);
  const lit = carried.filter((rule) => day || !rule.dayOnly);
  if (lit.length === 0) return 'too_dark';
  return lit.find((rule) => !rule.bait || inventory.includes('bait')) ?? 'no_bait';
}

/** Where the line goes into the water. */
function onWater(state: GameState, spotId: string): { x: number; y: number; z: number } {
  const stake = findObject(spotId);
  return { ...(stake ? waterOf(stake) : { x: 0, z: 0 }), y: state.world.waterLevel };
}

/** What bites at this hour, with its share of the bites. */
function biting(state: GameState, rule: FishingRule): FishingRule['day'] {
  return isDaylight(state.clock.hours) || rule.night.length === 0 ? rule.day : rule.night;
}

function pickSpecies(state: GameState, rule: FishingRule): string {
  const table = biting(state, rule);
  let roll = draw(state.meta) * table.reduce((sum, [, share]) => sum + share, 0);
  for (const [species, share] of table) {
    roll -= share;
    if (roll <= 0) return species;
  }
  return table[0][0];
}

/** Casts. The bite comes a few seconds later. */
export function cast(context: InteractionContext): void {
  const { state, charId, actor, target } = context;
  const rule = fishingMethod(state, charId);
  const water = waterOf(findObject(target.id) ?? { x: target.x, z: target.z, tag: '' });
  actor.body.yaw = Math.atan2(gap(water.x - actor.body.x), gap(water.z - actor.body.z));
  if (state.world.waterLevel - groundHeight(water.x, water.z) < MIN_DEPTH) return context.emit({ type: 'toast', proseId: 'toast_fish_no_water' });
  if (typeof rule === 'string') return context.emit({ type: 'toast', proseId: `toast_fish_${rule}` });
  // Which fish it will be nobody knows. There has to be a place for one of them.
  if (whatFits(state, charId, biting(state, rule).map(([species]) => species), rule.bait ? ['bait'] : []).length === 0) return context.emit({ type: 'toast', proseId: 'toast_pack_full' });
  if (rule.bait) state.characters[charId].inventory.splice(state.characters[charId].inventory.indexOf('bait'), 1);
  // Where the otters have driven a shoal in, they bite sooner, and more come up.
  const shoal = (state.flags[`shoal_${target.id}`] ?? 0) > state.clock.hours;
  const biteAt = state.clock.seconds + (BITE_WAIT[0] + draw(state.meta) * BITE_WAIT[1]) * (shoal ? OTTER.bites : 1);
  state.fishing = { charId, spotId: target.id, method: rule.tool, biteAt, goneAt: biteAt + rule.window, species: pickSpecies(state, rule), count: rule.count + (shoal ? OTTER.more : 0), told: false };
  const seconds = biteAt + rule.window + 1 - state.clock.seconds;
  handle(state, actor, 'angle', rule.tool, onWater(state, target.id), { seconds, targetId: target.id });
  context.emit({ type: 'toast', proseId: 'toast_fish_cast', vars: { tool: findTool(rule.tool)?.name ?? rule.tool } });
}

/** Strikes. Only in the moment after the bite does anything come up. */
export function strike(context: InteractionContext): void {
  const { state, charId, actor } = context;
  const line = state.fishing;
  if (!line || line.charId !== charId) return;
  state.fishing = null;
  const now = state.clock.seconds;
  const spot = onWater(state, line.spotId);
  handle(state, actor, 'haul', null, spot, { other: line.method, targetId: line.spotId });
  if (now < line.biteAt) return context.emit({ type: 'toast', proseId: 'toast_fish_too_soon' });
  const landed = whatFits(state, charId, new Array<string>(line.count).fill(line.species)).length;
  const name = findItem(line.species)?.name ?? line.species;
  if (landed === 0) return context.emit({ type: 'toast', proseId: 'toast_fish_no_room', vars: { item: name } });
  for (let i = 0; i < landed; i += 1) state.characters[charId].inventory.push(line.species);
  handle(state, actor, 'haul', line.species, spot, { other: line.method, targetId: line.spotId });
  state.flags[`caught_${charId}`] = (state.flags[`caught_${charId}`] ?? 0) + landed;
  if (line.species === 'pirarucu') state.flags[flagKey(charId, 'landed_pirarucu')] = 1;
  context.emit({ type: 'catch', agentId: context.actor.id, targetId: line.species, proseId: landed > 1 ? 'toast_fish_caught_many' : 'toast_fish_caught', vars: { item: name, count: String(landed) } });
}

/** Runs while a line is out: tells of the bite, loses the fish that is left too long, and reels in if the fisher walks off. */
export function stepFishing(state: GameState, emit: (event: WorldEvent) => void): void {
  const line = state.fishing;
  if (!line) return;
  const fisher = state.agents[line.charId];
  const now = state.clock.seconds;
  if (!fisher || horizontalSpeed(fisher.body) > 0.5 || fisher.task.targetId !== line.spotId) {
    state.fishing = null;
    emit({ type: 'toast', proseId: 'toast_fish_reeled_in' });
  } else if (now >= line.goneAt) {
    state.fishing = null;
    emit({ type: 'toast', proseId: 'toast_fish_got_away' });
  } else if (now >= line.biteAt && !line.told) {
    line.told = true;
    emit({ type: 'bite', agentId: line.charId, targetId: line.spotId, proseId: 'toast_fish_bite' });
  }
}
