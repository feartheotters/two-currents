/* ================================================================== */
/*  Fighting. Blows and shots, what they do, people who hit back and   */
/*  the friends who join them, and animals that charge or flee.        */
/*  Nobody dies: a person who is beaten lies where they fell and gets  */
/*  up again, so no fight can take away someone the story needs.       */
/*  Runs inside stepWorld. The numbers are in data/weapons.ts.         */
/* ================================================================== */

import { apart as flat, gap, wrap } from '../data/planet';
import { MOTOR } from '../data/rules';
import { ANIMAL_HOURS, FIGHT, fighterOf, isWeapon, QUARRY, REMEDIES, WEAPONS, type Quarry, type WeaponDef } from '../data/weapons';
import { registerInteraction, type InteractionContext } from './affordances';
import { NO_MOVE } from './controller';
import { carriesPeople } from './bonds';
import { betray, stepDolphins } from './dolphins';
import { fly, glideSpeed, onward } from './flight';
import { stepHerd } from './herd';
import { heldBy, snakeHurt, stepSnakes } from './snakes';
import { stepTalons, withTalons } from './talons';
import { canBeFought, isDown, isPoisoned, weaponOf } from './fighters';
import { handle } from './handling';
import { getLayout } from './layout';
import { angleDelta, clamp, distance } from './math';
import { clearPath, distanceTo, hasPath, steerAlongPath, walkTo } from './mover';
import { whatFits } from './pack';
import { isPerched, turnToAim } from './perching';
import { draw, drawRange } from './rng';
import { asPlayer, isPlayer, nearestPlayer, players } from './players';
import { letGoOfMount } from './riding';
import { idleTask, playerAgent, shallowsHeight, standingHeight } from './state';
import { WINGS } from '../data/flight';
import { bumpStat, flagKey, setStat } from './stats';
import { isSnake, LISTEN } from '../data/snakes';
import { JAGUAR } from '../data/wildlife';
import { stepWildlife } from './wildlife';
import { emit, say, stopResting, type World } from './world';
import type { AgentState, AnimalRecord, CharId, FightMove, FoeRecord, GameState, InputIntent, MoveCommand, Shot } from './types';
import type { VoiceId } from '../data/sounds';

const CHEST = 1.25;
const BODY = { radius: 0.4, height: 1.72 } as const;
/** How far off the line a blow still lands, in radians, and how far past its reach. */
const SWEEP = 1.0;
const STRETCH = 0.35;

const now = (world: World): number => world.state.clock.seconds;
const bearing = (from: { x: number; z: number }, to: { x: number; z: number }): number => Math.atan2(gap(to.x - from.x), gap(to.z - from.z));
const depthAt = (world: World, x: number, z: number): number => world.state.world.waterLevel - standingHeight(x, z);

function sound(world: World, voice: VoiceId, at: { x: number; y: number; z: number }): void {
  emit(world, { type: 'fight', sound: { voice, x: at.x, y: at.y, z: at.z } });
}

/* ------------------------------ Records ---------------------------- */

function foeRecord(state: GameState, id: string): FoeRecord {
  return (state.combat.people[id] ??= { health: fighterOf(id).health, foe: null, until: 0, nextStrike: 0, hurtAt: -99, poison: null });
}

/** The people fighting the player right now. */
export function foesOf(state: GameState): AgentState[] {
  return Object.entries(state.combat.people).flatMap(([id, record]) => (record.foe && (!state.other || record.foe === state.playerChar) && state.agents[id] ? [state.agents[id]] : []));
}

function standDown(world: World, agent: AgentState): void {
  const record = world.state.combat.people[agent.id];
  if (record) record.foe = null;
  if (world.state.combat.moves[agent.id]?.kind === 'strike') delete world.state.combat.moves[agent.id];
  delete world.state.combat.wielding[agent.id];
  clearPath(agent);
  agent.task = idleTask(agent.body.x, agent.body.z);
}

/** Ends every fight: when the player has gone down, and when a scene begins. */
export function calmEveryone(world: World): void {
  foesOf(world.state).forEach((agent) => standDown(world, agent));
  world.state.combat.engage = null;
  for (const animal of Object.values(world.state.combat.animals)) if (['charge', 'stalk', 'hold', 'drop', 'speak'].includes(animal.mode) && nearestPlayer(world.state, animal)?.id === world.state.playerChar) turnTail(world, animal);
}

/** Nobody touches the player for the moment: they are watching a scene, or are not there. */
export function leaveAlone(world: World): void {
  const { state } = world;
  if (foesOf(state).length > 0) calmEveryone(world);
  state.combat.engage = null;
  state.combat.playerPoison = null;
  state.combat.safeUntil = now(world) + 1;
}

/* ------------------------------- Blows ----------------------------- */

/** Starts a blow or a shot, if the attacker is on their feet and not already in one. */
function strike(world: World, actor: AgentState, targetId: string | null, yaw: number): boolean {
  const { combat } = world.state;
  const t = now(world);
  const last = combat.moves[actor.id];
  const perched = isPerched(actor.body);
  if ((actor.body.mode !== 'foot' && !perched) || isDown(world.state, actor.id) || (last?.kind === 'strike' && last.until > t)) return false;
  const weapon = weaponOf(world.state, actor.id);
  // On a bough they turn about first, and then raise it.
  const at = t + (perched ? turnToAim(actor.body, yaw, weapon.id) : 0);
  combat.moves[actor.id] = { kind: 'strike', weapon: weapon.id, at, until: at + weapon.windup + weapon.recover, targetId, yaw, done: false, side: last?.side === 0 ? 1 : 0 };
  if (actor.charId) {
    stopResting(world, actor);
    bumpStat(world.state, actor.charId, 'endurance', -weapon.effort);
  }
  return true;
}

