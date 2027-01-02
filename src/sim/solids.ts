/* ================================================================== */
/*  What nobody on their feet, swimming or on a tapir passes through,  */
/*  beyond the walls and trunks in colliders.ts: roots, fires, racks,  */
/*  hammocks and stilts, which stay put, and people, animals and       */
/*  canoes, which do not. Nothing here throws anyone about: a body is  */
/*  kept from going further in, and can always get out.                */
/* ================================================================== */

import { gap, WORLD_SIZE, wrap } from '../data/planet';
import { MOTOR } from '../data/rules';
import { mountKind } from './bonds';
import { trunkOf } from './climb';
import type { MotorEnv } from './controller';
import { isDown } from './fighters';
import { getLayout, toWorld, type Layout } from './layout';
import { chance, distance, segmentDistance, type Vec2 } from './math';
import { reposeOf } from './repose';
import { listDecks, deckAt, groundHeight } from './terrain';
import type { AgentState, AnimalRecord, Body, GameState, MoveCommand } from './types';
import { TAPIR } from '../data/steeds';
import { waterOf } from './useObjects';

/** An upright thing with a rounded outline: a line on the ground, how thick it is round that, and from what height to what height it stands. */
export interface Solid {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  r: number;
  low: number;
  high: number;
  /** Way finding goes round it. What is small or easily slipped round is left out. */
  wide?: boolean;
  /** Beside a doorway, or a post in the water. Nobody who follows a path is caught on it: paths do not know of it. */
  jamb?: boolean;
}

/** Metres a second at which someone who is inside something all the same is let out of it. */
const EASE = 1.5;
/** From the soles to the top of the head, standing and swimming. */
const TALL = 1.7;
/** Half the width of a person, as another person feels it. */
const PERSON = 0.33;
/** How fast someone slips round what they have walked into, as a share of their speed. Whoever follows a path does so round anything, and everyone round a stem or a post. */
const SLIP = 0.7;
const SLIM = 0.2;

const spot = (x: number, z: number, r: number, low: number, high: number, wide?: boolean): Solid => ({ ax: x, az: z, bx: x, bz: z, r, low, high, wide });
const line = (a: Vec2, b: Vec2, r: number, low: number, high: number, wide?: boolean): Solid => ({ ax: a.x, az: a.z, bx: b.x, bz: b.z, r, low, high, wide });
/** A line through a point, from `back` metres behind it to `ahead` metres before it. */
const along = ({ x, z }: Vec2, yaw: number, back: number, ahead: number, r: number, low: number, high: number): Solid =>
  line({ x: x - Math.sin(yaw) * back, z: z - Math.cos(yaw) * back }, { x: x + Math.sin(yaw) * ahead, z: z + Math.cos(yaw) * ahead }, r, low, high);

/* --------------------------- What stays put ------------------------ */

/** The plank roots of a kapok, as view/trees.ts draws them (`samauma`), as far out as they are still higher than a step. */
function plankRoots(x: number, z: number, scale: number, yaw: number): Solid[] {
  const ground = groundHeight(x, z);
  return Array.from({ length: 8 }, (_, i) => {
    const angle = (i / 8) * Math.PI * 2 + 0.3;
    const [reach, tall] = [3.4 + chance(i) * 1.6, 4.6 + chance(i * 2) * 2.4];
    const t = 1 - Math.pow(0.3 / tall, 1 / 2.1);
    const sway = Math.sin(t * 3 + angle * 5) * 0.064 * reach * t;
    const out = 0.7 + reach * t;
    const turn = angle - yaw + Math.atan2(sway, out);
    const end = Math.hypot(out, sway) * scale;
    return line({ x, z }, { x: x + Math.cos(turn) * end, z: z + Math.sin(turn) * end }, 0.17 * scale, ground - 1, ground + 2.5, true);
  });
}

/** The smaller stems of an açaí, from `palm` in view/trees.ts. */
const STEMS = [[0.28, -0.2], [-0.22, 0.26]] as const;

