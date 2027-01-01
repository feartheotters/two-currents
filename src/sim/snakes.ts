/* ================================================================== */
/*  Snakes. A boa waits on a bough and drops on whoever stops under    */
/*  it, an anaconda comes through the water, a lancehead strikes at    */
/*  feet that come too near, and a coral snake would rather be left    */
/*  alone. The two big ones hold on, and have to be fought off. Any of */
/*  them may also be listened to, and knows things: snakeTalk.ts.      */
/*  As with the other animals, a calm one is moved by the view. The    */
/*  numbers are in data/snakes.ts.                                     */
/* ================================================================== */

import { apart, gap, wrap } from '../data/planet';
import { ANACONDA, BOA, CORAL, CRAWL, HEAVE, isSnake, MOTHER, SNAKES, SQUEEZE, VIPER, type SnakeKind } from '../data/snakes';
import { ANIMAL_HOURS } from '../data/weapons';
import { boughAt, boughsOf, type Bough } from './boughs';
import { CRY, hurtPerson, setMode } from './combat';
import { horizontalSpeed } from './controller';
import { isDown, weaponOf } from './fighters';
import { getLayout } from './layout';
import { angleDelta, approach, clamp } from './math';
import { clearPath } from './mover';
import { asPlayer, players } from './players';
import { stepTalk } from './snakeTalk';
import { idleTask, standingHeight } from './state';
import type { AgentState, AnimalRecord, GameState } from './types';
import { headingTo } from './waterways';
import { become, firstTime, letRest, preyFor, resting, tell, wadesAt } from './wildlife';
import { treesNear } from './woods';
import { emit, stopResting, type World } from './world';

type Snake = AnimalRecord;
type Spot = { x: number; z: number };

/* ------------------------------ Where ------------------------------ */

const lairs = new Map<string, Bough | null>();

/** The bough a boa lives on: the one that bends nearest to the place it was given. */
export function lairOf(id: string): Bough | null {
  const known = lairs.get(id);
  if (known !== undefined) return known;
  const home = SNAKES.find((snake) => snake.id === id && snake.kind === 'boa');
  const near = home ? treesNear(home.x, home.z, 8).flatMap((tree) => boughsOf(tree)) : [];
  const lair = home ? near.map((bough) => ({ bough, away: apart(bough.middle, home) })).filter(({ away }) => away < 3).sort((a, b) => a.away - b.away)[0]?.bough ?? null : null;
  lairs.set(id, lair);
  return lair;
}

/** Where on its bough the front of a boa leaves the wood and hangs. */
export function hangsFrom(lair: Bough): ReturnType<typeof boughAt> {
  return boughAt(lair, lair.lengths[0]);
}

const surface = (world: World, { x, z }: Spot): number => world.state.world.waterLevel - standingHeight(x, z);

/** Lays an animal on the ground, or on the water where there is enough of it to swim in. */
function settle(world: World, snake: Snake, under = 0): void {
  const deep = surface(world, snake);
  const ground = standingHeight(snake.x, snake.z);
  snake.y = deep > 0.25 ? Math.max(ground + 0.1, world.state.world.waterLevel - 0.03 - under) : ground + 0.03;
}

/** Goes along, round whatever is in the way. */
function slide(world: World, snake: Snake, yaw: number, speed: number, dt: number, under = 0): void {
  const { colliders } = getLayout();
  for (const aside of [0, 0.8, -0.8, 1.6, -1.6]) {
    const to = colliders.resolve(snake.x + Math.sin(yaw + aside) * speed * dt, snake.z + Math.cos(yaw + aside) * speed * dt, 0.15);
    if (Math.hypot(gap(to.x - snake.x), gap(to.z - snake.z)) < speed * dt * 0.5) continue;
    snake.yaw += clamp(angleDelta(snake.yaw, yaw + aside), -5 * dt, 5 * dt);
    Object.assign(snake, { x: wrap(to.x), z: wrap(to.z) });
    break;
  }
  settle(world, snake, under);
}

