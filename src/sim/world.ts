/* ================================================================== */
/*  The world simulation. Host-authoritative in shape: one             */
/*  stepWorld(dt) advances everything. Player control arrives only as  */
/*  queued InputIntents over the transport; what happened leaves as a  */
/*  list of WorldEvents over the same transport. There is no second    */
/*  code path for local play.                                          */
/* ================================================================== */

import { gap } from '../data/planet';
import { FIRE, SOAKED } from '../data/afloat';
import { ISLAND } from '../data/places';
import { CLOCK, MOTOR, PAD, RULES } from '../data/rules';
import { FALL } from '../data/trunks';
import { USES } from '../data/uses';
import { driftOf } from './afloat';
import { stepBlazes, stepTorch } from './torches';
import { stepAttention } from './attention';
import { affordancesFor, describeTarget, getAffordance, getInteraction, isCutOff, reachOf, SELF, selfTarget, type AffordanceDef, type Target } from './affordances';
import { boardings, crewStepping, HULL, onHull } from './boating';
import { isHeld, sendDown } from './talons';
import { climbCommand, fallHarm, holdsTo, letGo, ON_ROCK, takeHold, trunkAhead } from './climb';
import { fightCommand, hampered, hurtPerson, leaveAlone, playerFight, stepCombat } from './combat';
import { updateCompanion } from './companion';
import { NO_MOVE, horizontalSpeed, stepMotor } from './controller';
import { mountKind } from './bonds';
import { chase, noteRide, whistle } from './dolphins';
import { diveFromBoat } from './dive';
import { heave, heldBy } from './snakes';
import { catchFall, chaseSteed, leapOnto, leapsFromTree, noteSteed } from './herd';
import { dueEnding } from './endings';
import { isDown } from './fighters';
import { firesDrowned } from './fires';
import { stepFishing } from './fishing';
import { stepGoals } from './goals';
import { noteDid } from './deeds';
import { followPartner, stepStory } from './story';
import { isRaining, stepSurprises } from './surprises';
import { stepHearsay } from './dealings';
import { stepDiscovery, type Laps } from './discovery';
import { reveal, sightFrom } from './mapping';
import { createNotice, noteAct, reactionCommand, stepReactions, type Notice } from './reactions';
import { clearPath, distanceTo, hasPath, steerAlongPath, walkTo } from './mover';
import { addJournal } from './interactions';
import { updateResident } from './npc';
import { asPlayer, IDLE_INTENT, isPlayer, newControl, players, type Control } from './players';
import { besidePad, padAhead, padIndex, padNear, padOf, padUnder, startHaul } from './pads';
import { reposeOf, seatOf } from './repose';
import { bumpStat, flagKey } from './stats';
import { wearOff } from './meals';
import { buildingAt } from './layout';
import { holdRock } from './rockClimb';
import { isPerched, leavePerch } from './perching';
import { createEnv, type WorldEnv } from './env';
import { giveWay, keptOff } from './solids';
import { dropOff, hangsOn, jumpForVine, vineAhead, vineFromTree } from './swing';
import { idleTask, playerAgent, standingHeight } from './state';
import { stepHearths, stepJourney } from './hearths';
import { goAlone } from './together';
import { groundHeight } from './terrain';
import { travelCommand, travelTo, type Travel } from './travel';
import { LocalTransport, type Msg, type Transport } from './transport';
import { canWade, waterLevelAt } from './water';
import type { AgentState, AnimKey, Body, CharId, GameState, InputIntent, Landing, MoveCommand, Task, WorldEvent } from './types';
import { distance } from './math';

/* ------------------------------ World ------------------------------ */

export interface World {
  state: GameState;
  transport: Transport;
  env: WorldEnv;
  /** Intents received and not yet applied, oldest first. */
  inbox: InputIntent[];
  /** The last intent applied. Held between ticks so movement continues. */
  held: InputIntent;
  /** Events raised during the current tick. */
  events: WorldEvent[];
  /** Tasks set aside while an NPC greets or waits for someone. Not saved. */
  interrupted: Map<string, Task>;
  /** Second wheel pick for each actor's pending affordance. */
  pendingArgs: Map<string, string | null>;
  /** Where each lover last stood on dry ground. */
  dryGround: Map<string, { x: number; z: number }>;
  /** Where the player is going by themselves, after a double click. Null when they are not. Not saved. */
  travel: Travel | null;
  /** Who the player has greeted and is choosing what to do with, and when their greeting ends. Not saved. */
  attending: { id: string; greetedUntil: number } | null;
  /** The second player's share of the four above and the inbox, in co-op. */
  second: Control;
  /** Players who are watching a scene or have lost their connection. They stand still and come to no harm. */
  absent: Set<string>;
  /** How far round the world each player has got. Not saved. */
  laps: Laps;
  /** What people have noticed the players doing. Not saved. */
  notice: Notice;
}

export { IDLE_INTENT };

/** Wraps a state in a runnable world and wires the transport. */
export function createWorld(state: GameState, transport: Transport = new LocalTransport()): World {
  const world: World = { state, transport, env: createEnv(state), inbox: [], held: IDLE_INTENT, events: [], interrupted: new Map(), pendingArgs: new Map(), dryGround: new Map(), travel: null, attending: null, second: newControl(), absent: new Set(), laps: new Map(), notice: createNotice() };
  transport.onMessage((msg: Msg) => {
    if (msg.kind === 'intent') (state.other && msg.from === state.other.charId ? world.second : world).inbox.push(msg.intent);
  });
  transport.send({ kind: 'hello', sessionId: state.meta.sessionId });
  return world;
}

/** Queues one tick of player control. Local input and a future remote peer both call this. */
export function submitIntent(world: World, intent: InputIntent, from = 'local'): void {
  world.transport.send({ kind: 'intent', from, tick: world.state.meta.tick, intent });
}

/* ----------------------------- Helpers ----------------------------- */

export { addJournal };

