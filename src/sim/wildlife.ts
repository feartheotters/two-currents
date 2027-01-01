/* ================================================================== */
/*  The animals and the two lovers. A jaguar hunts whoever walks near  */
/*  her at night, and a caiman whoever swims near it; both can be      */
/*  faced. Otters lead to fish, butterflies to fruit, a tame macaw     */
/*  keeps watch from a shoulder, howlers tell where the jaguar is, and  */
/*  wild macaws show where there is land to find. A calm animal is     */
/*  moved by the view; from the moment it has to do with someone it is  */
/*  moved here. Dolphins are in dolphins.ts, bites and wounds in       */
/*  combat.ts, and the numbers in data/wildlife.ts.                    */
/* ================================================================== */

import { apart, gap, wrap } from '../data/planet';
import { findItem } from '../data/items';
import { LANDMARKS, nearestLandmark } from '../data/places';
import { LOVERS } from '../data/residents';
import { CLOCK } from '../data/rules';
import { beastOf, CAIMAN, FEED, FLYWAYS, HOWLER, JAGUAR, JAGUAR_GROUNDS, MACAW, MORPHO, OTTER, TREATS } from '../data/wildlife';
import { carriesPeople } from './bonds';
import { registerInteraction, type InteractionContext } from './affordances';
import { CRY, setMode, turnTail } from './combat';
import { horizontalSpeed } from './controller';
import { layDown } from './drops';
import { isDown } from './fighters';
import { isTorchLit } from './blazes';
import { isLit } from './fires';
import { handle } from './handling';
import { addJournal } from './interactions';
import { buildingAt, getLayout } from './layout';
import { angleDelta, approach, clamp } from './math';
import { findPath, pathLength } from './nav';
import { whatFits } from './pack';
import { players } from './players';
import { draw } from './rng';
import { idleTask, shallowsHeight, standingHeight } from './state';
import { flagKey, partnerOf } from './stats';
import { settlementAt, waterOf } from './useObjects';
import type { AgentState, AnimalRecord, CharId, GameState } from './types';
import { headingTo, waterway } from './waterways';
import { registerSnakes } from './snakeTalk';
import { emit, type World } from './world';

type Spot = { x: number; z: number };

const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
/** North is -z, and turning east is turning right. */
export function compass(from: Spot, to: Spot): string {
  const turn = Math.atan2(gap(to.x - from.x), -gap(to.z - from.z));
  return COMPASS[(Math.round(turn / (Math.PI / 4)) + 8) % 8];
}

export const resting = (state: GameState, id: string): boolean => (state.flags[`wild_rest_${id}`] ?? 0) > state.clock.hours;
export const letRest = (state: GameState, id: string, hours: number): void => void (state.flags[`wild_rest_${id}`] = state.clock.hours + hours);

export function tell(world: World, player: AgentState, proseId: string, vars: Record<string, string> = {}): void {
  emit(world, { type: 'toast', proseId, vars, for: player.charId ?? undefined });
}

function cry(world: World, animal: AnimalRecord): void {
  const voice = CRY[animal.species as keyof typeof CRY];
  if (voice) emit(world, { type: 'fight', sound: { voice, x: animal.x, y: animal.y + 0.4, z: animal.z } });
}

/** Writes about the first meeting of its kind in the journal. */
export function firstTime(state: GameState, charId: CharId, what: string): void {
  const key = flagKey(charId, `met_${what}`);
  if ((state.flags[key] ?? 0) > 0) return;
  state.flags[key] = 1;
  addJournal(state, 'event', `journal_${what}`, {});
}

/** `nextBite` is when this ends, in clock seconds, for every mode in which nothing is bitten. */
export function become(state: GameState, animal: AnimalRecord, mode: AnimalRecord['mode'], charId: CharId | null, seconds: number): void {
  const t = state.clock.seconds;
  Object.assign(animal, { mode, with: charId, since: t, nextBite: t + seconds, homeX: animal.x, homeZ: animal.z });
}

const isOver = (state: GameState, animal: AnimalRecord): boolean => state.clock.seconds > animal.nextBite;

/* ----------------------------- The hunters ------------------------- */

const awake = (hours: number): boolean => hours % 24 > CLOCK.sunset - 1.2 || hours % 24 < CLOCK.sunrise + 0.4;

