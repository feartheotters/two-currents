/* ================================================================== */
/*  Sitting on a bough. A climber goes on up to it, swings over onto   */
/*  it, and sits with both legs over one side or astride, facing out.  */
/*  They can move along it, turn about, and use whatever they have in  */
/*  hand. The body stays in mode `climb`, with `climb.perch` set. Its  */
/*  place is where the feet of someone as high as this would stand.    */
/*  The limbs are the view's: view/perchPose.ts. Numbers: PERCH in     */
/*  data/trunks.ts. Where there is room to sit: boughs.ts.             */
/* ================================================================== */

import { gap } from '../data/planet';
import { CLIMB, PERCH } from '../data/trunks';
import { WEAPONS, isWeapon } from '../data/weapons';
import { boughAt, boughsOf, perchesOf, type Bough, type Perch as Room } from './boughs';
import { bodyAt, leapClear, letGo, ON_ROCK, trunkOf, type Trunk } from './climb';
import { angleDelta, approach, approachAngle, clamp, distance, lerp, smoothstep } from './math';
import type { Body, Climb, MoveCommand, Perch } from './types';

const QUARTER = Math.PI / 2;

/* ----------------------------- Questions --------------------------- */

/** Sitting on a bough, settled. */
export function isPerched({ mode, climb }: Body): boolean {
  return mode === 'climb' && climb?.perch?.stage === 'sit';
}

/** The way a bough runs from its trunk, as a yaw. */
function headingOf(bough: Bough): number {
  return Math.atan2(gap(bough.middle.x - bough.start.x), gap(bough.middle.z - bough.start.z));
}

function roomOf(climb: Climb): Room | null {
  return climb.perch ? perchesOf(climb.tree).find(({ bough }) => bough.nth === climb.perch?.bough) ?? null : null;
}

/** The bough someone has under them, the way it runs, and how far along it they are. Null for anyone who is not on one. */
export function seatUnder({ mode, climb }: Body): { bough: Bough; heading: number; along: number } | null {
  const bough = mode === 'climb' && climb?.perch ? boughsOf(climb.tree)[climb.perch.bough] : undefined;
  return bough && climb?.perch ? { bough, heading: headingOf(bough), along: climb.perch.along } : null;
}

/** Where a climber would sit: the bough nearest to hand. Null on rock, on a palm, and for anyone still far below the crown. */
export function perchFor({ mode, climb }: Body, except = -1): Room | null {
  const trunk = mode === 'climb' && climb && climb.tree !== ON_ROCK ? trunkOf(climb.tree) : null;
  if (!trunk || !climb || (!climb.perch && climb.height < trunk.top - PERCH.offer)) return null;
  let best: Room | null = null;
  let least = Infinity;
  for (const room of perchesOf(climb.tree)) {
    if (room.bough.nth === except) continue;
    const seat = boughAt(room.bough, room.from);
    const turn = Math.abs(angleDelta(climb.angle, QUARTER - headingOf(room.bough)));
    const cost = Math.abs(seat.y - trunk.y - climb.height - 0.9) + turn * 0.7 - Math.min(1, room.to - room.from) * 0.5;
    if (cost < least) [best, least] = [room, cost];
  }
  return best;
}

/** The bough after this one, going up the tree and then round to the lowest again. Null if there is only the one. */
export function nextPerch({ climb }: Body): number | null {
  if (!climb?.perch) return null;
  const rooms = perchesOf(climb.tree);
  const now = rooms.findIndex(({ bough }) => bough.nth === climb.perch?.bough);
  return rooms.length > 1 ? rooms[(now + 1) % rooms.length].bough.nth : null;
}

/* ------------------------------ Places ----------------------------- */

/** Where the body is when it sits this far along. */
function seatAt(bough: Bough, along: number): { x: number; y: number; z: number } {
  const { x, y, z, radius } = boughAt(bough, along);
  return { x, y: y + radius - PERCH.hips, z };
}

/** Where a climber holds the trunk to swing over onto a bough: beside it, not under it. */
function holdBeside(trunk: Trunk, { bough, from }: Room, side: 1 | -1): { angle: number; height: number } {
  return { angle: QUARTER - headingOf(bough) - side * PERCH.beside, height: seatAt(bough, from).y - trunk.y };
}

