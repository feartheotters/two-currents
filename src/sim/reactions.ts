/* ================================================================== */
/*  People noticing what players do near them, and reacting to it.     */
/*                                                                     */
/*  Three steps, once a tick, after everything else has happened:      */
/*    watch    works out what each player has just done (a deed)       */
/*    raise    asks who saw or heard it, and what each makes of it     */
/*    react    moves the people who have stopped for it                */
/*                                                                     */
/*  A deed carries the id of whoever did it, and people judge and      */
/*  remember that person. Nothing here asks who the local player is,   */
/*  so it holds for two players. The content is in data/reactions.ts.  */
/*  It draws no random numbers from the game's own stream, so what     */
/*  people think of a stumble never changes the story.                 */
/* ================================================================== */

import { apart as flat, gap } from '../data/planet';
import { MANNERS, PLAIN_MANNER, DEEDS, LABOURS, MEALS, REACT, RESPONSES, type DeedId, type Manner, type ResponseId, type Rule } from '../data/reactions';
import { MOTOR } from '../data/rules';
import { TEMPERAMENTS } from '../data/temperaments';
import { fighterOf, isWeapon } from '../data/weapons';
import { getProse } from '../data/prose';
import type { VoiceId } from '../data/sounds';
import { horizontalSpeed, NO_MOVE } from './controller';
import { inFight, isDown } from './fighters';
import { townAt, welcomeIn } from './interactions';
import { getLayout } from './layout';
import { angleDelta, clamp } from './math';
import { clearPath, distanceTo, hasPath, steerAlongPath, walkTo } from './mover';
import { resume } from './npc';
import { standingHeight } from './state';
import { bumpStat, flagKey } from './stats';
import { temperamentOf } from './temperament';
import { emit, isAsleep, say, type World } from './world';
import type { Target } from './affordances';
import type { AgentState, GameState, MoveCommand, Reacting, Settlement, WorldEvent } from './types';

/* ------------------------------ Memory ----------------------------- */

interface Deed {
  id: DeedId;
  by: string;
  to: string | null;
  x: number;
  y: number;
  z: number;
  /** Only these people could have noticed. Left out: anyone near enough. */
  only?: (npc: AgentState) => boolean;
}

/** What a player has been up to, as far as it takes to tell a stumble from a stroll. */
interface Watch {
  strikeAt: number;
  swimming: number;
  wetUntil: number;
  standingBy: { id: string; since: number } | null;
  hops: number[];
  airborne: boolean;
  arriving: { deed: DeedId; until: number } | null;
}

/** Kept while the game runs and not saved: after a break, everything is news again. */
export interface Notice {
  deeds: Deed[];
  watches: Map<string, Watch>;
  /** By who saw it, what it was and who did it. */
  recall: Map<string, { times: number; at: number; hours: number }>;
  /** Shots that have already made somebody jump. */
  missed: Set<number>;
  saidAt: number;
}

export function createNotice(): Notice {
  return { deeds: [], watches: new Map(), recall: new Map(), missed: new Set(), saidAt: -99 };
}

const clock = (world: World): number => world.state.clock.seconds;
const bearing = (from: { x: number; z: number }, to: { x: number; z: number }): number => Math.atan2(gap(to.x - from.x), gap(to.z - from.z));
const within = (value: number, range: readonly [number, number] | undefined): boolean => !range || (value >= range[0] && value <= range[1]);

export function mannerOf(id: string): Manner {
  return MANNERS[id] ?? PLAIN_MANNER;
}