function byFire(state: GameState, { x, z }: Spot): boolean {
  return players(state).some(({ charId, body }) => charId && isTorchLit(state, charId) && apart(body, { x, z }) < JAGUAR.fire)
    || Object.entries(state.blazes).some(([id, blaze]) => apart(blaze, { x, z }) < JAGUAR.fire && isLit(state, { ...blaze, id }))
    || getLayout().objects.some((object) => object.type === 'hearth' && apart(object, { x, z }) < JAGUAR.fire && isLit(state, object));
}

export const wadesAt = (state: GameState, { body }: AgentState): boolean =>
  body.mode === 'swim' || (body.mode === 'foot' && !body.haul && state.world.waterLevel - standingHeight(body.x, body.z) > CAIMAN.depth && state.world.waterLevel - body.y > CAIMAN.depth);

/** Somebody a hunter could go for: there, on their feet or in the water, and not only just up again. */
export function preyFor(world: World, animal: AnimalRecord): AgentState[] {
  const { state } = world;
  return players(state)
    .filter(({ id }) => !world.absent.has(id) && !isDown(state, id) && (id === state.other?.charId ? state.other.safeUntil : state.combat.safeUntil) < state.clock.seconds)
    .sort((a, b) => apart(a.body, animal) - apart(b.body, animal));
}

/** What a jaguar wants with someone: they are out in the dark, by themselves, on foot. Sleepers are left alone, or no camp would be safe. */
const tempts = (state: GameState, player: AgentState): boolean => player.body.mode === 'foot' && player.task.kind !== 'rest' && !settlementAt(player.body.x, player.body.z) && !buildingAt(player.body.x, player.body.z) && !byFire(state, player.body);

const birdOn = (state: GameState, charId: CharId | null): boolean => Object.values(state.combat.animals).some((animal) => animal.mode === 'perch' && animal.with === charId);

function takeInterest(world: World, id: string, animal: AnimalRecord): void {
  const { state } = world;
  if (resting(state, id)) return;
  const jaguar = animal.species === 'jaguar';
  const reach = jaguar ? (awake(state.clock.hours) ? JAGUAR.notices : JAGUAR.woken) : CAIMAN.notices;
  const prey = preyFor(world, animal).find((player) => {
    const away = apart(player.body, animal);
    if (away > reach || Math.abs(player.body.y - animal.y) > 6) return false;
    if (jaguar) return tempts(state, player);
    return wadesAt(state, player) || (player.body.mode === 'foot' && away < CAIMAN.bank && animal.y > state.world.waterLevel - 0.02);
  });
  if (!prey) return;
  become(state, animal, 'stalk', prey.charId, jaguar ? JAGUAR.patience : CAIMAN.warns);
  cry(world, animal);
  if (jaguar) {
    animal.nerve = birdOn(state, prey.charId) ? JAGUAR.warned : JAGUAR.nerve;
    tell(world, prey, 'toast_jaguar_stalks');
  } else tell(world, prey, wadesAt(state, prey) ? 'toast_caiman_water' : 'toast_caiman_bank');
}

/** From here combat.ts has it: it runs its prey down, and bites. */
function rush(world: World, id: string, animal: AnimalRecord, bites: number, rests: number): void {
  const { state } = world;
  Object.assign(animal, { homeX: animal.x, homeZ: animal.z, nextBite: state.clock.seconds + 0.35, biteAt: state.clock.seconds, bites });
  // `biteAt` keeps it from giving up at once. It has not bitten anyone, so it must not look as if it had.
  animal.biteAt -= 1;
  setMode(world, animal, 'charge');
  letRest(state, id, rests);
  cry(world, animal);
}

function giveUp(world: World, id: string, animal: AnimalRecord, rests: number): void {
  turnTail(world, animal);
  // It was never hurt. See `stalkJaguar`.
  animal.hurtAt = -99;
  letRest(world.state, id, rests);
}

/** Creeps toward someone over ground that is fit for it. */
function creep(world: World, animal: AnimalRecord, to: Spot, speed: number, dt: number): void {
  const yaw = headingTo(animal, to);
  animal.yaw += clamp(angleDelta(animal.yaw, yaw), -3 * dt, 3 * dt);
  for (const aside of [0, 0.9, -0.9]) {
    const next = getLayout().colliders.resolve(animal.x + Math.sin(yaw + aside) * speed * dt, animal.z + Math.cos(yaw + aside) * speed * dt, 0.35);
    const depth = world.state.world.waterLevel - standingHeight(next.x, next.z);
    if (Math.hypot(gap(next.x - animal.x), gap(next.z - animal.z)) < speed * dt * 0.5 || (animal.species === 'jaguar' && depth > 0.6)) continue;
    Object.assign(animal, { x: wrap(next.x), z: wrap(next.z) });
    break;
  }
  animal.y = animal.species === 'jaguar' ? standingHeight(animal.x, animal.z) : shallowsHeight(animal.x, animal.z, animal.y, world.state.world.waterLevel);
}