/* ----------------------------- Shared ------------------------------ */

/** Whoever the Mother of the River has spoken to is known to the others. */
export const isKnown = (state: GameState): boolean => (state.flags['snake.mother'] ?? 0) > 0;

function noise(world: World, snake: Snake): void {
  emit(world, { type: 'fight', sound: { voice: CRY[snake.species as SnakeKind], x: snake.x, y: snake.y + 0.2, z: snake.z } });
}

/** Back to its own affairs: the view has it again. */
export function calmDown(state: GameState, id: string, snake: Snake, hours: number): void {
  become(state, snake, 'calm', null, 0);
  Object.assign(snake, { biteAt: -99, nerve: undefined, bites: undefined });
  if (hours > 0) letRest(state, id, hours);
}

/** Off, and not to be seen again for some hours. */
export function slipAway(world: World, id: string, snake: Snake, hours = 0): void {
  const near = players(world.state).sort((a, b) => apart(a.body, snake) - apart(b.body, snake))[0];
  if (near) snake.yaw = headingTo(near.body, snake);
  setMode(world, snake, 'flee');
  snake.with = null;
  if (hours > 0) letRest(world.state, id, hours);
}

const onFoot = ({ body, task }: AgentState): boolean => body.mode === 'foot' && !body.haul && !body.leap && task.kind !== 'rest';
/** How fast someone is coming nearer, in metres a second. */
const closing = ({ body }: AgentState, to: Spot): number => {
  const yaw = headingTo(body, to);
  return body.vx * Math.sin(yaw) + body.vz * Math.cos(yaw);
};
/** Under the animal, near enough to be trodden on. */
const level = (snake: Snake, { body }: AgentState): boolean => Math.abs(body.y - snake.y) < 0.9;

function envenom(world: World, victim: AgentState, { perSecond, seconds }: { perSecond: number; seconds: number }): void {
  const { state } = world;
  if (isDown(state, victim.id)) return;
  asPlayer(world, victim.id, () => (state.combat.playerPoison = { perSecond, until: state.clock.seconds + seconds }));
}

/* ------------------------------ The hold --------------------------- */

/** What has this person in its coils. */
export function heldBy(state: GameState, agentId: string): { id: string; snake: Snake } | null {
  if (agentId !== 'yara' && agentId !== 'kaue') return null;
  for (const id in state.combat.animals) {
    const snake = state.combat.animals[id];
    if (snake.mode === 'hold' && snake.with === agentId) return { id, snake };
  }
  return null;
}

function seize(world: World, snake: Snake, victim: AgentState): void {
  const { state } = world;
  const rules = SQUEEZE[snake.species as keyof typeof SQUEEZE];
  become(state, snake, 'hold', victim.charId, rules.every * 0.8);
  Object.assign(snake, { nerve: 1, bites: rules.times, biteAt: state.clock.seconds, homeX: victim.body.x, homeZ: victim.body.z });
  Object.assign(victim.body, { vx: 0, vz: 0 });
  stopResting(world, victim);
  victim.pending = null;
  clearPath(victim);
  victim.task = idleTask(victim.body.x, victim.body.z);
  if (state.combat.engage) asPlayer(world, victim.id, () => (state.combat.engage = null));
  noise(world, snake);
  emit(world, { type: 'fight', sound: { voice: 'gasp', x: victim.body.x, y: victim.body.y + 1.5, z: victim.body.z } });
  tell(world, victim, snake.species === 'boa' ? 'toast_boa_holds' : 'toast_anaconda_holds');
}

function letGo(world: World, id: string, snake: Snake, victim: AgentState | null, proseId: string): void {
  if (victim) {
    tell(world, victim, proseId);
    if (victim.charId) firstTime(world.state, victim.charId, snake.species);
  }
  const { x, z } = snake;
  slipAway(world, id, snake, snake.species === 'boa' ? 4 : ANACONDA.rests);
  Object.assign(snake, { x, z, biteAt: -99 });
  settle(world, snake);
}

