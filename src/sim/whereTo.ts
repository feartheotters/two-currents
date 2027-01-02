/* ================================================================== */
/*  Where a step of a road can be met, for the pin on the map. Some    */
/*  steps name their places (`marks` in data/goals.ts). For the rest   */
/*  it is worked out from what the step still lacks: the people not    */
/*  yet won over, the nearest thing that gives what is to be carried,  */
/*  the nearest fire to cook at. A few have no place at all: a dawn    */
/*  comes wherever one is.                                             */
/* ================================================================== */

import { SOAKED } from '../data/afloat';
import { GIFT_GROUPS, type Goal } from '../data/chapters';
import { TRUSTS, type RouteStep } from '../data/goals';
import { findItem } from '../data/items';
import { apart } from '../data/planet';
import { RESIDENTS } from '../data/residents';
import { SNAKES } from '../data/snakes';
import { carvingOf } from '../data/uses';
import { canPlaceClue } from './clues';
import { goalMet, marksOf, type Place } from './deeds';
import { isLit } from './fires';
import { findObject, getLayout } from './layout';
import { standingHeight } from './state';
import { flagKey, partnerOf } from './stats';
import { willTrade } from './temperament';
import { groundHeight } from './terrain';
import { isReady } from './uses';
import type { CharId, GameState, ObjectType, WorldObject } from './types';

/** A mussel bed deeper than this is out of reach. Kept a little inside what the hands allow. */
const BED_DEPTH = 0.9;

interface Seeker {
  state: GameState;
  charId: CharId;
  /** When the step began. */
  since: number;
}

const isDry = ({ state }: Seeker, { x, z }: WorldObject): boolean => state.world.waterLevel - standingHeight(x, z) < SOAKED;

/** The nearest thing of these kinds that will do. If none will just now, the nearest of them all the same: it will again. */
function nearest({ state, charId }: Seeker, types: readonly ObjectType[], fits: (object: WorldObject) => boolean = () => true, name?: string): Place[] {
  const { body } = state.agents[charId];
  let best: { object: WorldObject; far: number; fit: boolean } | null = null;
  for (const object of getLayout().objects) {
    if (!types.includes(object.type)) continue;
    const [far, fit] = [apart(object, body), fits(object)];
    if (!best || (fit && !best.fit) || (fit === best.fit && far < best.far)) best = { object, far, fit };
  }
  return best ? [{ x: best.object.x, z: best.object.z, name: name ?? best.object.label }] : [];
}

const has = ({ state, charId }: Seeker, test: (itemId: string) => boolean, count = 1): boolean => state.characters[charId].inventory.filter(test).length >= count;
const named = (itemId: string): string | undefined => findItem(itemId)?.name;

/** What takes fish from a stake, or the stake itself once they have it. */
function fishing(seeker: Seeker): Place[] {
  const { tools } = seeker.state.characters[seeker.charId];
  if (['bow', 'cast_net', 'hand_line'].some((id) => tools.includes(id))) return nearest(seeker, ['fishing_spot']);
  return nearest(seeker, ['bow_rack', 'net_frame']);
}

/** Where to come by one more of a thing. Something made from another leads to that first. */
function source(seeker: Seeker, itemId: string): Place[] {
  const { state } = seeker;
  const ready = ({ id }: WorldObject): boolean => isReady(state, id);
  switch (itemId) {
    case 'herbs': return nearest(seeker, ['herbs'], ready, named(itemId));
    case 'copaiba_oil': return nearest(seeker, ['copaiba'], ready, named(itemId));
    case 'palm_fibre': return nearest(seeker, ['acai', 'peach_palm'], ({ id }) => isReady(state, `fibre_${id}`), named(itemId));
    case 'firewood': return nearest(seeker, ['firewood', 'driftwood'], undefined, named(itemId));
    case 'remedy': return has(seeker, (id) => id === 'herbs') ? nearest(seeker, ['mortar']) : source(seeker, 'herbs');
    case 'farinha': return has(seeker, (id) => id === 'manioc_root') ? nearest(seeker, ['mortar']) : nearest(seeker, ['manioc'], ({ id }) => (state.flags[`forage_ready_${id}`] ?? 0) <= state.clock.hours);
    case 'dried_fish': {
      const hung = ({ id }: WorldObject): boolean => (state.flags[`drying_${id}`] ?? 0) > 0;
      if (getLayout().objects.some((object) => object.type === 'drying' && hung(object))) return nearest(seeker, ['drying'], hung, named(itemId));
      return has(seeker, (id) => findItem(id)?.driesTo !== undefined) ? nearest(seeker, ['drying']) : fishing(seeker);
    }
    default: return [];
  }
}

