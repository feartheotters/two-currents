/* ================================================================== */
/*  What the giant eagle takes in its feet. Its rider sends it down    */
/*  on something; it lines up, stoops, closes its feet on it in        */
/*  passing and climbs away. What it holds weighs on its wings, and    */
/*  hangs there until its rider lets go or it comes down to land.      */
/*  Then it falls, with the speed the eagle had. The way down is flown */
/*  in steeds.ts, and the numbers are in data/flight.ts.               */
/* ================================================================== */

import { findItem } from '../data/items';
import { apart, gap, wrap } from '../data/planet';
import { GRIPS, LOADS, LOOSE, TALONS, WINGS } from '../data/flight';
import { CALLED, EAGLE } from '../data/steeds';
import { ANIMAL_HOURS, QUARRY, type Quarry } from '../data/weapons';
import { describeTarget } from './affordances';
import { mountKind } from './bonds';
import { fallHarm } from './climb';
import { CRY, hurtAnimal, hurtPerson, prowl, setMode, turnTail } from './combat';
import { layDown, restsAt } from './drops';
import { isDown } from './fighters';
import { buildingAt, findObject, getLayout } from './layout';
import { clearPath } from './mover';
import { isPlayer, players } from './players';
import { deedBy, raise } from './reactions';
import { mountOf } from './riding';
import { standingHeight } from './state';
import { flagKey } from './stats';
import { inFront } from './steeds';
import type { AgentState, AnimalRecord, Body, Fall, GameState, Held, InputIntent, MoveCommand, Talons } from './types';
import { isReady, restock } from './uses';
import { USES } from '../data/uses';
import { depthAt } from './water';
import { emit, holdPose, say, type World } from './world';

const G = 9.81;

type Kind = keyof typeof LOADS;
type Point = { x: number; y: number; z: number };

/** Something it could take: what, and the place its feet have to close on. */
export interface Prey extends Point {
  id: string;
  kind: Kind;
}

const TAKEN: ReadonlySet<AnimalRecord['mode']> = new Set(['calm', 'charge', 'flee', 'stay', 'come', 'leave', 'stalk', 'feed', 'lead', 'scurry']);

const grip = (kind: Kind): number => GRIPS[kind] ?? 0;
const kindOf = (state: GameState, held: Held): Kind => (held.kind === 'animal' ? (state.combat.animals[held.id]?.species as Kind) ?? 'thing' : held.kind);

/** How many times its own weight it flies with, holding this. */
export const loadOf = (state: GameState, held: Held): number => 1 + (LOADS[kindOf(state, held)] ?? 0) / WINGS.eagle.mass;

/** Whether an eagle has this person or animal in its feet. */
export const isHeld = (state: GameState, id: string): boolean => Object.values(state.talons).some(({ holds }) => holds !== null && holds.kind !== 'thing' && holds.id === id);

/* ------------------------------ What it can take ------------------- */

/** What something is to an eagle, where it is now. Null for what it leaves alone, or cannot get at. */
export function preyAt(state: GameState, id: string): Prey | null {
  const level = state.world.waterLevel;
  const as = (kind: Kind, { x, y, z }: Point): Prey | null => (LOADS[kind] === undefined || buildingAt(x, z) ? null : { id, kind, x, y: y + grip(kind), z });
  const agent = state.agents[id];
  if (agent) {
    const { body } = agent;
    // The two lovers have to find each other by themselves first. And nobody is taken who is playing.
    if (isPlayer(state, id) || (agent.charId && (!state.story || state.other)) || agent.fall || isDown(state, id)) return null;
    return body.mode === 'foot' && body.grounded && !body.haul && depthAt(body.x, body.z, level) < 1 && !isHeld(state, id) ? as('person', body) : null;
  }
  const animal = state.combat.animals[id];
  if (animal) return TAKEN.has(animal.mode) && animal.species !== 'eagle' ? as(animal.species as Kind, animal) : null;
  const pile = state.dropped[id];
  if (pile) return pile.fall ? null : as('thing', { ...pile, y: restsAt(state, pile) });
  const object = findObject(id);
  if (!object || !(object.type in LOOSE) || !isReady(state, id)) return null;
  const target = describeTarget(state, id, standingHeight);
  return target && standingHeight(target.x, target.z) > level - 0.05 ? as('thing', { ...target, y: target.y - 0.3 }) : null;
}