export function emit(world: World, event: WorldEvent): void {
  const { state } = world;
  // What is worked out for one player is told to that player. Sounds and voices are there for anyone near.
  if (state.other?.acting && state.playerChar && !event.sound && event.type !== 'speech') event.for ??= state.playerChar;
  world.events.push(event);
}

export function say(world: World, agent: AgentState, proseId: string, vars: Record<string, string> = {}, seconds = 4.5): void {
  agent.speech = { proseId, vars, until: world.state.clock.seconds + seconds };
  emit(world, { type: 'speech', agentId: agent.id, proseId, vars });
}

export function hourOfDay(state: GameState): number {
  return state.clock.hours % 24;
}

export function dayNumber(state: GameState): number {
  return Math.floor(state.clock.hours / 24) + 1;
}

export function targetOf(world: World, id: string, actor?: AgentState): Target | null {
  return id === SELF && actor ? selfTarget(actor) : describeTarget(world.state, id, standingHeight);
}

/** Gives an agent a short held pose, such as harvesting or talking. */
export function holdPose(world: World, agent: AgentState, anim: AnimKey, seconds: number): void {
  agent.task = { ...idleTask(agent.body.x, agent.body.z), kind: 'wait', anim, until: world.state.clock.seconds + seconds };
}

/* ------------------------------ Clock ------------------------------ */

function stepClock(world: World, dt: number): void {
  const { state } = world;
  const before = state.world.waterLevel;
  state.clock.seconds += dt;
  state.clock.hours += (dt * 24) / CLOCK.dayLengthSec;
  state.world.waterLevel = waterLevelAt(state.clock.hours);
  if (Math.floor(before * 2) !== Math.floor(state.world.waterLevel * 2)) emit(world, { type: 'flood', value: state.world.waterLevel });
  if (state.phase !== 'playing') return;
  for (const fire of firesDrowned(state, before)) {
    for (const player of players(state)) {
      if (player.charId && distanceTo(player, fire.x, fire.z) < FIRE.noticed) emit(world, { type: 'toast', targetId: fire.id, proseId: 'toast_fire_drowned', for: player.charId });
    }
  }
}

/* -------------------------- Player control ------------------------- */

function intentToCommand(intent: InputIntent): MoveCommand {
  const sin = Math.sin(intent.look.yaw);
  const cos = Math.cos(intent.look.yaw);
  return {
    dirX: sin * intent.move.y - cos * intent.move.x,
    dirZ: cos * intent.move.y + sin * intent.move.x,
    sprint: intent.sprint,
    jump: intent.jump,
    jumpHeld: intent.jump,
    sink: intent.sink,
    speed: MOTOR.runSpeed,
  };
}

/** Getting on and off an animal: nobody walks to a fixed place for it. */
const RIDES: ReadonlySet<string> = new Set(['hold_fin', 'let_go_fin', 'mount', 'dismount', 'leap_tapir']);

/** Starts the walk-to for an affordance. The act itself runs on arrival. */
export function requestAffordance(world: World, actor: AgentState, targetId: string, affordanceId: string, arg: string | null = null): boolean {
  const target = targetOf(world, targetId, actor);
  const affordance = getAffordance(affordanceId);
  if (!target || !affordance || !actor.charId) return false;
  if (!affordancesFor(world.state, actor, target).includes(affordance)) return false;
  const climbing = actor.body.mode === 'climb' || actor.body.mode === 'swing';
  if (climbing && target.type !== 'self' && !holdsTo(actor.body, target) && !hangsOn(actor.body, target.id)) {
    emit(world, { type: 'toast', proseId: 'toast_up_a_tree' });
    return false;
  }
  actor.pending = { affordanceId, targetId };
  world.travel = null;
  world.pendingArgs.set(actor.id, arg);
  stopResting(world, actor);
  if (affordance.id === 'board' && !climbing) {
    if (!goToBoard(world, actor, targetId)) {
      actor.pending = null;
      emit(world, { type: 'toast', proseId: 'toast_no_way' });
      return false;
    }
  } else if (RIDES.has(affordance.interaction)) {
    // It is gone after as it goes: see `chase` and `chaseSteed`.
    clearPath(actor);
  } else if (affordance.id === 'climb_pad') {
    if (!goToPad(world, actor, targetId)) {
      actor.pending = null;
      emit(world, { type: 'toast', proseId: 'toast_no_way' });
      return false;
    }
  } else if (actor.body.mode !== 'canoe' && !climbing && !atHand(actor, target, affordance) && isAdrift(world, target)) {
    if (!walkTo(actor, target.standX, target.standZ, world.state.world.waterLevel, 'swim')) {
      actor.pending = null;
      emit(world, { type: 'toast', proseId: 'toast_no_way' });
      return false;
    }
  } else if (distanceTo(actor, target.standX, target.standZ) > reachOf(affordance) && !atHand(actor, target, affordance) && actor.body.mode !== 'canoe' && !climbing) {
    const stand = target.agent ? approachPoint(actor, target) : { x: target.standX, z: target.standZ };
    // What the flood has covered can be swum to, on the water or under it.
    const covered = target.type === 'dropped' && world.state.world.waterLevel > standingHeight(target.x, target.z);
    if (!walkTo(actor, stand.x, stand.z, world.state.world.waterLevel, covered ? 'swim' : 'foot')) {
      actor.pending = null;
      emit(world, { type: 'toast', proseId: 'toast_no_way' });
      return false;
    }
  }
  if (target.agent && target.agent.kind !== 'player') askToWait(world, target.agent, actor);
  return true;
}

/** What the river has lifted, where it is too deep to wade: it has to be swum to. */
function isAdrift(world: World, { id, standX, standZ }: Target): boolean {
  const level = world.state.world.waterLevel;
  return driftOf(id, level) !== null && !canWade(standX, standZ, level);
}

/** Sends someone to where they can get into a canoe: the head of its ladder, the bank beside it, or through the water. */
function goToBoard(world: World, actor: AgentState, canoeId: string): boolean {
  const canoe = world.state.canoes[canoeId];
  if (!canoe) return false;
  return boardings(world.state, canoe, actor.body).some((way) => {
    if (distanceTo(actor, way.x, way.z) < 0.6 && Math.abs(actor.body.y - way.spot.y) < 1.2) return true;
    return walkTo(actor, way.x, way.z, world.state.world.waterLevel, way.by === 'water' ? 'swim' : 'foot');
  });
}

