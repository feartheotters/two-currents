/* ================================================================== */
/*  Dolphins and the two lovers: taking hold of one, what it makes of  */
/*  them, and calling it. A dolphin nobody has touched is moved by the */
/*  view, like every calm animal. From the moment someone takes hold   */
/*  of it until it has gone home again, it is moved here. The ride     */
/*  itself is in riding.ts, the numbers in data/dolphins.ts.           */
/* ================================================================== */

import { DOLPHINS, findDolphin, RIDE, TRUST_STAGES, WHISTLE } from '../data/dolphins';
import { apart, gap, wrap } from '../data/planet';
import { registerInteraction, type InteractionContext, type Target } from './affordances';
import { addJournal } from './interactions';
import { getLayout } from './layout';
import { angleDelta, approach, clamp } from './math';
import { clearPath, distanceTo, hasPath, walkTo } from './mover';
import { players } from './players';
import { letGoOfFin, mountOf, takeFin } from './riding';
import { flagKey } from './stats';
import { groundHeight } from './terrain';
import type { AgentState, AnimalRecord, CharId, GameState } from './types';
import { deepNear, headingTo, lastOf, waterway } from './waterways';
import { emit, type World } from './world';

/* ------------------------------ Trust ------------------------------ */

export function trustOf(state: GameState, id: string, charId: CharId | null): number {
  return (charId && state.bonds[id]?.[charId]) || 0;
}

export const isTame = (state: GameState, id: string, charId: CharId | null): boolean => trustOf(state, id, charId) >= 1;
export const tameOnes = (state: GameState, charId: CharId | null): string[] => DOLPHINS.filter(({ id }) => isTame(state, id, charId)).map(({ id }) => id);

export function stageOf(trust: number): string {
  return TRUST_STAGES.reduce((text, stage) => (trust >= stage.from ? stage.text : text), '');
}

function setTrust(state: GameState, id: string, charId: CharId, trust: number): void {
  state.bonds[id] = { ...state.bonds[id], [charId]: clamp(trust, 0, 1) };
}

/** What a dolphin is called by someone: by its name once it is tame. */
export const nameFor = (state: GameState, id: string, charId: CharId | null): string | null => (isTame(state, id, charId) ? findDolphin(id)?.name ?? null : null);

export const riderOf = (state: GameState, id: string): AgentState | null => Object.values(state.agents).find(({ body }) => body.mode === 'ride' && body.ride?.dolphin === id) ?? null;

/** Someone attacked it. Whoever is on it is off, and whoever did it has to begin again. */
export function betray(state: GameState, id: string, by: CharId | null, dead: boolean): void {
  const rider = riderOf(state, id);
  if (rider) letGoOfFin(rider.body, state.world.waterLevel);
  if (dead) delete state.bonds[id];
  else if (by && state.bonds[id]) setTrust(state, id, by, trustOf(state, id, by) - RIDE.betrayed);
}

/* --------------------------- Taking hold --------------------------- */

/** Living, with nobody on it, and not already on its way home. */
export function canHold(state: GameState, actor: AgentState, id: string): boolean {
  const animal = state.combat.animals[id];
  if (animal?.species !== 'boto' || !['calm', 'stay', 'come'].includes(animal.mode)) return false;
  const { body } = actor;
  if (body.mode === 'ride' || body.mode === 'climb' || body.haul) return false;
  return body.mode !== 'canoe' || (body.boat?.seat === 'stern' && !body.boat.step);
}

export const holdsOn = (actor: AgentState, id: string): boolean => actor.body.mode === 'ride' && actor.body.ride?.dolphin === id;

const once = (state: GameState, key: string): boolean => {
  if ((state.flags[key] ?? 0) > 0) return false;
  state.flags[key] = 1;
  return true;
};