/** An eagle's wings are four metres each. It needs the last of the way down to itself. */
function inTheOpen(state: GameState, { id, x, z, kind }: Prey): boolean {
  // A pile of wood is in its own way.
  if (kind === 'thing' && findObject(id)) return true;
  // Monkeys are taken out of the tops of trees.
  return kind === 'howler' || getLayout().colliders.clearance(x, z) > TALONS.open || (kind === 'caiman' && state.world.waterLevel > standingHeight(x, z));
}

let lies: string[] | null = null;
const loose = (): string[] => (lies ??= getLayout().objects.filter(({ type, x, z }) => type in LOOSE && !buildingAt(x, z)).map(({ id }) => id));

/** Whether someone is on an eagle that would stoop for them. */
export function strikesFor({ body }: AgentState): boolean {
  return body.mode === 'ride' && !body.grounded && body.ride !== null && body.ride !== undefined && mountKind(body.ride.mount) === 'eagle' && body.ride.trust >= TALONS.trust && body.ride.fit === 'none';
}

/** What it would go down on if its rider asked now: whatever is nearest, with what is in front of it before what is behind. */
export function preyFor(state: GameState, rider: AgentState): Prey | null {
  const { body } = rider;
  if (!strikesFor(rider)) return null;
  let best: Prey | null = null;
  let least = Infinity;
  for (const id of [...Object.keys(state.dropped), ...Object.keys(state.combat.animals), ...Object.keys(state.agents), ...loose()]) {
    if (id === body.ride?.mount) continue;
    const where = state.agents[id]?.body ?? state.combat.animals[id] ?? state.dropped[id] ?? findObject(id);
    if (!where || Math.abs(gap(where.x - body.x)) > TALONS.to || Math.abs(gap(where.z - body.z)) > TALONS.to) continue;
    const [ahead, aside] = inFront(body, body.yaw, where);
    const away = Math.hypot(ahead, aside);
    const off = Math.abs(Math.atan2(aside, ahead));
    if (away > (off < 1.2 ? TALONS.to : TALONS.behind)) continue;
    const score = (away + 6) * (1 + TALONS.aside * off);
    if (score >= least) continue;
    const prey = preyAt(state, id);
    if (!prey || prey.y > body.y - 1 || !inTheOpen(state, prey)) continue;
    [best, least] = [prey, score];
  }
  return best;
}

/* -------------------------- What its rider asks -------------------- */

const talonsOf = (state: GameState, mount: string): Talons => (state.talons[mount] ??= { aim: null, holds: null, since: 0 });

/** The attack key, for someone on the eagle: down on whatever is there to take, or let go of what it has. */
export function sendDown(world: World, rider: AgentState, intent: InputIntent): void {
  const { state } = world;
  const mount = rider.body.ride?.mount;
  if (!mount || mountKind(mount) !== 'eagle') return;
  const talons = rider.body.grounded ? state.talons[mount] : talonsOf(state, mount);
  // Up calls it off.
  if (talons?.aim && intent.jump) talons.aim = null;
  if (!intent.attack || rider.body.grounded) return;
  if (talons?.holds) return release(world, mount, rider);
  if (talons?.aim) return void (talons.aim = null);
  if ((rider.body.ride?.trust ?? 0) < TALONS.trust) return emit(world, { type: 'toast', proseId: 'toast_swoop_wild' });
  const prey = preyFor(state, rider);
  if (!prey) return emit(world, { type: 'toast', proseId: 'toast_swoop_nothing' });
  Object.assign(talonsOf(state, mount), { aim: prey.id, since: state.clock.seconds });
  emit(world, { type: 'ride', sound: { voice: 'eagle_scream', x: rider.body.x, y: rider.body.y, z: rider.body.z } });
}

/** What its feet are after, and what they hold, as part of what its rider tells it to do. */
export function withTalons(state: GameState, rider: AgentState, cmd: MoveCommand): MoveCommand {
  const talons = state.talons[rider.body.ride?.mount ?? ''];
  if (!talons) return cmd;
  if (talons.holds) {
    const kind = kindOf(state, talons.holds);
    return { ...cmd, load: loadOf(state, talons.holds), hangs: grip(kind), heaves: state.clock.seconds - talons.since < TALONS.lifts };
  }
  const prey = talons.aim ? preyAt(state, talons.aim) : null;
  return prey ? { ...cmd, stoop: { x: prey.x, y: prey.y + TALONS.reach, z: prey.z } } : cmd;
}

/* ------------------------------ Taking hold ------------------------ */

export const nameOf = (state: GameState, held: Held): string => (held.kind === 'thing' ? findItem(held.item)?.name ?? held.item : held.kind === 'person' ? state.agents[held.id]?.name ?? '' : describeTarget(state, held.id, standingHeight)?.label ?? '');

