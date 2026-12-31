/* ================================================================== */
/*  Tapirs, the giant eagle and the two lovers: getting on and off,    */
/*  leaping from the eagle or a tree onto a tapir's back, coming when  */
/*  called, waiting, and going home. A calm one is moved by the view.  */
/*  From the moment someone has to do with it until it is home again   */
/*  it is moved here. The rides are in steeds.ts, the numbers in       */
/*  data/steeds.ts. Dolphins have a file of their own.                 */
/* ================================================================== */

import { apart, gap, wrap } from '../data/planet';
import { CALLED, EAGLE, findSteed, LEAP, TAPIR, type SteedKind } from '../data/steeds';
import { registerInteraction, type InteractionContext, type Target } from './affordances';
import { canHold, isTame, learn, mountKind, nameFor, riderOf, setTrust, tameOnes, trustOf } from './bonds';
import { letGo as letGoOfTrunk, ON_ROCK, trunkOf } from './climb';
import { floorBetween } from './floors';
import { addJournal } from './interactions';
import { buildingAt, getLayout } from './layout';
import { angleDelta, approach, clamp } from './math';
import { clearPath, distanceTo, hasPath, walkTo } from './mover';
import { findPath, nearestPassable } from './nav';
import { isPlayer, players } from './players';
import { mountOf } from './riding';
import { standingHeight } from './state';
import { flagKey } from './stats';
import { fallTime, flyTo, getOffSteed, takeSeat } from './steeds';
import type { AgentState, AnimalRecord, CharId, GameState } from './types';
import { headingTo } from './waterways';
import { emit, type World } from './world';

type Spot = { x: number; z: number };

const once = (state: GameState, key: string): boolean => {
  if ((state.flags[key] ?? 0) > 0) return false;
  state.flags[key] = 1;
  return true;
};

function become(state: GameState, animal: AnimalRecord, mode: AnimalRecord['mode'], charId: CharId | null, seconds = 0): void {
  // As for dolphins, `nextBite` is when this ends, in clock seconds.
  Object.assign(animal, { mode, with: charId, since: state.clock.seconds, nextBite: state.clock.seconds + seconds, homeX: animal.x, homeZ: animal.z });
  delete animal.way;
}

const VOICE = { tapir: 'tapir_whistle', eagle: 'eagle_scream' } as const;
const cry = (world: World, kind: SteedKind, at: { x: number; y: number; z: number }): void => emit(world, { type: 'ride', sound: { voice: VOICE[kind], x: at.x, y: at.y + 0.6, z: at.z } });

/* --------------------------- Getting on ---------------------------- */

function getOn(state: GameState, actor: AgentState, charId: CharId, id: string): AnimalRecord | null {
  const animal = state.combat.animals[id];
  if (!animal || !canHold(state, actor, id)) return null;
  takeSeat(actor.body, id, trustOf(state, id, charId), animal);
  become(state, animal, 'carry', charId);
  state.flags[flagKey(charId, `rode_${mountKind(id)}`)] = Number(id.slice(id.indexOf('_') + 1));
  return animal;
}

function mount({ state, actor, charId, target, emit: tell }: InteractionContext): void {
  const animal = getOn(state, actor, charId, target.id);
  if (!animal) return;
  const kind = mountKind(target.id) as SteedKind;
  const tame = isTame(state, target.id, charId);
  tell({ type: 'ride', sound: { voice: VOICE[kind], x: animal.x, y: animal.y + 0.6, z: animal.z } });
  if (!tame && once(state, flagKey(charId, `sat_${kind}`))) tell({ type: 'ride', proseId: `hint_ride_${kind}` });
  else if (tame && kind === 'eagle' && once(state, flagKey(charId, 'flew'))) tell({ type: 'ride', proseId: 'hint_fly' });
}

/** It does not wait to be climbed on. Goes after it, on foot or swimming, until it is in reach. */
export function chaseSteed(world: World, actor: AgentState, target: Target): void {
  const { state } = world;
  const { pending } = actor;
  if (!pending) return;
  const quit = (proseId: string): void => {
    actor.pending = null;
    clearPath(actor);
    emit(world, { type: 'toast', proseId });
  };
  pending.until ??= state.clock.seconds + TAPIR.chase + distanceTo(actor, target.x, target.z) / 2;
  if (state.clock.seconds > pending.until) return quit('toast_steed_quick');
  if (hasPath(actor) && state.meta.tick % 12 !== 0) return;
  const level = state.world.waterLevel;
  if (!walkTo(actor, target.x, target.z, level) && !walkTo(actor, target.x, target.z, level, 'swim')) quit('toast_no_way');
}