/** One heave at the coils. With an edge or a club in the hand it does more, and hurts. */
export function heave(world: World, victim: AgentState, strikes: boolean): void {
  const { state } = world;
  const held = heldBy(state, victim.id);
  const t = state.clock.seconds;
  if (!held || t - Math.max(held.snake.hurtAt, held.snake.since) < HEAVE.every) return;
  const { id, snake } = held;
  snake.hurtAt = t;
  const weapon = weaponOf(state, victim.id);
  const armed = strikes && weapon.id !== 'fists' && !weapon.shot;
  loosen(world, id, snake, victim, SQUEEZE[snake.species as keyof typeof SQUEEZE].pull * (armed ? HEAVE.armed : 1));
}

function loosen(world: World, id: string, snake: Snake, victim: AgentState, by: number): void {
  snake.nerve = Math.max(0, Math.round(((snake.nerve ?? 1) - by) * 100) / 100);
  if (snake.nerve <= 0) return letGo(world, id, snake, victim, 'toast_snake_thrown');
  if (world.state.meta.tick % 3 === 0) emit(world, { type: 'fight', sound: { voice: 'grunt', x: victim.body.x, y: victim.body.y + 1.5, z: victim.body.z } });
}

function stepHold(world: World, id: string, snake: Snake, victim: AgentState | undefined): void {
  const { state } = world;
  const t = state.clock.seconds;
  if (!victim || victim.body.mode === 'canoe' || victim.body.mode === 'ride' || Math.hypot(gap(victim.body.x - snake.homeX), gap(victim.body.z - snake.homeZ)) > 3) return letGo(world, id, snake, victim ?? null, 'toast_snake_lets_go');
  // Its head comes up beside theirs.
  const { body } = victim;
  Object.assign(snake, { x: body.x, y: body.y + (body.mode === 'swim' ? 0.2 : 1.1), z: body.z, yaw: body.yaw });
  if (t < snake.nextBite) return;
  const rules = SQUEEZE[snake.species as keyof typeof SQUEEZE];
  Object.assign(snake, { nextBite: t + rules.every, biteAt: t, bites: (snake.bites ?? 1) - 1, nerve: Math.min(1, (snake.nerve ?? 1) + rules.tightens) });
  hurtPerson(world, victim, rules.damage, '', false);
  // Going down has already made it let go.
  if (snake.mode === 'hold' && (snake.bites ?? 0) <= 0) letGo(world, id, snake, victim, 'toast_snake_lets_go');
}

/* -------------------------------- Boa ------------------------------ */

/** Someone walking or swimming below her. Whoever is up in the tree is no prey: there would be no fall in it. */
const below = (snake: Snake, one: AgentState): boolean => (onFoot(one) || one.body.mode === 'swim') && snake.y - one.body.y > BOA.above;