function stalkJaguar(world: World, id: string, animal: AnimalRecord, prey: AgentState | undefined, dt: number): void {
  const { state } = world;
  const t = state.clock.seconds;
  const away = prey ? apart(prey.body, animal) : Infinity;
  if (!prey || away > JAGUAR.loses || isOver(state, animal) || !tempts(state, prey)) {
    if (prey) tell(world, prey, 'toast_jaguar_lost');
    return giveUp(world, id, animal, JAGUAR.rests);
  }
  const { body } = prey;
  const pace = horizontalSpeed(body);
  const still = pace < 0.3;
  const to = headingTo(body, animal);
  // Standing still, they turn to keep her in front of them.
  if (still && !prey.pending && prey.task.kind !== 'rest' && !prey.task.using) body.yaw += clamp(angleDelta(body.yaw, to), -5 * dt, 5 * dt);
  const facing = still && Math.abs(angleDelta(body.yaw, to)) < 0.8;
  const fleeing = pace > JAGUAR.running && body.vx * Math.sin(to) + body.vz * Math.cos(to) < 0;
  if (away > (facing ? JAGUAR.holds : JAGUAR.springs * 0.8)) creep(world, animal, body, fleeing ? JAGUAR.lope : JAGUAR.creep, dt);
  else animal.yaw += clamp(angleDelta(animal.yaw, headingTo(animal, body)), -3 * dt, 3 * dt);
  const met = t - animal.since;
  if (met < (fleeing ? JAGUAR.startled : JAGUAR.grace)) return;
  if (away < JAGUAR.springs && !facing) {
    tell(world, prey, 'toast_jaguar_springs');
    return rush(world, id, animal, JAGUAR.bites, JAGUAR.rests);
  }
  // `hurtAt` is no use to an animal nobody has hurt: here it is when its mind last changed. In whole steps, so a guest is not told of it on every tick.
  const since = t - Math.max(animal.hurtAt, animal.since);
  if (fleeing && since > JAGUAR.beat) Object.assign(animal, { nerve: (animal.nerve ?? 0) + 1, hurtAt: t });
  else if (facing && since > JAGUAR.stillFor) Object.assign(animal, { nerve: (animal.nerve ?? 0) - 1, hurtAt: t });
  if ((animal.nerve ?? 0) >= JAGUAR.chases) {
    tell(world, prey, 'toast_jaguar_chases');
    return rush(world, id, animal, JAGUAR.bites, JAGUAR.rests);
  }
  if ((animal.nerve ?? 0) > 0) return;
  tell(world, prey, 'toast_jaguar_leaves');
  if (prey.charId) firstTime(state, prey.charId, 'jaguar');
  giveUp(world, id, animal, JAGUAR.rests);
}

function stalkCaiman(world: World, id: string, animal: AnimalRecord, prey: AgentState | undefined, dt: number): void {
  const { state } = world;
  const away = prey ? apart(prey.body, animal) : Infinity;
  const wading = prey !== undefined && wadesAt(state, prey);
  const chased = Object.values(state.combat.animals).some((other) => other.species === 'otter' && (other.mode === 'lead' || other.mode === 'stay') && apart(other, animal) < CAIMAN.otters);
  if (!prey || chased || away > CAIMAN.loses || (!wading && away > CAIMAN.bank + 0.8) || prey.body.mode === 'canoe' || prey.body.mode === 'ride') {
    if (prey) tell(world, prey, chased ? 'toast_caiman_otters' : 'toast_caiman_leaves');
    return giveUp(world, id, animal, CAIMAN.rests);
  }
  if (wading && away > 2.4) creep(world, animal, prey.body, CAIMAN.glide, dt);
  else animal.yaw += clamp(angleDelta(animal.yaw, headingTo(animal, prey.body)), -2 * dt, 2 * dt);
  if (isOver(state, animal)) rush(world, id, animal, CAIMAN.bites, CAIMAN.rests);
}

