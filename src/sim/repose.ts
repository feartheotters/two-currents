/* ================================================================== */
/*  Where people sit and lie. Someone who sits takes the seat they are */
/*  at, or the bare ground when there is none. Someone who lies down   */
/*  is on their bed, or on clear ground. `reposeOf` says where the     */
/*  body itself is: the sim keeps them standing beside the bed, so     */
/*  that they never get stuck in it.                                   */
/* ================================================================== */

import { gap } from '../data/planet';
import { BLUFF } from '../data/places';
import type { DecorKind } from './decor';
import { buildingAt, findObject, getLayout } from './layout';
import { angleDelta, clamp, distance } from './math';
import { padUnder } from './pads';
import { idleTask, standingHeight } from './state';
import type { AgentState, GameState, ObjectType, WorldObject } from './types';

export interface Seat {
  /** Middle of the seat, and the height of its top. */
  x: number;
  y: number;
  z: number;
  /** Turn round the vertical, as a mesh's rotation.y. People face square to its length. */
  yaw: number;
  /** Half of the length people can sit along. */
  half: number;
  /** Size of the log, or null for a stool, which is one of the household things. */
  log: number | null;
}

export interface Repose {
  kind: 'seat' | 'floor' | 'ground' | 'bed' | 'hammock';
  /** Under the hips. In a hammock, the floor under its middle. */
  x: number;
  y: number;
  z: number;
  /** The way someone sitting faces, or the way the feet of someone lying point. */
  yaw: number;
}

/** Top of a log seat above the ground at size 1, and of a stool. */
const LOG_TOP = 0.172;
const LOG_LIFT = 0.03;
const STOOL_TOP = 0.245;
/** Someone this near a seat is at it. */
const AT_SEAT = 0.8;
/** Top of the canes of a sleeping platform, with the mat on them, and of a mat on the floor. */
export const PLATFORM_TOP = 0.777;
const MAT_TOP = 0.037;
/** Where the mat lies under the roof of the shelter: this far back from its middle. */
const SHELTER_MAT = 0.2;

const BEDS: ReadonlySet<ObjectType> = new Set<ObjectType>(['hammock', 'platform', 'floor_mat', 'shelter_site']);

let seats: Seat[] | null = null;

/** Every log and stool. The view draws the logs from this list. */
export function getSeats(): readonly Seat[] {
  if (seats) return seats;
  const layout = getLayout();
  const log = (x: number, z: number, yaw: number, size = 1): Seat => ({ x, y: standingHeight(x, z) + LOG_LIFT + LOG_TOP * size, z, yaw, half: 0.4 * size, log: size });
  seats = layout.objects.flatMap((object) => {
    if (object.type === 'hearth') return [log(object.standX, object.standZ, Math.atan2(gap(object.standX - object.x), gap(object.standZ - object.z)))];
    if (object.type === 'workspot' && object.tag === 'sit') return [log(object.standX, object.standZ, object.x)];
    return [];
  });
  // Council seats round the plaza fire.
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2 + 0.4;
    seats.push(log(BLUFF.x + Math.cos(angle) * 5.2, BLUFF.z + Math.sin(angle) * 5.2, -angle + Math.PI / 2, 1.35));
  }
  for (const { kind, x, z, yaw } of layout.decor) if (kind === 'stool') seats.push({ x, y: standingHeight(x, z) + STOOL_TOP, z, yaw, half: 0, log: null });
  return seats;
}

/** The seat someone is at, or null when they would be sitting on nothing. */
export function seatOf({ body, task }: AgentState): Seat | null {
  const target = task.targetId ? findObject(task.targetId) : undefined;
  const at = target?.type === 'seat' ? target : body;
  let best: Seat | null = null;
  let nearest = AT_SEAT;
  for (const seat of getSeats()) {
    const away = distance(seat.x, seat.z, at.x, at.z);
    if (away < nearest && Math.abs(seat.y - body.y) < 0.8) [best, nearest] = [seat, away];
  }
  return best;
}

