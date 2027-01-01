/* ================================================================== */
/*  Carrying a torch, and setting small fires in the forest with it.   */
/*  A torch needs one free hand and dry air. A fire needs fallen       */
/*  leaves under it, and nothing near that should not burn.            */
/* ================================================================== */

import { BLAZE, TORCH } from '../data/fires';
import { apart, gap, wrap } from '../data/planet';
import { registerInteraction, type InteractionContext } from './affordances';
import { blazeNow, isBurning, isTorchLit, torchLeft } from './blazes';
import { carriesPeople, mountKind } from './bonds';
import { hurtPerson, turnTail } from './combat';
import { isDown } from './fighters';
import { isLit } from './fires';
import { handAt, handle } from './handling';
import { buildingAt, getLayout } from './layout';
import { asPlayer, players } from './players';
import { standingHeight } from './state';
import { flagKey } from './stats';
import { isRaining } from './surprises';
import { deckAt, forestAt, groundBlend, groundHeight } from './terrain';
import { settlementAt } from './useObjects';
import type { AgentState, GameState, WorldEvent } from './types';
import type { World } from './world';

type Spot = { x: number; z: number };

/* ------------------------------- Torch ----------------------------- */

/** Why a torch cannot burn in someone's hand right now, as the note that says so. Null if it can. */
function torchTrouble(state: GameState, { id, body }: AgentState): string | null {
  if (body.mode === 'swim' || body.dive || (body.mode === 'ride' && mountKind(body.ride?.mount ?? '') === 'boto')) return 'toast_torch_wet';
  if (body.mode === 'climb' || body.mode === 'swing' || body.haul) return 'toast_torch_hands';
  const held = state.combat.wielding[id];
  return held && held !== 'fists' ? 'toast_torch_weapon' : null;
}

/** The nearest fire that burns within reach of a torch. */
function fireBy(state: GameState, at: Spot): Spot | null {
  const hearths = getLayout().objects.filter((object) => object.type === 'hearth' && apart(object, at) < TORCH.fromFire && isLit(state, object));
  const blazes = Object.entries(state.blazes).filter(([id, blaze]) => apart(blaze, at) < TORCH.fromFire && isLit(state, { ...blaze, id })).map(([, blaze]) => blaze);
  return [...hearths, ...blazes].sort((a, b) => apart(a, at) - apart(b, at))[0] ?? null;
}

const roofed = ({ x, z }: Spot): boolean => buildingAt(x, z) !== null;

function lightTorch(context: InteractionContext): void {
  const { state, actor, charId, target } = context;
  const { torch, inventory } = state.characters[charId];
  const say = (proseId: string): void => context.emit({ type: 'toast', proseId });
  if (torch.until !== null) return;
  // Taking it up puts the weapon away.
  const held = state.combat.wielding[actor.id];
  delete state.combat.wielding[actor.id];
  const trouble = torchTrouble(state, actor);
  const fire = fireBy(state, actor.body);
  const refuse = (proseId: string): void => {
    if (held) state.combat.wielding[actor.id] = held;
    say(proseId);
  };
  if (trouble) return refuse(trouble === 'toast_torch_wet' ? 'toast_torch_not_in_water' : trouble);
  if (!fire && isRaining(state) && !roofed(actor.body)) return refuse('toast_torch_rain');
  const spent = torch.left <= 0;
  if (spent && !inventory.includes('firewood')) return refuse('toast_torch_spent');
  if (spent) inventory.splice(inventory.indexOf('firewood'), 1);
  torch.until = state.clock.hours + (spent ? TORCH.hours : torch.left);
  torch.left = 0;
  if (actor.body.mode === 'foot' || actor.body.mode === 'canoe') {
    const y = standingHeight(actor.body.x, actor.body.z);
    if (fire && target.type === 'self' && actor.body.mode === 'foot') {
      actor.body.yaw = Math.atan2(gap(fire.x - actor.body.x), gap(fire.z - actor.body.z));
      const near = Math.min(1, apart(fire, actor.body) - 0.2);
      handle(state, actor, 'kindle', 'torch', { x: actor.body.x + Math.sin(actor.body.yaw) * near, y: y + 0.4, z: actor.body.z + Math.cos(actor.body.yaw) * near });
    } else if (target.type !== 'self') handle(state, actor, 'kindle', 'torch', handAt(target, actor), { targetId: target.id });
    else handle(state, actor, 'tend', 'torch', { ...actor.body, y: y + 1 });
  }
  say(spent ? 'toast_torch_new' : fire ? 'toast_torch_lit' : 'toast_torch_drilled');
}