function addRoots(layout: Layout, add: (solid: Solid) => void): void {
  layout.trees.forEach(({ species, x, z, scale, yaw }, index) => {
    if (species === 'great_samauma') plankRoots(x, z, 1.68, 0).forEach(add);
    else if (species === 'samauma') plankRoots(x, z, scale, yaw).forEach(add);
    const ground = groundHeight(x, z);
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    if (species === 'acai') for (const [dx, dz] of STEMS) add(spot(x + (dx * c + dz * s) * scale, z + (dz * c - dx * s) * scale, 0.1 * scale, ground - 1, ground + 5));
    const trunk = trunkOf(index);
    if (trunk && trunk.foot > trunk.girth) add(spot(x, z, trunk.foot, ground - 1, ground + (species === 'igapo_tree' ? 1.3 : 0.9) * scale));
  });
}

/** Posts under the decks, as view/decks.ts drives them in. */
function addStilts(add: (solid: Solid) => void): void {
  const places = (from: number, to: number): number[] => {
    const count = Math.max(1, Math.round((to - from) / 4));
    return Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);
  };
  for (const deck of listDecks()) {
    for (const x of places(deck.x0 + 0.25, deck.x1 - 0.25)) {
      for (const z of places(deck.z0 + 0.25, deck.z1 - 0.25)) {
        const [ground, head] = [groundHeight(x, z), deck.y0 + ((deck.y1 - deck.y0) * (z - deck.z0)) / (deck.z1 - deck.z0) - 0.16];
        if (head - ground >= 0.4) add({ ...spot(x, z, 0.13, ground - 1, head), jamb: true });
      }
    }
  }
}

/** Circles and lines in a thing's own space, turned with it as a mesh is. */
function placed({ x, z }: Vec2, yaw: number): (dx: number, dz: number) => Vec2 {
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
  return (dx, dz) => ({ x: x + dx * c + dz * s, z: z - dx * s + dz * c });
}

function addThings(layout: Layout, add: (solid: Solid) => void): void {
  for (const rack of layout.racks) {
    const at = placed(rack, rack.yaw);
    add(line(at(-1.6, 0), at(1.6, 0), 0.14, rack.y, rack.y + 2.2, true));
    for (const end of [-1.6, 1.6]) for (const leg of [-0.5, 0.5]) add(line(at(end, leg), at(end, leg), 0.07, rack.y, rack.y + 2.2, true));
  }
  for (const object of layout.objects) {
    const { x, z, tag } = object;
    const floor = deckAt(x, z) ?? groundHeight(x, z);
    const house = layout.buildings.find(({ id }) => id === tag);
    if (object.type === 'hearth') add(spot(x, z, object.id === 'plaza_fire' ? 0.75 : house ? 0.48 : 0.56, floor, floor + 0.5, true));
    else if (object.type === 'hammock' && house) {
      // It hangs along the house.
      const [dx, dz] = [Math.cos(house.theta) * 0.95, Math.sin(house.theta) * 0.95];
      add(line({ x: x - dx, z: z - dz }, { x: x + dx, z: z + dz }, 0.18, floor + 0.3, floor + 1.2, true));
    } else if (object.type === 'shell_pen') add(spot(x, z, 0.92, floor, floor + 0.9, true));
    else if (object.type === 'fishing_spot') add(spot(x, z, 0.08, floor, floor + 1.5));
    else if (object.type === 'driftwood') add(spot(x, z, 0.6, floor, floor + 0.35, true));
  }
  // Between the posts of a longhouse's doors and the ends of its walls.
  for (const b of layout.buildings) {
    if (b.kind !== 'maloca') continue;
    for (const side of [-1, 1]) {
      for (const end of [-1, 1]) {
        const edge = (lx: number): Vec2 => toWorld(b, end * lx, side * b.halfWidth * Math.sqrt(1 - (lx / b.halfLength) ** 2));
        add({ ...line(edge(1.2), edge(1.95), 0.1, b.floorY - 0.5, b.floorY + 2.6), jamb: true });
      }
    }
  }
}

