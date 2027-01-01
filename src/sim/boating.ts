/* ================================================================== */
/*  Canoes: how a heavy hull gathers way, runs on, turns and touches   */
/*  the bank; the strokes that drive it; and getting in and out of it  */
/*  over the side, the bow, or down a ladder. Only the motor and the   */
/*  world call this. Numbers: BOAT in data/rules.ts.                   */
/* ================================================================== */

import { gap, nearTo } from '../data/planet';
import { BOAT, MOTOR } from '../data/rules';
import type { MotorEnv } from './controller';
import { getLayout, mooringAt, type LadderDef } from './layout';
import { angleDelta, clamp, distance, lerp, smoothstep, yawOf } from './math';
import { deckAt, groundHeight } from './terrain';
import type { Ashore, Boating, BoatStep, Body, GameState, MoveCommand } from './types';

/* ------------------------------ The hull --------------------------- */

/** The inside of a canoe, in metres from the middle of the hull and from the water. The view builds it to these. */
export const HULL = {
  half: 2.75,
  /** The keel is this far under the water. */
  sunk: 0.14,
  floor: -0.06,
  gunwale: 0.28,
  /** Top of a seat, and how far ahead of the middle the paddler and a passenger sit. */
  seat: 0.21,
  stern: -1.25,
  bow: 0.95,
} as const;

/** Half the width at `u`, -1 (stern) to 1 (bow). */
export function beamAt(u: number): number {
  return 0.42 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), 2.7)), 0.62) + 0.03;
}

interface Place {
  x: number;
  z: number;
  yaw: number;
}

/** A point given as metres to the left of the middle of the hull and ahead of it. */
export function onHull({ x, z, yaw }: Place, left: number, ahead: number): { x: number; z: number } {
  const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
  return { x: x + c * left + s * ahead, z: z - s * left + c * ahead };
}

/** Whether a point is over the hull of a canoe, or within a hand's width of it. */
export function overHull(place: Place, x: number, z: number): boolean {
  const [dx, dz] = [gap(x - place.x), gap(z - place.z)];
  const [s, c] = [Math.sin(place.yaw), Math.cos(place.yaw)];
  return Math.abs(dx * s + dz * c) < HULL.half + 0.3 && Math.abs(dx * c - dz * s) < 0.75;
}

export function newBoating(): Boating {
  return { seat: 'stern', stroke: 'rest', side: 1, phase: 0, sweep: 0, count: 0, spin: 0, step: null, ashore: null };
}

/** Speed ahead, or astern if negative. */
export function wayOn(body: Body): number {
  return body.vx * Math.sin(body.yaw) + body.vz * Math.cos(body.yaw);
}

const drag = (speed: number): number => speed * (BOAT.drag + BOAT.dragSquare * Math.abs(speed));

/** How hard the blade is pushing at a moment of a stroke. The average over the whole stroke is 1. */
export function pushAt(phase: number): number {
  return phase > 0 && phase < 0.5 ? 4 * Math.sin(phase * 2 * Math.PI) ** 2 : 0;
}

/* ----------------------------- The strokes ------------------------- */

/** Works the paddle: picks the side at the start of each stroke, and changes over when the turn asks for it. */
function stepStroke(boat: Boating, want: boolean, back: boolean, turn: number, effort: number, dt: number): void {
  // Pushing on the left swings the bow to the right. Holding water on the left swings it to the left.
  const outside: 1 | -1 = (turn > 0) === back ? 1 : -1;
  const turning = Math.abs(turn) > BOAT.sweepFrom / 0.55;
  const begin = (side: 1 | -1, crossed: boolean): void => {
    boat.phase = crossed ? -BOAT.cross : 0;
    boat.count = side === boat.side && !crossed ? boat.count + 1 : 1;
    boat.side = side;
    boat.stroke = back ? 'back' : 'drive';
    boat.sweep = back ? 0 : Math.min(1, Math.abs(turn));
  };
  const next = (): 1 | -1 => (turning ? outside : boat.count >= BOAT.each && !back ? (-boat.side as 1 | -1) : boat.side);
  if (boat.stroke === 'rest') {
    if (want) begin(next(), next() !== boat.side);
    return;
  }
  boat.phase += dt / lerp(BOAT.stroke[0], BOAT.stroke[1], effort);
  // Nobody finishes a stroke that pushes the wrong way.
  const wrong = want && boat.phase > 0.15 && ((Math.abs(turn) > 0.5 && boat.side !== outside) || back !== (boat.stroke === 'back'));
  if (wrong) begin(turning ? outside : boat.side, turning && boat.side !== outside);
  else if (boat.phase >= 1) {
    if (want) begin(next(), next() !== boat.side);
    else Object.assign(boat, { stroke: 'rest', phase: 0, sweep: 0 });
  }
}