/** The bed an object is, or null. */
function bedAt(object: WorldObject): Repose | null {
  const { x, z } = object;
  const y = standingHeight(x, z);
  if (object.type === 'hammock') {
    const theta = getLayout().buildings.find(({ id }) => id === object.tag)?.theta ?? 0;
    return { kind: 'hammock', x, y, z, yaw: Math.PI / 2 - theta };
  }
  if (object.type === 'platform') return { kind: 'bed', x, y: y + PLATFORM_TOP, z, yaw: object.yaw + Math.PI / 2 };
  if (object.type === 'floor_mat') return { kind: 'bed', x, y: y + MAT_TOP, z, yaw: object.yaw + Math.PI / 2 };
  if (object.type !== 'shelter_site') return null;
  const open = Math.atan2(gap(object.standX - x), gap(object.standZ - z));
  return { kind: 'bed', x: x - Math.sin(open) * SHELTER_MAT, y: y + MAT_TOP, z: z - Math.cos(open) * SHELTER_MAT, yaw: open + Math.PI / 2 };
}

/** Where someone who is sitting or lying is, or null for anyone else. */
export function reposeOf(agent: AgentState): Repose | null {
  const { body, anim, task } = agent;
  if (body.mode !== 'foot') return null;
  if (anim === 'sitGround') return { kind: 'floor', x: body.x, y: body.y, z: body.z, yaw: body.yaw };
  if (anim === 'sit') {
    const seat = seatOf(agent);
    if (!seat) return { kind: 'floor', x: body.x, y: body.y, z: body.z, yaw: body.yaw };
    const along = { x: Math.cos(seat.yaw), z: -Math.sin(seat.yaw) };
    const slide = clamp(gap(body.x - seat.x) * along.x + gap(body.z - seat.z) * along.z, -seat.half, seat.half);
    // Of the two ways to face, the one they are nearer to already.
    const yaw = Math.abs(angleDelta(body.yaw, seat.yaw)) < Math.PI / 2 ? seat.yaw : seat.yaw + Math.PI;
    return { kind: 'seat', x: seat.x + along.x * slide, y: seat.y, z: seat.z + along.z * slide, yaw };
  }
  if (anim !== 'lie') return null;
  const object = task.targetId ? findObject(task.targetId) : undefined;
  const bed = object && distance(object.x, object.z, body.x, body.z) < 3 ? bedAt(object) : null;
  return bed ?? { kind: 'ground', x: body.x, y: body.y, z: body.z, yaw: body.yaw };
}

/* ---------------------------- Finding a bed ------------------------- */

/** Someone else is lying there. */
export function bedTaken(state: GameState, bedId: string, by: AgentState): boolean {
  return BEDS.has(findObject(bedId)?.type ?? 'npc') && Object.values(state.agents).some(({ id, task }) => id !== by.id && task.targetId === bedId && task.anim === 'lie' && task.arrived);
}

/** Where a resident sleeps tonight: their own hammock, or the platform in the same house if someone is in it. Null is the floor. */
export function freeBed(state: GameState, sleeper: AgentState): WorldObject | null {
  const own = findObject(sleeper.homeId) ?? null;
  // Someone on their way to a bed has it too, or two people would set out for the same one.
  const free = (bed: WorldObject) => !Object.values(state.agents).some(({ id, task }) => id !== sleeper.id && task.targetId === bed.id && task.anim === 'lie');
  if (!own || free(own)) return own;
  const house = buildingAt(own.x, own.z);
  return getLayout().objects.find((object) => object.type === 'platform' && house !== null && buildingAt(object.x, object.z) === house && free(object)) ?? null;
}

/** Low things that nobody bumps into, but nobody lies on either. */
const LOW: ReadonlySet<DecorKind> = new Set<DecorKind>(['stool', 'cook_set', 'trade_mat', 'drying_mat', 'kiln']);
/** Points down a lying body, from the hips. */
const LENGTH = [0, -0.45, 0.45, -0.85, 0.85] as const;
/** Two people side by side, not on top of each other. */
const APART = 0.62;