function hold({ state, actor, charId, target, emit: tell }: InteractionContext): void {
  const animal = state.combat.animals[target.id];
  if (!animal || !canHold(state, actor, target.id)) return;
  const { body } = actor;
  takeFin(body, target.id, trustOf(state, target.id, charId), animal, { x: gap(body.x - animal.x), z: gap(body.z - animal.z) }, state.world.waterLevel);
  become(state, animal, 'carry', charId);
  state.flags[flagKey(charId, 'rode')] = Number(target.id.slice(5));
  if (!isTame(state, target.id, charId) && once(state, flagKey(charId, 'held_fin'))) tell({ type: 'ride', proseId: 'hint_ride' });
  else tell({ type: 'ride' });
}

/** The dolphin will not wait: swims after it, and takes hold once it is in reach. Called for as long as it is not. */
export function chase(world: World, actor: AgentState, target: Target): void {
  const { state } = world;
  const { pending } = actor;
  if (!pending) return;
  const quit = (proseId: string): void => {
    actor.pending = null;
    clearPath(actor);
    emit(world, { type: 'toast', proseId });
  };
  if (actor.body.mode === 'canoe') return quit('toast_dolphin_closer');
  pending.until ??= state.clock.seconds + RIDE.chase + distanceTo(actor, target.x, target.z);
  if (state.clock.seconds > pending.until) return quit('toast_dolphin_quick');
  if (hasPath(actor) && state.meta.tick % 12 !== 0) return;
  if (!walkTo(actor, target.x, target.z, state.world.waterLevel, 'swim')) quit('toast_no_way');
}

/* ---------------------------- While riding ------------------------- */

/** After each tick on a dolphin's back: what it has learned of its rider, and whether they are still on it. */
export function noteRide(world: World, rider: AgentState, id: string, trust: number, grip: number): void {
  const { state } = world;
  const { charId } = rider;
  if (!charId) return;
  const [before, off] = [trustOf(state, id, charId), rider.body.mode !== 'ride'];
  // In steps, so that a guest is not told of it on every tick.
  if (trust >= 1 || off || trust - before >= 0.01) setTrust(state, id, charId, Math.max(before, trust));
  if (trust >= 1 && before < 1) {
    const name = findDolphin(id)?.name ?? '';
    addJournal(state, 'event', 'journal_dolphin_tame', { name });
    emit(world, { type: 'surprise', targetId: 'dolphin_tame', proseId: 'toast_dolphin_tame', vars: { name } });
  }
  if (!off) return;
  const animal = state.combat.animals[id];
  if (animal?.mode === 'carry') become(state, animal, 'stay', charId, isTame(state, id, charId) ? WHISTLE.stays : WHISTLE.lingers);
  if (grip > 0) return;
  emit(world, { type: 'ride', targetId: id, proseId: trust < 0.45 ? 'toast_thrown_wild' : 'toast_thrown' });
  if (animal) emit(world, { type: 'ride', sound: { voice: 'boto_dive', x: animal.x, y: animal.y, z: animal.z } });
}

/* ----------------------------- Whistling --------------------------- */

function refuse(world: World, proseId: string, vars: Record<string, string> = {}): false {
  emit(world, { type: 'toast', proseId, vars });
  return false;
}