function douse(state: GameState, agent: AgentState): void {
  if (!agent.charId) return;
  state.characters[agent.charId].torch = { until: null, left: torchLeft(state, agent.charId) };
}

/** What becomes of a player's torch as they go about. */
export function stepTorch(state: GameState, player: AgentState, emit: (event: WorldEvent) => void): void {
  const { charId } = player;
  if (!charId || !isTorchLit(state, charId)) return;
  const left = torchLeft(state, charId);
  const resting = (state.flags[flagKey(charId, 'resting')] ?? 0) > 0;
  const trouble = left <= 0 ? 'toast_torch_burnt' : torchTrouble(state, player) ?? (isDown(state, player.id) ? 'toast_torch_dropped' : resting ? 'toast_torch_rest' : null);
  if (trouble) {
    douse(state, player);
    return emit({ type: 'toast', proseId: trouble });
  }
  const told = flagKey(charId, 'torch_low');
  const { until } = state.characters[charId].torch;
  if (left > TORCH.low || state.flags[told] === until) return;
  state.flags[told] = until ?? 0;
  emit({ type: 'toast', proseId: 'toast_torch_low' });
}

/* ---------------------------- Forest fires ------------------------- */

const burningBy = (state: GameState, charId: string | null): number => Object.values(state.blazes).filter((blaze) => blaze.by === charId && isBurning(blaze, state.clock.hours)).length;

/** Why no fire can be set at a place, as the note that says so. Null if one can. */
export function blazeTrouble(state: GameState, at: Spot): string | null {
  const ground = groundHeight(at.x, at.z);
  if (isRaining(state)) return 'toast_blaze_rain';
  if (settlementAt(at.x, at.z) || getLayout().buildings.some((house) => apart(house, at) < house.halfLength + BLAZE.clear)) return 'toast_blaze_town';
  if (state.world.waterLevel > ground - 0.12) return 'toast_blaze_wet';
  const { earth, mud, pale, rock } = groundBlend(at.x, at.z, ground);
  if (deckAt(at.x, at.z) !== null || standingHeight(at.x, at.z) > ground + 0.1 || Math.max(earth, pale, rock) > 0.45 || forestAt(at.x, at.z) < 0.25) return 'toast_blaze_bare';
  if (mud > 0.6) return 'toast_blaze_wet';
  const near = [...getLayout().objects.filter(({ type }) => type === 'hearth'), ...Object.values(state.canoes)].some((thing) => apart(thing, at) < BLAZE.clear);
  return near || Object.values(state.blazes).some((blaze) => apart(blaze, at) < BLAZE.apart) ? 'toast_blaze_near' : null;
}

/** Where a fire would be set by someone: ahead of them, on ground as high as they stand on, clear of trunks. */
export function blazeSpot({ body }: AgentState): Spot | null {
  if (body.mode !== 'foot' || !body.grounded || body.haul) return null;
  for (const turn of [0, 0.5, -0.5, 1, -1, 1.6, -1.6]) {
    const at = { x: wrap(body.x + Math.sin(body.yaw + turn) * BLAZE.ahead), z: wrap(body.z + Math.cos(body.yaw + turn) * BLAZE.ahead) };
    if (Math.abs(groundHeight(at.x, at.z) - body.y) < 0.45 && getLayout().colliders.clearance(at.x, at.z) > 0.35) return at;
  }
  return null;
}