/* ------------------------------- Moving ---------------------------- */

/** Points along the hull that must stay clear of trees and the bottom: metres ahead, radius, depth needed. */
const PROBES = [[0, 0.5, MOTOR.canoeDraft], [1.75, 0.4, 0.12], [-1.75, 0.4, 0.12]] as const;
/** A deck lower than this over the water cannot be passed under. */
const HEADROOM = 1.25;

/** Moves the hull, sliding along banks and turning off whatever it touches. */
function shift(body: Body, boat: Boating, env: MotorEnv, dt: number): void {
  const level = env.waterLevel;
  const covered = (x: number, z: number): boolean => env.surface(x, z, level + HEADROOM) > env.ground(x, z) + 0.05;
  const open = (dx: number, dz: number): boolean =>
    PROBES.every(([ahead, , need]) => {
      const at = onHull(body, 0, ahead);
      const [was, is] = [level - env.ground(at.x, at.z), level - env.ground(at.x + dx, at.z + dz)];
      // Already aground, it can still be worked off toward deeper water.
      return (is >= need || is > was) && (!covered(at.x + dx, at.z + dz) || covered(at.x, at.z));
    });
  const [dx, dz] = [body.vx * dt, body.vz * dt];
  const way = ([[dx, dz], [dx, 0], [0, dz]] as const).find(([x, z]) => Math.hypot(x, z) > 1e-7 && open(x, z));
  if (way) {
    body.x = body.x + way[0];
    body.z = body.z + way[1];
  }
  if (!way || way[0] !== dx || way[1] !== dz) {
    // The bank takes the way off her quickly, but not at once.
    const left = Math.exp(-5 * dt);
    body.vx *= left;
    body.vz *= left;
  }
  for (const [ahead, radius] of PROBES) {
    const at = onHull(body, 0, ahead);
    const { x, z, hit } = env.resolve(at.x, at.z, radius, env.waterLevel - 0.6);
    if (!hit) continue;
    const [px, pz] = [x - at.x, z - at.z];
    const push = Math.hypot(px, pz);
    if (push < 1e-6) continue;
    if (open(px, pz)) {
      body.x += px;
      body.z += pz;
    }
    const [nx, nz] = [px / push, pz / push];
    const into = body.vx * nx + body.vz * nz;
    if (into >= 0) continue;
    body.vx -= nx * into;
    body.vz -= nz * into;
    // Hit near one end, she swings round it.
    boat.spin += clamp(ahead * (nx * Math.cos(body.yaw) - nz * Math.sin(body.yaw)) * -into * 0.25, -0.5, 0.5);
  }
}