function take(world: World, mount: string, rider: AgentState, { id, kind, ...at }: Prey): void {
  const { state } = world;
  const agent = state.agents[id];
  const animal = state.combat.animals[id];
  const pile = state.dropped[id];
  let holds: Held;
  if (agent) {
    holds = { kind: 'person', id };
    clearPath(agent);
    agent.pending = null;
    delete state.reactions[id];
    delete state.combat.moves[id];
    if (state.combat.people[id]) state.combat.people[id].foe = null;
    if (agent.kind === 'resident') agent.relationships[rider.id] = Math.max(-100, (agent.relationships[rider.id] ?? 0) + TALONS.snatched);
    say(world, agent, agent.charId ? 'talon_lover' : `talon_cry_${1 + (state.meta.tick % 4)}`, {}, 3.5);
  } else if (animal) {
    holds = { kind: 'animal', id };
    setMode(world, animal, 'held');
    animal.with = null;
    delete animal.way;
    emit(world, { type: 'ride', sound: { voice: CRY[animal.species as Quarry], ...at } });
  } else if (pile) {
    holds = { kind: 'thing', item: pile.item, count: pile.count };
    delete state.dropped[id];
  } else {
    const { type } = findObject(id)!;
    holds = { kind: 'thing', item: LOOSE[type]!, count: 1 };
    if (type === 'pots') restock(state, id, USES.basketRefillHours);
  }
  Object.assign(talonsOf(state, mount), { aim: null, holds, since: state.clock.seconds });
  emit(world, { type: 'ride', agentId: rider.id, targetId: id, value: LOADS[kind], proseId: 'toast_snatched', vars: { what: nameOf(state, holds) } });
  if (agent) raise(world, deedBy('snatched', rider, at, id));
}

/** Where something let go of here would come down, if it must not be on a roof or in a wall. */
function wayDown({ x, y, z }: Point, { vx, vy, vz }: Body, floor: number): { vx: number; vz: number } {
  const seconds = (vy + Math.sqrt(Math.max(0, vy * vy + 2 * G * Math.max(0, y - floor)))) / G;
  if (seconds < 0.15) return { vx, vz };
  const ends = { x: x + vx * seconds, z: z + vz * seconds };
  const fine = (at: { x: number; z: number }): boolean => !buildingAt(wrap(at.x), wrap(at.z)) && getLayout().colliders.clearance(at.x, at.z) > 0.4;
  for (let out = 0; out < 16; out += 0.8) {
    for (let k = 0; k < (out === 0 ? 1 : 10); k += 1) {
      const at = { x: ends.x + Math.sin(k * 0.63) * out, z: ends.z + Math.cos(k * 0.63) * out };
      if (fine(at)) return { vx: (at.x - x) / seconds, vz: (at.z - z) / seconds };
    }
  }
  return { vx, vz };
}

/** Opens its feet. What was in them goes on the way the eagle was going, and down. */
export function release(world: World, mount: string, rider: AgentState | null, gently = false): void {
  const { state } = world;
  const talons = state.talons[mount];
  const holds = talons?.holds;
  if (!talons || !holds) return;
  const eagle = state.combat.animals[mount];
  talons.holds = null;
  talons.since = state.clock.seconds;
  if (!eagle) return;
  const at = underneath(eagle, grip(kindOf(state, holds)));
  const still = { vx: 0, vy: 0, vz: 0 };
  const going = rider?.body ?? still;
  const floor = Math.max(standingHeight(at.x, at.z), state.world.waterLevel);
  const fall: Fall = { vy: going.vy, ...wayDown(at, { ...still, vx: going.vx, vy: going.vy, vz: going.vz } as Body, floor), top: at.y };
  if (gently) Object.assign(fall, { vx: fall.vx * 0.4, vz: fall.vz * 0.4 });
  if (holds.kind === 'thing') layDown(state, holds.item, holds.count, { x: at.x, z: at.z, fall: { ...fall, y: at.y } });
  else if (holds.kind === 'person' && state.agents[holds.id]) state.agents[holds.id].fall = fall;
  else if (holds.kind === 'animal' && state.combat.animals[holds.id]) {
    setMode(world, state.combat.animals[holds.id], 'falling');
    state.combat.animals[holds.id].fall = fall;
  }
  if (rider) emit(world, { type: 'ride', agentId: rider.id, proseId: gently ? 'toast_set_down' : 'toast_let_fall', vars: { what: nameOf(state, holds) } });
}