function standTall({ state, actor, target, emit: say }: InteractionContext): void {
  const animal = state.combat.animals[target.id];
  if (animal?.mode !== 'stalk') return;
  const t = state.clock.seconds;
  if (actor.task.tall && actor.task.until - 1.6 + JAGUAR.tallEvery > t) return;
  actor.body.yaw = headingTo(actor.body, animal);
  actor.task = { ...idleTask(actor.body.x, actor.body.z), kind: 'wait', anim: 'idle', until: t + 1.6, tall: true };
  Object.assign(animal, { nerve: (animal.nerve ?? 0) - 1, hurtAt: t });
  say({ type: 'fight', sound: { voice: 'grunt', x: actor.body.x, y: actor.body.y + 1.6, z: actor.body.z } });
  if ((animal.nerve ?? 0) > 0) say({ type: 'toast', proseId: 'toast_jaguar_tall' });
}

/* ------------------------------ Feeding ---------------------------- */

/** Takes the least of what they carry that it would eat. */
function treatFrom({ state, charId }: InteractionContext, kind: keyof typeof TREATS): string | null {
  const pack = state.characters[charId].inventory;
  const item = TREATS[kind].find((id) => pack.includes(id));
  if (!item) return null;
  pack.splice(pack.indexOf(item), 1);
  return item;
}

function toss(context: InteractionContext, item: string): void {
  const { state, actor, target } = context;
  if (actor.body.mode !== 'foot') return;
  const yaw = headingTo(actor.body, target);
  const at = { x: actor.body.x + Math.sin(yaw) * 0.7, z: actor.body.z + Math.cos(yaw) * 0.7 };
  handle(state, actor, 'give', item, { ...at, y: actor.body.y + 1.1 }, { targetId: target.id });
}

function throwFood(context: InteractionContext): void {
  const { state, charId, target } = context;
  const animal = state.combat.animals[target.id];
  const item = animal && treatFrom(context, 'fish');
  if (!item) return;
  toss(context, item);
  become(state, animal, 'feed', charId, FEED.seconds);
  letRest(state, target.id, JAGUAR.rests);
  context.emit({ type: 'forage', proseId: 'toast_thrown_food', vars: { item: findItem(item)?.name ?? item } });
  if (animal.species === 'caiman') firstTime(state, charId, 'caiman');
}

/* ------------------------------ Leading ---------------------------- */

/** The nearest fishing stake that is a swim away, and the way to it by water. */
function shoalFrom(state: GameState, from: Spot): { id: string; way: Spot[] } | null {
  const level = state.world.waterLevel;
  const stakes = getLayout().objects
    .filter(({ type }) => type === 'fishing_spot')
    .map((stake) => ({ id: stake.id, at: waterOf(stake) }))
    .filter(({ at }) => apart(at, from) > OTTER.least && apart(at, from) < OTTER.most)
    .sort((a, b) => apart(a.at, from) - apart(b.at, from));
  for (const { id, at } of stakes.slice(0, 4)) {
    const way = waterway(from, at, level);
    if (way && way.length * 6 < OTTER.most) return { id, way: [...way.slice(1), at] };
  }
  return null;
}

function shareFish(context: InteractionContext): void {
  const { state, charId, target } = context;
  const asked = state.combat.animals[target.id];
  const item = asked && treatFrom(context, 'fish');
  if (!item) return;
  toss(context, item);
  const vars = { item: findItem(item)?.name ?? item };
  const shoal = shoalFrom(state, asked);
  if (!shoal) return context.emit({ type: 'forage', proseId: 'toast_otters_eat', vars });
  const family = Object.values(state.combat.animals).filter((animal) => animal.species === 'otter' && animal.mode === 'calm' && apart(animal, asked) < OTTER.family);
  family.forEach((animal) => {
    become(state, animal, 'lead', charId, OTTER.patience);
    Object.assign(animal, { way: shoal.way.flatMap(({ x, z }) => [x, z]), prize: shoal.id });
  });
  context.emit({ type: 'forage', proseId: 'toast_otters_lead', vars });
}

