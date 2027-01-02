/* ================================================================== */
/*  Going from hearth to hearth. A fire someone has stood at is known  */
/*  to them for good, and from any hearth they can be at one they      */
/*  know. Only the world's own hearths count, not fires set in the     */
/*  forest. The river is the one thing that closes them.               */
/* ================================================================== */

import { SOAKED } from '../data/afloat';
import { HEARTHS } from '../data/hearths';
import { BLUFF, nearestLandmark } from '../data/places';
import { apart, gap, wrap } from '../data/planet';
import { REGIONS } from '../data/regions';
import { registerInteraction, type InteractionContext } from './affordances';
import { foesOf } from './combat';
import { isDown } from './fighters';
import { handAt, handle } from './handling';
import { buildingAt, findObject, getLayout } from './layout';
import { isSeen } from './mapping';
import { clearPath } from './mover';
import { isPassable } from './nav';
import { idleTask, standingHeight } from './state';
import { hunterOf } from './wildlife';
import type { AgentState, GameState, MapRecord, WorldEvent, WorldObject } from './types';
import type { World } from './world';

let every: WorldObject[] | null = null;

export function allHearths(): readonly WorldObject[] {
  every ??= getLayout().objects.filter(({ type }) => type === 'hearth');
  return every;
}

const hearthAt = (id: string | null | undefined): WorldObject | null => {
  const object = id ? findObject(id) : undefined;
  return object?.type === 'hearth' ? object : null;
};

/* ------------------------------ Knowing ---------------------------- */

/** Whether someone stands at a fire: on its own floor, and not with a wall between. Flying over it is not enough. */
function standsAt({ body }: AgentState, hearth: WorldObject): boolean {
  if ((body.mode !== 'foot' && body.mode !== 'ride') || !body.grounded || apart(body, hearth) > HEARTHS.near) return false;
  return Math.abs(body.y - standingHeight(hearth.standX, hearth.standZ)) < HEARTHS.level && buildingAt(body.x, body.z) === buildingAt(hearth.x, hearth.z);
}

/** Remembers the fires a player has come to. */
export function stepHearths(state: GameState, player: AgentState, emit: (event: WorldEvent) => void): void {
  const { hearths } = state.map;
  for (const hearth of allHearths()) {
    if (hearths.includes(hearth.id) || !standsAt(player, hearth)) continue;
    hearths.push(hearth.id);
    const { name, place } = titleOf(hearth);
    emit({ type: 'hearth', targetId: hearth.id, proseId: hearths.length === 1 ? 'hint_hearth_first' : hearths.length === 2 ? 'hint_hearth_second' : 'toast_hearth_known', vars: { hearth: `${name}, ${place}` } });
  }
}

/** For saves from before hearths were remembered: the fires on ground they have seen. */
export function recallHearths(map: MapRecord): string[] {
  return allHearths().filter(({ x, z }) => isSeen(map, x, z)).map(({ id }) => id);
}

/* ------------------------------- Names ----------------------------- */

const WINDS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const TOWNS = { ita_mirim: 'Itá-Mirim', igapo_acu: 'Igapó-Açu' } as const;

/** What to call a hearth, and where it is. The longhouses round the plaza are told apart by the side they stand on. */
export function titleOf(hearth: WorldObject): { name: string; place: string } {
  const region = REGIONS.find((one) => apart(one, hearth) < one.reach);
  const landmark = nearestLandmark(hearth.x, hearth.z).name;
  const place = hearth.settlement ? TOWNS[hearth.settlement] : region?.title ?? landmark[0].toUpperCase() + landmark.slice(1);
  if (!hearth.id.startsWith('maloca_')) return { name: buildingAt(hearth.x, hearth.z) ? 'Longhouse hearth' : hearth.label, place };
  const house = buildingAt(hearth.x, hearth.z) ?? hearth;
  // Eight houses stand between the eight winds, so each is named for the two it lies between.
  const turn = ((Math.atan2(gap(house.x - BLUFF.x), -gap(house.z - BLUFF.z)) * 4) / Math.PI + 8) % 8;
  return { name: `Longhouse, ${WINDS[Math.floor(turn)]} to ${WINDS[(Math.floor(turn) + 1) % 8]}`, place };
}