/** Advances a canoe and whoever is in it by one tick. */
export function stepCanoe(body: Body, asked: MoveCommand, env: MotorEnv, dt: number): void {
  const boat = (body.boat ??= newBoating());
  body.y = env.waterLevel + 0.08;
  body.vy = 0;
  body.grounded = true;
  if (boat.step) return stepOver(body, boat, boat.step, env, dt);
  if (boat.ashore && comeIn(body, boat, boat.ashore, env, dt)) return;
  const cmd = boat.ashore ? towardShore(body, boat.ashore, env.waterLevel) : asked;

  const amount = clamp(Math.hypot(cmd.dirX, cmd.dirZ), 0, 1);
  const want = amount > 0.05;
  const top = (cmd.sprint ? MOTOR.canoeSpeed : MOTOR.canoeCruise) * (cmd.boost ?? 1);
  const off = want ? angleDelta(body.yaw, yawOf(cmd.dirX, cmd.dirZ)) : 0;
  const [s, c] = [Math.sin(body.yaw), Math.cos(body.yaw)];
  let ahead = body.vx * s + body.vz * c;
  let aside = body.vx * c - body.vz * s;

  // The paddler looks a moment ahead, and stops pushing the bow round before it gets there.
  const turn = want ? clamp((off - boat.spin * 0.6) / 0.55, -1, 1) : 0;
  const wanted = want ? amount * top * Math.max(0.12, Math.cos(off)) : 0;
  const back = (want || cmd.hold === true) && ahead > 0.7 && (Math.abs(off) > 2 || (cmd.hold === true && ahead > wanted + 0.35));
  const effort = clamp(wanted / MOTOR.canoeSpeed, Math.abs(turn) * 0.5, 1);
  stepStroke(boat, want || back, back, turn, effort, dt);

  const working = boat.stroke !== 'rest' && (want || back);
  // Part of the push is spread out, so that the boat surges with each stroke but does not jerk.
  const pulse = working ? 0.35 * (Math.abs(ahead) > 0.15 ? 1 : 0) + 0.65 * pushAt(boat.phase) : 0;
  if (boat.stroke === 'back') ahead -= BOAT.backPush * pulse * dt;
  else if (ahead < wanted + 0.2) ahead += (drag(wanted) + clamp(wanted - ahead, 0, 1.6) * 0.14) * pulse * dt;
  ahead -= drag(ahead) * dt;
  // Below the speed for backing water, the blade is simply held in it.
  if (cmd.hold && !back && ahead > wanted) ahead -= (ahead - wanted) * 0.7 * dt;
  aside *= Math.exp(-BOAT.sideDrag * dt);

  // On the wrong side for the turn, only the end of the stroke can steer.
  const helps = turn === 0 || (Math.sign(turn) === -boat.side) !== (boat.stroke === 'back');
  boat.spin += (turn * (helps ? 1 : 0.4) * BOAT.spinPush - boat.side * (boat.stroke === 'drive' ? BOAT.sway : 0)) * pulse * dt;
  boat.spin *= Math.exp(-BOAT.spinDrag * dt);
  body.vx = ahead * s + aside * c;
  body.vz = ahead * c - aside * s;
  if (!working && Math.hypot(ahead, aside) < 0.03) [body.vx, body.vz] = [0, 0];
  body.yaw = angleDelta(0, body.yaw + boat.spin * dt);
  shift(body, boat, env, dt);
}

/* ------------------------- Where one can step out ------------------ */

export interface Spot {
  x: number;
  y: number;
  z: number;
  along: number;
  side: 1 | -1 | 0;
}

/** Height one stands at beside a canoe, or null where the water is too deep or the deck too high to step to. */
function footing(x: number, z: number, level: number): number | null {
  const ground = groundHeight(x, z);
  const deck = deckAt(x, z);
  if (deck !== null && deck > ground) return deck > level - 0.3 && deck < level + 0.95 ? deck : null;
  if (level - ground > MOTOR.wadeDepth || ground > level + 0.9) return null;
  return getLayout().colliders.clearance(x, z) > 0.3 ? ground : null;
}