function stepBoa(world: World, id: string, boa: Snake, prey: AgentState | undefined, dt: number): void {
  const { state } = world;
  const t = state.clock.seconds;
  const lair = lairOf(id);
  if (boa.mode === 'calm') {
    if (!lair || isKnown(state) || resting(state, id)) return;
    const found = preyFor(world, boa).find((one) => below(boa, one) && apart(one.body, boa) < BOA.notices);
    if (!found) return;
    become(state, boa, 'stalk', found.charId, 0);
    boa.biteAt = -99;
    noise(world, boa);
    return tell(world, found, 'toast_boa_above');
  }
  if (boa.mode === 'stalk') {
    if (!prey || !below(boa, prey) || apart(prey.body, boa) > BOA.loses) return calmDown(state, id, boa, BOA.bored);
    if (lair) boa.y = approach(boa.y, Math.max(hangsFrom(lair).y - BOA.lowers, prey.body.y + BOA.above + 0.6), 0.9 * dt);
    boa.yaw += clamp(angleDelta(boa.yaw, headingTo(boa, prey.body)), -2 * dt, 2 * dt);
    // `biteAt` is when they came right under her.
    if (apart(prey.body, boa) > BOA.under) boa.biteAt = -99;
    else if (boa.biteAt < 0) boa.biteAt = t;
    else if (t - boa.biteAt > BOA.waits) {
      become(state, boa, 'drop', prey.charId, 0);
      noise(world, boa);
      tell(world, prey, 'toast_boa_drops');
    }
    return;
  }
  // Falling. She can turn a little toward someone on the way, and that is all.
  const fast = 9.8 * (t - boa.since);
  if (prey) {
    const yaw = headingTo(boa, prey.body);
    const go = Math.min(apart(boa, prey.body), BOA.reaches * dt);
    Object.assign(boa, { x: wrap(boa.x + Math.sin(yaw) * go), z: wrap(boa.z + Math.cos(yaw) * go) });
  }
  const floor = Math.max(standingHeight(boa.x, boa.z), state.world.waterLevel - 0.1);
  boa.y = Math.max(floor + 0.03, boa.y - fast * dt);
  if (prey && (onFoot(prey) || prey.body.mode === 'swim') && boa.y < prey.body.y + 1.5 && apart(boa, prey.body) < BOA.lands) return seize(world, boa, prey);
  if (boa.y > floor + 0.04) return;
  emit(world, { type: 'fight', sound: { voice: 'body_fall', x: boa.x, y: boa.y, z: boa.z } });
  if (prey) tell(world, prey, 'toast_boa_misses');
  slipAway(world, id, boa);
}

/* ----------------------------- Anaconda ---------------------------- */

const swept = (one: AgentState): boolean => one.body.mode === 'canoe' || one.body.mode === 'ride' || one.body.mode === 'climb' || one.body.mode === 'swing';

function stepAnaconda(world: World, id: string, snake: Snake, prey: AgentState | undefined, dt: number): void {
  const { state } = world;
  const t = state.clock.seconds;
  if (snake.mode === 'calm') {
    if (id === MOTHER.id || isKnown(state) || resting(state, id)) return;
    const found = preyFor(world, snake).find((one) => !swept(one) && apart(one.body, snake) < (wadesAt(state, one) ? ANACONDA.notices : ANACONDA.bank) && Math.abs(one.body.y - snake.y) < 3);
    if (!found) return;
    become(state, snake, 'stalk', found.charId, ANACONDA.warns);
    noise(world, snake);
    return tell(world, found, wadesAt(state, found) ? 'toast_anaconda_water' : 'toast_anaconda_bank');
  }
  const away = prey ? apart(prey.body, snake) : Infinity;
  const wet = prey !== undefined && wadesAt(state, prey);
  const over = snake.mode === 'charge' && t - snake.since > ANACONDA.rushes;
  if (!prey || swept(prey) || over || away > ANACONDA.loses || (!wet && away > ANACONDA.bank + 1)) {
    if (prey) tell(world, prey, 'toast_anaconda_leaves');
    return slipAway(world, id, snake, ANACONDA.rests);
  }
  const yaw = headingTo(snake, prey.body);
  if (snake.mode === 'stalk') {
    if (away > 2.6) slide(world, snake, yaw, ANACONDA.glide, dt);
    else snake.yaw += clamp(angleDelta(snake.yaw, yaw), -2 * dt, 2 * dt);
    if (t < snake.nextBite || away > ANACONDA.springs) return;
    setMode(world, snake, 'charge');
    return noise(world, snake);
  }
  if (away < ANACONDA.reach && Math.abs(prey.body.y - snake.y) < 2.2) return seize(world, snake, prey);
  slide(world, snake, yaw, ANACONDA.rush, dt);
}

/* ---------------------------- The small two ------------------------ */