/** Swims or wades to the edge of a lily pad, unless they are at it already. */
function goToPad(world: World, actor: AgentState, id: string): boolean {
  const level = world.state.world.waterLevel;
  const pad = padOf(padIndex(id), level);
  if (!pad || actor.body.mode === 'climb' || actor.body.mode === 'swing') return false;
  if (padNear(actor.body.x, actor.body.z, level, PAD.reach)?.index === pad.index) return true;
  const { x, z } = besidePad(pad, actor.body);
  return walkTo(actor, x, z, level, 'swim');
}

/** Arm's length from a person, on the actor's side. */
export function approachPoint(actor: AgentState, target: Target): { x: number; z: number } {
  const dx = gap(actor.body.x - target.x);
  const dz = gap(actor.body.z - target.z);
  const away = Math.hypot(dx, dz) || 1;
  return { x: target.x + (dx / away) * 1.25, z: target.z + (dz / away) * 1.25 };
}

/** Lying down asleep, not still on the way to bed. */
export function isAsleep(npc: AgentState): boolean {
  return npc.task.kind === 'sleep' && npc.task.arrived;
}

/** An NPC that is about to be spoken to stops and turns to face whoever is coming. */
export function askToWait(world: World, npc: AgentState, toward: AgentState): void {
  if (isAsleep(npc)) return;
  // The other lover keeps their route: a paddler with no route left would step out of the canoe.
  if (npc.kind === 'resident') {
    if (!world.interrupted.has(npc.id)) world.interrupted.set(npc.id, npc.task);
    clearPath(npc);
  }
  npc.task = { kind: 'wait', until: world.state.clock.seconds + 14, anim: 'idle', targetId: toward.id, x: npc.body.x, z: npc.body.z, arrived: true };
}

/** Close enough to touch it already, whichever side they are on. */
function atHand(actor: AgentState, target: Target, affordance: AffordanceDef): boolean {
  return affordance.close === true && distanceTo(actor, target.x, target.z) < 0.95;
}

function performPending(world: World, actor: AgentState): void {
  const pending = actor.pending;
  if (!pending || !actor.charId) return;
  const target = targetOf(world, pending.targetId, actor);
  const affordance = getAffordance(pending.affordanceId);
  if (!target || !affordance) {
    actor.pending = null;
    return;
  }
  const cutOff = isCutOff(world.state, actor, target);
  const near = !cutOff && (atHand(actor, target, affordance) || distanceTo(actor, target.agent ? target.x : target.standX, target.agent ? target.z : target.standZ) <= reachOf(affordance) + (target.agent ? 0.4 : keptOff(target.standX, target.standZ)));
  if ((affordance.id === 'board' || affordance.id === 'climb_pad') && hasPath(actor)) return;
  if (!near && affordance.id === 'hold_fin') return chase(world, actor, target);
  if (!near && affordance.interaction === 'mount') return chaseSteed(world, actor, target);
  if (!near) {
    if (hasPath(actor)) return;
    // The walk ended a little short (a wall, a deck edge). Close enough still counts; otherwise say so.
    const reach = (affordance.close ? RULES.interactRange : reachOf(affordance)) + 1.6;
    if (cutOff || (distanceTo(actor, target.x, target.z) > reach && distanceTo(actor, target.standX, target.standZ) > reach)) {
      actor.pending = null;
      emit(world, { type: 'toast', proseId: 'toast_no_way' });
      return;
    }
  }
  actor.pending = null;
  clearPath(actor);
  if (!affordancesFor(world.state, actor, target).includes(affordance)) return;
  // A boat does not turn because someone in it looks at something.
  if (target.type !== 'self' && actor.body.mode !== 'ride' && actor.body.mode !== 'climb' && actor.body.mode !== 'swing' && actor.body.mode !== 'canoe') actor.body.yaw = Math.atan2(gap(target.x - actor.body.x), gap(target.z - actor.body.z));
  const handler = getInteraction(affordance.interaction);
  const [before, since] = [actor.task, world.events.length];
  handler?.({ state: world.state, actor, charId: actor.charId, target, arg: world.pendingArgs.get(actor.id) ?? null, emit: (event) => emit(world, event) });
  noteAct(world, actor, affordance.id, target, world.events.slice(since), actor.task !== before);
  noteDid(world.state, actor.charId, affordance.id, target.id, world.events.slice(since), actor.task !== before);
}

export function stopResting(world: World, actor: AgentState): void {
  if (!actor.charId) return;
  const key = flagKey(actor.charId, 'resting');
  if ((world.state.flags[key] ?? 0) === 0) return;
  world.state.flags[key] = 0;
  world.state.clock.speed = 1;
  actor.task = idleTask(actor.body.x, actor.body.z);
}

function firstAffordance(world: World, actor: AgentState, targetId: string): string | null {
  const target = targetOf(world, targetId);
  return target ? affordancesFor(world.state, actor, target).find((entry) => !entry.ask)?.id ?? null : null;
}

/** Folds the queued intents into one: latest movement, any jump, the first act asked for. */
function drainInbox(world: World): InputIntent {
  if (world.inbox.length === 0) return world.held;
  const latest = world.inbox[world.inbox.length - 1];
  const acting = world.inbox.find((entry) => entry.affordance !== null || entry.interact);
  const merged: InputIntent = { ...latest, jump: world.inbox.some((entry) => entry.jump), interact: acting?.interact ?? false, focus: acting?.focus ?? latest.focus, affordance: acting?.affordance ?? null, travel: world.inbox.reduce<InputIntent['travel']>((found, entry) => entry.travel ?? found, null), attack: world.inbox.some((entry) => entry.attack), agree: world.inbox.some((entry) => entry.agree), whistle: world.inbox.some((entry) => entry.whistle), wield: world.inbox.filter((entry) => entry.wield !== undefined).pop()?.wield };
  world.inbox.length = 0;
  world.held = { ...merged, interact: false, affordance: null, travel: null, attack: false, wield: undefined, agree: false, whistle: false };
  return merged;
}