/** The best place within a step of the hull, from a seat at `from` metres ahead of the middle. `near` counts closeness to someone waiting to get in. Whoever sits in the bow keeps clear of the paddler. */
export function spotBeside(place: Place, level: number, from: number, near: { x: number; z: number } | null = null): Spot | null {
  let best: Spot | null = null;
  let least = Infinity;
  const look = (side: Spot['side'], along: number, left: number, ahead: number): void => {
    const at = onHull(place, left, ahead);
    const y = footing(at.x, at.z, level);
    if (y === null) return;
    const cost = Math.max(0, level - y - 0.1) * 1.6 + Math.max(0, y - level) * 0.6 + Math.abs(along - from) * 0.22 + (side === 0 ? 0.25 : 0) + (near ? distance(near.x, near.z, at.x, at.z) * 0.5 : 0);
    if (cost >= least) return;
    least = cost;
    best = { ...at, y, along, side };
  };
  for (let along = from > 0 ? -0.375 : -1.5; along <= 1.51; along += 0.375) for (const side of [1, -1] as const) look(side, along, side * BOAT.reach, along);
  look(0, 2.05, 0, HULL.half + 0.4);
  return best;
}

/** Whether another canoe lies at the foot of a ladder. */
function taken(state: GameState, ladder: number, canoeId: string | null): boolean {
  const spot = mooringAt(getLayout().ladders[ladder], 0);
  return Object.entries(state.canoes).some(([id, canoe]) => id !== canoeId && distance(canoe.x, canoe.z, spot.x, spot.z) < 3);
}

/** Heads for the nearest bank or ladder, to step out there. False if there is none near. */
export function makeForShore(state: GameState, body: Body, within: number = BOAT.shore): boolean {
  const boat = (body.boat ??= newBoating());
  if (boat.step || boat.ashore) return true;
  const level = state.world.waterLevel;
  let best: Ashore | null = null;
  let least = within;
  if (spotBeside(body, level, HULL.stern)) best = { x: body.x, z: body.z, ladder: null, left: 6, dock: null };
  else {
    for (let ring = 2; ring <= within && ring <= least; ring += 1) {
      for (let i = 0; i < ring * 6; i += 1) {
        const a = (i / (ring * 6)) * Math.PI * 2;
        const at = { x: body.x + Math.cos(a) * ring, z: body.z + Math.sin(a) * ring };
        // The bow comes to rest a little before it.
        if (footing(at.x, at.z, level) === null || ring >= least) continue;
        least = ring;
        best = { ...at, ladder: null, left: 14, dock: null };
      }
    }
    getLayout().ladders.forEach((ladder, i) => {
      if (ladder.top < level + 0.95) return;
      const berth = mooringAt(ladder, body.yaw);
      const away = distance(berth.x, berth.z, body.x, body.z);
      if (away > Math.min(within, least + 4) || taken(state, i, body.canoeId)) return;
      least = Math.max(0, away - 4);
      best = { x: berth.x, z: berth.z, ladder: i, left: 18, dock: null };
    });
  }
  boat.ashore = best;
  return best !== null;
}

function towardShore(body: Body, ashore: Ashore, level: number): MoveCommand {
  const [dx, dz] = [gap(ashore.x - body.x), gap(ashore.z - body.z)];
  const left = Math.hypot(dx, dz);
  const here = ashore.ladder === null && spotBeside(body, level, HULL.stern) !== null;
  const amount = here || left < 0.3 ? 0 : clamp(left / 14, 0.32, 0.6);
  return { dirX: (dx / Math.max(left, 1e-5)) * amount, dirZ: (dz / Math.max(left, 1e-5)) * amount, sprint: false, jump: false, jumpHeld: false, speed: 0, hold: true };
}

/** Coming in to land. Once slow enough beside a place to stand, it becomes a step out. True while it moves the boat itself. */
function comeIn(body: Body, boat: Boating, ashore: Ashore, env: MotorEnv, dt: number): boolean {
  ashore.left -= dt;
  if (ashore.left <= 0) {
    boat.ashore = null;
    return false;
  }
  const speed = Math.hypot(body.vx, body.vz);
  if (ashore.ladder === null) {
    const spot = speed < BOAT.still ? spotBeside(body, env.waterLevel, HULL.stern) : null;
    if (!spot) return false;
    begin(body, boat, { way: 'out', t: 0, ...spot, yaw: facingAt('out', spot.side, body.yaw), by: 'step' });
    return true;
  }
  const ladder = getLayout().ladders[ashore.ladder];
  const berth = mooringAt(ladder, body.yaw);
  if (!ashore.dock) {
    if (distance(berth.x, berth.z, body.x, body.z) > 2.4 || speed > 1.3) return false;
    ashore.dock = { x: body.x, z: body.z, yaw: body.yaw, share: 0 };
  }
  // The last of the way is lost against the deck, with a hand on the ladder.
  const { dock } = ashore;
  dock.share = Math.min(1, dock.share + dt / 2.4);
  glide(body, dock, mooringAt(ladder, dock.yaw), smoothstep(0, 1, dock.share));
  Object.assign(boat, { stroke: 'rest', phase: 0, spin: 0 });
  if (dock.share < 1) return true;
  begin(body, boat, upLadder(body, ladder));
  return true;
}