/* ------------------------------ Starting --------------------------- */

/** Sets a climber off to a bough. */
export function goToPerch(body: Body, { bough, from, to }: Room): void {
  const { climb } = body;
  if (body.mode !== 'climb' || !climb) return;
  // Over the side of it that they are on.
  const side = angleDelta(QUARTER - headingOf(bough), climb.angle) < 0 ? 1 : -1;
  climb.perch = { bough: bough.nth, stage: 'reach', t: 0, along: Math.min(to, from + PERCH.settles), side, turn: side, then: null };
  climb.sliding = false;
}

/** Gets off the bough and onto the trunk again, and then goes on: down, or to another bough. */
export function leavePerch(body: Body, then: Perch['then'] = null): void {
  const perch = body.climb?.perch;
  if (!perch) return;
  if (perch.stage === 'reach') {
    if (body.climb) Object.assign(body.climb, { perch: null, sliding: then === 'down' });
    return;
  }
  // Still on the way up onto it: back the same way.
  if (perch.stage === 'mount') perch.t = Math.max(0, PERCH.mount - perch.t);
  else if (perch.stage === 'sit') perch.t = 0;
  Object.assign(perch, { stage: 'off', then });
}

/* ------------------------------- Aiming ---------------------------- */

/**
 * Turns someone who sits so that they can use what they hold toward `yaw`, and says how many seconds that takes.
 * They sit one way of three, and the back does the rest. A bow is drawn across the body, so it wants the mark to the left.
 */
export function turnToAim(body: Body, yaw: number, weapon: string): number {
  const seat = seatUnder(body);
  const perch = body.climb?.perch;
  if (!seat || !perch) return 0;
  const wanted = angleDelta(seat.heading, yaw);
  const easy = isWeapon(weapon) && WEAPONS[weapon].id === 'bow' ? 0.5 : 0.1;
  const strain = (side: number): number => {
    const twist = angleDelta(side * QUARTER, wanted);
    return Math.abs(twist - easy) + Math.max(0, Math.abs(twist) - PERCH.twist) * 9 + (side === perch.side ? 0 : 0.12);
  };
  perch.side = ([-1, 0, 1] as const).reduce((best, side) => (strain(side) < strain(best) ? side : best));
  return Math.abs(perch.side - perch.turn) / PERCH.turns;
}

/* ------------------------------ One tick --------------------------- */