/** Where the soles of whatever hangs from its feet are. */
function underneath(eagle: AnimalRecord, hangs: number): Point {
  return { x: wrap(eagle.x), y: eagle.y - TALONS.reach - hangs, z: wrap(eagle.z) };
}

/* ------------------------------ On the way down -------------------- */

/** One tick of falling. True once it has come down. */
function drop(state: GameState, at: Point, fall: Fall, dt: number): boolean {
  fall.vy = Math.max(-38, fall.vy - G * dt);
  const next = { x: at.x + fall.vx * dt, z: at.z + fall.vz * dt };
  const clear = at.y - standingHeight(at.x, at.z) < EAGLE.walls ? getLayout().colliders.resolve(next.x, next.z, 0.3, undefined, at.y) : next;
  Object.assign(at, { x: wrap(clear.x), y: at.y + fall.vy * dt, z: wrap(clear.z) });
  const floor = Math.max(standingHeight(at.x, at.z), state.world.waterLevel - 0.3);
  if (at.y > floor) return false;
  at.y = floor;
  return true;
}

function landPerson(world: World, agent: AgentState, fell: number): void {
  const { state } = world;
  const { body } = agent;
  const depth = depthAt(body.x, body.z, state.world.waterLevel);
  Object.assign(body, { vx: body.vx * 0.2, vy: 0, vz: body.vz * 0.2, grounded: true, peak: body.y, mode: 'foot' });
  emit(world, { type: depth > 0.5 ? 'plunge' : 'landing', agentId: agent.id, value: fell });
  agent.task.until = 0;
  if (agent.kind === 'resident') state.flags[`astray_${agent.id}`] = 1;
  const harm = fallHarm(fell, depth) * TALONS.falls;
  if (harm >= 1) {
    hurtPerson(world, agent, harm, '', true);
    // Nobody beat them. They were dropped.
    for (const event of world.events) if (event.proseId === 'toast_fight_won' && event.agentId === agent.id) event.proseId = 'toast_dropped_down';
  } else if (fell > 0.8) holdPose(world, agent, 'land', 0.6);
}

function landAnimal(world: World, id: string, animal: AnimalRecord, fell: number): void {
  const { state } = world;
  const kind = animal.species as Quarry;
  const depth = depthAt(animal.x, animal.z, state.world.waterLevel);
  delete animal.fall;
  Object.assign(animal, { homeX: animal.x, homeZ: animal.z });
  emit(world, { type: depth > 0.5 ? 'plunge' : 'landing', targetId: id, value: fell, sound: { voice: CRY[kind], x: animal.x, y: animal.y, z: animal.z } });
  const harm = fallHarm(fell, depth) * TALONS.falls * (kind === 'howler' || kind === 'otter' ? 0.5 : 1);
  const { temper } = QUARRY[kind];
  // Down, and not up again.
  if (harm >= animal.health) return hurtAnimal(world, id, animal, harm, null);
  animal.health -= harm;
  if (kind === 'tapir') {
    Object.assign(animal, { nextBite: state.clock.seconds + CALLED.lingers });
    return setMode(world, animal, 'stay');
  }
  const afloat = depth > 0.7;
  turnTail(world, animal);
  if (temper === 'cling' || (temper === 'dive' && !afloat)) setMode(world, animal, 'scurry');
}

/** An otter on dry land, or a howler out of its tree. It gets away from people, and is home again when nobody sees it. */
function scurry(world: World, animal: AnimalRecord, dt: number): void {
  const fresh = world.state.clock.seconds - animal.since;
  if (fresh < 0.5) return;
  const swims = depthAt(animal.x, animal.z, world.state.world.waterLevel) > 0.7;
  if (swims && animal.species === 'otter') return setMode(world, animal, 'flee');
  if (!prowl(world, animal, animal.yaw, animal.species === 'otter' ? 3 : 3.8, dt)) animal.yaw += 6 * dt;
  const seen = players(world.state).some(({ body }) => apart(body, animal) < 45);
  if (fresh > (seen ? TALONS.scurries * 3 : TALONS.scurries)) setMode(world, animal, 'gone', ANIMAL_HOURS.fled);
}

/** Set down a long way from home, people walk back. Where nobody is looking, they are simply back. */
function bringHome(state: GameState): void {
  for (const agent of Object.values(state.agents)) {
    const key = `astray_${agent.id}`;
    if (agent.kind !== 'resident' || !state.flags[key] || agent.fall || isHeld(state, agent.id)) continue;
    const home = findObject(agent.homeId);
    if (!home || apart(agent.body, home) < 30) {
      delete state.flags[key];
      continue;
    }
    if (isDown(state, agent.id) || players(state).some(({ body }) => apart(body, agent.body) < 70 || apart(body, home) < 40)) continue;
    clearPath(agent);
    Object.assign(agent.body, { x: home.standX, z: home.standZ, y: standingHeight(home.standX, home.standZ), vx: 0, vy: 0, vz: 0, mode: 'foot', grounded: true });
    agent.task.until = 0;
    delete state.flags[key];
  }
}