/** Goes along its way as fast as whoever follows can keep up. Says what came of this tick. */
function lead(animal: AnimalRecord, follower: AgentState | null, rules: { speed: number; slow: number; waits: number; loses: number }, aside: number, dt: number): 'going' | 'waiting' | 'there' | 'lost' {
  if (!follower) return 'lost';
  const away = apart(animal, follower.body);
  if (away > rules.loses) return 'lost';
  const way = animal.way ?? [];
  if (way.length < 2) return 'there';
  if (away > rules.waits) {
    animal.yaw += clamp(angleDelta(animal.yaw, headingTo(animal, follower.body)), -3 * dt, 3 * dt);
    return 'waiting';
  }
  const goal = { x: way[0], z: way[1] };
  const yaw = headingTo(animal, goal);
  const left = apart(animal, goal);
  // A family goes side by side, not one inside the other.
  const drift = left > 3 ? aside : 0;
  animal.yaw += clamp(angleDelta(animal.yaw, yaw), -4 * dt, 4 * dt);
  const speed = (away < rules.waits * 0.6 ? rules.speed : rules.slow) * dt;
  const go = Math.min(speed, left);
  animal.x = wrap(animal.x + Math.sin(yaw + drift) * go);
  animal.z = wrap(animal.z + Math.cos(yaw + drift) * go);
  if (left < 1.4) way.splice(0, 2);
  return 'going';
}

function arriveAtShoal(world: World, player: AgentState, spotId: string): void {
  const { state } = world;
  const key = `shoal_${spotId}`;
  // The first of the family to get there says it for all of them.
  if ((state.flags[key] ?? 0) > state.clock.hours + OTTER.shoal - 1 || !player.charId) return;
  state.flags[key] = state.clock.hours + OTTER.shoal;
  const gift = whatFits(state, player.charId, ['tucunare'])[0];
  if (gift) state.characters[player.charId].inventory.push(gift);
  emit(world, { type: 'surprise', targetId: 'otters', proseId: gift ? 'toast_otters_gift' : 'toast_otters_shoal', vars: { item: findItem('tucunare')?.name ?? '' }, for: player.charId });
  firstTime(state, player.charId, 'otters');
}

function stepOtter(world: World, id: string, animal: AnimalRecord, player: AgentState | null, dt: number): void {
  const { state } = world;
  const level = state.world.waterLevel;
  const place = Number(id.slice(6)) % 3;
  if (animal.mode === 'leave') {
    animal.y = approach(animal.y, Math.max(level - 1.6, standingHeight(animal.x, animal.z) + 0.2), 0.8 * dt);
    if (isOver(state, animal)) delete state.combat.animals[id];
    return;
  }
  animal.y = level - 0.035;
  if (animal.mode === 'stay') {
    // Round and round over the shoal.
    const turn = 1.1 + place * 0.25;
    animal.yaw += turn * dt;
    animal.x = wrap(animal.x + Math.sin(animal.yaw) * 1.5 * dt);
    animal.z = wrap(animal.z + Math.cos(animal.yaw) * 1.5 * dt);
    if (isOver(state, animal)) become(state, animal, 'leave', null, 3);
    return;
  }
  const went = isOver(state, animal) ? 'lost' : lead(animal, player, OTTER, (place - 1) * 0.35, dt);
  if (went === 'there') {
    if (player && animal.prize) arriveAtShoal(world, player, animal.prize);
    become(state, animal, 'stay', animal.with ?? null, OTTER.plays);
  } else if (went === 'lost') {
    const family = Object.values(state.combat.animals).filter((other) => other.species === 'otter' && other.mode === 'lead' && other.with === animal.with);
    family.forEach((other) => become(state, other, 'leave', null, 3));
    if (player) tell(world, player, 'toast_otters_gone');
  } else if (went === 'waiting' && player?.charId) {
    const key = flagKey(player.charId, 'otters_waited');
    if (state.clock.seconds - (state.flags[key] ?? -99) < 20 && state.clock.seconds >= (state.flags[key] ?? 0)) return;
    state.flags[key] = state.clock.seconds;
    tell(world, player, 'toast_otters_wait');
    cry(world, animal);
  }
}

/** The nearest tree in fruit that nobody has picked, a short walk off. */
function fruitFrom(state: GameState, from: Spot): { item: string; way: number[] } | null {
  const trees = getLayout().objects
    .filter(({ id, type }) => (type === 'cacao' || type === 'peach_palm' || type === 'acai') && (state.flags[`forage_ready_${id}`] ?? 0) <= state.clock.hours)
    .filter((tree) => apart(tree, from) > MORPHO.least && apart(tree, from) < MORPHO.most && !settlementAt(tree.x, tree.z))
    .sort((a, b) => apart(a, from) - apart(b, from));
  for (const tree of trees.slice(0, 3)) {
    const way = findPath(from, { x: tree.standX, z: tree.standZ }, { level: state.world.waterLevel, maxExpand: 30000 });
    if (way && pathLength(way) < MORPHO.most * 1.8) return { item: findItem(tree.tag)?.id ?? 'cacao_pods', way };
  }
  return null;
}