/** Where one of the counted actions can be done, or what it needs can be found. */
function doing(seeker: Seeker, action: string): Place[] {
  const { state, charId } = seeker;
  switch (action) {
    case 'cook':
      if (!has(seeker, (id) => findItem(id)?.cooksTo !== undefined)) {
        return nearest(seeker, ['shell_bed'], ({ id, x, z }) => isReady(state, id) && state.world.waterLevel - groundHeight(x, z) < BED_DEPTH, named('mussels'));
      }
      if (!has(seeker, (id) => id === 'firewood')) return source(seeker, 'firewood');
      return nearest(seeker, ['hearth', 'cook_set'], (object) => object.type === 'cook_set' || isLit(state, object));
    case 'pound': return has(seeker, (id) => findItem(id)?.poundsTo !== undefined) ? nearest(seeker, ['mortar']) : source(seeker, 'herbs');
    case 'hang_fish': return has(seeker, (id) => findItem(id)?.driesTo !== undefined) ? nearest(seeker, ['drying'], ({ id }) => (state.flags[`drying_${id}`] ?? 0) <= 0) : fishing(seeker);
    case 'rest': return nearest(seeker, ['hammock', 'hearth', 'platform'], (object) => isDry(seeker, object));
    case 'weave': return has(seeker, (id) => id === 'palm_fibre', 2) ? nearest(seeker, ['loom']) : source(seeker, 'palm_fibre');
    case 'fire_pot': return charId === 'kaue' && has(seeker, (id) => id === 'unfired_pot') && has(seeker, (id) => id === 'firewood') ? nearest(seeker, ['kiln']) : [];
    default: return [];
  }
}

const TOOL_FROM: Record<string, ObjectType> = { sleeping_mat: 'mats', gourd: 'gourds', bow: 'bow_rack' };

function people({ state }: Seeker, ids: readonly string[]): Place[] {
  return ids.flatMap((id) => {
    const agent = state.agents[id];
    return agent ? [{ x: agent.body.x, z: agent.body.z, name: agent.name }] : [];
  });
}