/* ------------------------------ Leaping ---------------------------- */

/** The tapir someone on the eagle or up a tree could leap onto from where they are. The nearest, if there are several. */
export function tapirBelow(state: GameState, { body }: AgentState): string | null {
  const flying = body.mode === 'ride' && mountKind(body.ride?.mount ?? '') === 'eagle' && !body.grounded;
  if (!flying && body.mode !== 'climb') return null;
  const reach = flying ? LEAP.fromEagle : LEAP.fromTree;
  let best: string | null = null;
  let nearest = Infinity;
  for (const [id, animal] of Object.entries(state.combat.animals)) {
    if (animal.species !== 'tapir' || !['calm', 'stay', 'come'].includes(animal.mode)) continue;
    const [drop, away] = [body.y - animal.y - TAPIR.seat, apart(body, animal)];
    if (drop < LEAP.drop || away >= nearest || away > reach * fallTime(LEAP.up, drop) || floorBetween(body, animal)) continue;
    // Not through the trunk or the rock they are holding.
    if (body.climb && Math.cos(angleDelta(Math.atan2(gap(animal.z - body.z), gap(animal.x - body.x)), body.climb.angle)) < 0.05) continue;
    [best, nearest] = [id, away];
  }
  return best;
}

/** Off the eagle, or off the trunk, and down onto a tapir's back. It stands and waits for them. */
export function leapOnto(state: GameState, actor: AgentState, id: string): void {
  const { body } = actor;
  const animal = state.combat.animals[id];
  if (!animal) return;
  if (body.mode === 'ride' && body.ride) getOffSteed(body, body.ride);
  else if (body.mode === 'climb') letGoOfTrunk(body);
  become(state, animal, 'stay', actor.charId, CALLED.lingers);
  const goal = { x: animal.x, y: animal.y + TAPIR.seat, z: animal.z };
  const seconds = fallTime(LEAP.up, body.y - goal.y);
  Object.assign(body, { leap: { mount: id, ...goal, done: false }, vx: gap(goal.x - body.x) / seconds, vy: LEAP.up, vz: gap(goal.z - body.z) / seconds, yaw: headingTo(body, goal), grounded: false, airTime: 1, peak: body.y });
}

/** Whether a falling body is coming down on a tapir's back by itself. */
function tapirUnder(state: GameState, actor: AgentState, dt: number): string | null {
  const { body } = actor;
  // Higher than anyone jumps from beside it: a jump next to a tapir is only a jump.
  if (body.mode !== 'foot' || body.grounded || body.vy > -2 || (body.peak ?? body.y) - body.y < LEAP.drop) return null;
  const found = Object.entries(state.combat.animals).find(([id, animal]) => animal.species === 'tapir' && canHold(state, actor, id) && apart(body, animal) < LEAP.lands && Math.abs(body.y - animal.y - TAPIR.seat) < Math.max(0.35, -body.vy * dt * 1.5));
  return found?.[0] ?? null;
}

/** After each tick of someone in the air: whether they have come down on a tapir. */
export function catchFall(world: World, actor: AgentState, dt: number): void {
  const { state } = world;
  const { body, charId } = actor;
  const { leap } = body;
  if (!charId || (leap && !leap.done)) return;
  const id = leap?.mount ?? tapirUnder(state, actor, dt);
  if (!id) return;
  body.leap = null;
  const tame = isTame(state, id, charId);
  // It was hurt, or someone else got there first: they fall the rest of the way.
  const animal = getOn(state, actor, charId, id);
  if (!animal) return;
  const ride = body.ride;
  if (ride && !tame) {
    // It never becomes tame in mid-air: the last of it takes sitting through.
    ride.trust = Math.max(ride.trust, Math.min(0.99, ride.trust + LEAP.daring));
    setTrust(state, id, charId, ride.trust);
  }
  cry(world, 'tapir', animal);
  emit(world, { type: 'landing', agentId: actor.id, value: 1 });
  emit(world, { type: 'ride', targetId: id, proseId: tame ? 'toast_leapt_tame' : 'toast_leapt_wild', vars: { name: nameFor(state, id, charId) ?? '' } });
  if (once(state, flagKey(charId, 'leapt'))) addJournal(state, 'event', 'journal_leapt', {});
}