/** A number from 0 to 1 that is the same every time for the same person and moment. */
function luck(world: World, id: string, salt: number): number {
  let h = Math.imul(world.state.meta.tick + salt * 7919, 0x9e3779b1);
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/* ------------------------------ Noticing --------------------------- */

const cross = (ox: number, oz: number, ax: number, az: number, bx: number, bz: number): number => (ax - ox) * (bz - oz) - (az - oz) * (bx - ox);

/** Whether a wall stands between two points. Trunks and posts are too thin to hide anyone for long. */
export function wallBetween(a: { x: number; z: number }, b: { x: number; z: number }): boolean {
  const { colliders } = getLayout();
  const steps = Math.max(1, Math.ceil(flat(a, b) / 4));
  for (let i = 0; i <= steps; i += 1) {
    const [x, z] = [a.x + (gap(b.x - a.x) * i) / steps, a.z + (gap(b.z - a.z) * i) / steps];
    for (const wall of colliders.near(x, z)) {
      // The thinnest ones are the rails of the pier, which nobody has to look over.
      if (wall.kind !== 'segment' || wall.r < 0.15) continue;
      const apart = cross(a.x, a.z, b.x, b.z, wall.ax, wall.az) * cross(a.x, a.z, b.x, b.z, wall.bx, wall.bz) < 0;
      if (apart && cross(wall.ax, wall.az, wall.bx, wall.bz, a.x, a.z) * cross(wall.ax, wall.az, wall.bx, wall.bz, b.x, b.z) < 0) return true;
    }
  }
  return false;
}

function notices(npc: AgentState, deed: Deed): boolean {
  const { see, hear, grave } = DEEDS[deed.id];
  const gap = flat(npc.body, deed);
  if (gap > Math.max(see, hear)) return false;
  if (isAsleep(npc)) return Boolean(grave) && gap <= hear;
  if (gap <= hear) return true;
  return Math.abs(angleDelta(npc.body.yaw, bearing(npc.body, deed))) < REACT.sideways && !wallBetween(npc.body, deed);
}

/** What the other lover has eyes for. They are on their way somewhere, and never leave their road for it. */
const LOVER_SEES: readonly DeedId[] = ['tumble', 'climb', 'crash', 'leap', 'violence', 'wounded', 'beast', 'beaten', 'snatched'];

/** 0: a glance, that anything else can take the place of. 1: ordinary. 2: grave. */
const weightOf = (deed: DeedId): number => (DEEDS[deed].grave ? 2 : deed === 'pass' ? 0 : 1);

/** Talking with a player, or about to. */
function engaged(world: World, npc: AgentState): boolean {
  if (world.attending?.id === npc.id || world.second.attending?.id === npc.id) return true;
  const { kind, targetId } = npc.task;
  return (kind === 'wait' || kind === 'greet') && targetId !== null && world.state.agents[targetId]?.kind === 'player';
}

function free(world: World, npc: AgentState, deed: Deed): boolean {
  const { state } = world;
  if (npc.kind === 'player' || npc.id === deed.by || npc.fall || inFight(state, npc.id) || state.combat.moves[npc.id]) return false;
  if (npc.kind === 'companion' && !LOVER_SEES.includes(deed.id)) return false;
  const weight = weightOf(deed.id);
  if (weight < 2 && engaged(world, npc)) return false;
  const now = state.reactions[npc.id];
  if (!now) return true;
  if (now.deed === deed.id) return false;
  // Someone laughing at a fall can still be startled by an arrow, but not the other way about.
  return weight > weightOf(now.deed as DeedId) || (weight === weightOf(now.deed as DeedId) && clock(world) > now.at + 0.8);
}

function fits(rule: Rule, npc: AgentState, deed: Deed): boolean {
  const { nerve, mirth, care } = mannerOf(npc.id);
  if (!within(nerve, rule.nerve) || !within(mirth, rule.mirth) || !within(care, rule.care)) return false;
  if (!within(npc.relationships[deed.by] ?? 0, rule.feeling)) return false;
  return !rule.bond || (deed.to !== null && ((npc.relationships[deed.to] ?? 0) >= REACT.bond || Boolean(TEMPERAMENTS[npc.id]?.close?.includes(deed.to))));
}

/** Their own line for this, or one of those anybody might say. */
function lineFor(world: World, npc: AgentState, key: string): string | null {
  const own = `re_${key}_${npc.id}`;
  if (getProse(own) && (npc.kind === 'companion' || luck(world, npc.id, 3) < 0.65)) return own;
  if (npc.kind === 'companion') return null;
  let lines = 0;
  while (getProse(`re_${key}_${lines + 1}`)) lines += 1;
  return lines > 0 ? `re_${key}_${1 + Math.floor(luck(world, npc.id, 5) * lines)}` : null;
}

/** Puts a deed in front of everyone who could have noticed. Returns how many react to it. */
export function raise(world: World, deed: Deed): number {
  const { state, notice } = world;
  const def = DEEDS[deed.id];
  const t = clock(world);
  const seen = Object.values(state.agents)
    .filter((npc) => free(world, npc, deed) && (!deed.only || deed.only(npc)) && notices(npc, deed))
    // Whoever is nearest answers first, and the outgoing a little before the shy.
    .map((npc) => ({ npc, order: flat(npc.body, deed) - temperamentOf(npc.id).outgoing * 4 }))
    .sort((a, b) => a.order - b.order);
  const taken = new Map<Rule, number>();
  let { voices } = def;
  let count = 0;
  for (const { npc } of seen) {
    const key = `${npc.id}|${deed.id}|${deed.by}`;
    const known = notice.recall.get(key);
    const recent = known && state.clock.hours - known.hours < REACT.forget ? known : null;
    if (recent && t < recent.at + def.again) continue;
    const times = recent?.times ?? 0;
    const rule = def.rules.find((entry) => fits(entry, npc, deed) && (entry.most === undefined || (taken.get(entry) ?? 0) < entry.most));
    if (!rule) continue;
    notice.recall.set(key, { times: times + 1, at: t, hours: state.clock.hours });
    if (def.regard && times === 0 && npc.kind === 'resident') npc.relationships[deed.by] = clamp((npc.relationships[deed.by] ?? 0) + def.regard, -100, 100);
    if (def.dulls && times >= REACT.ignoreAfter) continue;
    const dull = Boolean(def.dulls) && times >= REACT.glanceAfter;
    taken.set(rule, (taken.get(rule) ?? 0) + 1);
    count += 1;
    const response: ResponseId = dull ? 'glance' : rule.do;
    const speaks = !dull && rule.say !== undefined && voices > 0 && (def.grave || t - notice.saidAt > REACT.hush) && (npc.speech === null || def.grave);
    const line = speaks && rule.say ? lineFor(world, npc, rule.say) : null;
    if (line) {
      voices -= 1;
      notice.saidAt = t;
    }
    begin(world, npc, deed, response, line);
  }
  return count;
}

function begin(world: World, npc: AgentState, deed: Deed, response: ResponseId, line: string | null): void {
  const { state } = world;
  release(world, npc);
  const far = clamp(flat(npc.body, deed) / Math.max(1, DEEDS[deed.id].see), 0, 1);
  const at = clock(world) + REACT.delay[0] + (REACT.delay[1] - REACT.delay[0]) * (far * 0.6 + luck(world, npc.id, 1) * 0.4);
  const stays = npc.kind === 'companion' || npc.body.mode !== 'foot' || RESPONSES[response].feet === 'none';
  state.reactions[npc.id] = { deed: deed.id, response, by: deed.by, to: deed.to, at, until: at + RESPONSES[response].seconds, x: deed.x, y: deed.y, z: deed.z, stays, line, begun: false, goal: null, arrived: false };
  // Whatever they were about to call out, this comes first.
  npc.greetReadyAt = Math.max(npc.greetReadyAt, at + RESPONSES[response].seconds + 2);
}

/* ------------------------------ Reacting --------------------------- */

const GASPS: readonly ResponseId[] = ['startle', 'dread', 'flee'];

function voice(world: World, npc: AgentState, response: ResponseId): void {
  const id: VoiceId | null = response === 'laugh' ? (npc.variant === 'fem' ? 'laugh_high' : 'laugh_low') : GASPS.includes(response) ? 'gasp' : null;
  if (id) emit(world, { type: 'react', agentId: npc.id, sound: { voice: id, x: npc.body.x, y: npc.body.y + 1.5, z: npc.body.z } });
}

/** Lets go of a reaction: puts down anything taken up for it, and goes back to what they were doing. */
function release(world: World, npc: AgentState): void {
  const { reactions, combat } = world.state;
  const was = reactions[npc.id];
  if (!was) return;
  delete reactions[npc.id];
  if (was.response === 'guard' && !combat.people[npc.id]?.foe) delete combat.wielding[npc.id];
  if (npc.task.kind === 'react') {
    clearPath(npc);
    resume(world, npc);
  }
}

/** Dry, level and clear, so that a step back is never a step off the pier. */
function footing(world: World, npc: AgentState, x: number, z: number): boolean {
  const height = standingHeight(x, z);
  return Math.abs(height - npc.body.y) < 0.4 && world.state.world.waterLevel - height < 0.4 && getLayout().colliders.clearance(x, z) > MOTOR.radius;
}

/** Somewhere well off from the trouble that can be walked to. */
function refuge(world: World, npc: AgentState, from: { x: number; z: number }): { x: number; z: number } | null {
  const away = bearing(from, npc.body);
  const level = world.state.world.waterLevel;
  for (const metres of REACT.fleeMetres) {
    for (const turn of [0, 0.7, -0.7, 1.4, -1.4]) {
      const at = { x: npc.body.x + Math.sin(away + turn) * metres, z: npc.body.z + Math.cos(away + turn) * metres };
      if (level - standingHeight(at.x, at.z) > 0.2 || getLayout().colliders.clearance(at.x, at.z) < 0.6) continue;
      if (walkTo(npc, at.x, at.z, level)) return at;
    }
  }
  return null;
}

/** A short step whose end is checked first: back from a point, or to the side of a line of travel. */
function shortStep(world: World, npc: AgentState, source: AgentState | undefined, reaction: Reacting): { x: number; z: number } | null {
  const away = bearing(source?.body ?? reaction, npc.body);
  const turns = RESPONSES[reaction.response as ResponseId].feet === 'aside' && source ? [aside(source, npc), -aside(source, npc)] : [0, 0.6, -0.6];
  for (const turn of turns) {
    const at = { x: npc.body.x + Math.sin(away + turn) * REACT.backMetres, z: npc.body.z + Math.cos(away + turn) * REACT.backMetres };
    if (footing(world, npc, at.x, at.z) && footing(world, npc, (at.x + npc.body.x) / 2, (at.z + npc.body.z) / 2)) return at;
  }
  return null;
}

/** A quarter turn, toward whichever side of the runner's line they are already on. */
function aside(runner: AgentState, npc: AgentState): number {
  return angleDelta(Math.atan2(runner.body.vx, runner.body.vz), bearing(runner.body, npc.body)) >= 0 ? 1.4 : -1.4;
}

function setOff(world: World, npc: AgentState, reaction: Reacting): void {
  const { state } = world;
  const { feet, anim } = RESPONSES[reaction.response as ResponseId];
  const source = state.agents[reaction.by];
  if (!world.interrupted.has(npc.id)) world.interrupted.set(npc.id, npc.task);
  clearPath(npc);
  npc.pending = null;
  npc.task = { kind: 'react', until: reaction.until + 60, anim, targetId: null, x: npc.body.x, z: npc.body.z, arrived: true };
  if (reaction.response === 'guard') state.combat.wielding[npc.id] = fighterOf(npc.id).arms[0];
  if (feet === 'flee') reaction.goal = refuge(world, npc, source?.body ?? reaction);
  if (feet === 'back' || feet === 'aside') reaction.goal = shortStep(world, npc, source, reaction);
}

/** Up on their feet again, and a little better for it. Once for each fall. */
function helpUp(world: World, npc: AgentState, player: AgentState): void {
  if (!player.charId) return;
  bumpStat(world.state, player.charId, 'health', REACT.helpHealth);
  bumpStat(world.state, player.charId, 'endurance', REACT.helpEndurance);
  emit(world, { type: 'react', agentId: npc.id, targetId: player.id, for: world.state.other ? player.charId : undefined, proseId: 'toast_helped_up', vars: { who: npc.name } });
}

/** Goes to someone who is down, and kneels by them until they are up. */
function attend(world: World, npc: AgentState, reaction: Reacting, patient: AgentState, dt: number): MoveCommand {
  const { state } = world;
  const gap = distanceTo(npc, patient.body.x, patient.body.z);
  const down = isDown(state, patient.id);
  if (!reaction.arrived && gap > 1.35) {
    if (state.meta.tick % 15 === 0 || !hasPath(npc)) {
      const from = bearing(patient.body, npc.body);
      if (!walkTo(npc, patient.body.x + Math.sin(from) * 1.05, patient.body.z + Math.cos(from) * 1.05, state.world.waterLevel)) reaction.until = Math.min(reaction.until, clock(world) + 2);
    }
    return { ...steerAlongPath(npc, REACT.hurrySpeed, dt), facing: undefined };
  }
  if (!reaction.arrived) {
    reaction.arrived = true;
    clearPath(npc);
    reaction.until = Math.max(reaction.until, clock(world) + 4.5);
  }
  npc.task.anim = down ? 'work' : 'idle';
  if (down) reaction.until = Math.max(reaction.until, clock(world) + 2.6);
  else if (patient.kind === 'player' && reaction.goal === null) {
    // `goal` marks that the help has been given.
    reaction.goal = { x: patient.body.x, z: patient.body.z };
    reaction.until = clock(world) + 2.6;
    helpUp(world, npc, patient);
  } else if (gap > 3) reaction.until = 0;
  return turnTo(npc, bearing(npc.body, patient.body), dt);
}

function turnTo(npc: AgentState, yaw: number, dt: number): MoveCommand {
  npc.body.yaw += clamp(angleDelta(npc.body.yaw, yaw), -6.5 * dt, 6.5 * dt);
  return NO_MOVE;
}

/** How someone who has stopped for a deed moves. Null for everybody else, who are going about their day. */
export function reactionCommand(world: World, npc: AgentState, dt: number): MoveCommand | null {
  const reaction = world.state.reactions[npc.id];
  if (!reaction) return null;
  const t = clock(world);
  if (t < reaction.at) return null;
  if (inFight(world.state, npc.id) || t >= reaction.until) {
    release(world, npc);
    return null;
  }
  const { feet } = RESPONSES[reaction.response as ResponseId];
  if (!reaction.begun) {
    reaction.begun = true;
    if (reaction.line) say(world, npc, reaction.line, {}, 3.4);
    voice(world, npc, reaction.response as ResponseId);
    if (!reaction.stays) setOff(world, npc, reaction);
  }
  if (reaction.stays) return null;
  // Somebody has come to speak with them, and that takes its place.
  if (npc.task.kind !== 'react') {
    release(world, npc);
    return null;
  }
  const source = world.state.agents[reaction.by];
  const toward = bearing(npc.body, source?.body ?? reaction);
  if (feet === 'turn') return turnTo(npc, toward + Math.PI * 0.8, dt);
  if (feet === 'come' && source) return attend(world, npc, reaction, source, dt);
  if (feet === 'tend') {
    const patient = reaction.to ? world.state.agents[reaction.to] : undefined;
    return patient ? attend(world, npc, reaction, patient, dt) : turnTo(npc, toward, dt);
  }
  if (feet === 'flee' && hasPath(npc)) return steerAlongPath(npc, REACT.fleeSpeed, dt);
  if ((feet === 'back' || feet === 'aside') && reaction.goal && !reaction.arrived) {
    const away = distanceTo(npc, reaction.goal.x, reaction.goal.z);
    if (away > 0.12 && t < reaction.at + 1.6) return { ...NO_MOVE, dirX: gap(reaction.goal.x - npc.body.x) / away, dirZ: gap(reaction.goal.z - npc.body.z) / away, speed: REACT.backSpeed, facing: toward };
    reaction.arrived = true;
  }
  return turnTo(npc, toward, dt);
}

/* ------------------------------ Watching --------------------------- */

/** Blood was drawn in this person's town not long ago, and they have not forgiven it. */
export function shuns(state: GameState, npc: AgentState, playerId: string): boolean {
  return (state.flags[`feud_${npc.settlement}`] ?? 0) > state.clock.hours && (npc.relationships[playerId] ?? 0) < REACT.shunBelow;
}

function watchOf(world: World, id: string): Watch {
  const { watches } = world.notice;
  let watch = watches.get(id);
  if (!watch) {
    watch = { strikeAt: -99, swimming: 0, wetUntil: -99, standingBy: null, hops: [], airborne: false, arriving: null };
    watches.set(id, watch);
  }
  return watch;
}

export const deedBy = (id: DeedId, by: AgentState, at: { x: number; y: number; z: number } = by.body, to: string | null = null, only?: Deed['only']): Deed => ({ id, by: by.id, to, x: at.x, y: at.y, z: at.z, only });

/** Called when a player has done something from the wheel. `did` is whether anything came of it. */
export function noteAct(world: World, actor: AgentState, affordanceId: string, target: Target, events: readonly WorldEvent[], did: boolean): void {
  const { state, notice } = world;
  if (actor.kind !== 'player') return;
  const got = events.some(({ type }) => type === 'forage' || type === 'tool');
  const taking = (/^take_|^gather_pen$|^forage$|^cut_fibre$/.test(affordanceId) && got) || (affordanceId === 'board' && events.some(({ type }) => type === 'canoe'));
  if (taking) {
    const town = townAt(target.x, target.z);
    // After the flood the ban is over, and nobody counts baskets. The same rule as in uses.ts.
    if (town && town !== actor.settlement && !state.story && !welcomeIn({ state, actor }, town)) notice.deeds.push(deedBy('theft', actor));
  } else if (did && LABOURS.includes(affordanceId)) notice.deeds.push(deedBy('labour', actor));
  else if (got && MEALS.includes(affordanceId)) notice.deeds.push(deedBy('eat', actor));
  else if (did && affordanceId === 'give' && target.agent) notice.deeds.push(deedBy('gift', actor, actor.body, target.agent.id, (npc) => npc.id !== target.agent?.id));
}

/** What this tick's events say a player did. */
function fromEvents(world: World, player: AgentState, watch: Watch): void {
  const { state, events, notice } = world;
  const mine = events.filter(({ agentId, byId }) => agentId === player.id || byId === player.id);
  const came = mine.find(({ type }) => type === 'landing' || type === 'plunge');
  const harm = mine.reduce((sum, { type, agentId, value }) => sum + (type === 'hurt' && agentId === player.id ? value ?? 0 : 0), 0);
  if (came) {
    const drop = came.value ?? 0;
    const id: DeedId | null = harm >= REACT.crashHarm || isDown(state, player.id) ? 'crash' : harm > 0 ? 'tumble' : drop > REACT.leapDrop ? 'leap' : came.type === 'plunge' ? 'splash' : null;
    if (id) notice.deeds.push(deedBy(id, player));
  }
  let landed = false;
  for (const { type, agentId, targetId, byId, proseId } of mine) {
    if (proseId === 'toast_fight_beaten' && agentId === player.id && !came) notice.deeds.push(deedBy('beaten', player));
    if (type === 'catch') notice.deeds.push(deedBy('catch', player));
    if (byId !== player.id) continue;
    const victim = agentId ? state.agents[agentId] : undefined;
    const animal = targetId ? state.combat.animals[targetId] : undefined;
    landed ||= type === 'hurt';
    if (type === 'hurt' && victim) notice.deeds.push(deedBy('violence', player, victim.body, victim.id));
    if (proseId === 'toast_fight_won' && victim) notice.deeds.push(deedBy('felled', player, victim.body, victim.id));
    if ((proseId === 'toast_hunt_down' || proseId === 'toast_hunt_boto') && animal) notice.deeds.push(deedBy(proseId === 'toast_hunt_boto' ? 'kill_boto' : 'kill', player, animal));
  }
  const move = state.combat.moves[player.id];
  if (move?.kind === 'strike' && move.done && move.at !== watch.strikeAt) {
    watch.strikeAt = move.at;
    const shot = isWeapon(move.weapon) && ['bow', 'spear_thrower', 'blowgun'].includes(move.weapon);
    if (!landed && !shot) notice.deeds.push(deedBy('swing', player));
  }
}

/** Arrows and darts that pass close by someone, or stick in the ground beside them. */
function fromShots(world: World): void {
  const { state, notice } = world;
  const live = new Set(state.combat.shots.map(({ id }) => id));
  for (const id of notice.missed) if (!live.has(id)) notice.missed.delete(id);
  for (const shot of state.combat.shots) {
    const by = state.agents[shot.from];
    if (by?.kind !== 'player' || shot.flown < 1.5 || notice.missed.has(shot.id)) continue;
    const reach = shot.stuck ? 2 : 1;
    const jumped = (npc: AgentState): boolean => flat(npc.body, shot) < reach && Math.abs(shot.y - npc.body.y - 1) < 1.4;
    // One that is about to hit is not a miss, so a flying one counts only once it has gone past.
    const past = (npc: AgentState): boolean => shot.stuck || gap(npc.body.x - shot.x) * shot.vx + gap(npc.body.z - shot.z) * shot.vz < 0;
    const near = Object.values(state.agents).some((npc) => npc.kind === 'resident' && jumped(npc) && past(npc));
    if (near && raise(world, deedBy('near_miss', by, shot, null, (npc) => jumped(npc) && past(npc))) > 0) notice.missed.add(shot.id);
    else if (shot.stuck) notice.missed.add(shot.id);
  }
}

/** Being run at, or run into. Looked at every tick, because a sprinter is past in a moment. */
function fromSpeed(world: World, player: AgentState): void {
  const { body } = player;
  const speed = horizontalSpeed(body);
  if (body.mode !== 'foot' || speed < 2.6) return;
  const ahead = (npc: AgentState): boolean => gap(npc.body.x - body.x) * body.vx + gap(npc.body.z - body.z) * body.vz > 0 && Math.abs(npc.body.y - body.y) < 1.2;
  raise(world, deedBy('bump', player, body, null, (npc) => ahead(npc) && flat(npc.body, body) < 0.74));
  if (speed > MOTOR.runSpeed + 1) raise(world, deedBy('rush', player, body, null, ahead));
}

function fromJumps(world: World, player: AgentState, watch: Watch): void {
  const up = player.body.mode === 'foot' && !player.body.grounded && player.body.vy > 1;
  if (up && !watch.airborne) {
    const t = clock(world);
    watch.hops = [...watch.hops.filter((at) => t - at < 5), t];
    if (watch.hops.length >= 3) {
      watch.hops = [];
      world.notice.deeds.push(deedBy('hop', player));
    }
  }
  if (up) watch.airborne = true;
  else if (player.body.grounded) watch.airborne = false;
}

/** Coming into a town after time away. The hour they were last there is kept with the story, so it outlives a break. */
function fromTravel(world: World, player: AgentState, watch: Watch): void {
  const { state } = world;
  if (!player.charId) return;
  const t = clock(world);
  const town = player.body.mode === 'climb' || player.body.mode === 'swing' ? null : townAt(player.body.x, player.body.z);
  if (town) {
    const key = flagKey(player.charId, `seen_${town}`);
    const last: number | undefined = state.flags[key];
    const home = town === player.settlement;
    const away = last === undefined ? !home : state.clock.hours - last > REACT.awayHours;
    if (away) watch.arriving = { deed: arrivalAt(town, player), until: t + 90 };
    state.flags[key] = state.clock.hours;
  }
  if (!watch.arriving) return;
  // Whoever sees them first. Until somebody does, they have not been met.
  if (!town || t > watch.arriving.until || raise(world, deedBy(watch.arriving.deed, player)) > 0) watch.arriving = null;
}

const arrivalAt = (town: Settlement, player: AgentState): DeedId => (town === player.settlement ? 'arrive_home' : 'arrive_guest');

/** The things about a player that people take in at a look. */
function fromSight(world: World, player: AgentState, watch: Watch, dt: number): void {
  const { state } = world;
  const t = clock(world);
  const { body } = player;
  const quiet = (npc: AgentState): boolean => Math.abs(npc.body.y - body.y) < 1.8;
  if (body.mode === 'swim') watch.swimming += dt;
  else {
    if (watch.swimming > 2.5 && body.mode === 'foot') watch.wetUntil = t + 40;
    watch.swimming = 0;
  }
  if ((body.mode === 'climb' && (body.climb?.height ?? 0) > REACT.climbHeight) || (body.mode === 'swing' && horizontalSpeed(body) > 2)) raise(world, deedBy('climb', player));
  if (Object.values(state.combat.animals).some((animal) => animal.mode === 'charge' && flat(animal, body) < 14)) raise(world, deedBy('beast', player));
  if (isDown(state, player.id)) return;
  raise(world, deedBy('shunned', player, body, null, (npc) => npc.kind === 'resident' && quiet(npc) && shuns(state, npc, player.id)));
  const willing = (npc: AgentState): boolean => quiet(npc) && !shuns(state, npc, player.id);
  const weapon = state.combat.wielding[player.id];
  if (isWeapon(weapon) && weapon !== 'fists') raise(world, deedBy('armed', player, body, null, willing));
  if (player.charId && state.characters[player.charId].stats.health < REACT.woundedBelow) raise(world, deedBy('wounded', player, body, null, willing));
  if (t < watch.wetUntil && body.mode === 'foot') raise(world, deedBy('wet', player, body, null, willing));
  fromStanding(world, player, watch, willing);
  if (body.mode === 'foot') raise(world, deedBy('pass', player, body, null, willing));
}

/** Standing right by somebody and saying nothing. */
function fromStanding(world: World, player: AgentState, watch: Watch, willing: (npc: AgentState) => boolean): void {
  const { state } = world;
  const still = player.body.mode === 'foot' && horizontalSpeed(player.body) < 0.3 && player.task.kind === 'idle' && !player.pending;
  const beside = still ? Object.values(state.agents).find((npc) => npc.kind === 'resident' && willing(npc) && !engaged(world, npc) && !isAsleep(npc) && npc.speech === null && flat(npc.body, player.body) < 1.25) : undefined;
  if (!beside) {
    watch.standingBy = null;
    return;
  }
  if (watch.standingBy?.id !== beside.id) watch.standingBy = { id: beside.id, since: clock(world) };
  if (clock(world) - watch.standingBy.since < REACT.crowdSeconds) return;
  raise(world, deedBy('crowd', player, player.body, null, (npc) => npc.id === beside.id));
  watch.standingBy = null;
}

/* -------------------------------- Step ----------------------------- */

/** Ticks between looks at the slower things. */
const LOOK_EVERY = 6;

/** One tick of noticing. Scenes have their own cast and their own moods, so nobody reacts to anything while one plays. */
export function stepReactions(world: World, dt: number, cinematic: boolean): void {
  const { state, notice } = world;
  if (state.phase !== 'playing' || cinematic) {
    for (const id of Object.keys(state.reactions)) if (state.agents[id]) release(world, state.agents[id]);
    notice.deeds.length = 0;
    return;
  }
  for (const id of Object.keys(state.reactions)) {
    const npc = state.agents[id];
    if (!npc) delete state.reactions[id];
    else if (npc.kind !== 'resident') reactionCommand(world, npc, dt);
  }
  for (const player of Object.values(state.agents)) {
    if (player.kind !== 'player') continue;
    const watch = watchOf(world, player.id);
    fromEvents(world, player, watch);
    fromSpeed(world, player);
    fromJumps(world, player, watch);
    if (state.meta.tick % LOOK_EVERY === 0) {
      fromTravel(world, player, watch);
      fromSight(world, player, watch, dt * LOOK_EVERY);
    }
  }
  if (state.combat.shots.length > 0) fromShots(world);
  for (const deed of notice.deeds) raise(world, deed);
  notice.deeds.length = 0;
}