interface Mark {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
}

function markOf(state: GameState, id: string): Mark | null {
  const agent = state.agents[id];
  if (agent) return { id, x: agent.body.x, y: agent.body.y + CHEST, z: agent.body.z, vx: agent.body.vx, vz: agent.body.vz, radius: 0 };
  const animal = state.combat.animals[id];
  if (!animal) return null;
  const { middle, radius } = QUARRY[animal.species as Quarry];
  return { id, x: animal.x, y: animal.y + middle, z: animal.z, vx: 0, vz: 0, radius };
}

/** What the player would hit from here, looking this way: whoever is already fighting first, then animals, then who is squarely in front. */
export function pickFoe(state: GameState, actor: AgentState, yaw: number, weapon: WeaponDef): string | null {
  const reach = weapon.shot ? weapon.reach : weapon.reach + 2.2;
  const hunting = isPerched(actor.body);
  let best: string | null = null;
  let bestScore = Infinity;
  for (const id of [...Object.keys(state.agents), ...Object.keys(state.combat.animals)]) {
    const mark = canBeFought(state, id) ? markOf(state, id) : null;
    if (!mark) continue;
    const gap = flat(actor.body, mark) - mark.radius;
    if (gap > reach || (!weapon.shot && Math.abs(mark.y - actor.body.y - 0.9) > 1.7)) continue;
    const off = Math.abs(angleDelta(yaw, bearing(actor.body, mark)));
    const hostile = Boolean(state.combat.people[id]?.foe) || ['charge', 'stalk', 'hold'].includes(state.combat.animals[id]?.mode ?? '');
    // A bystander has to be looked straight at, so that a wild swing starts no feuds.
    if (off > (hostile ? 1.5 : id in state.agents ? 0.4 : 0.6)) continue;
    // From a tree the whole village may be in view. Whoever hunts from there is after the animals.
    const passer = hunting && id in state.agents && !hostile;
    const score = gap / reach + off * 1.2 - (hostile ? 1 : 0) + (passer ? 2 : 0);
    if (score < bestScore) [best, bestScore] = [id, score];
  }
  return best;
}

/** What someone who sits in a tree would shoot from there. It is worth a sign over it, as the leaves hide so much. */
export function markFromPerch(state: GameState, actor: AgentState, yaw: number): string | null {
  const weapon = weaponOf(state, actor.id);
  return isPerched(actor.body) && weapon.shot ? pickFoe(state, actor, yaw, weapon) : null;
}

/** How hard this person hits with a weapon, as a share of what it can do. */
function shareOf(actor: AgentState): number {
  return actor.kind === 'player' ? 1 : FIGHT.residentShare + FIGHT.residentSkill * fighterOf(actor.id).skill;
}

/** What a hit is worth: the weapon, what it lands on, and a little luck. */
export function damageOf(weapon: WeaponDef, hide: 'person' | 'animal' | 'armoured', share: number, luck = 1): number {
  return weapon.damage * weapon.against[hide] * share * luck;
}

function land(world: World, attacker: AgentState, weapon: WeaponDef, targetId: string, share: number): void {
  const { state } = world;
  const luck = drawRange(state.meta, 0.87, 1.13);
  const poison = weapon.poison ? { perSecond: weapon.poison.perSecond * share, until: now(world) + weapon.poison.seconds } : null;
  const animal = state.combat.animals[targetId];
  if (animal) {
    hurtAnimal(world, targetId, animal, damageOf(weapon, QUARRY[animal.species as Quarry].hide, share, luck), attacker);
    if (poison && animal.mode !== 'down') animal.poison = poison;
    return;
  }
  const victim = state.agents[targetId];
  if (!victim) return;
  const away = bearing(attacker.body, victim.body);
  victim.body.vx += Math.sin(away) * weapon.push * 5;
  victim.body.vz += Math.cos(away) * weapon.push * 5;
  hurtPerson(world, victim, damageOf(weapon, 'person', share, luck), attacker.id, weapon.push > 0.3);
  if (!poison || isDown(state, victim.id)) return;
  if (victim.kind === 'player') asPlayer(world, victim.id, () => (state.combat.playerPoison = poison));
  else foeRecord(state, victim.id).poison = poison;
}

function impact(world: World, actor: AgentState, move: FightMove): void {
  const weapon = WEAPONS[isWeapon(move.weapon) ? move.weapon : 'fists'];
  move.done = true;
  if (weapon.shot) return loose(world, actor, move, weapon);
  sound(world, 'swing', actor.body);
  const reaches = (id: string | null): boolean => {
    const mark = id && (actor.kind === 'player' ? canBeFought(world.state, id) : !isDown(world.state, id)) ? markOf(world.state, id) : null;
    return mark !== null && flat(actor.body, mark) - mark.radius <= weapon.reach + STRETCH && Math.abs(angleDelta(move.yaw, bearing(actor.body, mark))) < SWEEP && Math.abs(mark.y - actor.body.y - 0.9) < 1.7;
  };
  const targetId = reaches(move.targetId) ? move.targetId : null;
  if (!targetId) return;
  const mark = markOf(world.state, targetId);
  if (mark) sound(world, 'blow_land', mark);
  land(world, actor, weapon, targetId, shareOf(actor));
}

/* ------------------------------- Shots ----------------------------- */