function followMorpho({ state, charId, target, emit: say }: InteractionContext): void {
  const animal = state.combat.animals[target.id];
  if (animal?.mode !== 'calm') return;
  const fruit = resting(state, 'morpho') ? null : fruitFrom(state, animal);
  if (!fruit) return say({ type: 'toast', proseId: 'toast_morpho_idle' });
  become(state, animal, 'lead', charId, MORPHO.patience);
  Object.assign(animal, { way: fruit.way, prize: fruit.item });
  letRest(state, 'morpho', MORPHO.rests);
  say({ type: 'toast', proseId: 'toast_morpho_leads' });
}

function stepMorpho(world: World, id: string, animal: AnimalRecord, player: AgentState | null, dt: number): void {
  const { state } = world;
  const floor = Math.max(standingHeight(animal.x, animal.z), state.world.waterLevel);
  animal.y = approach(animal.y, floor + (animal.mode === 'leave' ? 9 : 1.5), 2 * dt);
  if (animal.mode === 'leave') {
    if (isOver(state, animal)) delete state.combat.animals[id];
    return;
  }
  const went = isOver(state, animal) ? 'lost' : lead(animal, player, { ...MORPHO, slow: MORPHO.speed * 0.6 }, 0, dt);
  if (went === 'going' || went === 'waiting') return;
  become(state, animal, 'leave', null, 4);
  if (!player?.charId) return;
  if (went === 'lost') return tell(world, player, 'toast_morpho_gone');
  const item = animal.prize ?? 'cacao_pods';
  layDown(state, item, MORPHO.fruit, animal);
  emit(world, { type: 'surprise', targetId: 'morpho', proseId: 'toast_morpho_fruit', vars: { item: findItem(item)?.name ?? item }, for: player.charId });
  firstTime(state, player.charId, 'morpho');
}

/* ------------------------------ Macaws ----------------------------- */

function offerFruit(context: InteractionContext): void {
  const { state, charId, target } = context;
  const bird = state.combat.animals[target.id];
  if (bird?.mode !== 'calm') return;
  if (Object.values(state.combat.animals).some((other) => other.species === 'macaw' && other.with === charId && (other.mode === 'come' || other.mode === 'perch'))) return context.emit({ type: 'toast', proseId: 'toast_macaw_busy' });
  const item = treatFrom(context, 'fruit');
  if (!item) return;
  toss(context, item);
  // Its roof is where it goes home to, and at what height.
  become(state, bird, 'come', charId, 14);
  Object.assign(bird, { way: [bird.x, bird.y, bird.z, bird.yaw], told: [] });
  context.emit({ type: 'forage', proseId: 'toast_macaw_comes' });
  context.emit({ type: 'fight', sound: { voice: 'macaw_2', x: bird.x, y: bird.y, z: bird.z } });
}

/** Where a bird sits on someone. The view puts it on the shoulder itself. */
function shoulderOf({ body, appearance }: AgentState): { x: number; y: number; z: number } {
  return { x: wrap(body.x + Math.cos(body.yaw) * 0.19), y: body.y + 1.46 * appearance.scale, z: wrap(body.z - Math.sin(body.yaw) * 0.19) };
}

/** True once it is there. */
function flyTo(bird: AnimalRecord, to: { x: number; y: number; z: number }, dt: number): boolean {
  const [flat, up] = [apart(bird, to), to.y - bird.y];
  const go = Math.min(1, (MACAW.speed * dt) / Math.max(0.01, Math.hypot(flat, up)));
  if (flat > 0.3) bird.yaw += clamp(angleDelta(bird.yaw, headingTo(bird, to)), -7 * dt, 7 * dt);
  bird.x = wrap(bird.x + gap(to.x - bird.x) * go);
  bird.z = wrap(bird.z + gap(to.z - bird.z) * go);
  bird.y += up * go;
  return go >= 1;
}

/** What it says is what it has heard said: where the other lover is. */
function chatter(world: World, player: AgentState): void {
  const { state } = world;
  const { charId } = player;
  if (!charId || state.story || state.other) return;
  const { body } = state.agents[partnerOf(charId)];
  state.map.rumour = { x: body.x, z: body.z, hours: state.clock.hours };
  tell(world, player, 'toast_macaw_says', { partner: LOVERS[partnerOf(charId)].name, where: nearestLandmark(body.x, body.z).name });
}