function leapTapir({ state, actor }: InteractionContext): void {
  const id = tapirBelow(state, actor);
  if (id) leapOnto(state, actor, id);
}

/** Gets off, unless that would be a fall no one should choose. */
function dismount({ state, actor, emit: tell }: InteractionContext): void {
  const { body } = actor;
  if (!body.ride) return;
  const under = standingHeight(body.x, body.z);
  const level = state.world.waterLevel;
  const deep = level - under > 1.6;
  if (!body.grounded && mountKind(body.ride.mount) === 'eagle' && body.y - Math.max(under, level) > LEAP.dares && !deep) return tell({ type: 'toast', proseId: 'toast_too_high' });
  getOffSteed(body, body.ride);
}

/* ---------------------------- While riding ------------------------- */

/** After each tick on its back: what it has learned of its rider, and whether they are still on it. */
export function noteSteed(world: World, rider: AgentState, id: string, trust: number, grip: number): void {
  const { state } = world;
  const { charId } = rider;
  const kind = mountKind(id) as SteedKind;
  if (!charId) return;
  const off = rider.body.mode !== 'ride';
  if (learn(state, id, charId, trust, off)) {
    const name = findSteed(id)?.name ?? '';
    addJournal(state, 'event', `journal_${kind}_tame`, { name });
    emit(world, { type: 'surprise', targetId: `${kind}_tame`, proseId: `toast_${kind}_tame`, vars: { name } });
  }
  if (!off) return;
  const animal = state.combat.animals[id];
  const tame = isTame(state, id, charId);
  // A tame eagle left in the air comes down close by. A wild one goes back to where it lives.
  if (animal?.mode === 'carry') become(state, animal, tame || kind === 'tapir' ? 'stay' : 'leave', charId, tame ? CALLED.stays : CALLED.lingers);
  if (grip > 0) return;
  emit(world, { type: 'ride', targetId: id, proseId: `toast_thrown_${kind}` });
  if (animal) cry(world, kind, animal);
}

/* ------------------------------ Calling ---------------------------- */

/** Open, dry ground near someone where the eagle can come down. */
function landingNear(state: GameState, at: Spot): Spot | null {
  const { colliders } = getLayout();
  const level = state.world.waterLevel;
  for (let away = 3; away <= CALLED.lands; away += 1.6) {
    for (let k = 0; k < 10; k += 1) {
      const a = (k / 10) * Math.PI * 2 + away;
      const spot = { x: wrap(at.x + Math.cos(a) * away), z: wrap(at.z + Math.sin(a) * away) };
      if (level - standingHeight(spot.x, spot.z) > 0.2 || buildingAt(spot.x, spot.z)) continue;
      if ([0, 1, 2, 3].every((q) => colliders.clearance(spot.x + Math.cos(q * 1.57) * 1.2, spot.z + Math.sin(q * 1.57) * 1.2) > CALLED.room)) return spot;
    }
  }
  return null;
}

function newcomer(id: string, kind: SteedKind, at: Spot, y: number, yaw: number): AnimalRecord {
  return { species: kind, x: wrap(at.x), y, z: wrap(at.z), yaw, health: id && kind === 'eagle' ? 150 : 160, mode: 'come', since: 0, endsAt: 0, homeX: at.x, homeZ: at.z, nextBite: 0, biteAt: -99, hurtAt: -99, poison: null };
}

const FREE: ReadonlyArray<AnimalRecord['mode']> = ['calm', 'come', 'stay', 'leave'];

/** The tame one of a kind that is nearest and free to come, or else the one ridden last. */
function nearestFree(state: GameState, player: AgentState, charId: CharId, kind: SteedKind): string | null {
  const { animals } = state.combat;
  const away = (id: string): number => (animals[id] ? apart(animals[id], player.body) : id === `${kind}_${state.flags[flagKey(charId, `rode_${kind}`)]}` ? 5000 : 9000);
  return tameOnes(state, charId, kind).filter((id) => !animals[id] || FREE.includes(animals[id].mode)).sort((a, b) => away(a) - away(b))[0] ?? null;
}