/** A passenger steps out by themselves, once the boat has stopped somewhere they can. */
export function getOut(state: GameState, body: Body): boolean {
  const { boat } = body;
  if (!boat || boat.step) return true;
  const level = state.world.waterLevel;
  const ladder = getLayout().ladders.find((one) => {
    const berth = mooringAt(one, body.yaw);
    return one.top > level + 0.95 && distance(berth.x, berth.z, body.x, body.z) < 0.3;
  });
  const spot = ladder ? null : spotBeside(body, level, HULL[boat.seat]);
  if (ladder) begin(body, boat, upLadder(body, ladder));
  else if (spot) begin(body, boat, { way: 'out', t: 0, ...spot, yaw: facingAt('out', spot.side, body.yaw), by: 'step' });
  return boat.step !== null;
}

function glide(body: Body, from: Place, to: Place, share: number): void {
  body.x = lerp(from.x, to.x, share);
  body.z = lerp(from.z, to.z, share);
  body.yaw = angleDelta(0, from.yaw + angleDelta(from.yaw, to.yaw) * share);
  body.vx = 0;
  body.vz = 0;
}

/* ------------------------- Getting in and out ---------------------- */

/** How far from the edge of the deck they stand before and after the ladder. */
const STAND_BACK = 0.4;
/** The rungs are this far outside the edge, and the climber's hips this much further. */
export const LADDER = { off: 0.16, hips: 0.3, apart: 0.3, half: 0.2 } as const;

function ladderSide(place: Place, ladder: { x: number; z: number }): { along: number; side: 1 | -1 } {
  const [dx, dz] = [ladder.x - place.x, ladder.z - place.z];
  const [s, c] = [Math.sin(place.yaw), Math.cos(place.yaw)];
  return { along: dx * s + dz * c, side: dx * c - dz * s > 0 ? 1 : -1 };
}

function upLadder(place: Place, ladder: LadderDef): BoatStep {
  return { way: 'out', t: 0, x: ladder.x - ladder.outX * STAND_BACK, y: ladder.top, z: ladder.z - ladder.outZ * STAND_BACK, yaw: yawOf(-ladder.outX, -ladder.outZ), ...ladderSide(place, ladder), by: 'ladder' };
}

/** The way someone faces as they cross the side: half toward where they are going. */
export function facingAt(way: BoatStep['way'], side: Spot['side'], yaw: number): number {
  if (side === 0) return way === 'in' ? yaw + Math.PI : yaw;
  return yaw + (way === 'in' ? -side : side) * 0.95;
}

function begin(body: Body, boat: Boating, step: BoatStep): void {
  Object.assign(boat, { step, ashore: null, stroke: 'rest', phase: 0, sweep: 0, spin: 0, count: 0 });
  body.vx = 0;
  body.vz = 0;
}

/** Seconds each part takes, in the order of getting in: down to the hull, over the side, along it, onto the seat. */
export function partsOf(step: BoatStep, seat: number, level: number): { down: number; over: number; along: number; sit: number } {
  const down = step.by === 'ladder' ? 1 + Math.max(0, step.y - level) / 1.35 : 0.45;
  return { down, over: step.by === 'water' ? 2.1 : 1.5, along: Math.max(0, Math.abs(step.along - seat) - 0.35) / 0.75, sit: 1.1 };
}