function settle(world: World, id: string, bird: AnimalRecord, player: AgentState): void {
  const { state } = world;
  const { charId } = player;
  if (!charId) return;
  become(state, bird, 'perch', charId, MACAW.stays);
  tell(world, player, 'toast_macaw_landed');
  if (!resting(state, id) && whatFits(state, charId, ['macaw_feather']).length > 0) {
    state.characters[charId].inventory.push('macaw_feather');
    letRest(state, id, MACAW.moults);
    emit(world, { type: 'forage', proseId: 'toast_macaw_feather', for: charId });
  }
  chatter(world, player);
  firstTime(state, charId, 'macaw');
}

/** What a macaw on a shoulder screams at. */
const SCREAMS: Record<string, string> = { jaguar: 'A jaguar', caiman: 'A caiman', boa: 'A boa in the branches', anaconda: 'An anaconda', viper: 'A lancehead in the leaves' };

function keepWatch(world: World, bird: AnimalRecord, player: AgentState): void {
  const { state } = world;
  for (const [id, animal] of Object.entries(state.combat.animals)) {
    if ((!(animal.species in SCREAMS)) || !['calm', 'stalk'].includes(animal.mode) || bird.told?.includes(id) || apart(animal, player.body) > MACAW.sees) continue;
    bird.told = [...(bird.told ?? []), id];
    emit(world, { type: 'fight', sound: { voice: 'macaw_1', x: bird.x, y: bird.y, z: bird.z } });
    tell(world, player, 'toast_macaw_screams', { animal: SCREAMS[animal.species], way: compass(player.body, animal) });
  }
}

function stepMacaw(world: World, id: string, bird: AnimalRecord, player: AgentState | null, dt: number): void {
  const { state } = world;
  const [x, y, z, yaw] = bird.way ?? [bird.homeX, bird.y, bird.homeZ, bird.yaw];
  if (bird.mode === 'leave') {
    if (!flyTo(bird, { x, y, z }, dt)) return;
    bird.yaw = yaw;
    delete state.combat.animals[id];
    return;
  }
  const unfit = !player || isDown(state, player.id) || !['foot', 'canoe'].includes(player.body.mode) || player.body.haul;
  if (unfit || isOver(state, bird)) {
    if (player && bird.mode === 'perch') tell(world, player, 'toast_macaw_home');
    return become(state, bird, 'leave', null, 60);
  }
  const seat = shoulderOf(player);
  if (bird.mode === 'come') {
    if (flyTo(bird, seat, dt)) settle(world, id, bird, player);
    return;
  }
  Object.assign(bird, seat, { yaw: player.body.yaw });
  if (state.meta.tick % 15 === 0) keepWatch(world, bird, player);
}

function watchMacaws({ state, actor, charId, target, emit: say }: InteractionContext): void {
  const unseen = FLYWAYS.filter(({ id }) => (state.flags[`found_${id}`] ?? 0) <= 0).sort((a, b) => apart(a, actor.body) - apart(b, actor.body))[0];
  if (unseen) {
    const vars = { way: compass(actor.body, unseen), where: LANDMARKS.find(({ id }) => id === unseen.id)?.name ?? '' };
    // The other player's pin is not this one's to move, and nor is a pin already set.
    const pins = state.characters[charId].tools.includes('bark_map') && !state.map.pin;
    if (pins) state.map.pin = { x: unseen.x, z: unseen.z };
    return say({ type: 'toast', targetId: target.id, proseId: pins ? 'toast_macaws_pin' : 'toast_macaws_far', vars });
  }
  const bank = getLayout().objects.filter(({ type }) => type === 'clay_bank').sort((a, b) => apart(a, actor.body) - apart(b, actor.body))[0];
  if (bank) say({ type: 'toast', proseId: 'toast_macaws_clay', vars: { way: compass(actor.body, bank) } });
}

/* --------------------------- Howler monkeys ------------------------ */