/** Calls the tame tapir and the tame eagle, wherever they are. True if either answers. */
export function callSteeds(world: World, player: AgentState): boolean {
  const { state } = world;
  const { body } = player;
  const charId = player.charId as CharId;
  const { animals } = state.combat;
  const level = state.world.waterLevel;
  const riding = body.mode === 'ride' ? mountKind(body.ride?.mount ?? '') : null;
  let comes = false;

  const tapir = riding === 'tapir' ? null : nearestFree(state, player, charId, 'tapir');
  if (tapir) {
    const known = animals[tapir];
    const home = findSteed(tapir) ?? body;
    const toward = headingTo(body, apart(home, body) > 1 ? home : { x: body.x + 1, z: body.z });
    const seen = known && apart(known, body) < CALLED.leash;
    // Seen where it is, it comes from there. Otherwise out of the trees some way off.
    const from = seen ? known : nearestPassable(body.x + Math.sin(toward) * CALLED.tapirFrom, body.z + Math.cos(toward) * CALLED.tapirFrom, level, 'swim', 14);
    const way = from && (findPath(from, body, { level, maxExpand: 30000 }) ?? findPath(from, body, { level, mode: 'swim', maxExpand: 30000 }));
    if (from && way) {
      if (!seen) animals[tapir] = newcomer(tapir, 'tapir', from, Math.max(standingHeight(from.x, from.z), level - TAPIR.floats), headingTo(from, body));
      become(state, animals[tapir], 'come', charId, CALLED.patience);
      animals[tapir].way = way;
      cry(world, 'tapir', animals[tapir]);
      comes = true;
    } else {
      emit(world, { type: 'toast', proseId: 'toast_tapir_no_way', vars: { name: findSteed(tapir)?.name ?? '' } });
      comes = true;
    }
  }

  const eagle = riding === 'eagle' ? null : nearestFree(state, player, charId, 'eagle');
  const spot = eagle && landingNear(state, body);
  if (eagle && spot) {
    const known = animals[eagle];
    if (!known || apart(known, body) > CALLED.leash) {
      const toward = headingTo(body, findSteed(eagle) ?? spot);
      const from = { x: body.x + Math.sin(toward) * CALLED.eagleFrom, z: body.z + Math.cos(toward) * CALLED.eagleFrom };
      animals[eagle] = newcomer(eagle, 'eagle', from, standingHeight(wrap(from.x), wrap(from.z)) + 34, headingTo(from, body));
    }
    become(state, animals[eagle], 'come', charId, CALLED.patience);
    animals[eagle].way = [spot.x, spot.z];
    cry(world, 'eagle', { ...body, y: body.y + 12 });
    comes = true;
  } else if (eagle) {
    emit(world, { type: 'toast', proseId: 'toast_eagle_no_room', vars: { name: findSteed(eagle)?.name ?? '' } });
    comes = true;
  }
  if (comes) return true;
  // The one they are on hears it too, and it is there already.
  const under = riding && isTame(state, body.ride!.mount, charId) ? animals[body.ride!.mount] : null;
  if (under && riding !== 'boto') {
    const { mount: id } = body.ride!;
    cry(world, riding as SteedKind, under);
    emit(world, { type: 'ride', targetId: id, proseId: 'toast_whistle_under', vars: { name: findSteed(id)?.name ?? '' } });
    return true;
  }
  const kept = [...tameOnes(state, charId, 'tapir'), ...tameOnes(state, charId, 'eagle')].map(findSteed).find(Boolean);
  if (kept) emit(world, { type: 'toast', proseId: 'toast_whistle_busy', vars: { name: kept.name } });
  return Boolean(kept);
}

/* ------------------------- What they do alone ---------------------- */

const floats = (state: GameState, x: number, z: number): number => Math.max(standingHeight(x, z), state.world.waterLevel - TAPIR.floats);

/** Turns toward a heading and walks. False when a bank, a trunk or a wall is in the way. */
function walk(state: GameState, animal: AnimalRecord, yaw: number, speed: number, dt: number): boolean {
  const off = angleDelta(animal.yaw, yaw);
  animal.yaw += clamp(off, -4 * dt, 4 * dt);
  const go = speed * (Math.abs(off) > 1 ? 0.35 : 1) * dt;
  const next = getLayout().colliders.resolve(animal.x + Math.sin(animal.yaw) * go, animal.z + Math.cos(animal.yaw) * go, 0.4);
  const there = floats(state, next.x, next.z);
  if (there - animal.y > 0.5) return false;
  Object.assign(animal, { x: wrap(next.x), z: wrap(next.z), y: approach(animal.y, there, 6 * dt) });
  return !next.hit;
}