function loose(world: World, actor: AgentState, move: FightMove, weapon: WeaponDef): void {
  const { shot } = weapon;
  if (!shot) return;
  const { state } = world;
  const from = { x: actor.body.x + Math.sin(move.yaw) * 0.5, y: actor.body.y + 1.42, z: actor.body.z + Math.cos(move.yaw) * 0.5 };
  const mark = move.targetId ? markOf(state, move.targetId) : null;
  const ahead = { x: from.x + Math.sin(move.yaw) * 22, y: from.y - 0.6, z: from.z + Math.cos(move.yaw) * 22, vx: 0, vz: 0 };
  const goal = mark ?? ahead;
  // Aims where they will be, not where they are, and high enough to allow for the drop.
  const time = Math.max(0.02, Math.hypot(gap(goal.x - from.x), goal.y - from.y, gap(goal.z - from.z)) / shot.speed);
  const [dx, dy, dz] = [gap(goal.x - from.x) + goal.vx * time, goal.y - from.y, gap(goal.z - from.z) + goal.vz * time];
  const unsteady = shot.spread * (actor.kind === 'player' ? 1 : 3.2 - 2 * fighterOf(actor.id).skill);
  const speed = shot.speed;
  const [wide, high] = [drawRange(state.meta, -unsteady, unsteady) * speed, drawRange(state.meta, -unsteady, unsteady) * speed];
  const yaw = Math.atan2(dx, dz);
  state.combat.shots.push({
    id: state.meta.tick * 8 + (state.combat.shots.length % 8), kind: shot.kind, weapon: weapon.id, from: actor.id, share: shareOf(actor), ...from,
    vx: dx / time + Math.cos(yaw) * wide, vy: dy / time + (shot.gravity * time) / 2 + high, vz: dz / time - Math.sin(yaw) * wide,
    flown: 0, stuck: false, until: now(world) + 6,
  });
  sound(world, shot.kind === 'small_dart' ? 'dart_puff' : shot.kind === 'arrow' ? 'bow_loose' : 'swing', from);
}

/** Who a shot is inside of at this point. The two lovers never hit each other. */
function struck(state: GameState, shot: Shot): string | null {
  if (!isPlayer(state, shot.from)) {
    const hit = players(state).find((player) => !isDown(state, player.id) && flat(player.body, shot) < BODY.radius && shot.y > player.body.y && shot.y < player.body.y + BODY.height);
    return hit?.id ?? null;
  }
  for (const id of Object.keys(state.agents)) {
    const { body } = state.agents[id];
    if (flat(body, shot) < BODY.radius && shot.y > body.y && shot.y < body.y + BODY.height && canBeFought(state, id)) return id;
  }
  for (const id of Object.keys(state.combat.animals)) {
    const mark = canBeFought(state, id) ? markOf(state, id) : null;
    if (mark && Math.hypot(gap(mark.x - shot.x), mark.y - shot.y, gap(mark.z - shot.z)) < mark.radius) return id;
  }
  return null;
}

function stepShot(world: World, shot: Shot, dt: number): void {
  const { state } = world;
  const weapon = WEAPONS[isWeapon(shot.weapon) ? shot.weapon : 'bow'];
  const speed = Math.hypot(shot.vx, shot.vy, shot.vz);
  const steps = Math.max(1, Math.ceil((speed * dt) / 0.15));
  const h = dt / steps;
  for (let i = 0; i < steps; i += 1) {
    shot.vy -= (weapon.shot?.gravity ?? 9.8) * h;
    shot.x += shot.vx * h;
    shot.y += shot.vy * h;
    shot.z += shot.vz * h;
    [shot.x, shot.z] = [wrap(shot.x), wrap(shot.z)];
    shot.flown += speed * h;
    const hit = struck(state, shot);
    if (hit) {
      const shooter = state.agents[shot.from];
      shot.until = 0;
      sound(world, 'blow_land', shot);
      if (shooter) land(world, shooter, weapon, hit, shot.share);
      return;
    }
    const floor = standingHeight(shot.x, shot.z);
    // Trunks, posts and walls stop it. Not the one it was shot from beside.
    const blocked = shot.flown > 0.9 && shot.y < floor + 3.5 && getLayout().colliders.clearance(shot.x, shot.z, false) < 0.05;
    if (shot.y > floor && !blocked) continue;
    shot.stuck = true;
    shot.until = now(world) + 25;
    sound(world, 'shaft_stick', shot);
    return;
  }
}

/* ------------------------------- People ---------------------------- */

/** Someone takes a blow. A resident hit by the player turns on them, and so may a friend. */
export function hurtPerson(world: World, victim: AgentState, amount: number, fromId: string, staggers: boolean): void {
  const { state } = world;
  // The wounds of the second player are kept apart from the first one's.
  if (state.other && isPlayer(state, victim.id) && !(state.other.acting && victim.id === state.playerChar)) return asPlayer(world, victim.id, () => hurtPerson(world, victim, amount, fromId, staggers));
  if (isDown(state, victim.id) || victim.kind === 'companion') return;
  const t = now(world);
  if (victim.kind === 'player') {
    if (t < state.combat.safeUntil) return;
    state.combat.playerHurtAt = t;
    stopResting(world, victim);
    victim.pending = null;
    bumpStat(state, victim.charId as CharId, 'health', -amount);
    foesOf(state).forEach((foe) => (foeRecord(state, foe.id).until = t + FIGHT.patience));
    emit(world, { type: 'hurt', agentId: victim.id, value: amount });
    // Nobody goes down in a canoe: there is nowhere to fall.
    if (victim.body.mode === 'canoe') setStat(state, victim.charId as CharId, 'health', Math.max(5, state.characters[victim.charId as CharId].stats.health));
    if (state.characters[victim.charId as CharId].stats.health <= 0) return fall(world, victim);
  } else {
    const record = foeRecord(state, victim.id);
    record.health = Math.max(0, record.health - amount);
    record.hurtAt = t;
    if (fromId === state.playerChar) rouse(world, victim, true);
    emit(world, { type: 'hurt', agentId: victim.id, byId: fromId, value: amount });
    if (record.health <= 0) return fall(world, victim);
  }
  sound(world, 'grunt', { ...victim.body, y: victim.body.y + 1.5 });
  // A heavy blow breaks off whatever they were doing. A light one does not, or two quick fists would win any fight.
  const busy = state.combat.moves[victim.id];
  if (staggers && victim.kind !== 'player' || !(busy?.kind === 'strike' && busy.until > t)) state.combat.moves[victim.id] = { kind: 'hurt', weapon: '', at: t, until: t + 0.45, targetId: fromId, yaw: victim.body.yaw, done: true, side: busy?.side === 0 ? 1 : 0 };
}