/** The same intent, without a jump press that has already done something. */
function unspent(body: Body, intent: InputIntent): InputIntent {
  if (!body.spent) return intent;
  if (intent.jump) return { ...intent, jump: false };
  body.spent = false;
  return intent;
}

/** A paddle of one's own makes a canoe quicker. */
function paddled(world: World, player: AgentState, command: MoveCommand): MoveCommand {
  return world.state.characters[player.charId as CharId].tools.includes('paddle') ? { ...command, boost: USES.paddleBoost } : command;
}

/** How the player's own steering moves them, on foot, in the water, in a canoe or on a trunk. A guest foresees its own steps with this. */
export function steerCommand(world: World, player: AgentState, given: InputIntent): MoveCommand {
  const intent = unspent(player.body, given);
  if (player.body.mode === 'climb') {
    const vine = intent.jump && player.body.climb?.ready ? vineFromTree(player.body, intent.look.yaw, world.env) : null;
    if (vine && jumpForVine(player.body, vine, world.env)) return NO_MOVE;
    return { ...NO_MOVE, climb: climbCommand(player.body, intent) };
  }
  const command = intentToCommand(intent);
  if (player.body.mode === 'swing') return { ...command, aim: intent.look.yaw };
  if (player.body.mode === 'ride') return command;
  // Until they swim again there is nothing to do but choose which way to glide.
  if (player.body.dive) return { ...command, jump: false, jumpHeld: false };
  if (player.body.mode === 'canoe' && intent.jump && diveOverSide(world, player, command)) return NO_MOVE;
  // A jump against a trunk takes hold of it.
  const trunk = intent.jump && player.body.grounded && player.body.mode === 'foot' ? trunkAhead(player.body, command.dirX, command.dirZ) : null;
  if (!trunk) {
    // Or of a rock.
    if (intent.jump && !player.body.haul && (player.body.mode === 'swim' || player.body.grounded) && holdRock(player.body, command.dirX, command.dirZ)) return { ...NO_MOVE, climb: { up: 0, around: 0, leap: true, yaw: 0 } };
    // Or of a vine that hangs in front of them.
    const vine = intent.jump && !player.body.haul && (player.body.mode === 'swim' || player.body.grounded) ? vineAhead(player.body, command, intent.look.yaw) : null;
    if (vine && jumpForVine(player.body, vine, world.env)) return NO_MOVE;
    const pad = intent.jump ? padAhead(player.body, world.state.world.waterLevel, command.dirX, command.dirZ) : null;
    if (!pad) return paddled(world, player, command);
    startHaul(player.body, pad);
    return NO_MOVE;
  }
  takeHold(player.body, trunk);
  // The key is still down, and this press is spent.
  return { ...NO_MOVE, climb: { up: 0, around: 0, leap: true, yaw: 0 } };
}

/** Stands up in the canoe and dives off it. A passenger is not left alone in it. */
function diveOverSide(world: World, { id, body }: AgentState, { dirX, dirZ }: MoveCommand): boolean {
  if (!body.boat || body.boat.step || body.boat.seat !== 'stern') return false;
  if (Object.values(world.state.agents).some((other) => other.id !== id && other.body.mode === 'canoe' && other.body.canoeId === body.canoeId)) return false;
  // Over the side they steer toward. With no word from them, the left.
  const aside = dirX * Math.cos(body.yaw) - dirZ * Math.sin(body.yaw);
  const first = aside < -0.05 ? -1 : 1;
  const seat = { ...onHull(body, 0, HULL.stern), y: world.env.waterLevel + HULL.floor };
  return [first, -first].some((side) => diveFromBoat(body, seat, body.yaw + side * 1.1, world.env));
}

export function isSteering(intent: InputIntent): boolean {
  return Math.hypot(intent.move.x, intent.move.y) > 0.15 || intent.jump || intent.sink === true;
}

/** Whether this is only a jump on the way to somewhere already chosen, which does not call the trip off. */
export function isHop(world: World, player: AgentState, intent: InputIntent): boolean {
  return intent.jump && Math.hypot(intent.move.x, intent.move.y) <= 0.15 && player.body.mode === 'foot' && (world.travel !== null || hasPath(player));
}

/** A player who is watching a scene, or whose connection has gone, stands where they are and nothing touches them. */
function standAside(world: World, player: AgentState): MoveCommand {
  world.inbox.length = 0;
  world.held = IDLE_INTENT;
  world.travel = null;
  clearPath(player);
  player.pending = null;
  leaveAlone(world);
  return NO_MOVE;
}