function tapirComes(world: World, animal: AnimalRecord, id: string, rider: AgentState | null, dt: number): void {
  const { state } = world;
  if (!rider || state.clock.seconds > animal.nextBite) return become(state, animal, 'leave', animal.with ?? null, CALLED.patience);
  const way = animal.way ?? [];
  const away = apart(animal, rider.body);
  while (way.length > 0 && Math.hypot(gap(way[0] - animal.x), gap(way[1] - animal.z)) < 1.2) way.splice(0, 2);
  // Someone who has flown on since is followed on the ground.
  if (way.length === 0 && away > CALLED.stops * 2.5 && state.meta.tick % 40 === 0) animal.way = findPath(animal, rider.body, { level: state.world.waterLevel, mode: 'swim', maxExpand: 12000 }) ?? [];
  if (away > CALLED.stops && (way.length > 0 || away > CALLED.stops * 2.5)) {
    const goal = way.length > 0 ? { x: way[0], z: way[1] } : rider.body;
    if (!walk(state, animal, headingTo(animal, goal), clamp(away * 1.2, 1.4, CALLED.tapirSpeed), dt) && way.length > 2 && state.meta.tick % 30 === 0) way.splice(0, 2);
    return;
  }
  become(state, animal, 'stay', animal.with ?? null, CALLED.stays);
  emit(world, { type: 'ride', targetId: id, proseId: 'toast_tapir_here', vars: { name: findSteed(id)?.name ?? '' }, for: animal.with ?? undefined });
}

/** Someone is in the air on the way to its back. */
const awaited = (state: GameState, id: string): boolean => players(state).some(({ body }) => body.leap?.mount === id);

function tapirStays(state: GameState, animal: AnimalRecord, id: string, rider: AgentState | null, dt: number): void {
  if (awaited(state, id)) return;
  const far = rider ? apart(animal, rider.body) : Infinity;
  if (far > CALLED.leash || state.clock.seconds > animal.nextBite) return become(state, animal, 'leave', animal.with ?? null, CALLED.patience);
  const fresh = state.clock.seconds - animal.since;
  // One that has just been rid of a rider runs a little way first.
  if (!isTame(state, id, animal.with ?? null) && fresh > 0.2 && fresh < 1.6) {
    if (!walk(state, animal, animal.yaw, 6, dt)) animal.yaw += 3 * dt;
  } else animal.y = approach(animal.y, floats(state, animal.x, animal.z), 2 * dt);
}

/** Flies toward a place, `y` being where the middle of its body should be. */
function fly(state: GameState, animal: AnimalRecord, goal: Spot, y: number, speed: number, dt: number): void {
  animal.yaw += clamp(angleDelta(animal.yaw, headingTo(animal, goal)), -2.2 * dt, 2.2 * dt);
  const off = Math.abs(angleDelta(animal.yaw, headingTo(animal, goal)));
  const go = Math.min(speed * (off > 0.8 ? 0.45 : 1) * dt, apart(animal, goal));
  const to = flyTo(animal, { x: animal.x + Math.sin(animal.yaw) * go, z: animal.z + Math.cos(animal.yaw) * go }, animal.y, { ground: standingHeight, resolve: (px, pz, radius, y) => getLayout().colliders.resolve(px, pz, radius, undefined, y) });
  animal.x = wrap(to.x);
  animal.z = wrap(to.z);
  const least = Math.max(standingHeight(animal.x, animal.z), state.world.waterLevel) + EAGLE.stands;
  animal.y = Math.max(least, approach(animal.y, y, 9 * dt));
}

/** Goes over the treetops, and comes down only once it is above the place. True once it stands there. */
function alight(state: GameState, animal: AnimalRecord, spot: Spot, dt: number): boolean {
  const ground = Math.max(standingHeight(spot.x, spot.z), state.world.waterLevel) + EAGLE.stands;
  const away = apart(animal, spot);
  fly(state, animal, spot, ground + clamp((away - 1.5) * 1.1, 0, 24), clamp(away * 0.9, 1.5, CALLED.eagleSpeed), dt);
  return away < 0.6 && animal.y < ground + 0.1;
}

function eagleComes(world: World, animal: AnimalRecord, id: string, rider: AgentState | null, dt: number): void {
  const { state } = world;
  if (!rider || state.clock.seconds > animal.nextBite || !animal.way) return become(state, animal, 'leave', animal.with ?? null, CALLED.patience);
  if (!alight(state, animal, { x: animal.way[0], z: animal.way[1] }, dt)) return;
  become(state, animal, 'stay', animal.with ?? null, CALLED.stays);
  emit(world, { type: 'ride', targetId: id, proseId: 'toast_eagle_here', vars: { name: findSteed(id)?.name ?? '' }, for: animal.with ?? undefined });
}