interface Spot {
  x: number;
  z: number;
  yaw: number;
}

/** Clear, dry, fairly level ground to lie on, as near as can be, with nothing in the way there. Null when there is none. */
export function groundBed(state: GameState, agent: AgentState): Spot | null {
  const { colliders, decor, objects } = getLayout();
  const { body } = agent;
  const within = <T extends { x: number; z: number }>(things: readonly T[]) => things.filter(({ x, z }) => distance(x, z, body.x, body.z) < 5);
  const avoid = [
    ...within(getSeats()).flatMap(({ x, z, yaw, half }) => [-1, 0, 1].map((k) => ({ x: x + Math.cos(yaw) * half * 1.5 * k, z: z - Math.sin(yaw) * half * 1.5 * k, gap: 0.6 }))),
    ...within(objects.filter(({ type }) => type === 'hearth')).map(({ x, z }) => ({ x, z, gap: 0.9 })),
    ...within(decor.filter(({ kind }) => LOW.has(kind))).map(({ x, z }) => ({ x, z, gap: 0.75 })),
    ...Object.values(state.agents).filter(({ id }) => id !== agent.id).flatMap((other) => {
      const at = reposeOf(other) ?? { kind: 'floor', x: other.body.x, z: other.body.z, yaw: 0 };
      const flat = at.kind === 'ground' || at.kind === 'bed';
      return within((flat ? LENGTH : [0]).map((k) => ({ x: at.x + Math.sin(at.yaw) * k, z: at.z + Math.cos(at.yaw) * k, gap: APART })));
    }),
  ];
  const level = state.world.waterLevel;
  const free = (x: number, z: number, height: number, slope: number): boolean => {
    const ground = standingHeight(x, z);
    return Math.abs(ground - height) < slope && level - ground < -0.02 && colliders.clearance(x, z) > 0.3 && avoid.every((thing) => distance(thing.x, thing.z, x, z) > thing.gap);
  };
  for (const reach of [0, 0.6, 1.1, 1.6, 2.1, 2.6]) {
    for (let turn = 0; turn < (reach ? 10 : 1); turn += 1) {
      const angle = body.yaw + (turn / 10) * Math.PI * 2;
      const [x, z] = [body.x + Math.sin(angle) * reach, body.z + Math.cos(angle) * reach];
      const height = standingHeight(x, z);
      if (Math.abs(height - body.y) > 0.4 || colliders.clearance(x, z) < 0.36) continue;
      // Not through a wall.
      if (Array.from({ length: Math.floor(reach / 0.2) }, (_, i) => (i + 1) * 0.2).some((d) => colliders.clearance(body.x + Math.sin(angle) * d, body.z + Math.cos(angle) * d) < 0.1)) continue;
      for (let k = 0; k < 8; k += 1) {
        const yaw = body.yaw + (k / 8) * Math.PI * 2;
        if (LENGTH.every((d) => free(x + Math.sin(yaw) * d, z + Math.cos(yaw) * d, height, 0.05 + Math.abs(d) * 0.35))) return { x, z, yaw };
      }
    }
  }
  return null;
}

/** Puts someone down on the nearest clear ground. Where there is none, they lie where they are. */
export function layOnGround(state: GameState, agent: AgentState): void {
  if (padUnder(agent.body, state.world.waterLevel)) return;
  const spot = groundBed(state, agent);
  if (!spot) return;
  Object.assign(agent.body, { x: spot.x, z: spot.z, y: standingHeight(spot.x, spot.z), yaw: spot.yaw });
  agent.task = { ...agent.task, x: spot.x, z: spot.z };
}

/** Lies down at once: on the bed with this id, or on the ground. */
export function lieDown(state: GameState, agent: AgentState, kind: 'rest' | 'wait', until: number, targetId: string | null = null): void {
  agent.task = { ...idleTask(agent.body.x, agent.body.z), kind, anim: 'lie', until, targetId };
  if (!BEDS.has(findObject(targetId ?? '')?.type ?? 'npc')) layOnGround(state, agent);
}