/** Takes up what they have and comes at the player. */
function rouse(world: World, agent: AgentState, attacked: boolean): void {
  const { state } = world;
  const player = playerAgent(state);
  if (!player || agent.kind !== 'resident') return;
  const record = foeRecord(state, agent.id);
  const t = now(world);
  record.until = t + FIGHT.patience;
  if (record.foe) return;
  record.foe = player.id;
  record.nextStrike = t + 0.7;
  world.interrupted.delete(agent.id);
  clearPath(agent);
  agent.pending = null;
  agent.task = idleTask(agent.body.x, agent.body.z);
  state.combat.wielding[agent.id] = fighterOf(agent.id).arms[0];
  if (!attacked) return say(world, agent, draw(state.meta) < 0.5 ? 'fight_help_1' : 'fight_help_2', { name: player.name }, 3);
  say(world, agent, `fight_roused_${1 + Math.floor(draw(state.meta) * 4)}`, { name: player.name }, 3);
  blame(world, agent, player);
  callForHelp(world, agent);
}

/** What attacking someone costs: with them, with whoever saw it, and with the town. */
function blame(world: World, victim: AgentState, player: AgentState): void {
  const { state } = world;
  const lower = (agent: AgentState, by: number) => (agent.relationships[player.id] = clamp((agent.relationships[player.id] ?? 0) + by, -100, 100));
  lower(victim, FIGHT.regardVictim);
  for (const other of Object.values(state.agents)) {
    if (other.kind === 'resident' && other !== victim && other.settlement === victim.settlement && distanceTo(other, victim.body.x, victim.body.z) < FIGHT.witnessRange) lower(other, FIGHT.regardWitness);
  }
  const key = `feud_${victim.settlement}`;
  if ((state.flags[key] ?? 0) > state.clock.hours) return;
  state.flags[key] = state.clock.hours + FIGHT.trustHours;
  bumpStat(state, player.charId as CharId, 'communityTrust', -1);
  emit(world, { type: 'fight', proseId: 'toast_fight_trust' });
}

function callForHelp(world: World, victim: AgentState): void {
  const { state } = world;
  const near = Object.values(state.agents)
    .filter((other) => other.kind === 'resident' && other !== victim && other.settlement === victim.settlement && !isDown(state, other.id) && !state.combat.people[other.id]?.foe)
    .filter((other) => other.task.kind !== 'sleep' && (other.relationships[victim.id] ?? 0) >= FIGHT.helpRegard && distanceTo(other, victim.body.x, victim.body.z) < FIGHT.helpRange && Math.abs(other.body.y - victim.body.y) < 2.5)
    .sort((a, b) => fighterOf(b.id).skill - fighterOf(a.id).skill);
  for (const other of near.slice(0, Math.max(0, FIGHT.mostFoes - foesOf(state).length))) rouse(world, other, false);
}

function fall(world: World, agent: AgentState): void {
  const { state } = world;
  const t = now(world);
  const player = agent.kind === 'player';
  const lies = player ? FIGHT.playerDownSeconds : FIGHT.downSeconds;
  state.combat.moves[agent.id] = { kind: 'down', weapon: '', at: t, until: t + lies, targetId: null, yaw: agent.body.yaw, done: false, side: 0 };
  Object.assign(agent.body, { vx: 0, vz: 0 });
  // Beaten in deep water, the current brings them back to where they last stood.
  agent.body.dive = null;
  if (agent.body.mode === 'ride') letGoOfMount(agent.body, state.world.waterLevel);
  const dry = agent.body.mode === 'swim' ? world.dryGround.get(agent.id) : undefined;
  if (dry) Object.assign(agent.body, { ...dry, y: standingHeight(dry.x, dry.z), mode: 'foot' });
  sound(world, 'body_fall', agent.body);
  if (player) {
    state.combat.playerPoison = null;
    calmEveryone(world);
    clearPath(agent);
    agent.pending = null;
    agent.task = idleTask(agent.body.x, agent.body.z);
    emit(world, { type: 'fight', agentId: agent.id, proseId: 'toast_fight_beaten' });
    return;
  }
  const record = foeRecord(state, agent.id);
  const by = record.foe ?? undefined;
  record.poison = null;
  standDown(world, agent);
  if (state.combat.engage === agent.id) state.combat.engage = null;
  emit(world, { type: 'fight', agentId: agent.id, byId: by, proseId: 'toast_fight_won', vars: { who: agent.name } });
}

/** Down, then getting up, then on their feet again. */
function stepFallen(world: World): void {
  const { state } = world;
  const t = now(world);
  for (const [id, move] of Object.entries(state.combat.moves)) {
    if (t < move.until) continue;
    const agent = state.agents[id];
    if (move.kind !== 'down' || !agent) {
      delete state.combat.moves[id];
      continue;
    }
    state.combat.moves[id] = { ...move, kind: 'rise', at: t, until: t + FIGHT.riseSeconds };
    if (agent.charId) {
      const upAt = t + FIGHT.riseSeconds + FIGHT.graceSeconds;
      setStat(state, agent.charId, 'health', FIGHT.playerUpHealth);
      setStat(state, agent.charId, 'endurance', Math.min(3, state.characters[agent.charId].stats.endurance));
      asPlayer(world, id, () => (state.combat.safeUntil = upAt));
    } else {
      foeRecord(state, id).health = FIGHT.upHealth;
      const player = nearestPlayer(state, agent.body);
      if (player && distanceTo(agent, player.body.x, player.body.z) < 12) say(world, agent, draw(state.meta) < 0.5 ? 'fight_rose_1' : 'fight_rose_2', { name: player.name }, 4);
    }
  }
}