/** Where a goal that is not met yet can be worked at. */
function placesOf(seeker: Seeker, goal: Goal): Place[] {
  const { state, charId, since } = seeker;
  const feeling = (id: string): number => state.agents[id]?.relationships[charId] ?? 0;
  const done = (name: string): boolean => (state.flags[flagKey(charId, name)] ?? 0) > 0;
  if ('carry' in goal) return source(seeker, goal.carry[0]);
  if ('fed' in goal) {
    const fire = findObject(goal.fed);
    return has(seeker, (id) => id === 'firewood') && fire ? [{ x: fire.x, z: fire.z, name: fire.label }] : source(seeker, 'firewood');
  }
  if ('friends' in goal) {
    const rest = RESIDENTS.filter(({ id, settlement }) => (goal.friends === 'any' || settlement === goal.friends) && feeling(id) < goal.feeling).map(({ id }) => id);
    // Trust takes long, so it is asked of those who are closest to it.
    if (goal.feeling < TRUSTS) return people(seeker, rest);
    const won = RESIDENTS.filter(({ id, settlement }) => (goal.friends === 'any' || settlement === goal.friends) && feeling(id) >= goal.feeling).length;
    return people(seeker, rest.sort((a, b) => feeling(b) - feeling(a)).slice(0, goal.count - won));
  }
  if ('traded' in goal) {
    const left = RESIDENTS.filter(({ id, settlement }) => settlement === goal.traded && !done(`traded_${id}`)).map(({ id }) => id);
    const willing = left.filter((id) => state.agents[id] && willTrade(state.agents[id], charId));
    return people(seeker, willing.length > 0 ? willing : left);
  }
  if ('talked' in goal) return people(seeker, goal.talked.filter((id) => (state.flags[flagKey(charId, `talked_${id}`)] ?? -1) < (goal.fresh ? since : 0)));
  if ('gave' in goal && goal.gave.some((what) => what.endsWith('>anyone'))) {
    if (goal.gave.includes('cooked>anyone') && !has(seeker, (id) => GIFT_GROUPS.cooked.includes(id))) return doing(seeker, 'cook');
    return people(seeker, RESIDENTS.map(({ id }) => id).sort((a, b) => apart(state.agents[a].body, state.agents[charId].body) - apart(state.agents[b].body, state.agents[charId].body)).slice(0, 1));
  }
  if ('did' in goal) {
    const options = goal.did.map((action) => doing(seeker, action)).filter((places) => places.length > 0);
    // Whatever they have begun to make comes first.
    return options[0] ?? [];
  }
  if ('signs' in goal) return goal.signs === 'left' ? nearest(seeker, ['post', 'doorframe'], ({ id }) => canPlaceClue(state, charId, id)) : [];
  if ('caught' in goal || ('flag' in goal && goal.flag === 'wonder_giant_fish')) return fishing(seeker);
  if ('tools' in goal) return goal.tools.filter((id) => !state.characters[charId].tools.includes(id)).flatMap((id) => (TOOL_FROM[id] ? nearest(seeker, [TOOL_FROM[id]]) : []));
  if ('anyTool' in goal) return goal.anyTool.slice(0, 1).flatMap((id) => (TOOL_FROM[id] ? nearest(seeker, [TOOL_FROM[id]]) : []));
  if ('carvings' in goal) return nearest(seeker, ['carved_post'], ({ id }) => !done(`read_${carvingOf(id)}`));
  if ('flag' in goal && goal.flag === 'snake.secrets') {
    const { body } = state.agents[charId];
    const quiet = (id: string): number => ((state.flags[`snake.quiet_${id}`] ?? 0) > state.clock.hours ? 1 : 0);
    // One that is near is where it is. The others are somewhere about where they live.
    const snakes = SNAKES.filter(({ id }) => !['gone', 'down'].includes(state.combat.animals[id]?.mode ?? 'calm')).map(({ id, x, z }) => ({ quiet: quiet(id), at: state.combat.animals[id] ?? { x, z } }));
    return snakes.sort((a, b) => a.quiet - b.quiet || apart(a.at, body) - apart(b.at, body)).slice(0, 1).map(({ at }) => ({ x: at.x, z: at.z, name: 'A snake' }));
  }
  return [];
}

/** How near a post has to be to a named stretch of trail to count as the one there. */
const POST_REACH = 30;

/** The places a step named that still have something to give: not where the sign has been read, or one's own already hangs. */
function withSigns({ state, charId }: Seeker, step: RouteStep, places: Place[]): Place[] {
  const goal = step.goals.find((entry) => 'signs' in entry);
  if (!goal || !('signs' in goal)) return places;
  const spent = state.clues.filter(({ author, discovered }) => (goal.signs === 'read' ? author === partnerOf(charId) && discovered : author === charId)).flatMap(({ anchorId }) => findObject(anchorId) ?? []);
  return places.filter((place) => !spent.some((post) => apart(post, place) < POST_REACH));
}

/** Everywhere this step can be got on with now, the nearest first. Empty if it has no one place. */
export function placesFor(state: GameState, charId: CharId, step: RouteStep, since: number): Place[] {
  const seeker: Seeker = { state, charId, since };
  const ids = step.marksFor?.[charId] ?? step.marks ?? [];
  const marked = withSigns(seeker, step, marksOf(state, step, ids, since));
  const places = marked.length > 0 ? marked : step.goals.filter((goal) => !goalMet(state, charId, goal, since)).flatMap((goal) => placesOf(seeker, goal));
  const { body } = state.agents[charId];
  return places.sort((a, b) => apart(a, body) - apart(b, body));
}