function bite(world: World, id: string, snake: Snake, victim: AgentState): void {
  const { state } = world;
  const rules = snake.species === 'viper' ? VIPER : CORAL;
  snake.yaw = headingTo(snake, victim.body);
  setMode(world, snake, 'charge');
  snake.biteAt = state.clock.seconds;
  noise(world, snake);
  letRest(state, id, 1);
  if (apart(snake, victim.body) > VIPER.reach || !level(snake, victim)) return;
  emit(world, { type: 'fight', sound: { voice: 'blow_land', x: victim.body.x, y: victim.body.y + 0.3, z: victim.body.z } });
  hurtPerson(world, victim, rules.bite, '', false);
  envenom(world, victim, rules.venom);
  tell(world, victim, snake.species === 'viper' ? 'toast_viper_bites' : 'toast_coral_bites');
  if (victim.charId) firstTime(state, victim.charId, snake.species);
}

function stepViper(world: World, id: string, viper: Snake, prey: AgentState | undefined): void {
  const { state } = world;
  const t = state.clock.seconds;
  const near = preyFor(world, viper).find((one) => onFoot(one) && level(viper, one));
  const away = near ? apart(near.body, viper) : Infinity;
  if (viper.mode === 'charge') {
    if (t - viper.since > 0.55) slipAway(world, id, viper);
    return;
  }
  if (viper.mode === 'calm') {
    if (!near || resting(state, id) || away > (isKnown(state) ? VIPER.strikes * 0.5 : VIPER.warns)) return;
    become(state, viper, 'stalk', near.charId, 0);
    noise(world, viper);
    return tell(world, near, 'toast_viper_warns');
  }
  if (!prey || !onFoot(prey) || apart(prey.body, viper) > VIPER.calms) return calmDown(state, id, viper, 0);
  viper.yaw = headingTo(viper, prey.body);
  if (!near || near !== prey || t - viper.since < VIPER.grace) return;
  // Feet that stand still are not struck at, and nor are feet that back away.
  const coming = closing(near, viper) > 0.25;
  const runs = horizontalSpeed(near.body) > VIPER.running;
  if (away < 0.45 || (away < VIPER.strikes && coming) || (away < VIPER.strikesRunner && runs && coming)) return bite(world, id, viper, near);
  if (t - viper.nextBite > 3) {
    viper.nextBite = t;
    noise(world, viper);
  }
}

function stepCoral(world: World, id: string, coral: Snake, prey: AgentState | undefined): void {
  const { state } = world;
  const t = state.clock.seconds;
  const near = preyFor(world, coral).find((one) => onFoot(one) && level(coral, one));
  const away = near ? apart(near.body, coral) : Infinity;
  if (coral.mode === 'charge') {
    if (t - coral.since > 0.7) slipAway(world, id, coral);
    return;
  }
  if (near && away < CORAL.treads && horizontalSpeed(near.body) > 0.3 && t - coral.since > VIPER.grace) return bite(world, id, coral, near);
  if (coral.mode === 'calm') {
    if (!near || away > CORAL.shows || isKnown(state)) return;
    become(state, coral, 'stalk', near.charId, CORAL.hides);
    return tell(world, near, 'toast_coral_shows');
  }
  if (!prey || apart(prey.body, coral) > CORAL.calms) return calmDown(state, id, coral, 0);
  // Nobody has gone away, so it does.
  if (t > coral.nextBite) slipAway(world, id, coral);
}

/* ------------------------------- Away ------------------------------ */

/** The way down to the water, or on along the way it was going. */
function waterward(snake: Snake): number {
  let best = { yaw: snake.yaw, low: standingHeight(snake.x + Math.sin(snake.yaw) * 3, snake.z + Math.cos(snake.yaw) * 3) - 0.3 };
  for (let i = 0; i < 8; i += 1) {
    const yaw = (i / 8) * Math.PI * 2;
    const low = standingHeight(snake.x + Math.sin(yaw) * 3, snake.z + Math.cos(yaw) * 3);
    if (low < best.low) best = { yaw, low };
  }
  return best.yaw;
}