function playerCommand(world: World, player: AgentState, dt: number): MoveCommand {
  if (world.absent.has(player.id)) return standAside(world, player);
  const intent = unspent(player.body, drainInbox(world));
  // Nobody walks out of a snake's coils. Whatever key is pressed, it is a heave at them.
  if (heldBy(world.state, player.id)) {
    if (intent.jump || intent.attack || intent.interact || intent.affordance) heave(world, player, intent.attack === true);
    world.travel = null;
    return NO_MOVE;
  }
  // Both hands are busy until they are up.
  if (player.body.haul || player.body.leap) return NO_MOVE;
  if (player.body.dive) return steerCommand(world, player, intent);
  if (intent.affordance) {
    const { targetId, affordanceId, arg } = intent.affordance;
    requestAffordance(world, player, targetId, affordanceId, arg ?? null);
  } else if (intent.interact && intent.focus) {
    requestAffordance(world, player, intent.focus, firstAffordance(world, player, intent.focus) ?? '');
  }
  stepAttention(world, player, intent.attend ?? null);
  if (intent.travel) travelTo(world, player, intent.travel.x, intent.travel.z);
  if (intent.agree && player.charId) world.state.flags[flagKey(player.charId, 'agrees')] = 1;
  if (intent.whistle) whistle(world, player);
  const steering = isSteering(intent);
  if (player.body.mode === 'ride') sendDown(world, player, intent);
  const fighting = playerFight(world, player, intent, steering, dt);
  if (fighting || intent.attack) world.travel = null;
  if (fighting) return fighting;
  if (player.body.mode === 'climb') {
    const tapir = intent.jump ? leapsFromTree(world.state, player) : null;
    if (tapir) leapOnto(world.state, player, tapir);
    if (tapir) return NO_MOVE;
    hintClimb(world, player);
    // On the way somewhere by themselves, they let themselves down a rock that they were on.
    if (!steering && player.body.climb?.tree === ON_ROCK && (world.travel || hasPath(player))) return { ...NO_MOVE, climb: { up: -1, around: 0, leap: false, yaw: 0 } };
    return steerCommand(world, player, intent);
  }
  if (player.body.mode === 'swing') {
    hintSwing(world);
    return steerCommand(world, player, intent);
  }
  const hop = isHop(world, player, intent);
  if (steering && !hop) {
    world.travel = null;
    clearPath(player);
    player.pending = null;
    stopResting(world, player);
    if (player.task.kind === 'wait') player.task = idleTask(player.body.x, player.body.z);
    if (player.body.boat) player.body.boat.ashore = null;
    if (world.state.other) world.state.flags[flagKey(player.id as CharId, 'agrees')] = 0;
    const command = steerCommand(world, player, intent);
    if (command.climb) hintClimb(world, player);
    return command;
  }
  const leap = { jump: hop, jumpHeld: hop };
  if (world.travel) return paddled(world, player, { ...travelCommand(world, player, intent.sprint, dt), ...leap });
  if (hasPath(player)) return { ...steerAlongPath(player, MOTOR.runSpeed, dt), ...leap };
  return NO_MOVE;
}

/** Says how climbing works, the first time only. */
function hintClimb(world: World, { body }: AgentState): void {
  const rock = body.climb?.tree === ON_ROCK;
  if (once(world.state, rock ? 'world.climbed_rock' : 'world.climbed')) emit(world, { type: 'climb', proseId: rock ? 'hint_rock' : 'hint_climb' });
}

/** The same for vines. */
function hintSwing(world: World): void {
  if (once(world.state, 'world.swung')) emit(world, { type: 'climb', proseId: 'hint_swing' });
}

/** What coming down costs the player: nothing from a jump or into deep water, and more with every metre beyond that. */
function stepLanding(world: World, player: AgentState, { drop, depth }: Landing): void {
  if (depth > 0.5 && drop > 0.6) emit(world, { type: 'plunge', agentId: player.id, value: drop });
  else if (drop > FALL.crouch) emit(world, { type: 'landing', agentId: player.id, value: drop });
  if (drop > FALL.crouch && player.body.mode === 'foot') {
    Object.assign(player.body, { vx: player.body.vx * 0.2, vz: player.body.vz * 0.2 });
    holdPose(world, player, 'land', 0.6);
  }
  const harm = fallHarm(drop, depth);
  if (harm < 1) return;
  hurtPerson(world, player, harm, '', drop > FALL.stagger);
  const beaten = world.events.find((event) => event.proseId === 'toast_fight_beaten');
  if (beaten) beaten.proseId = 'toast_fall_out';
  else emit(world, { type: 'toast', proseId: harm > 30 ? 'toast_fall_hard' : 'toast_fall_hurt' });
}

/* ------------------------ Endurance and water ---------------------- */

/** With less than this someone has no strength left. */
const SPENT = 0.05;

function stepEndurance(world: World, player: AgentState, cmd: MoveCommand, dt: number): void {
  const charId = player.charId as CharId;
  const record = world.state.characters[charId];
  if (player.body.mode === 'swim') bumpStat(world.state, charId, 'endurance', -dt / RULES.swimEnduranceSec);
  tireOnRock(world, player, cmd, dt);
  tireOnVine(world, player, cmd, dt);
  for (const stat of wearOff(world.state, charId)) emit(world, { type: 'stat', proseId: `toast_wore_off_${stat}` });
  const winded = flagKey(charId, 'winded');
  const sprinting = cmd.sprint && player.body.mode !== 'ride' && !world.state.flags[winded] && horizontalSpeed(player.body) > MOTOR.runSpeed + 0.5;
  if (sprinting) bumpStat(world.state, charId, 'endurance', -dt / RULES.sprintEnduranceSec);
  if (sprinting && record.stats.endurance <= SPENT) {
    world.state.flags[winded] = 1;
    emit(world, { type: 'toast', proseId: 'toast_winded' });
  } else if (world.state.flags[winded] && record.stats.endurance >= RULES.windBack) world.state.flags[winded] = 0;
  if (onWild(player) && record.stats.endurance > RULES.holdOnLeaves) bumpStat(world.state, charId, 'endurance', -dt / RULES.holdOnEnduranceSec);
  if ((world.state.flags[flagKey(charId, 'resting')] ?? 0) > 0) {
    if (world.state.world.waterLevel - player.body.y > SOAKED && !padUnder(player.body, world.state.world.waterLevel)) {
      stopResting(world, player);
      emit(world, { type: 'toast', proseId: 'toast_woken_by_water' });
      return;
    }
    // A fire someone has fed gives better rest.
    const fed = (world.state.flags[`fed_${player.task.targetId ?? ''}`] ?? 0) > world.state.clock.hours ? USES.fedFireRest : 1;
    bumpStat(world.state, charId, 'endurance', (fed * RULES.restEndurancePerHour * dt * 24) / CLOCK.dayLengthSec);
  } else if (!sprinting && !isStraining(world.state, player)) bumpStat(world.state, charId, 'endurance', dt / RULES.recoverEnduranceSec);
  if (player.body.mode !== 'swim') {
    // A lily pad is no place to be carried back to.
    if (player.body.grounded && !player.body.haul && world.state.world.waterLevel - player.body.y < 0.3 && !padUnder(player.body, world.state.world.waterLevel)) rememberDryGround(world, player);
    return;
  }
  if (record.stats.endurance <= SPENT) sweepBack(world, player);
}