/** Calls the tame dolphin nearest by, or the one ridden last. Anywhere in the water it lives in, it hears. */
export function whistle(world: World, player: AgentState): boolean {
  const { state } = world;
  const { charId, body } = player;
  if (!charId || body.mode === 'ride') return false;
  const [key, now] = [flagKey(charId, 'whistled'), state.clock.seconds];
  if (now - (state.flags[key] ?? -99) < WHISTLE.every && now >= (state.flags[key] ?? 0)) return false;
  state.flags[key] = now;
  emit(world, { type: 'ride', agentId: player.id, sound: { voice: 'whistle', x: body.x, y: body.y + 1.5, z: body.z } });
  const tame = tameOnes(state, charId);
  if (tame.length === 0) return refuse(world, 'toast_whistle_nobody');
  const level = state.world.waterLevel;
  const spot = deepNear(body, level, RIDE.depth, WHISTLE.shore);
  if (!spot) return refuse(world, 'toast_whistle_dry');
  const { animals } = state.combat;
  const away = (id: string): number => (animals[id] ? apart(animals[id], body) : id === `boto_${state.flags[flagKey(charId, 'rode')]}` ? 1000 : 2000);
  const free = tame.filter((id) => !animals[id] || ['calm', 'come', 'stay', 'leave'].includes(animals[id].mode)).sort((a, b) => away(a) - away(b));
  for (const id of free) {
    const home = findDolphin(id) ?? spot;
    const known = animals[id];
    const way = waterway(known ?? home, spot, level);
    if (!way) continue;
    const near = lastOf(way, WHISTLE.from);
    // Seen where it is, it comes from there. Otherwise from under the water, some way off.
    if (!known) animals[id] = newcomer(near[0], headingTo(near[0], near[near.length - 1]), level);
    const steps = known ? way.slice(1) : near.slice(1);
    become(state, animals[id], 'come', charId, WHISTLE.patience);
    animals[id].way = steps.flatMap(({ x, z }) => [x, z]);
    return true;
  }
  return refuse(world, free.length === 0 ? 'toast_whistle_busy' : 'toast_whistle_cut_off', { name: findDolphin(free[0] ?? tame[0])?.name ?? '' });
}

function newcomer(at: { x: number; z: number }, yaw: number, level: number): AnimalRecord {
  return { species: 'boto', x: at.x, y: level - 1.8, z: at.z, yaw, health: 110, mode: 'come', since: 0, endsAt: 0, homeX: at.x, homeZ: at.z, nextBite: 0, biteAt: -99, hurtAt: -99, poison: null };
}

/* ------------------------- What it does alone ---------------------- */

function become(state: GameState, animal: AnimalRecord, mode: AnimalRecord['mode'], charId: CharId | null, seconds = 0): void {
  // `nextBite` is no use to an animal that does not bite: here it is when this ends, in clock seconds.
  Object.assign(animal, { mode, with: charId, since: state.clock.seconds, nextBite: state.clock.seconds + seconds, homeX: animal.x, homeZ: animal.z });
  delete animal.way;
}

/** Turns toward a heading and swims. False when the water ahead is too shallow: then it only turns. */
function swim(state: GameState, animal: AnimalRecord, yaw: number, speed: number, dt: number, anywhere = false): boolean {
  const off = angleDelta(animal.yaw, yaw);
  animal.yaw += clamp(off, -3.4 * dt, 3.4 * dt);
  // It slows for a sharp turn, or it would go round and round what it is after.
  const go = speed * (Math.abs(off) > 1 ? 0.45 : 1) * dt;
  const next = getLayout().colliders.resolve(animal.x + Math.sin(animal.yaw) * go, animal.z + Math.cos(animal.yaw) * go, 0.4);
  const { waterLevel } = state.world;
  const [here, there] = [groundHeight(animal.x, animal.z), groundHeight(next.x, next.z)];
  if (!anywhere && waterLevel - there < RIDE.depth * 0.8 && there > here) return false;
  animal.x = wrap(next.x);
  animal.z = wrap(next.z);
  return true;
}

function sink(state: GameState, animal: AnimalRecord, depth: number, rate: number, dt: number): void {
  const { waterLevel } = state.world;
  animal.y = approach(animal.y, Math.max(waterLevel - depth, Math.min(waterLevel - RIDE.waitsAt, groundHeight(animal.x, animal.z) + 0.25)), rate * dt);
}