function stepFlight(world: World, id: string, snake: Snake, dt: number): void {
  const { state } = world;
  const fled = state.clock.seconds - snake.since;
  const near = preyFor(world, snake)[0];
  const away = near ? apart(near.body, snake) : 99;
  const lair = snake.species === 'boa' ? lairOf(id) : null;
  if (lair && snake.y - standingHeight(snake.x, snake.z) > 2.2) {
    // Up, and along the bough into the leaves.
    const from = hangsFrom(lair);
    const to = snake.y < from.y - 0.1 ? from : lair.end;
    const left = Math.max(0.01, Math.hypot(gap(to.x - snake.x), to.y - snake.y, gap(to.z - snake.z)));
    const go = Math.min(1, (0.8 * dt) / left);
    Object.assign(snake, { x: wrap(snake.x + gap(to.x - snake.x) * go), y: snake.y + (to.y - snake.y) * go, z: wrap(snake.z + gap(to.z - snake.z) * go) });
    if (fled > 6) setMode(world, snake, 'gone', ANIMAL_HOURS.fled);
    return;
  }
  const wet = surface(world, snake) > 0.6;
  const swims = snake.species === 'anaconda';
  if (swims && !wet && state.meta.tick % 15 === 0) snake.yaw = waterward(snake);
  slide(world, snake, snake.yaw, CRAWL[snake.species as SnakeKind], dt, swims ? Math.min(1.6, Math.max(0, fled - 0.5) * 0.5) : 0);
  if ((swims && wet && fled > 5) || (fled > 4 && away > (snake.species === 'anaconda' ? 24 : 15)) || fled > 18) setMode(world, snake, 'gone', ANIMAL_HOURS.fled);
}

/** What a snake does about a blow or an arrow. */
export function snakeHurt(world: World, id: string, snake: Snake, amount: number, by: AgentState): void {
  if (!isSnake(snake.species)) return;
  if (snake.mode === 'hold') {
    const victim = players(world.state).find((one) => one.id === snake.with);
    if (victim) loosen(world, id, snake, victim, amount / HEAVE.wound);
    return;
  }
  if (snake.mode === 'flee' || snake.mode === 'drop' || snake.mode === 'charge' || snake.mode === 'down' || snake.mode === 'gone') return;
  const away = apart(snake, by.body);
  // One that is within reach answers.
  if ((snake.species === 'viper' || snake.species === 'coral') && by.charId && onFoot(by) && away < VIPER.reach) return bite(world, id, snake, by);
  if (snake.species === 'anaconda' && by.charId && !swept(by) && (wadesAt(world.state, by) || away < ANACONDA.bank)) {
    become(world.state, snake, 'stalk', by.charId, 0);
    return setMode(world, snake, 'charge');
  }
  slipAway(world, id, snake, 1);
}

/* -------------------------------- Step ----------------------------- */

const ACTIVE: ReadonlySet<AnimalRecord['mode']> = new Set(['stalk', 'charge', 'drop', 'hold', 'speak', 'flee']);

/** One tick of every snake that is near someone. */
export function stepSnakes(world: World, dt: number): void {
  const { state } = world;
  if (state.phase !== 'playing') return;
  for (const [id, snake] of Object.entries(state.combat.animals)) {
    if (!isSnake(snake.species) || !(ACTIVE.has(snake.mode) || (snake.mode === 'calm' && state.meta.tick % 4 === 0))) continue;
    if (snake.mode === 'flee') {
      stepFlight(world, id, snake, dt);
      continue;
    }
    const prey = snake.with ? preyFor(world, snake).find((one) => one.id === snake.with) : undefined;
    if (snake.mode === 'hold') stepHold(world, id, snake, prey);
    else if (snake.mode === 'speak') stepTalk(world, id, snake, prey);
    else if (snake.species === 'boa') stepBoa(world, id, snake, prey, dt);
    else if (snake.species === 'anaconda') stepAnaconda(world, id, snake, prey, dt);
    else if (snake.species === 'viper') stepViper(world, id, snake, prey);
    else stepCoral(world, id, snake, prey);
  }
}