/** Poison at work in the player. Their wounds do not close by themselves: that takes a remedy or a dish. */
function stepOwnWounds(world: World, dt: number): void {
  const { state } = world;
  const t = now(world);
  const player = playerAgent(state);
  if (player?.charId && !isDown(state, player.id)) {
    const { combat } = state;
    if (combat.playerPoison && combat.playerPoison.until > t) {
      bumpStat(state, player.charId, 'health', -combat.playerPoison.perSecond * dt);
      combat.playerHurtAt = t;
      if (state.characters[player.charId].stats.health <= 0 && player.body.mode !== 'canoe') fall(world, player);
    }
  }
}

/** Residents: poison works on them too, and the rest closes once a fight is over. */
function stepWounds(world: World, dt: number): void {
  const { state } = world;
  const t = now(world);
  for (const [id, record] of Object.entries(state.combat.people)) {
    const agent = state.agents[id];
    if (!agent) delete state.combat.people[id];
    else if (!isDown(state, id)) {
      if (record.poison && record.poison.until > t) {
        record.health -= record.poison.perSecond * dt;
        record.hurtAt = t;
        if (record.health <= 0) fall(world, agent);
      } else if (!record.foe && t - record.hurtAt > FIGHT.healAfter) {
        record.health += FIGHT.healPerSecond * dt;
        if (record.health >= fighterOf(id).health) delete state.combat.people[id];
      }
    }
  }
}

/* ------------------------------- Moving ---------------------------- */

function toward(agent: AgentState, x: number, z: number, speed: number): MoveCommand {
  const away = Math.max(1e-4, distanceTo(agent, x, z));
  return { ...NO_MOVE, dirX: gap(x - agent.body.x) / away, dirZ: gap(z - agent.body.z) / away, speed };
}

/** Straight at them when close and the way is dry, by the paths when not. */
function closeIn(world: World, agent: AgentState, goal: { x: number; z: number; y: number }, speed: number, dt: number): MoveCommand {
  const away = distanceTo(agent, goal.x, goal.z);
  if (away < 5 && Math.abs(goal.y - agent.body.y) < 1.4) {
    clearPath(agent);
    const step = { x: agent.body.x + (gap(goal.x - agent.body.x) / Math.max(away, 1e-4)) * 0.7, z: agent.body.z + (gap(goal.z - agent.body.z) / Math.max(away, 1e-4)) * 0.7 };
    return depthAt(world, step.x, step.z) < MOTOR.wadeDepth * 0.75 ? toward(agent, goal.x, goal.z, speed) : NO_MOVE;
  }
  const end = agent.path.length - 2;
  const stale = !hasPath(agent) || distance(agent.path[end], agent.path[end + 1], goal.x, goal.z) > 1.5;
  if (stale && world.state.meta.tick % 20 === 0) walkTo(agent, goal.x, goal.z, world.state.world.waterLevel);
  return hasPath(agent) ? steerAlongPath(agent, speed, dt) : NO_MOVE;
}

/** How a resident in a fight moves, and when they strike. Null for anyone not in one. */
export function fightCommand(world: World, agent: AgentState, dt: number): MoveCommand | null {
  const { state } = world;
  if (isDown(state, agent.id)) return NO_MOVE;
  const record = state.combat.people[agent.id];
  if (!record?.foe) return null;
  const foe = state.agents[record.foe];
  const t = now(world);
  if (!foe || isDown(state, foe.id) || t > record.until || distanceTo(agent, foe.body.x, foe.body.z) > FIGHT.letGo) {
    standDown(world, agent);
    return NO_MOVE;
  }
  const gap = distanceTo(agent, foe.body.x, foe.body.z);
  const { arms, skill } = fighterOf(agent.id);
  const midBlow = state.combat.moves[agent.id]?.kind === 'strike';
  // Whoever can shoot does, until the player is on top of them.
  if (!midBlow && arms.length > 1) state.combat.wielding[agent.id] = gap < 3 ? arms[1] : gap > 4.5 ? arms[0] : state.combat.wielding[agent.id] ?? arms[0];
  const weapon = weaponOf(state, agent.id);
  if (midBlow) return NO_MOVE;
  agent.body.yaw += clamp(angleDelta(agent.body.yaw, bearing(agent.body, foe.body)), -8 * dt, 8 * dt);
  const inReach = gap <= (weapon.shot ? weapon.reach * 0.6 : weapon.reach) && Math.abs(foe.body.y - agent.body.y) < (weapon.shot ? 9 : 1.4);
  if (inReach && t >= record.nextStrike && strike(world, agent, foe.id, bearing(agent.body, foe.body))) {
    record.nextStrike = t + weapon.windup + weapon.recover + FIGHT.pause[0] + (FIGHT.pause[1] - FIGHT.pause[0]) * skill + draw(state.meta) * 0.5;
    return NO_MOVE;
  }
  if (gap <= (weapon.shot ? weapon.reach * 0.55 : weapon.reach * 0.85) && inReach) return NO_MOVE;
  return closeIn(world, agent, foe.body, FIGHT.chaseSpeed, dt);
}