export function stepPerch(body: Body, command: MoveCommand['climb'], dt: number): void {
  const { climb } = body;
  const trunk = climb && trunkOf(climb.tree);
  const room = climb && roomOf(climb);
  const perch = climb?.perch;
  if (!climb || !perch) return;
  // Moved elsewhere by a scene, or a tree that an update has changed.
  if (!trunk || !room || distance(body.x, body.z, trunk.x, trunk.z) > 5) return letGo(body);
  const { up = 0, around = 0, leap = false, yaw = 0 } = command ?? {};
  const heading = headingOf(room.bough);
  const before = { x: body.x, y: body.y, z: body.z };
  if (!leap) climb.ready = true;
  else if (climb.ready) return leapClear(body, perch.stage === 'sit' ? QUARTER - body.yaw : climb.angle, yaw);
  perch.t += dt;

  if (perch.stage === 'reach') {
    if (up < -0.3) return leavePerch(body);
    const hold = holdBeside(trunk, room, perch.side === -1 ? -1 : 1);
    climb.height = approach(climb.height, hold.height, CLIMB.up * dt);
    const reach = Math.max(0.3, distance(body.x, body.z, trunk.x, trunk.z));
    climb.angle = approachAngle(climb.angle, hold.angle, (CLIMB.around * 1.4 * dt) / reach);
    settle(body, trunk, climb, dt);
    if (Math.abs(climb.height - hold.height) < 0.02 && Math.abs(angleDelta(climb.angle, hold.angle)) < 0.03 && Math.abs(body.y - trunk.y - climb.height) < 0.05) Object.assign(perch, { stage: 'mount', t: 0 });
  } else if (perch.stage === 'sit') {
    shuffle(body, room, perch, heading, { up, around, yaw }, dt);
    Object.assign(body, seatAt(room.bough, perch.along));
    perch.turn = approach(perch.turn, perch.side, PERCH.turns * dt);
    body.yaw = approachAngle(body.yaw, heading + perch.turn * QUARTER, 9 * dt);
  } else {
    // Over from the trunk onto the bough, or the same the other way round.
    const on = perch.stage === 'mount';
    if (!on) {
      // They get off where they got on, on the side their legs hang.
      if (perch.side === 0) perch.side = 1;
      if (perch.t <= dt) perch.along = approach(perch.along, room.from, PERCH.shuffle * 2 * dt);
      perch.turn = approach(perch.turn, perch.side, PERCH.turns * dt);
      // Back along the bough first, unless they turned round before they had sat down.
      if (perch.t <= dt && (Math.abs(perch.along - room.from) > 0.01 || Math.abs(perch.turn - perch.side) > 0.01)) perch.t = 0;
    }
    const side = perch.side === -1 ? -1 : 1;
    Object.assign(climb, holdBeside(trunk, room, side));
    const k = smoothstep(0, 1, clamp(perch.t / PERCH.mount, 0, 1));
    const share = on ? k : 1 - k;
    const held = bodyAt(trunk, climb.angle, climb.height);
    const seat = seatAt(room.bough, perch.along);
    body.x = held.x + gap(seat.x - held.x) * share;
    body.z = held.z + gap(seat.z - held.z) * share;
    body.y = lerp(trunk.y + climb.height, seat.y, share) + Math.sin(share * Math.PI) * PERCH.heave;
    const from = Math.atan2(-Math.cos(climb.angle), -Math.sin(climb.angle));
    body.yaw = from + angleDelta(from, heading + perch.turn * QUARTER) * share;
    if (perch.t >= PERCH.mount) {
      if (on) Object.assign(perch, { stage: 'sit', t: 0 });
      else {
        const { then } = perch;
        climb.perch = null;
        climb.sliding = then === 'down';
        const next = typeof then === 'number' ? perchesOf(climb.tree).find(({ bough }) => bough.nth === then) : undefined;
        if (next) goToPerch(body, next);
      }
    }
  }
  Object.assign(body, { vx: gap(body.x - before.x) / dt, vy: (body.y - before.y) / dt, vz: gap(body.z - before.z) / dt, grounded: false, airTime: 0 });
}

/** Keeps a climber on the bark at the height and side they are at. */
function settle(body: Body, trunk: Trunk, climb: Climb, dt: number): void {
  const at = bodyAt(trunk, climb.angle, climb.height);
  body.x = approach(body.x, at.x, 3 * dt);
  body.z = approach(body.z, at.z, 3 * dt);
  body.y = approach(body.y, trunk.y + climb.height, 6 * dt);
  body.yaw = approachAngle(body.yaw, Math.atan2(-Math.cos(climb.angle), -Math.sin(climb.angle)), 9 * dt);
}

/** The stick, for someone who sits: out along the bough, back toward the trunk and then off it, or legs over to the other side. */
function shuffle(body: Body, room: Room, perch: Perch, heading: number, { up, around, yaw }: { up: number; around: number; yaw: number }, dt: number): void {
  const pushed = Math.hypot(up, around);
  if (pushed < 0.3) {
    perch.t = 0;
    return;
  }
  const way = Math.atan2(Math.sin(yaw) * up - Math.cos(yaw) * around, Math.cos(yaw) * up + Math.sin(yaw) * around);
  const off = angleDelta(heading, way);
  const out = Math.cos(off);
  if (Math.abs(out) < 0.6) {
    perch.side = off > 0 ? 1 : -1;
    perch.t = 0;
    return;
  }
  perch.along = clamp(perch.along + Math.sign(out) * Math.min(1, pushed) * PERCH.shuffle * dt, room.from, room.to);
  // Held toward the trunk for a moment when they are at it already, they take hold of it.
  if (out > 0 || perch.along > room.from + 0.01) perch.t = 0;
  else if (perch.t > PERCH.leaves) leavePerch(body);
}