export function stepSeconds(step: BoatStep, seat: number, level: number): number {
  const { down, over, along, sit } = partsOf(step, seat, level);
  return down + over + along + sit;
}

function stepOver(body: Body, boat: Boating, step: BoatStep, env: MotorEnv, dt: number): void {
  step.t += dt;
  body.vx = 0;
  body.vz = 0;
  const seat = HULL[boat.seat];
  if (step.from && step.dock) {
    const { down } = partsOf(step, seat, env.waterLevel);
    glide(body, step.from, step.dock, smoothstep(0, 1, step.t / down));
  }
  if (step.t < stepSeconds(step, seat, env.waterLevel)) return;
  if (step.way === 'in') {
    boat.step = null;
    return;
  }
  Object.assign(body, { mode: 'foot', canoeId: null, boat: null, x: step.x, y: step.y, z: step.z, yaw: step.yaw, airTime: 0, peak: step.y });
}

/** How near a moored canoe has to be to its ladder to be drawn in to it. */
const DRAWN_IN = 5.5;

export interface Boarding {
  by: BoatStep['by'];
  /** Where to be before getting in. */
  x: number;
  z: number;
  spot: Spot;
  ladder: number | null;
}

/** The ways into a canoe for someone at `from`, the likeliest first. */
export function boardings(state: GameState, canoe: Place, from: { x: number; y: number; z: number }, seat: Boating['seat'] = 'stern'): Boarding[] {
  const level = state.world.waterLevel;
  const found: Boarding[] = [];
  getLayout().ladders.forEach((ladder, i) => {
    const berth = mooringAt(ladder, canoe.yaw);
    if (ladder.top < level + 0.95 || distance(berth.x, berth.z, canoe.x, canoe.z) > DRAWN_IN) return;
    const at = { x: ladder.x - ladder.outX * STAND_BACK, z: ladder.z - ladder.outZ * STAND_BACK };
    found.push({ by: 'ladder', ...at, spot: { ...at, y: ladder.top, ...ladderSide(berth, ladder) }, ladder: i });
  });
  const spot = spotBeside(canoe, level, HULL[seat], from);
  if (spot) found.push({ by: 'step', x: spot.x, z: spot.z, spot, ladder: null });
  const along = seat === 'bow' ? 0.6 : -0.6;
  const left = onHull(canoe, 1, along);
  const right = onHull(canoe, -1, along);
  const side = distance(left.x, left.z, from.x, from.z) <= distance(right.x, right.z, from.x, from.z) ? 1 : -1;
  const at = side === 1 ? left : right;
  found.push({ by: 'water', ...at, spot: { ...at, y: level - MOTOR.swimSubmerge, along, side }, ladder: null });
  // Someone already in the water does not climb up on the deck to come down again.
  return from.y < level - 0.3 ? found.sort((a, b) => Number(a.by === 'ladder') - Number(b.by === 'ladder')) : found;
}

/** Puts someone at the start of getting into a canoe. */
export function getIn(state: GameState, body: Body, canoeId: string, seat: Boating['seat'] = 'stern'): void {
  const canoe = state.canoes[canoeId];
  if (!canoe) return;
  const level = state.world.waterLevel;
  const here = { x: body.x, y: body.y, z: body.z };
  const place = { x: canoe.x, z: canoe.z, yaw: canoe.yaw };
  const ways = boardings(state, place, here, seat);
  const away = (way: Boarding): number => distance(way.x, way.z, here.x, here.z) + Math.abs(way.spot.y - here.y);
  const way = ways.reduce((a, b) => (away(b) < away(a) - 0.2 ? b : a));
  const boat = { ...newBoating(), seat };
  const ladder = way.ladder === null ? null : getLayout().ladders[way.ladder];
  const near = away(way) < 2.5;
  const step: BoatStep = { way: 'in', t: 0, x: near ? here.x : way.x, y: near ? here.y : way.spot.y, z: near ? here.z : way.z, yaw: body.yaw, along: way.spot.along, side: way.spot.side, by: way.by };
  if (ladder && seat === 'stern') Object.assign(step, { from: place, dock: mooringAt(ladder, canoe.yaw) });
  begin(body, boat, step);
  Object.assign(body, { mode: 'canoe', canoeId, boat, x: canoe.x, y: level + 0.08, z: canoe.z, yaw: canoe.yaw });
}