/** On an animal that is still fighting them. Once it is tame, riding takes nothing. */
const onWild = ({ body }: AgentState): boolean => body.mode === 'ride' && (body.ride?.trust ?? 1) < 1;

/** Whether something is wearing at them, so that no strength comes back by itself: an animal that is not tame, water, rock, a vine, or rain with no roof. */
function isStraining(state: GameState, player: AgentState): boolean {
  const { body } = player;
  if (onWild(player) || body.mode === 'swim' || body.mode === 'swing' || (body.mode === 'climb' && body.climb?.tree === ON_ROCK)) return true;
  return isRaining(state) && !buildingAt(body.x, body.z);
}

/** Rock takes strength: most to go up or across, less to come down, a little just to hold on. */
function tireOnRock(world: World, player: AgentState, { climb }: MoveCommand, dt: number): void {
  const held = player.body.climb;
  if (player.body.mode !== 'climb' || held?.tree !== ON_ROCK) return;
  const { up = 0, around = 0 } = climb ?? {};
  const down = held.sliding || up < -0.15;
  const share = up > 0.15 || Math.abs(around) > 0.15 ? 1 : down ? RULES.climbDownShare : RULES.climbHoldShare;
  const charId = player.charId as CharId;
  const { stats } = world.state.characters[charId];
  const before = stats.endurance;
  bumpStat(world.state, charId, 'endurance', (-share * dt) / RULES.climbEnduranceSec);
  if (before > RULES.climbWarns && stats.endurance <= RULES.climbWarns) emit(world, { type: 'toast', proseId: 'toast_climb_tiring' });
}

/** A vine takes half of what rock does to swing on, and a quarter to hang from. */
function tireOnVine(world: World, player: AgentState, cmd: MoveCommand, dt: number): void {
  const { swing } = player.body;
  if (player.body.mode !== 'swing' || swing?.stage !== 'hold') return;
  const charId = player.charId as CharId;
  const { stats } = world.state.characters[charId];
  const before = stats.endurance;
  const share = swing.goal !== null || Math.hypot(cmd.dirX, cmd.dirZ) > 0.15 ? RULES.swingShare : RULES.climbHoldShare;
  if (!swing.sliding) bumpStat(world.state, charId, 'endurance', (-share * dt) / RULES.climbEnduranceSec);
  if (before > RULES.climbWarns && stats.endurance <= RULES.climbWarns) emit(world, { type: 'toast', proseId: 'toast_swing_tiring' });
}

/** With no strength left they come down the vine, whatever they would rather do. */
function spentOnVine(world: World, player: AgentState, command: MoveCommand): MoveCommand {
  const { swing } = player.body;
  if (player.body.mode !== 'swing' || swing?.stage !== 'hold' || world.state.characters[player.charId as CharId].stats.endurance > SPENT) return command;
  if (!swing.sliding) emit(world, { type: 'toast', proseId: 'toast_climb_spent' });
  Object.assign(swing, { sliding: true, goal: null });
  return { ...command, dirX: 0, dirZ: 0, jump: false };
}

/** Nobody falls for want of strength. They can only let themselves down, or leap. */
function spentOnRock(world: World, player: AgentState, command: MoveCommand): MoveCommand {
  const held = player.body.climb;
  const charId = player.charId as CharId;
  if (player.body.mode !== 'climb' || held?.tree !== ON_ROCK || world.state.characters[charId].stats.endurance > SPENT) return command;
  held.sliding = true;
  const told = flagKey(charId, 'told_spent');
  if (world.state.clock.seconds - (world.state.flags[told] ?? -Infinity) > 8) emit(world, { type: 'toast', proseId: 'toast_climb_spent' });
  world.state.flags[told] = world.state.clock.seconds;
  return { ...command, climb: { up: 0, around: 0, leap: command.climb?.leap ?? false, yaw: command.climb?.yaw ?? 0 } };
}

function rememberDryGround(world: World, agent: AgentState): void {
  if (world.state.meta.tick % 30 === 0) world.dryGround.set(agent.id, { x: agent.body.x, z: agent.body.z });
}

/** Out of strength in deep water: the current carries the swimmer back to where they last stood dry. */
function sweepBack(world: World, player: AgentState): void {
  const spot = world.dryGround.get(player.id) ?? { x: player.body.x, z: player.body.z };
  player.body.x = spot.x;
  player.body.z = spot.z;
  player.body.y = standingHeight(spot.x, spot.z);
  player.body.vx = 0;
  player.body.vz = 0;
  player.body.mode = 'foot';
  player.body.dive = null;
  clearPath(player);
  world.travel = null;
  bumpStat(world.state, player.charId as CharId, 'endurance', 1.5);
  emit(world, { type: 'swept', agentId: player.id, proseId: 'toast_swept_back' });
}

/* ----------------------------- Animation --------------------------- */

function locomotionAnim(agent: AgentState): AnimKey | null {
  const body = agent.body;
  const speed = horizontalSpeed(body);
  if (body.haul || body.dive) return 'idle';
  if (body.mode === 'canoe') return body.boat?.step ? 'idle' : 'paddle';
  if (body.mode === 'climb') return body.climb?.perch && body.climb.perch.stage !== 'reach' ? 'idle' : 'climb';
  if (body.mode === 'swing') return 'idle';
  if (body.mode === 'ride') return mountKind(body.ride?.mount ?? '') === 'boto' ? 'swimIdle' : 'sit';
  if (body.mode === 'swim') return speed > 0.35 ? 'swim' : 'swimIdle';
  if (!body.grounded && body.airTime > 0.1) return body.vy > 0.5 ? 'jump' : 'fall';
  if (speed > 4.7) return 'sprint';
  if (speed > 2.3) return 'run';
  if (speed > 0.22) return 'walk';
  return null;
}

const RESTING: ReadonlySet<AnimKey> = new Set<AnimKey>(['sit', 'sitTalk', 'sitGround', 'lie']);