/* -------------------------------- Step ----------------------------- */

function stepFeet(world: World, mount: string, talons: Talons): void {
  const { state } = world;
  const eagle = state.combat.animals[mount];
  const rider = players(state).find(({ body }) => body.mode === 'ride' && body.ride?.mount === mount) ?? null;
  if (!eagle || !rider || !rider.body.ride) {
    release(world, mount, null);
    delete state.talons[mount];
    return;
  }
  const { body } = rider;
  if (state.meta.tick % 30 === 11 && !talons.aim && !talons.holds && preyFor(state, rider) && !state.flags[flagKey(rider.charId!, 'swoops')]) {
    state.flags[flagKey(rider.charId!, 'swoops')] = 1;
    emit(world, { type: 'ride', proseId: 'hint_swoop', for: rider.charId! });
  }
  if (talons.aim) {
    const prey = strikesFor(rider) ? preyAt(state, talons.aim) : null;
    if (!prey || state.clock.seconds - talons.since > TALONS.patience) {
      talons.aim = null;
      if (prey) emit(world, { type: 'toast', proseId: 'toast_swoop_missed' });
      return;
    }
    const at = mountOf(body, state.world.waterLevel) ?? eagle;
    if (apart(at, prey) < TALONS.catches && Math.abs(at.y - TALONS.reach - prey.y) < TALONS.level) take(world, mount, rider, prey);
  }
  const { holds } = talons;
  if (!holds) return;
  const hangs = grip(kindOf(state, holds));
  const at = underneath(eagle, hangs);
  const over = at.y - Math.max(standingHeight(at.x, at.z), state.world.waterLevel);
  // Its feet are full, so what is in them goes down first. It comes lower than this only to land.
  if (body.grounded || (over < 0.35 && body.vy < -0.3 && state.clock.seconds - talons.since > TALONS.lifts)) return release(world, mount, rider, true);
  const person = holds.kind === 'person' ? state.agents[holds.id] : null;
  const animal = holds.kind === 'animal' ? state.combat.animals[holds.id] : null;
  const place = { ...at, y: Math.max(at.y, standingHeight(at.x, at.z)), yaw: eagle.yaw };
  if (person) Object.assign(person.body, place, { vx: body.vx, vy: body.vy, vz: body.vz, mode: 'foot', grounded: false, airTime: 1, canoeId: null, peak: at.y });
  else if (animal?.mode === 'held') Object.assign(animal, place);
  else if (holds.kind !== 'thing') talons.holds = null;
}

/** One tick of everything that eagles are after, hold, or have let go of. Runs once their riders have moved. */
export function stepTalons(world: World, dt: number): void {
  const { state } = world;
  for (const [mount, talons] of Object.entries(state.talons)) stepFeet(world, mount, talons);
  for (const pile of Object.values(state.dropped)) {
    if (!pile.fall) continue;
    const at = { x: pile.x, y: pile.fall.y, z: pile.z };
    const down = drop(state, at, pile.fall, dt);
    Object.assign(pile, { x: at.x, z: at.z });
    pile.fall.y = at.y;
    if (!down) continue;
    emit(world, { type: depthAt(at.x, at.z, state.world.waterLevel) > 0.3 ? 'plunge' : 'landing', value: pile.fall.top - at.y, sound: { voice: 'body_fall', ...at } });
    delete pile.fall;
  }
  for (const agent of Object.values(state.agents)) {
    const { fall, body } = agent;
    if (!fall) continue;
    const down = drop(state, body, fall, dt);
    Object.assign(body, { vx: fall.vx, vy: fall.vy, vz: fall.vz, grounded: false });
    if (!down) continue;
    agent.fall = null;
    landPerson(world, agent, fall.top - body.y);
  }
  for (const [id, animal] of Object.entries(state.combat.animals)) {
    if (animal.mode === 'scurry') scurry(world, animal, dt);
    else if (animal.mode === 'falling' && !(animal.fall && !drop(state, animal, animal.fall, dt))) landAnimal(world, id, animal, (animal.fall?.top ?? animal.y) - animal.y);
  }
  if (state.meta.tick % 45 === 7) bringHome(state);
}