function stepCome(world: World, animal: AnimalRecord, id: string, rider: AgentState | null, dt: number): void {
  const { state } = world;
  if (!rider || state.clock.seconds > animal.nextBite) return become(state, animal, 'leave', animal.with ?? null, 4);
  const away = apart(animal, rider.body);
  const way = animal.way ?? [];
  while (way.length > 0 && (away < 12 || Math.hypot(gap(way[0] - animal.x), gap(way[1] - animal.z)) < 4.5)) way.splice(0, 2);
  const goal = way.length > 0 ? { x: way[0], z: way[1] } : deepNear(rider.body, state.world.waterLevel, RIDE.depth, WHISTLE.shore + 6) ?? rider.body;
  const left = apart(animal, goal);
  // It does not run anyone down: the last of the way is slow, and to one side.
  swim(state, animal, headingTo(animal, goal), way.length > 0 ? WHISTLE.speed : clamp(left * 1.1, 1.6, WHISTLE.speed), dt, left > 6);
  sink(state, animal, away > 9 ? 1.1 : RIDE.waitsAt, 1.6, dt);
  if (way.length > 0 || left > 2.2) return;
  become(state, animal, 'stay', animal.with ?? null, WHISTLE.stays);
  emit(world, { type: 'ride', targetId: id, proseId: 'toast_dolphin_here', vars: { name: findDolphin(id)?.name ?? '' }, for: animal.with ?? undefined });
}

/** A tame one keeps to its rider. One that has thrown its rider circles where it happened, just far enough off. */
function stepStay(state: GameState, animal: AnimalRecord, id: string, rider: AgentState | null, dt: number): void {
  const tame = isTame(state, id, animal.with ?? null);
  const far = rider ? apart(animal, rider.body) : Infinity;
  if (far > WHISTLE.leash || state.clock.seconds > animal.nextBite) return become(state, animal, 'leave', animal.with ?? null, 4);
  sink(state, animal, RIDE.waitsAt, 1, dt);
  const fresh = state.clock.seconds - animal.since;
  if (!tame && fresh < 1.6) {
    if (!swim(state, animal, animal.yaw, 5, dt)) animal.yaw += 3 * dt;
    return;
  }
  const about = tame && rider ? rider.body : { x: animal.homeX, z: animal.homeZ };
  const [radius, pace] = tame ? [2, 0.8] : [3.2, 1.3];
  const out = apart(animal, about);
  const inward = headingTo(animal, about);
  // Round and round it, and in toward it when it is too far out.
  const lean = clamp((out - radius) / radius, -1, 1);
  const yaw = inward - (Math.PI / 2) * (1 - lean);
  if (!swim(state, animal, yaw, out > radius * 2.2 ? clamp(out, pace, 6) : pace, dt)) animal.yaw += 1.2 * dt;
}

/** One tick of every dolphin that someone has to do with. */
export function stepDolphins(world: World, dt: number): void {
  const { state } = world;
  const { animals } = state.combat;
  for (const [id, animal] of Object.entries(animals)) {
    if (animal.species !== 'boto') continue;
    const rider = players(state).find((player) => player.id === animal.with && !world.absent.has(player.id)) ?? null;
    if (animal.mode === 'carry') {
      const mount = riderOf(state, id);
      const at = mount && mountOf(mount.body, state.world.waterLevel);
      if (at) Object.assign(animal, { x: wrap(at.x), y: at.y, z: wrap(at.z), yaw: at.yaw });
      else become(state, animal, 'stay', animal.with ?? null, WHISTLE.lingers);
    } else if (animal.mode === 'come') stepCome(world, animal, id, rider, dt);
    else if (animal.mode === 'stay') stepStay(state, animal, id, rider, dt);
    else if (animal.mode === 'leave') {
      if (!swim(state, animal, animal.yaw, 3, dt)) animal.yaw += 3 * dt;
      sink(state, animal, 2.4, 0.9, dt);
      // From here the view has it back, on its own round of the river.
      if (state.clock.seconds > animal.nextBite) delete animals[id];
    }
  }
  // Nobody rides what is not there: a scene, or an old save.
  for (const { body } of Object.values(state.agents)) {
    if (body.mode === 'ride' && animals[body.ride?.dolphin ?? '']?.mode !== 'carry') letGoOfFin(body, state.world.waterLevel);
  }
}

export function registerDolphins(): void {
  registerInteraction('hold_fin', hold);
  registerInteraction('let_go_fin', ({ state, actor }) => letGoOfFin(actor.body, state.world.waterLevel));
}