/** The player's side of it. Returns a command when the fight decides how they move. */
export function playerFight(world: World, player: AgentState, intent: InputIntent, steering: boolean, dt: number): MoveCommand | null {
  const { state } = world;
  const { combat } = state;
  if (intent.wield !== undefined) takeInHand(world, player, intent.wield);
  if (isDown(state, player.id)) return NO_MOVE;
  const weapon = weaponOf(state, player.id);
  if (steering || intent.affordance) combat.engage = intent.affordance?.affordanceId === 'attack' ? combat.engage : null;
  const perched = isPerched(player.body);
  if (intent.attack && (player.body.mode === 'foot' || perched)) {
    const foe = pickFoe(state, player, intent.look.yaw, weapon);
    const mark = foe ? markOf(state, foe) : null;
    // Nobody steps off a branch to get nearer.
    if (perched && !weapon.shot && (!mark || flat(player.body, mark) - mark.radius > weapon.reach)) {
      emit(world, { type: 'toast', proseId: 'toast_perch_reach' });
      return null;
    }
    player.pending = null;
    clearPath(player);
    // A step or two short: walk up and hit. Holding a direction means strike from here.
    if (foe && mark && !perched && !steering && !weapon.shot && flat(player.body, mark) - mark.radius > weapon.reach) combat.engage = foe;
    else strike(world, player, foe, mark ? bearing(player.body, mark) : intent.look.yaw);
  }
  if (!combat.engage) return null;
  const mark = canBeFought(state, combat.engage) ? markOf(state, combat.engage) : null;
  if (!mark || player.body.mode !== 'foot') {
    combat.engage = null;
    return null;
  }
  const gap = flat(player.body, mark) - mark.radius;
  if (gap <= weapon.reach * (weapon.shot ? 0.85 : 0.92)) {
    if (strike(world, player, mark.id, bearing(player.body, mark))) combat.engage = null;
    return NO_MOVE;
  }
  return closeIn(world, player, { x: mark.x, z: mark.z, y: state.agents[mark.id]?.body.y ?? player.body.y }, MOTOR.runSpeed, dt);
}

function takeInHand(world: World, player: AgentState, weaponId: string | null): void {
  const { state } = world;
  const move = state.combat.moves[player.id];
  if (move?.kind === 'strike' && move.until > now(world)) return;
  if (weaponId === null) delete state.combat.wielding[player.id];
  else if (weaponId === 'fists' || (isWeapon(weaponId) && state.characters[player.charId as CharId].tools.includes(weaponId))) state.combat.wielding[player.id] = weaponId;
}

/** A body in the middle of a blow, or with poison in it, is slower. */
export function hampered(state: GameState, agent: AgentState, given: MoveCommand): MoveCommand {
  if (heldBy(state, agent.id)) return NO_MOVE;
  // Out of breath: no running until some of it is back. An animal runs on its own strength.
  const winded = given.sprint && agent.charId && agent.body.mode !== 'ride' && (state.flags[flagKey(agent.charId, 'winded')] ?? 0) > 0;
  const cmd = winded ? { ...given, sprint: false } : given;
  const move = state.combat.moves[agent.id];
  const striking = move?.kind === 'strike' && move.until > state.clock.seconds;
  const pace = (striking ? FIGHT.strikingPace : 1) * (isPoisoned(state, agent.id) ? FIGHT.poisonedPace : 1);
  const slowed = pace === 1 ? cmd : { ...cmd, speed: cmd.speed * pace, sprint: false, jump: striking ? false : cmd.jump };
  return agent.body.mode === 'ride' ? withTalons(state, agent, slowed) : slowed;
}

/* ------------------------------- Animals --------------------------- */