/** Whether anyone else is still climbing in or out: nobody paddles off under them. */
export function crewStepping(state: GameState, id: string, body: Body): boolean {
  return Object.values(state.agents).some((other) => other.id !== id && other.body.canoeId === body.canoeId && Boolean(other.body.boat?.step));
}

/* ------------------------- Where a rider is ------------------------ */

export interface Standing {
  /** Under the feet, or where the feet would be for someone sitting. */
  x: number;
  y: number;
  z: number;
}

/** How far through getting in someone is, part by part, each 0 to 1. Getting out runs the same way backward. */
export function progress(step: BoatStep, seat: number, level: number): { down: number; over: number; along: number; sit: number } {
  const parts = partsOf(step, seat, level);
  const total = parts.down + parts.over + parts.along + parts.sit;
  let t = step.way === 'in' ? step.t : total - step.t;
  const share = (seconds: number): number => {
    const done = seconds <= 0 ? 1 : clamp(t / seconds, 0, 1);
    t -= seconds;
    return done;
  };
  return { down: share(parts.down), over: share(parts.over), along: share(parts.along), sit: share(parts.sit) };
}

/** Where someone getting in is just before they cross the side: on the ladder, in the water, or on the bank. */
export function outside(step: BoatStep, place: Place, level: number): Standing {
  if (step.by !== 'ladder') return { ...onHull(place, step.side * (step.side === 0 ? 0 : BOAT.reach - 0.12), step.side === 0 ? HULL.half + 0.3 : step.along), y: step.y };
  const edge = onHull(place, step.side * (0.86 - LADDER.off - LADDER.hips), step.along);
  return { ...edge, y: level + 0.12 };
}

/** Where someone in a canoe really is, for the camera and the view. */
export function riderAt(body: Body, level: number): Standing {
  const seat = HULL[body.boat?.seat ?? 'stern'];
  const place = { x: body.x, z: body.z, yaw: body.yaw };
  const step = body.boat?.step;
  const inside = (ahead: number): Standing => ({ ...onHull(place, 0, ahead), y: level + HULL.floor });
  if (!step) return inside(seat);
  const { down, over, along, sit } = progress(step, seat, level);
  const mix = (a: Standing, b: Standing, share: number): Standing => ({ x: lerp(a.x, b.x, share), y: lerp(a.y, b.y, share), z: lerp(a.z, b.z, share) });
  // They stop just ahead of the seat, and sit back onto it.
  if (over >= 1) return mix(inside(step.along), inside(seat + 0.38 * (1 - sit)), smoothstep(0, 1, along));
  const edge = outside(step, place, level);
  if (over > 0) return mix(edge, inside(step.along), smoothstep(0.1, 0.9, over));
  const start = { x: nearTo(step.x, body.x), y: step.y, z: nearTo(step.z, body.z) };
  if (step.by !== 'ladder') return mix(start, edge, smoothstep(0, 1, down));
  // Off the edge first, then down.
  const flat = mix(start, edge, smoothstep(0, 0.22, down));
  return { ...flat, y: lerp(step.y, edge.y, clamp((down - 0.12) / 0.88, 0, 1)) };
}

/** What the camera follows as someone gets in or out: the person on the bank, and the middle of the boat once they are in it. */
export function watched(body: Body, level: number): Standing {
  const at = riderAt(body, level);
  const { step } = body.boat ?? {};
  if (!step) return { x: body.x, y: body.y, z: body.z };
  const { over } = progress(step, HULL[body.boat?.seat ?? 'stern'], level);
  const share = smoothstep(0, 1, over);
  return { x: lerp(at.x, body.x, share), y: lerp(at.y, body.y, share), z: lerp(at.z, body.z, share) };
}