/** A tame one waits on the ground. Left in the air, it first finds somewhere to come down. */
function eagleStays(state: GameState, animal: AnimalRecord, rider: AgentState | null, dt: number): void {
  const far = rider ? apart(animal, rider.body) : Infinity;
  if (far > CALLED.leash || state.clock.seconds > animal.nextBite) return become(state, animal, 'leave', animal.with ?? null, CALLED.patience);
  const ground = standingHeight(animal.x, animal.z);
  const wet = state.world.waterLevel - ground > 0.3;
  if (animal.y < ground + EAGLE.stands + 0.1 && !wet) {
    animal.y = ground + EAGLE.stands;
    delete animal.way;
    return;
  }
  if (!animal.way) {
    const spot = landingNear(state, animal);
    if (!spot) return become(state, animal, 'leave', animal.with ?? null, CALLED.patience);
    animal.way = [spot.x, spot.z];
  }
  alight(state, animal, { x: animal.way[0], z: animal.way[1] }, dt);
}

function goHome(world: World, animal: AnimalRecord, id: string, dt: number): void {
  const { state } = world;
  const { animals } = state.combat;
  const home = findSteed(id) ?? animal;
  // Nobody is near enough to see: it is simply home again, where the view has it.
  if (players(state).every(({ body }) => apart(body, animal) > (animal.species === 'eagle' ? CALLED.leash : CALLED.gone))) return void delete animals[id];
  if (animal.species === 'eagle') {
    if (alight(state, animal, home, dt)) delete animals[id];
    return;
  }
  if (apart(animal, home) < 3 || state.clock.seconds > animal.nextBite) return void delete animals[id];
  if (!walk(state, animal, headingTo(animal, home) + (state.clock.seconds % 7 < 2 ? 0.7 : 0), 3.4, dt)) animal.yaw += 3 * dt;
}

/** Says once, to each of them, that such an animal can be ridden. */
function firstSight(world: World, animal: AnimalRecord): void {
  const { state } = world;
  for (const player of players(state)) {
    if (!player.charId || player.body.mode !== 'foot' || apart(player.body, animal) > 13 || Math.abs(player.body.y - animal.y) > 6) continue;
    if (once(state, flagKey(player.charId, `saw_${animal.species}`))) emit(world, { type: 'surprise', targetId: `${animal.species}_seen`, proseId: `toast_${animal.species}_seen`, for: player.charId });
  }
}

/** One tick of every tapir and eagle that someone has to do with. */
export function stepHerd(world: World, dt: number): void {
  const { state } = world;
  for (const [id, animal] of Object.entries(state.combat.animals)) {
    if (animal.species !== 'tapir' && animal.species !== 'eagle') continue;
    const tapir = animal.species === 'tapir';
    const rider = players(state).find((player) => player.id === animal.with && !world.absent.has(player.id)) ?? null;
    if (animal.mode === 'calm') {
      if (state.phase === 'playing' && state.meta.tick % 15 === 0) firstSight(world, animal);
    } else if (animal.mode === 'carry') {
      const under = riderOf(state, id);
      const at = under && mountOf(under.body, state.world.waterLevel);
      if (at) Object.assign(animal, { x: wrap(at.x), y: at.y, z: wrap(at.z), yaw: at.yaw });
      else become(state, animal, 'stay', animal.with ?? null, isTame(state, id, animal.with ?? null) ? CALLED.stays : CALLED.lingers);
    } else if (animal.mode === 'come') (tapir ? tapirComes : eagleComes)(world, animal, id, rider, dt);
    else if (animal.mode === 'stay') tapir ? tapirStays(state, animal, id, rider, dt) : eagleStays(state, animal, rider, dt);
    else if (animal.mode === 'leave') goHome(world, animal, id, dt);
  }
}

/** Whether the climber's jump key means a leap onto a tapir. The press that took hold of the trunk does not count. */
export function leapsFromTree(state: GameState, actor: AgentState): string | null {
  const { body } = actor;
  return body.mode === 'climb' && body.climb?.ready && (body.climb.tree === ON_ROCK || trunkOf(body.climb.tree)) && isPlayer(state, actor.id) ? tapirBelow(state, actor) : null;
}

export function registerHerd(): void {
  registerInteraction('mount', mount);
  registerInteraction('dismount', dismount);
  registerInteraction('leap_tapir', leapTapir);
}