export function chooseAnim(state: GameState, agent: AgentState): AnimKey {
  if (agent.fall || isHeld(state, agent.id)) return 'fall';
  const moving = locomotionAnim(agent);
  if (moving) return moving;
  const holding = agent.task.arrived && (agent.task.until > state.clock.seconds || agent.task.kind === 'idle');
  if (!holding) return 'idle';
  // Nobody sits on nothing.
  // Nor in water, once it has come up round them. A lily pad or a deck is out of it.
  if (RESTING.has(agent.task.anim) && state.world.waterLevel - agent.body.y > SOAKED) return 'idle';
  return agent.task.anim === 'sit' && !seatOf(agent) ? 'sitGround' : agent.task.anim;
}

/* ------------------------------ Agents ----------------------------- */

/** Keeps people from standing in each other. Someone sitting or lying stays put, and whoever is on their feet goes round. */
function separate(agents: AgentState[]): void {
  const settled = agents.map((agent) => reposeOf(agent)?.kind ?? null);
  for (let i = 0; i < agents.length; i += 1) {
    for (let j = i + 1; j < agents.length; j += 1) {
      const a = agents[i].body;
      const b = agents[j].body;
      if (a.mode === 'canoe' || b.mode === 'canoe' || a.mode === 'climb' || b.mode === 'climb' || a.mode === 'swing' || b.mode === 'swing' || a.mode === 'ride' || b.mode === 'ride' || a.haul || b.haul || agents[i].fall || agents[j].fall || a.dive || b.dive || Math.abs(a.y - b.y) > 1.5) continue;
      // Someone in bed is not in the place beside it.
      if ([settled[i], settled[j]].some((kind) => kind === 'bed' || kind === 'hammock')) continue;
      const dx = gap(b.x - a.x);
      const dz = gap(b.z - a.z);
      const away = Math.hypot(dx, dz);
      if (away >= 0.62 || away < 1e-4) continue;
      const push = 0.62 - away;
      const share = (settled[i] === null) === (settled[j] === null) ? 0.5 : settled[i] ? 0 : 1;
      a.x -= (dx / away) * push * share;
      a.z -= (dz / away) * push * share;
      b.x += (dx / away) * push * (1 - share);
      b.z += (dz / away) * push * (1 - share);
    }
  }
}

function syncCanoes(state: GameState): void {
  for (const [id, canoe] of Object.entries(state.canoes)) {
    const rider = canoe.riderId ? state.agents[canoe.riderId] : null;
    if (rider && rider.body.canoeId === id) {
      canoe.x = rider.body.x;
      canoe.z = rider.body.z;
      canoe.yaw = rider.body.yaw;
    } else {
      canoe.riderId = null;
    }
  }
}

function stepAgents(world: World, dt: number, staged?: ReadonlySet<string>, cinematic = false): void {
  const { state } = world;
  const agents = Object.values(state.agents).filter((agent) => !staged?.has(agent.id));
  for (const agent of agents) {
    // In an eagle's feet, or on the way down from them.
    if (agent.fall || isHeld(state, agent.id)) {
      if (agent.speech && agent.speech.until <= state.clock.seconds) agent.speech = null;
      continue;
    }
    const played = isPlayer(state, agent.id);
    let cmd: MoveCommand;
    if (played) {
      cmd = asPlayer(world, agent.id, () => {
        const command = playerCommand(world, agent, dt);
        stepEndurance(world, agent, command, dt);
        return spentOnVine(world, agent, spentOnRock(world, agent, command));
      });
    } else if (agent.charId && state.phase !== 'menu') {
      // Before they have met, each travels alone. After, the other one goes where the player goes.
      cmd = state.story ? followPartner(state, agent, dt) : state.other ? goAlone(world, agent, dt) : updateCompanion(world, agent, dt);
    } else {
      cmd = fightCommand(world, agent, dt) ?? reactionCommand(world, agent, dt) ?? updateResident(world, agent, dt);
    }
    // Nobody but a player climbs. Anyone who finds themselves on the side of a rock, or on a bough, comes down.
    if (!played && isPerched(agent.body)) leavePerch(agent.body, 'down');
    if (!played && agent.body.mode === 'climb') cmd = { ...NO_MOVE, climb: { up: -1, around: 0, leap: false, yaw: 0 } };
    if (agent.body.mode === 'canoe' && crewStepping(state, agent.id, agent.body)) cmd = NO_MOVE;
    if (agent.body.mode === 'climb' && isDown(state, agent.id)) letGo(agent.body);
    if (agent.body.mode === 'swing' && (!played || isDown(state, agent.id))) dropOff(agent.body);
    if (agent.body.haul && isDown(state, agent.id)) Object.assign(agent.body, { haul: null, grounded: false });
    if (agent.body.dive && isDown(state, agent.id)) agent.body.dive = null;
    const [wasAboard, wasLanding] = [agent.body.mode === 'canoe', Boolean(agent.body.boat?.ashore)];
    const { ride } = agent.body;
    // The animal waits for whoever is watching a scene.
    if (ride && (cinematic || world.absent.has(agent.id))) continue;
    const landing = stepMotor(agent.body, hampered(state, agent, cmd), world.env, dt);
    if (played) giveWay(state, agent, cmd, world.env, (other) => !isPlayer(state, other.id) || world.absent.has(other.id), dt);
    if (ride) asPlayer(world, agent.id, () => (mountKind(ride.mount) === 'boto' ? noteRide : noteSteed)(world, agent, ride.mount, ride.trust, ride.grip));
    if (played && !agent.body.grounded && agent.body.mode === 'foot' && !agent.body.dive) asPlayer(world, agent.id, () => catchFall(world, agent, dt));
    if (played && wasAboard && agent.body.mode === 'foot') asPlayer(world, agent.id, () => emit(world, { type: 'canoe', proseId: 'toast_landed' }));
    else if (played && wasLanding && !agent.body.boat?.ashore && !agent.body.boat?.step) asPlayer(world, agent.id, () => emit(world, { type: 'toast', proseId: 'toast_no_shore' }));
    if (landing && played) asPlayer(world, agent.id, () => stepLanding(world, agent, landing));
    if (agent.speech && agent.speech.until <= state.clock.seconds) agent.speech = null;
  }
  separate(agents);
  for (const player of players(state)) if (!staged?.has(player.id)) asPlayer(world, player.id, () => performPending(world, player));
  for (const agent of agents) agent.anim = chooseAnim(world.state, agent);
  syncCanoes(state);
}