const CELL = 8;
const AROUND = WORLD_SIZE / CELL;
const keyOf = (cx: number, cz: number): number => (((cx % AROUND) + AROUND) % AROUND) * AROUND + (((cz % AROUND) + AROUND) % AROUND);
/** A little more than the widest body and one tick of its fastest step. */
const MARGIN = 1;

let cells: Map<number, Solid[]> | null = null;

function standing(): Map<number, Solid[]> {
  if (cells) return cells;
  const found = (cells = new Map<number, Solid[]>());
  const add = (solid: Solid): void => {
    const reach = solid.r + MARGIN;
    for (let cx = Math.floor((Math.min(solid.ax, solid.bx) - reach) / CELL); cx <= Math.floor((Math.max(solid.ax, solid.bx) + reach) / CELL); cx += 1) {
      for (let cz = Math.floor((Math.min(solid.az, solid.bz) - reach) / CELL); cz <= Math.floor((Math.max(solid.az, solid.bz) + reach) / CELL); cz += 1) {
        const list = found.get(keyOf(cx, cz));
        if (list) list.push(solid);
        else found.set(keyOf(cx, cz), [solid]);
      }
    }
  };
  const layout = getLayout();
  addRoots(layout, add);
  addStilts(add);
  addThings(layout, add);
  return found;
}

const NONE: readonly Solid[] = [];

/** Everything that stays put within a step of a point. */
export const standingNear = (x: number, z: number): readonly Solid[] => standing().get(keyOf(Math.floor(wrap(x) / CELL), Math.floor(wrap(z) / CELL))) ?? NONE;

/** From a point to the outside of a solid. Less than nothing inside it. */
export function distanceTo(solid: Solid, x: number, z: number): number {
  return segmentDistance(x, z, solid.ax, solid.az, solid.bx, solid.bz).d - solid.r;
}

/** How much further off than usual someone may be from a place to stand, because something solid keeps them from it. */
export const keptOff = (x: number, z: number): number => (standingNear(x, z).some((solid) => !solid.jamb && distanceTo(solid, x, z) < MOTOR.radius) ? 0.3 : 0);

/* ---------------------------- What moves --------------------------- */

/** Behind the middle of each kind of animal, ahead of it and to its sides, and from its own height down and up. Birds, monkeys and the small snakes are not in anyone's way, and a tree boa is out of reach. */
const BUILT: Partial<Record<AnimalRecord['species'], readonly [number, number, number, number, number]>> = {
  jaguar: [0.5, 0.55, 0.22, 0, 0.9],
  tapir: [0.6, 0.85, 0.32, 0, 1.15],
  eagle: [0, 0.1, 0.5, 1.2, 0.7],
  caiman: [1.1, 0.95, 0.3, 0.25, 0.15],
  otter: [0.4, 0.45, 0.16, 0.2, 0.15],
  boto: [0.8, 0.85, 0.25, 0.25, 0.25],
  anaconda: [0, 0, 0.4, 0.1, 0.35],
};

/** In these an animal has someone in its grip, sits on them, or is no longer there. */
const APART: ReadonlySet<AnimalRecord['mode']> = new Set<AnimalRecord['mode']>(['carry', 'perch', 'hold', 'drop', 'gone']);

function animalAt(species: AnimalRecord['species'], at: Vec2 & { y: number; yaw: number }, charging: boolean): Solid | null {
  const built = BUILT[species];
  if (!built) return null;
  const [back, ahead, r, down, up] = built;
  // One that is going for someone comes up close to bite. Only the middle of it is in the way.
  return charging ? spot(at.x, at.z, 0.3, at.y - down, at.y + up) : along(at, at.yaw, back, ahead, r, at.y - down, at.y + up);
}