/* ------------------------------- Going ----------------------------- */

/** Where they come to stand, facing the fire: behind the log to sit on, or to one side of it where there is no room. */
export function arrivalAt({ x, z, standX, standZ }: WorldObject, level: number): { x: number; z: number; yaw: number } {
  const [dx, dz] = [gap(standX - x), gap(standZ - z)];
  const [out, way] = [Math.hypot(dx, dz) + HEARTHS.behind, Math.atan2(dx, dz)];
  const spots = HEARTHS.sides.map((turn) => ({ x: wrap(x + Math.sin(way + turn) * out), z: wrap(z + Math.cos(way + turn) * out), yaw: way + turn + Math.PI }));
  return spots.find((spot) => isPassable(spot.x, spot.z, level, 'foot')) ?? { x: standX, z: standZ, yaw: way + Math.PI };
}

/** Whether the river leaves a hearth alone. Burning or not makes no difference. */
export function isOpen(state: GameState, { standX, standZ, x, z }: WorldObject): boolean {
  return state.world.waterLevel - Math.min(standingHeight(standX, standZ), standingHeight(x, z)) < SOAKED;
}

/** What keeps someone from going, as the id of the words for it. */
function hindrance(state: GameState, actor: AgentState, from: WorldObject | null, to: WorldObject | null): string | null {
  if (!from || !to || from === to || !state.map.hearths.includes(to.id)) return 'toast_hearth_unknown';
  if (actor.body.mode !== 'foot' || !actor.body.grounded) return 'toast_hearth_feet';
  if (isDown(state, actor.id) || foesOf(state).length > 0 || hunterOf(state, actor.charId)) return 'toast_hearth_danger';
  return isOpen(state, to) && isOpen(state, from) ? null : 'toast_hearth_flooded';
}

/** Reaches for the fire. They are gone a moment later, if nothing disturbs them. */
function journey({ state, actor, target, arg, emit }: InteractionContext): void {
  const why = hindrance(state, actor, hearthAt(target.id), hearthAt(arg));
  if (why || !arg) return emit({ type: 'toast', proseId: why ?? 'toast_hearth_unknown' });
  handle(state, actor, 'tend', null, handAt(target, actor), { targetId: target.id });
  actor.task.journey = { to: arg, at: state.clock.seconds + HEARTHS.leaves };
}

/** Takes someone who has reached for the fire to the one they have in mind. Call it as that player. */
export function stepJourney(world: World, player: AgentState, emit: (event: WorldEvent) => void): void {
  const { state } = world;
  const { journey: trip, targetId } = player.task;
  if (!trip || state.clock.seconds < trip.at) return;
  const to = hearthAt(trip.to);
  const why = hindrance(state, player, hearthAt(targetId), to);
  const { body } = player;
  if (why || !to) {
    player.task = idleTask(body.x, body.z);
    return emit({ type: 'toast', proseId: why ?? 'toast_hearth_unknown' });
  }
  const { x, z, yaw } = arrivalAt(to, state.world.waterLevel);
  Object.assign(body, { x, z, y: standingHeight(x, z), vx: 0, vy: 0, vz: 0, grounded: true, yaw });
  player.task = idleTask(x, z);
  player.pending = null;
  clearPath(player);
  state.fishing = null;
  world.travel = null;
  world.dryGround.set(player.id, { x, z });
  // Nobody has walked round the world who went this way.
  world.laps.delete(player.id);
  const { name, place } = titleOf(to);
  emit({ type: 'hearth', agentId: player.id, targetId: to.id, proseId: 'toast_hearth_arrived', vars: { hearth: `${name}, ${place}` } });
}

export function registerHearths(): void {
  registerInteraction('journey', journey);
}