export interface Sighting {
  id: string;
  species: Quarry | 'morpho';
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** Where the calm animals near the player are. The view moves them until one is hurt; from then on this file does. */
export function noteAnimals(state: GameState, seen: readonly Sighting[]): void {
  const { animals } = state.combat;
  const listed = new Set(seen.map(({ id }) => id));
  for (const { id, species, x, y, z, yaw } of seen) {
    const known = animals[id];
    if (!known) animals[id] = { species, x, y, z, yaw, health: species === 'morpho' ? 1 : QUARRY[species].health, mode: 'calm', since: 0, endsAt: 0, homeX: x, homeZ: z, nextBite: 0, biteAt: -99, hurtAt: -99, poison: null };
    else if (known.mode === 'calm') Object.assign(known, { x, y, z, yaw });
  }
  for (const [id, animal] of Object.entries(animals)) if (animal.mode === 'calm' && !listed.has(id)) delete animals[id];
}

export function setMode(world: World, animal: AnimalRecord, mode: AnimalRecord['mode'], hours = 0): void {
  Object.assign(animal, { mode, since: now(world), endsAt: world.state.clock.hours + hours });
}

export function turnTail(world: World, animal: AnimalRecord): void {
  const player = nearestPlayer(world.state, animal);
  if (player) animal.yaw = bearing(player.body, animal);
  setMode(world, animal, 'flee');
}

export const CRY: Record<Quarry, VoiceId> = { jaguar: 'jaguar_growl', caiman: 'caiman_hiss', otter: 'otter_snort', boto: 'boto_blow', howler: 'howl_high', macaw: 'macaw_2', tapir: 'tapir_whistle', eagle: 'eagle_scream', boa: 'snake_hiss', anaconda: 'snake_hiss', viper: 'snake_rattle', coral: 'snake_hiss' };

export function hurtAnimal(world: World, id: string, animal: AnimalRecord, amount: number, by: AgentState | null): void {
  const { state } = world;
  const species = animal.species as Quarry;
  const def = QUARRY[species];
  animal.health = Math.max(0, animal.health - amount);
  animal.hurtAt = now(world);
  // Poison works without a word, many times a second.
  if (by) emit(world, { type: 'hurt', targetId: id, byId: by.id, value: amount });
  if (carriesPeople(species) && (by || animal.health <= 0)) betray(state, id, by?.charId ?? null, animal.health <= 0);
  if (animal.health <= 0) {
    animal.poison = null;
    setMode(world, animal, 'down', ANIMAL_HOURS.lies);
    // The others hear of it.
    if (isSnake(species) && by) state.flags['snake.feud'] = state.clock.hours + LISTEN.feud;
    if (state.combat.engage === id) state.combat.engage = null;
    sound(world, CRY[species], animal);
    emit(world, { type: 'fight', targetId: id, byId: by?.id, proseId: species === 'boto' ? 'toast_hunt_boto' : species === 'eagle' ? 'toast_hunt_eagle' : 'toast_hunt_down', vars: { animal: species } });
    return;
  }
  if (by) sound(world, CRY[species], animal);
  if (isSnake(species)) return by ? snakeHurt(world, id, animal, amount, by) : undefined;
  // Once it has been hurt it fights in earnest.
  if (by) delete animal.bites;
  if (animal.mode === 'charge' || animal.mode === 'flee' || animal.mode === 'down' || animal.mode === 'gone') {
    if (animal.mode === 'charge' && animal.health < def.health * 0.22) turnTail(world, animal);
    return;
  }
  Object.assign(animal, { homeX: animal.x, homeZ: animal.z, nextBite: now(world) + 0.5 });
  if (def.temper === 'charge') setMode(world, animal, 'charge');
  else if (def.temper !== 'cling') turnTail(world, animal);
}

/** Moves an animal over the ground or through the water it is fit for. False when something is in the way. */
export function prowl(world: World, animal: AnimalRecord, yaw: number, speed: number, dt: number): boolean {
  const def = QUARRY[animal.species as Quarry];
  const swims = def.temper === 'dive' || animal.species === 'caiman';
  const spot = getLayout().colliders.resolve(animal.x + Math.sin(yaw) * speed * dt, animal.z + Math.cos(yaw) * speed * dt, 0.35);
  const depth = depthAt(world, spot.x, spot.z);
  animal.yaw += clamp(angleDelta(animal.yaw, yaw), -7 * dt, 7 * dt);
  if (def.temper === 'dive' ? depth < 0.7 : !swims && depth > 0.7) return false;
  animal.x = spot.x;
  animal.z = spot.z;
  if (animal.species === 'caiman') animal.y = shallowsHeight(spot.x, spot.z, animal.y, world.state.world.waterLevel);
  else if (def.temper !== 'dive') animal.y = standingHeight(spot.x, spot.z);
  return true;
}

function stepCharge(world: World, animal: AnimalRecord, dt: number): void {
  const def = QUARRY[animal.species as Quarry];
  const player = nearestPlayer(world.state, animal);
  const t = now(world);
  // One that nobody has hurt is after a meal, and goes faster and farther for it.
  const hunts = animal.species === 'jaguar' && animal.bites !== undefined;
  if (!player || !def.bite || isDown(world.state, player.id) || player.body.mode === 'canoe' || distance(player.body.x, player.body.z, animal.homeX, animal.homeZ) > (hunts ? JAGUAR.leash : def.leash + 3) || t - Math.max(animal.hurtAt, animal.biteAt) > 14) return turnTail(world, animal);
  const gap = flat(animal, player.body);
  const pace = (hunts ? JAGUAR.chase : def.speed) * (animal.poison ? FIGHT.poisonedPace : 1);
  const yaw = bearing(animal, player.body);
  if (gap > def.bite.reach * 0.92) {
    // Round a trunk rather than into it.
    if (!prowl(world, animal, yaw, pace, dt)) prowl(world, animal, yaw + 0.9, pace, dt);
  } else animal.yaw += clamp(angleDelta(animal.yaw, yaw), -7 * dt, 7 * dt);
  if (gap > def.bite.reach || t < animal.nextBite || Math.abs(player.body.y - animal.y) > 1.8) return;
  animal.nextBite = t + def.bite.every;
  animal.biteAt = t;
  sound(world, CRY[animal.species as Quarry], animal);
  sound(world, 'blow_land', player.body);
  hurtPerson(world, player, def.bite.damage * drawRange(world.state.meta, 0.85, 1.15), '', true);
  if (animal.bites === undefined) return;
  animal.bites -= 1;
  if (animal.bites <= 0) turnTail(world, animal);
}

function stepFlee(world: World, animal: AnimalRecord, dt: number): void {
  const def = QUARRY[animal.species as Quarry];
  const fled = now(world) - animal.since;
  const speed = Math.max(def.speed, 2) * (animal.poison ? FIGHT.poisonedPace : 1);
  if (def.temper === 'fly') {
    // Off its feet with a leap, and then up as fast as its wings can take it without losing way.
    const wings = animal.species === 'eagle' ? WINGS.eagle : WINGS.macaw;
    const air = (animal.air ??= { speed: wings.lands + 2, vy: wings.lands, turn: 0, flown: 0 });
    air.flown += dt;
    fly(air, wings, { turn: 0.25 * Math.sin(fled * 1.3), climb: 9, speed: glideSpeed(wings) * (animal.poison ? 0.85 : 1), perches: air.flown < 1 }, 1, dt);
    animal.yaw += air.turn * dt;
    animal.x += Math.sin(animal.yaw) * onward(air) * dt;
    animal.z += Math.cos(animal.yaw) * onward(air) * dt;
    animal.y += air.vy * dt;
  } else {
    if (!prowl(world, animal, animal.yaw, speed, dt)) animal.yaw += 1.7 * dt * 4;
    // Dolphins and otters go under.
    if (def.temper === 'dive') animal.y = Math.max(world.state.world.waterLevel - 1.7, animal.y - 1.4 * dt);
    // So do caimans, where it is deep enough.
    if (animal.species === 'caiman') animal.y = Math.max(standingHeight(animal.x, animal.z) + 0.2, world.state.world.waterLevel - 0.05 - fled * 0.45);
  }
  const player = nearestPlayer(world.state, animal);
  const away = player ? flat(animal, player.body) : 99;
  if ((def.temper === 'dive' && fled > 2) || (fled > 4 && away > 26) || fled > 16) setMode(world, animal, 'gone', ANIMAL_HOURS.fled);
}

function stepAnimals(world: World, dt: number): void {
  const { state } = world;
  const { animals } = state.combat;
  const t = now(world);
  for (const [id, animal] of Object.entries(animals)) {
    if (animal.poison && animal.mode !== 'down') {
      if (animal.poison.until < t) animal.poison = null;
      else hurtAnimal(world, id, animal, animal.poison.perSecond * dt, null);
    }
    // A snake goes its own way until it is dead or out of sight.
    if (isSnake(animal.species) && (animal.mode === 'charge' || animal.mode === 'flee')) continue;
    if (animal.mode === 'charge') stepCharge(world, animal, dt);
    else if (animal.mode === 'flee') stepFlee(world, animal, dt);
    else if (animal.mode === 'down') {
      // Out of the tree or the air, onto the ground or the water.
      const rest = Math.max(standingHeight(animal.x, animal.z), state.world.waterLevel - 0.12);
      animal.y = Math.max(rest, animal.y - Math.min(14, (t - animal.since) * 9.8) * dt);
      if (state.clock.hours > animal.endsAt) setMode(world, animal, 'gone', ANIMAL_HOURS.another);
    } else if (animal.mode === 'gone' && state.clock.hours > animal.endsAt) delete animals[id];
  }
}

/* -------------------------------- Step ----------------------------- */

/** What a player does counts for that player. What a resident does is told to whoever it happens to. */
function forActor(world: World, id: string, run: () => void): void {
  if (isPlayer(world.state, id)) asPlayer(world, id, run);
  else run();
}

/** One tick of every fight. While a scene plays, fights stop and people only get to their feet. */
export function stepCombat(world: World, dt: number, cinematic: boolean): void {
  const { state } = world;
  const { combat } = state;
  if (state.phase === 'menu') return;
  if (cinematic) {
    calmEveryone(world);
    combat.shots.length = 0;
    for (const [id, move] of Object.entries(combat.moves)) if (move.kind === 'strike') delete combat.moves[id];
    return stepFallen(world);
  }
  const t = now(world);
  for (const [id, move] of Object.entries(combat.moves)) {
    const actor = state.agents[id];
    if (!actor || move.kind !== 'strike') continue;
    // They follow whoever they are aiming at until the blow falls.
    const mark = !move.done && move.targetId ? markOf(state, move.targetId) : null;
    if (mark) move.yaw = bearing(actor.body, mark);
    const perched = isPerched(actor.body);
    // Whoever sits on a bough turns from the hips up: see sim/perching.ts.
    if (!perched) actor.body.yaw = move.yaw;
    if (actor.body.mode !== 'foot' && !perched) delete combat.moves[id];
    else if (!move.done && t >= move.at + WEAPONS[isWeapon(move.weapon) ? move.weapon : 'fists'].windup) forActor(world, id, () => impact(world, actor, move));
  }
  for (const shot of combat.shots) if (!shot.stuck) forActor(world, shot.from, () => stepShot(world, shot, dt));
  if (combat.shots.some((shot) => shot.until <= t)) combat.shots = combat.shots.filter((shot) => shot.until > t);
  stepWildlife(world, dt);
  stepSnakes(world, dt);
  stepAnimals(world, dt);
  stepDolphins(world, dt);
  stepHerd(world, dt);
  stepTalons(world, dt);
  for (const { id } of players(state)) asPlayer(world, id, () => stepOwnWounds(world, dt));
  stepWounds(world, dt);
  stepFallen(world);
}

/* ---------------------------- Interactions ------------------------- */

function attack({ state, target }: InteractionContext): void {
  if (canBeFought(state, target.id)) state.combat.engage = target.id;
}

function dressGame(context: InteractionContext): void {
  const { state, charId, target } = context;
  const animal = state.combat.animals[target.id];
  if (animal?.mode !== 'down') return;
  const { yields } = QUARRY[animal.species as Quarry];
  if (yields.length === 0) return context.emit({ type: 'toast', proseId: animal.species === 'eagle' ? 'toast_hunt_leave_eagle' : animal.species === 'coral' ? 'toast_hunt_leave_coral' : 'toast_hunt_leave_boto' });
  const taken = whatFits(state, charId, yields);
  if (taken.length === 0) return context.emit({ type: 'toast', proseId: 'toast_pack_full' });
  state.characters[charId].inventory.push(...taken);
  handle(state, context.actor, 'dress', 'blade', { x: animal.x, y: animal.y + 0.25, z: animal.z }, { other: taken[0], targetId: target.id });
  Object.assign(animal, { mode: 'gone', since: state.clock.seconds, endsAt: state.clock.hours + ANIMAL_HOURS.another });
  context.emit({ type: 'forage', proseId: 'toast_hunt_dressed' });
}

function tendWounds(context: InteractionContext): void {
  const { state, charId, arg } = context;
  const pack = state.characters[charId].inventory;
  const heals = arg ? REMEDIES[arg] : undefined;
  if (!arg || !heals || !pack.includes(arg)) return context.emit({ type: 'toast', proseId: 'toast_no_remedy' });
  pack.splice(pack.indexOf(arg), 1);
  bumpStat(state, charId, 'health', heals);
  state.combat.playerPoison = null;
  handle(state, context.actor, 'tend', arg, context.target);
  context.emit({ type: 'stat', proseId: 'toast_tended' });
}

export function registerCombat(): void {
  registerInteraction('attack', attack);
  registerInteraction('dress_game', dressGame);
  registerInteraction('tend_wounds', tendWounds);
}