/** The place someone else takes up, or null when they are in nobody's way: in a canoe, on a trunk or a vine, in bed, in the air. */
function personAt(state: GameState, other: AgentState): Solid | null {
  const { body } = other;
  if (body.mode === 'ride' && body.ride && mountKind(body.ride.mount) === 'tapir') return animalAt('tapir', { ...body, y: body.y - TAPIR.seat }, false);
  if ((body.mode !== 'foot' && body.mode !== 'swim') || body.haul || body.dive || body.leap || other.fall) return null;
  const rest = reposeOf(other);
  if (rest?.kind === 'bed' || rest?.kind === 'hammock') return null;
  if (rest?.kind === 'ground' || isDown(state, other.id)) return along(rest ?? body, (rest ?? body).yaw, 0.7, 0.7, 0.2, body.y, body.y + 0.35);
  return spot(rest?.x ?? body.x, rest?.z ?? body.z, PERSON, body.y, body.y + (rest ? 1 : TALL));
}

const near = (body: Vec2, other: Vec2, within: number): boolean => Math.abs(gap(body.x - other.x)) < within && Math.abs(gap(body.z - other.z)) < within;

/** What the story has had built: the posts and the low back of the shelter, and the wings of the weir. */
function builtNear(state: GameState, body: Vec2, into: Solid[]): void {
  for (const [type, flag] of [['shelter_site', 'story.roof'], ['weir_site', 'story.weir']] as const) {
    if ((state.flags[flag] ?? 0) < 1) continue;
    for (const object of getLayout().objects) {
      if (object.type !== type || !near(body, object, 8)) continue;
      const toward = type === 'weir_site' ? waterOf(object) : { x: object.standX, z: object.standZ };
      const at = placed(object, Math.atan2(toward.x - object.x, toward.z - object.z));
      const ground = groundHeight(object.x, object.z);
      if (type === 'shelter_site') {
        for (const x of [-1.3, 1.3]) into.push(line(at(x, 0.95), at(x, 0.95), 0.06, ground, ground + 2));
        into.push(line(at(-1.3, -1), at(1.3, -1), 0.06, ground, ground + 1.3));
      } else for (const side of [-1, 1]) into.push(line(at(side * 2.4, 1.7), at(side * 0.42, 4.7), 0.06, ground - 2, ground + 0.9));
    }
  }
}

/** Everything in the way of this body, whether it stays put or not. `young` are the stems of young trees, where they are drawn. */
export function solidsNear(state: GameState, body: Body, young?: (x: number, z: number) => readonly Solid[]): readonly Solid[] {
  const agents = Object.values(state.agents);
  const self = agents.find((agent) => agent.body === body);
  // Whoever sits or lies stays where they are.
  if (self && reposeOf(self)) return NONE;
  const found = [...standingNear(body.x, body.z)];
  const playing = self !== undefined && (self.id === state.playerChar || self.id === state.other?.charId);
  for (const canoe of Object.values(state.canoes)) {
    if (!near(body, canoe, 5)) continue;
    const ground = groundHeight(canoe.x, canoe.z);
    // Where it lies or floats: as view/canoe.ts has it.
    const keel = state.world.waterLevel - ground > 0.3 ? state.world.waterLevel - 0.14 : ground - 0.02;
    found.push(along(canoe, canoe.yaw, 2.25, 2.25, 0.45, keel, keel + 0.42));
  }
  builtNear(state, body, found);
  for (const other of agents) {
    // Residents pass each other as they always did: `separate` in world.ts sees to them. Only players stop, and are stopped.
    const plays = other.id === state.playerChar || other.id === state.other?.charId;
    if (other === self || (!playing && !plays) || !near(body, other.body, 4)) continue;
    const solid = personAt(state, other);
    if (solid) found.push(solid);
  }
  if (!playing) return found;
  for (const [id, animal] of Object.entries(state.combat.animals)) {
    if (APART.has(animal.mode) || body.ride?.mount === id || !near(body, animal, 4)) continue;
    const solid = animalAt(animal.species, animal, animal.mode === 'charge');
    if (solid) found.push(solid);
  }
  if (young && self?.id === state.playerChar) found.push(...young(body.x, body.z));
  return found;
}