function listenHowler({ state, actor, charId, target, emit: say }: InteractionContext): void {
  say({ type: 'fight', sound: { voice: 'howl_high', x: target.x, y: target.y, z: target.z } });
  // One that has been killed or driven off is not there to be looked at.
  const near = JAGUAR_GROUNDS.filter(({ id }) => !['down', 'gone'].includes(state.combat.animals[id]?.mode ?? 'calm')).sort((a, b) => apart(a, actor.body) - apart(b, actor.body))[0] ?? JAGUAR_GROUNDS[0];
  const away = Math.max(0, apart(near, actor.body) - near.range);
  state.flags[`heard_${near.id}`] = state.clock.hours;
  const far = `about ${Math.round(away / 10) * 10} paces`;
  say({ type: 'toast', proseId: away < 10 ? 'toast_howlers_near' : 'toast_howlers_jaguar', vars: { way: compass(actor.body, near), far } });
  firstTime(state, charId, 'howlers');
}

function waitBelow({ state, actor, target, emit: say }: InteractionContext): void {
  if (resting(state, target.id)) return say({ type: 'toast', proseId: 'toast_howlers_done' });
  letRest(state, target.id, HOWLER.feeds);
  if (draw(state.meta) < HOWLER.dung) return say({ type: 'toast', proseId: 'toast_howlers_dung' });
  const [sin, cos] = [Math.sin(actor.body.yaw), Math.cos(actor.body.yaw)];
  const at = getLayout().colliders.resolve(actor.body.x + sin * 0.9, actor.body.z + cos * 0.9, 0.3);
  layDown(state, 'acai_berries', 2, { x: wrap(at.x), z: wrap(at.z) });
  say({ type: 'forage', proseId: 'toast_howlers_fruit', vars: { item: findItem('acai_berries')?.name ?? '' } });
}

/* -------------------------------- Step ----------------------------- */

/** One tick of every animal that has to do with someone, and of those that are thinking about it. */
export function stepWildlife(world: World, dt: number): void {
  const { state } = world;
  if (state.phase !== 'playing') return;
  for (const [id, animal] of Object.entries(state.combat.animals)) {
    const { species, mode } = animal;
    if (carriesPeople(species)) continue;
    const player = players(state).find((one) => one.id === animal.with && !world.absent.has(one.id)) ?? null;
    if (species === 'jaguar' || species === 'caiman') {
      if (mode === 'calm' && state.meta.tick % 6 === 0) takeInterest(world, id, animal);
      else if (mode === 'stalk') {
        const prey = preyFor(world, animal).find((one) => one.id === animal.with);
        if (species === 'jaguar') stalkJaguar(world, id, animal, prey, dt);
        else stalkCaiman(world, id, animal, prey, dt);
      } else if (mode === 'charge' && species === 'jaguar' && animal.bites !== undefined && (!player || !tempts(state, player))) {
        // Someone who reaches a fire, a house or the water has got away.
        if (player) tell(world, player, 'toast_jaguar_lost');
        giveUp(world, id, animal, JAGUAR.rests);
      } else if (mode === 'feed' && isOver(state, animal)) turnTail(world, animal);
    } else if (species === 'otter' && ['lead', 'stay', 'leave'].includes(mode)) stepOtter(world, id, animal, player, dt);
    else if (species === 'morpho' && ['lead', 'leave'].includes(mode)) stepMorpho(world, id, animal, player, dt);
    else if (species === 'macaw' && ['come', 'perch', 'leave'].includes(mode)) stepMacaw(world, id, animal, player, dt);
  }
}

/** Whatever is hunting this lover right now, the nearest first. */
export function hunterOf(state: GameState, charId: CharId | null): { id: string; animal: AnimalRecord } | null {
  const me = charId && state.agents[charId];
  if (!me) return null;
  return Object.entries(state.combat.animals)
    .filter(([, { mode, with: whom }]) => (mode === 'stalk' || mode === 'hold') && whom === charId)
    .map(([id, animal]) => ({ id, animal }))
    .sort((a, b) => Number(b.animal.mode === 'hold') - Number(a.animal.mode === 'hold') || apart(a.animal, me.body) - apart(b.animal, me.body))[0] ?? null;
}

export function registerWildlife(): void {
  registerSnakes();
  registerInteraction('stand_tall', standTall);
  registerInteraction('throw_food', throwFood);
  registerInteraction('share_fish', shareFish);
  registerInteraction('offer_fruit', offerFruit);
  registerInteraction('follow_morpho', followMorpho);
  registerInteraction('listen_howler', listenHowler);
  registerInteraction('wait_below', waitBelow);
  registerInteraction('watch_macaws', watchMacaws);
  registerInteraction('watch_animal', ({ target, state, emit: say }) => {
    const animal = state.combat.animals[target.id];
    if (animal) say({ type: 'toast', proseId: `watch_${beastOf(animal.species, target.id)}` });
  });
}