/* ----------------------------- Triggers ---------------------------- */

function once(state: GameState, key: string): boolean {
  if ((state.flags[key] ?? 0) > 0) return false;
  state.flags[key] = 1;
  return true;
}

/** Story moments set off by the world itself: the causeway drowning, first steps on the island. */
function stepTriggers(world: World): void {
  const { state } = world;
  if (!state.playerChar || state.phase !== 'playing') return;
  if (state.world.waterLevel >= CAUSEWAY_TOP && once(state, 'world.causeway_drowned')) {
    addJournal(state, 'event', 'causeway_drowns_1');
    emit(world, { type: 'scene', sceneId: 'causeway_drowns' });
  }
  for (const player of players(state)) if (player.charId) asPlayer(world, player.id, () => stepAshore(world, player, player.charId as CharId));
}

function stepAshore(world: World, player: AgentState, charId: CharId): void {
  const ashore = player.body.mode === 'foot' && player.body.grounded && distance(player.body.x, player.body.z, ISLAND.x, ISLAND.z) < ISLAND.arriveRadius - 5;
  if (ashore && once(world.state, flagKey(charId, 'reached_island'))) emit(world, { type: 'scene', sceneId: 'arrive_island' });
}

const CAUSEWAY_TOP = 0.95;

/** What goes on around each player by themselves: their map, what surprises them, what they have been told, their line in the water. */
function stepOwn(world: World, cinematic: boolean): void {
  const { state } = world;
  const tell = (event: WorldEvent): void => emit(world, event);
  if (state.meta.tick % 20 === 0) stepMap(world);
  if (cinematic || world.absent.has(state.playerChar ?? '')) return;
  if (state.meta.tick % 30 === 0) stepSurprises(state, tell);
  const player = playerAgent(state);
  if (state.meta.tick % 30 === 20 && player && state.phase === 'playing') stepDiscovery(state, world.laps, player, tell);
  if (state.meta.tick % 30 === 10) stepHearsay(state, tell);
  if (state.fishing) stepFishing(state, tell);
  if (player && state.phase === 'playing') stepTorch(state, player, tell);
  if (player && state.phase === 'playing') stepJourney(world, player, tell);
  if (state.meta.tick % 20 === 5 && player && state.phase === 'playing') stepHearths(state, player, tell);
}

/** Metres more of the map for each metre up in the air. */
const SEEN_FROM_ABOVE = 1.2;

/** Fills in the map around the player as they go. */
function stepMap(world: World): void {
  const player = playerAgent(world.state);
  if (!player || world.state.phase === 'menu') return;
  const { x, z } = player.body;
  reveal(world.state.map, x, z, sightFrom(x, z, world.state.world.waterLevel) + (player.body.mode === 'ride' ? Math.max(0, player.body.y - groundHeight(x, z)) * SEEN_FROM_ABOVE : 0));
}

/* ----------------------------- Resting ----------------------------- */

/** With two players the hours run only when both let them: one rests, and the other rests too, agrees to it, or is not there. */
function settleRest(world: World): void {
  const { state } = world;
  const set = (id: string, what: string): boolean => (state.flags[flagKey(id as CharId, what)] ?? 0) > 0;
  const playing = players(state);
  const resting = playing.some(({ id }) => set(id, 'resting'));
  const willing = playing.every(({ id }) => set(id, 'resting') || set(id, 'agrees') || world.absent.has(id));
  if (!resting) for (const { id } of playing) if (set(id, 'agrees')) state.flags[flagKey(id as CharId, 'agrees')] = 0;
  state.clock.speed = resting && willing ? CLOCK.restSpeed : 1;
}

/* ------------------------------- Step ------------------------------ */

export interface StepOptions {
  /** Scenes freeze the clock and the player, but the towns keep living. */
  cinematic?: boolean;
  /** People a staged scene has borrowed. They stay exactly where the scene put them. */
  staged?: ReadonlySet<string>;
}

/**
 * Advances the whole world by `dt` seconds and returns what happened.
 * This is the only function that changes simulation state over time.
 */
export function stepWorld(world: World, dt: number, options: StepOptions = {}): WorldEvent[] {
  const { state } = world;
  world.events = [];
  state.meta.tick += 1;
  if (options.cinematic) {
    world.inbox.length = 0;
    world.held = IDLE_INTENT;
    state.clock.seconds += dt;
  } else if (state.phase !== 'menu') {
    stepClock(world, dt);
  } else {
    state.clock.seconds += dt;
  }
  stepAgents(world, dt, options.staged, options.cinematic);
  stepCombat(world, dt, options.cinematic ?? false);
  if (!options.cinematic) stepBlazes(world);
  stepReactions(world, dt, options.cinematic ?? false);
  if (!options.cinematic) stepTriggers(world);
  for (const { id } of players(state)) asPlayer(world, id, () => stepOwn(world, options.cinematic ?? false));
  if (state.meta.tick % 15 === 0 && !options.cinematic) stepStory(state, (event) => emit(world, event));
  if (state.meta.tick % 15 === 7 && !options.cinematic) stepGoals(state, (event) => emit(world, event));
  if (state.other) settleRest(world);
  const ending = options.cinematic ? null : dueEnding(state);
  if (ending) {
    state.ending = ending;
    state.phase = 'ended';
    state.clock.speed = 1;
    for (const charId of ['yara', 'kaue'] as const) state.flags[flagKey(charId, 'coda_tender')] = ending.coda === 'tender' ? 1 : 0;
    emit(world, { type: 'ending', sceneId: ending.id });
  }
  if (world.events.length > 0) world.transport.send({ kind: 'events', tick: state.meta.tick, events: world.events });
  return world.events;
}