/* ------------------------------ In the way ------------------------- */

/** The way out of a solid from a point, with length 1. From its very middle, the way back. */
function outOf(solid: Solid, at: Vec2, from: Vec2): Vec2 {
  const { t } = segmentDistance(at.x, at.z, solid.ax, solid.az, solid.bx, solid.bz);
  const [cx, cz] = [solid.ax + (solid.bx - solid.ax) * t, solid.az + (solid.bz - solid.az) * t];
  for (const [dx, dz] of [[gap(at.x - cx), gap(at.z - cz)], [gap(from.x - cx), gap(from.z - cz)]]) {
    const d = Math.hypot(dx, dz);
    if (d > 1e-4) return { x: dx / d, z: dz / d };
  }
  return { x: 1, z: 0 };
}

/** Where a step really ends, among these solids. No step ends deeper inside one than it began, and one that began inside ends a little further out. */
export function keepOut(solids: readonly Solid[], from: Vec2, to: Vec2, radius: number, feet: number, dt: number): Vec2 {
  const room = solids
    .filter(({ low, high }) => feet < high - 0.02 && feet + TALL > low)
    .map((solid) => {
      const before = distanceTo(solid, from.x, from.z) - radius;
      return { solid, before, least: before >= 0 ? 0 : Math.min(0, before + EASE * dt) };
    });
  let at = to;
  for (let pass = 0; pass < 3; pass += 1) {
    for (const { solid, least } of room) {
      const short = least - (distanceTo(solid, at.x, at.z) - radius);
      if (short <= 1e-6) continue;
      const out = outOf(solid, at, from);
      at = { x: at.x + out.x * short, z: at.z + out.z * short };
    }
  }
  // Wedged between two of them: no further.
  return room.some(({ solid, before }) => distanceTo(solid, at.x, at.z) - radius < Math.min(0, before) - 0.004) ? from : at;
}

/** Ends a step of someone on foot or swimming, who was at `from` and has come to where the body is now. Takes away what speed they had into the thing they met. */
export function stopAtSolids(body: Body, from: Vec2, cmd: MoveCommand, env: MotorEnv, dt: number): void {
  const all = env.solids?.(body);
  if (!all?.length) return;
  const solids = cmd.rounds === undefined ? all : all.filter(({ jamb }) => !jamb);
  const to = { x: body.x, z: body.z };
  const settle = (goal: Vec2): Vec2 => {
    const at = keepOut(solids, from, goal, MOTOR.radius, body.y, dt);
    if (at === goal) return at;
    const clear = env.resolve(at.x, at.z, MOTOR.radius, body.y);
    // Not through a wall to get clear of something, nor back into it off the wall.
    return clear.hit && keepOut(solids, from, clear, MOTOR.radius, body.y, dt) !== clear ? from : clear;
  };
  let at = settle(to);
  if (at === to) return;
  const push = { x: gap(at.x - to.x), z: gap(at.z - to.z) };
  const length = Math.hypot(push.x, push.z);
  if (length < 1e-6) return;
  const [nx, nz] = [push.x / length, push.z / length];
  const into = body.vx * nx + body.vz * nz;
  if (into < 0) {
    const speed = Math.hypot(body.vx, body.vz);
    body.vx -= nx * into;
    body.vz -= nz * into;
    const met = solids.find((solid) => distanceTo(solid, at.x, at.z) < MOTOR.radius + 0.02);
    const long = met ? Math.hypot(met.bx - met.ax, met.bz - met.az) : 0;
    if (cmd.rounds || (met && met.r <= SLIM && long === 0)) {
      // Round the nearer end of something long. Else to the side they lean to already, and straight on everyone keeps to the same side, so two who meet pass each other.
      const near = met && long > 0.3 ? segmentDistance(at.x, at.z, met.ax, met.az, met.bx, met.bz).t - 0.5 : 0;
      const lean = met && near ? ((met.bx - met.ax) * -nz + (met.bz - met.az) * nx) * near : cmd.dirX * -nz + cmd.dirZ * nx;
      const side = lean > (near ? 0 : -0.08) ? 1 : -1;
      const slip = SLIP * speed * Math.min(1, -into / Math.max(speed, 1e-5));
      // The other way if that one is shut.
      for (const way of [side, -side]) {
        const aside = settle({ x: at.x - nz * way * slip * dt, z: at.z + nx * way * slip * dt });
        if (distance(aside.x, aside.z, at.x, at.z) < slip * dt * 0.5) continue;
        body.vx -= nz * way * slip;
        body.vz += nx * way * slip;
        at = aside;
        break;
      }
    }
  }
  // A step aside is no way up a bank, nor off a deck.
  if (Math.abs(env.surface(at.x, at.z, body.y) - env.surface(from.x, from.z, body.y)) > MOTOR.stepUp && body.grounded) at = from;
  body.x = at.x;
  body.z = at.z;
}