function setBlaze(context: InteractionContext): void {
  const { state, actor, charId } = context;
  const say = (proseId: string): void => context.emit({ type: 'toast', proseId });
  const at = blazeSpot(actor);
  if (!at) return say('toast_blaze_where');
  const trouble = burningBy(state, charId) >= BLAZE.atOnce ? 'toast_blaze_enough' : blazeTrouble(state, at);
  if (trouble) return say(trouble);
  actor.body.yaw = Math.atan2(gap(at.x - actor.body.x), gap(at.z - actor.body.z));
  const id = `blaze_${1 + Math.max(0, ...Object.keys(state.blazes).map((key) => Number(key.slice(6))))}`;
  const { hours } = state.clock;
  state.blazes[id] = { ...at, lit: hours, until: hours + BLAZE.burns, by: charId };
  for (const old of Object.keys(state.blazes).slice(0, -BLAZE.kept)) delete state.blazes[old];
  handle(state, actor, 'kindle', 'torch', { ...at, y: groundHeight(at.x, at.z) + 0.22 }, { targetId: id });
  say('toast_blaze_set');
}

function stampOut(context: InteractionContext): void {
  const { state, actor, target } = context;
  const blaze = state.blazes[target.id];
  if (!blaze) return;
  blaze.out = state.clock.hours + 0.04;
  handle(state, actor, 'touch', null, handAt(target, actor), { targetId: target.id });
  context.emit({ type: 'toast', proseId: 'toast_blaze_out' });
}

/** Rain and the river put fires out. Bare feet feel them, and animals leave. */
export function stepBlazes(world: World): void {
  const { state } = world;
  const { hours } = state.clock;
  if (state.phase !== 'playing' || state.meta.tick % BLAZE.burn.every !== 0) return;
  for (const [id, blaze] of Object.entries(state.blazes)) {
    const now = blazeNow(blaze, hours);
    if (now.scar <= 0) {
      delete state.blazes[id];
      continue;
    }
    if (now.line <= 0 && now.heap <= 0) continue;
    if (blaze.out === undefined && (isRaining(state) || state.world.waterLevel > groundHeight(blaze.x, blaze.z))) {
      blaze.out = hours;
      for (const player of players(state)) if (player.charId && apart(player.body, blaze) < 20) world.events.push({ type: 'toast', proseId: 'toast_blaze_rained', for: player.charId });
      continue;
    }
    for (const player of players(state)) if (!world.absent.has(player.id)) asPlayer(world, player.id, () => scorch(world, player, apart(player.body, blaze), now));
    for (const animal of Object.values(state.combat.animals)) {
      if (animal.mode === 'calm' && animal.species !== 'caiman' && apart(animal, blaze) < BLAZE.scares && !carriesPeople(animal.species)) turnTail(world, animal);
    }
  }
}

function scorch(world: World, player: AgentState, away: number, { reach, line, heap }: ReturnType<typeof blazeNow>): void {
  const { body } = player;
  const { burn } = BLAZE;
  if (body.mode !== 'foot' || body.y > standingHeight(body.x, body.z) + 0.35) return;
  const harm = heap > 0.2 && away < burn.core ? burn.middle : line > 0.3 && Math.abs(away - reach) < burn.width ? burn.line : 0;
  if (harm === 0) return;
  hurtPerson(world, player, harm, '', false);
  const told = flagKey(player.charId ?? 'yara', 'scorched');
  if ((world.state.flags[told] ?? -1) > world.state.clock.hours - 1) return;
  world.state.flags[told] = world.state.clock.hours;
  world.events.push({ type: 'toast', proseId: 'toast_blaze_hot', ...(player.charId ? { for: player.charId } : {}) });
}

export function registerTorches(): void {
  registerInteraction('light_torch', lightTorch);
  registerInteraction('douse_torch', ({ state, actor, emit }) => {
    douse(state, actor);
    emit({ type: 'toast', proseId: 'toast_torch_out' });
  });
  registerInteraction('set_blaze', setBlaze);
  registerInteraction('stamp_out', stampOut);
}