/* ----------------------------- Giving way -------------------------- */

/** Seconds of walking against someone before they step aside, how fast they do, and how near counts. */
const YIELD = { after: 0.25, speed: 1.1, near: PERSON + MOTOR.radius + 0.08 } as const;
const pressed = new WeakMap<Body, number>();

/** Someone who stands in a player's way steps aside for them, so that nobody is ever shut in behind a person in a doorway. `free` says who can. */
export function giveWay(state: GameState, player: AgentState, cmd: MoveCommand, env: MotorEnv, free: (other: AgentState) => boolean, dt: number): void {
  const { body } = player;
  const push = Math.hypot(cmd.dirX, cmd.dirZ);
  const walks = push > 0.3 && (body.mode === 'foot' || body.mode === 'swim');
  let met = false;
  if (walks) {
    for (const other of Object.values(state.agents)) {
      const { body: theirs } = other;
      if (other === player || Math.abs(theirs.y - body.y) > 1 || !near(body, theirs, 1) || (theirs.mode !== 'foot' && theirs.mode !== 'swim') || theirs.haul || theirs.dive || other.fall) continue;
      const [dx, dz] = [gap(theirs.x - body.x), gap(theirs.z - body.z)];
      const away = Math.hypot(dx, dz);
      const [dirX, dirZ] = [cmd.dirX / push, cmd.dirZ / push];
      if (away > YIELD.near || away < 1e-4 || (dx * dirX + dz * dirZ) / away < 0.5 || reposeOf(other) || isDown(state, other.id) || !free(other)) continue;
      met = true;
      const time = (pressed.get(body) ?? 0) + dt;
      pressed.set(body, time);
      if (time < YIELD.after) continue;
      // To whichever side they are on already, then the other, then backward.
      const side = dirX * dz - dirZ * dx >= 0 ? 1 : -1;
      const step = YIELD.speed * dt;
      const ways = [[dirX * 0.5 - dirZ * side, dirZ * 0.5 + dirX * side], [dirX * 0.5 + dirZ * side, dirZ * 0.5 - dirX * side], [dirX, dirZ]];
      for (const [wx, wz] of ways) {
        const long = Math.hypot(wx, wz);
        const goal = { x: theirs.x + (wx / long) * step, z: theirs.z + (wz / long) * step };
        const to = env.resolve(goal.x, goal.z, MOTOR.radius, theirs.y);
        const clear = keepOut(standingNear(theirs.x, theirs.z), theirs, to, MOTOR.radius, theirs.y, dt);
        const drop = Math.abs(env.surface(clear.x, clear.z, theirs.y) - env.surface(theirs.x, theirs.z, theirs.y));
        if (distance(clear.x, clear.z, theirs.x, theirs.z) < step * 0.5 || drop > 0.3) continue;
        theirs.x = wrap(clear.x);
        theirs.z = wrap(clear.z);
        break;
      }
    }
  }
  if (!met) pressed.delete(body);
}
