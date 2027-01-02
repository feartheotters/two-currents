/* ================================================================== */
/*  Climbing: where each trunk is, taking hold of it, going up, down   */
/*  and round it, letting go, and what a drop from any height costs.   */
/*  Only the motor and the world call this. Numbers: data/trunks.ts.   */
/* ================================================================== */

import { gap, wrap } from '../data/planet';
import { MOTOR } from '../data/rules';
import { CLIMB, CLIMB_FORMS, FALL, TRUNKS, type ClimbForm, type ClimbKind, type TrunkForm } from '../data/trunks';
import { getLayout, TRUNK_RADIUS, type TreeDef } from './layout';
import { angleDelta, approach, approachAngle, chance, clamp, distance, lerp } from './math';
import { groundHeight } from './terrain';
import type { Body, InputIntent, MoveCommand, WorldObject } from './types';

/* ------------------------------ Trunks ----------------------------- */

const CANOPY: readonly ClimbKind[] = ['canopy_round', 'canopy_tall', 'canopy_flat'];

/** Which of the three shapes a canopy tree takes. */
export function canopyKind(index: number): ClimbKind {
  return CANOPY[Math.floor(chance(index * 1.7) * 3)];
}

/** No two trees of a kind are quite alike: how the `nth` one is stretched along its own x, y and z. */
export function stretchOf(nth: number): readonly [number, number, number] {
  return [0.88 + chance(nth * 3.3) * 0.28, 0.86 + chance(nth * 5.1) * 0.3, 0.88 + chance(nth * 7.9) * 0.28];
}

export interface Trunk {
  /** Its place in the layout's list of trees. */
  index: number;
  x: number;
  z: number;
  /** Where the trunk meets the ground. */
  y: number;
  /** Size along its own x, y and z. */
  size: readonly [number, number, number];
  yaw: number;
  form: TrunkForm;
  climb: ClimbForm;
  /** Radius of the collider. */
  girth: number;
  /** How near its middle someone on the ground gets: outside its roots, where it has them. */
  foot: number;
  /** How high the climber's feet can go, in metres above the ground. */
  top: number;
}

function climbKind(tree: TreeDef, index: number): ClimbKind | null {
  if (tree.species === 'canopy') return canopyKind(index);
  if (tree.species === 'igapo_tree') return 'igapo';
  return tree.species === 'copaiba' || tree.species === 'acai' ? tree.species : null;
}

const CELL = 8;
const cellOf = (x: number, z: number): string => `${Math.floor(wrap(x) / CELL)},${Math.floor(wrap(z) / CELL)}`;
let trunks: Map<number, Trunk> | null = null;
const cells = new Map<string, Trunk[]>();

function allTrunks(): Map<number, Trunk> {
  if (trunks) return trunks;
  trunks = new Map();
  const counts = new Map<ClimbKind, number>();
  for (const [index, tree] of getLayout().trees.entries()) {
    const kind = climbKind(tree, index);
    if (!kind) continue;
    const nth = counts.get(kind) ?? 0;
    counts.set(kind, nth + 1);
    const [sx, sy, sz] = stretchOf(nth);
    const size = [sx * tree.scale, sy * tree.scale, sz * tree.scale] as const;
    const climb = CLIMB_FORMS[kind];
    const form = TRUNKS[kind];
    const trunk: Trunk = { index, x: tree.x, z: tree.z, y: groundHeight(tree.x, tree.z) - 0.05, size, yaw: tree.yaw, form, climb, girth: TRUNK_RADIUS[tree.species] * tree.scale, foot: 0, top: climb.crown * form.height * size[1] - climb.below };
    trunk.foot = Math.max(trunk.girth, footOf(trunk));
    trunks.set(index, trunk);
    const key = cellOf(tree.x, tree.z);
    cells.set(key, [...(cells.get(key) ?? []), trunk]);
  }
  return trunks;
}

export function trunkOf(index: number): Trunk | null {
  return allTrunks().get(index) ?? null;
}

/** Trunks whose middle is within `range` of a point. */
export function trunksNear(x: number, z: number, range: number): Trunk[] {
  allTrunks();
  const found: Trunk[] = [];
  const reach = Math.ceil(range / CELL);
  for (let i = -reach; i <= reach; i += 1) {
    for (let j = -reach; j <= reach; j += 1) {
      for (const trunk of cells.get(cellOf(x + i * CELL, z + j * CELL)) ?? []) if (distance(trunk.x, trunk.z, x, z) <= range) found.push(trunk);
    }
  }
  return found;
}

/** Metres from a point to the bark, as the feet feel it. */
export function gapTo(trunk: Trunk, x: number, z: number): number {
  return distance(x, z, trunk.x, trunk.z) - trunk.foot;
}

/* ------------------------------- Bark ------------------------------ */

/** The middle of a trunk at a share of its height, in the tree's own space. */
export function trunkMiddle({ height, lean = 0, seed }: TrunkForm, t: number): { x: number; y: number; z: number } {
  return { x: lean * t * t + Math.sin(t * 4.2 + seed) * 0.12 * lean, y: t * height, z: lean * 0.45 * t + Math.cos(t * 3.4 + seed) * 0.1 * lean };
}

/** From the middle of a trunk to its bark, in one direction, at a share of its height. */
export function trunkReach(form: TrunkForm, angle: number, t: number): number {
  const { height, foot, top, flare = 0, roots = 5, seed } = form;
  const y = t * height;
  const spread = flare * Math.exp((-Math.max(0, y) * 2.2) / (foot * 5));
  const lobe = Math.pow(0.5 + 0.5 * Math.cos(angle * roots + seed), 1.6);
  return (foot + (top - foot) * Math.pow(t, 0.8)) * (1 + spread * (0.25 + lobe) + 0.05 * Math.sin(angle * 3 + y * 0.7 + seed));
}

/** A point on the bark in the world, `height` metres up, on the side that faces along `angle` (0 is +x, turning toward +z). */
export function barkAt(trunk: Trunk, angle: number, height: number): { x: number; y: number; z: number; reach: number } {
  const { form, climb, size: [sx, sy, sz], yaw } = trunk;
  const t = clamp(height / (form.height * sy), 0, 1);
  const middle = trunkMiddle(form, t);
  const stilts = climb.stilts ? climb.stilts[0] * Math.max(0, 1 - height / (climb.stilts[1] * sy)) : 0;
  // The way out, before the tree was stretched and turned.
  const [lx, lz] = [Math.cos(angle + yaw), Math.sin(angle + yaw)];
  const own = Math.atan2(lz / sz, lx / sx);
  const reach = (trunkReach(form, own, t) + stilts) * Math.hypot(Math.cos(own) * sx, Math.sin(own) * sz);
  const [mx, mz] = [middle.x * sx, middle.z * sz];
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  return { x: trunk.x + mx * cos + mz * sin + Math.cos(angle) * reach, y: trunk.y + height, z: trunk.z + mz * cos - mx * sin + Math.sin(angle) * reach, reach };
}

/** How far its roots stand out at the height of a shin, taken all round. The legs of an igapó tree are thinner than the gaps between them, so a shin gets in a little way. */
function footOf(trunk: Trunk): number {
  const sides = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => barkAt(trunk, i * 0.785, 0.3).reach);
  return (sides.reduce((sum, reach) => sum + reach, 0) / sides.length) * (trunk.climb.stilts ? 0.85 : 1);
}

/** Where a climber's body is when it holds the trunk with its feet this high. */
export function bodyAt(trunk: Trunk, angle: number, height: number): { x: number; z: number } {
  const hips = barkAt(trunk, angle, height + 0.9);
  const shins = barkAt(trunk, angle, height + 0.25);
  const [nx, nz] = [Math.cos(angle), Math.sin(angle)];
  // The hips keep their distance, and the knees never go into a root.
  const further = Math.max(0, (shins.x - hips.x) * nx + (shins.z - hips.z) * nz - 0.15);
  const held = { x: hips.x + nx * (CLIMB.standoff + further), z: hips.z + nz * (CLIMB.standoff + further) };
  // Near the ground it eases out to where a standing body fits beside the trunk.
  const stood = trunk.foot + MOTOR.radius + 0.02;
  const share = clamp(1 - height / 0.6, 0, 1);
  const out = distance(held.x, held.z, trunk.x, trunk.z);
  return out >= stood ? held : { x: lerp(held.x, trunk.x + nx * stood, share), z: lerp(held.z, trunk.z + nz * stood, share) };
}

/** Keeps to the clear sides of a tree with several stems. */
function clearSide(trunk: Trunk, angle: number): number {
  const { sides } = trunk.climb;
  if (!sides) return angle;
  const best = sides.map((side) => side - trunk.yaw).sort((a, b) => Math.abs(angleDelta(a, angle)) - Math.abs(angleDelta(b, angle)))[0];
  return best + clamp(angleDelta(best, angle), -0.55, 0.55);
}

/* ------------------------------ Targets ---------------------------- */

const TREE_ID = /^tree_(\d+)$/;

/** Any climbable tree as something to act on. Trees that also give fruit or oil are objects of their own already. */
export function treeObject(id: string): WorldObject | null {
  const trunk = trunkOf(Number(TREE_ID.exec(id)?.[1] ?? -1));
  if (!trunk) return null;
  const angle = clearSide(trunk, trunk.climb.sides ? -trunk.yaw : 0);
  const out = trunk.foot + MOTOR.radius + 0.15;
  return { id, type: 'tree', x: trunk.x, z: trunk.z, lift: 1.3, yaw: 0, standX: trunk.x + Math.cos(angle) * out, standZ: trunk.z + Math.sin(angle) * out, label: 'Tree', settlement: null, tag: '' };
}

/** What to call a trunk as a target: the fruit or oil tree it is, or just a tree. */
export function targetIdOf(trunk: Trunk): string {
  return getLayout().objects.find((object) => (object.type === 'acai' || object.type === 'copaiba') && object.x === trunk.x && object.z === trunk.z)?.id ?? `tree_${trunk.index}`;
}

/** The trunk at a target, if it is a tree that can be climbed. */
export function trunkAt(x: number, z: number): Trunk | null {
  return trunksNear(x, z, 0.05)[0] ?? null;
}

/* ------------------------------- Holding --------------------------- */

/** In place of a tree's number, for someone holding on to rock. See rockClimb.ts. */
export const ON_ROCK = -1;

/** Whether a body is up this very tree, or on rock if that is what the target is. */
export function holdsTo(body: Body, target: { type: string; x: number; z: number }): boolean {
  if (body.mode !== 'climb' || !body.climb) return false;
  if (target.type === 'rock') return body.climb.tree === ON_ROCK;
  return body.climb.tree === trunkAt(target.x, target.z)?.index;
}

/** The trunk a body is pressed against and heading into, if there is one to take hold of. */
export function trunkAhead(body: Body, dirX: number, dirZ: number): Trunk | null {
  const length = Math.hypot(dirX, dirZ);
  if (length < 0.2) return null;
  let best: Trunk | null = null;
  for (const trunk of trunksNear(body.x, body.z, 2)) {
    const away = distance(trunk.x, trunk.z, body.x, body.z) || 1;
    const heading = (gap(trunk.x - body.x) * dirX + gap(trunk.z - body.z) * dirZ) / (away * length);
    if (heading < 0.75 || gapTo(trunk, body.x, body.z) > CLIMB.grab) continue;
    if (!best || gapTo(trunk, body.x, body.z) < gapTo(best, body.x, body.z)) best = trunk;
  }
  return best;
}

export function takeHold(body: Body, trunk: Trunk): void {
  const angle = clearSide(trunk, Math.atan2(gap(body.z - trunk.z), gap(body.x - trunk.x)));
  body.mode = 'climb';
  body.climb = { tree: trunk.index, angle, height: clamp(body.y - trunk.y, 0, trunk.top), ready: false, sliding: false };
  Object.assign(body, { vx: 0, vy: 0, vz: 0, grounded: false, airTime: 0, jumpBuffer: 0 });
}

/** Lets go without a push. The body falls, or stands if it is at the foot. */
export function letGo(body: Body, grounded = false): void {
  body.mode = 'foot';
  body.climb = null;
  body.grounded = grounded;
  body.peak = body.y;
}

/** The player's stick and keys, as a climber takes them. On a trunk forward is up whichever way the camera looks. On rock, forward is where it looks: up a face in front of it, and down one behind it. */
export function climbCommand(body: Body, intent: InputIntent): MoveCommand['climb'] {
  // Seen from the far side of the trunk, the climber's right is the player's left.
  const mirrored = !body.climb?.perch && Math.cos(angleDelta(intent.look.yaw, body.yaw)) < 0 ? -1 : 1;
  return { up: intent.move.y * (body.climb?.tree === ON_ROCK ? mirrored : 1), around: intent.move.x * mirrored, leap: intent.jump, yaw: intent.look.yaw };
}

/** Jumps clear of a trunk or a rock that faces along `angle`. */
export function leapClear(body: Body, angle: number, yaw: number): void {
  const out = { x: Math.cos(angle), z: Math.sin(angle) };
  const look = { x: Math.sin(yaw), z: Math.cos(yaw) };
  // Where the player looks, unless the trunk is in the way: then straight back from it.
  const way = look.x * out.x + look.z * out.z > 0.1 ? look : out;
  letGo(body);
  Object.assign(body, { vx: way.x * CLIMB.leapOut, vy: CLIMB.leapUp, vz: way.z * CLIMB.leapOut, yaw: Math.atan2(way.x, way.z), airTime: MOTOR.coyoteTime });
}

/** One tick on a trunk. */
export function stepClimb(body: Body, command: MoveCommand['climb'], waterLevel: number, dt: number): void {
  const { climb } = body;
  const trunk = climb && trunkOf(climb.tree);
  // Moved elsewhere by a scene or the dev panel, or a tree that an update has taken away.
  if (!climb || !trunk || distance(body.x, body.z, trunk.x, trunk.z) > 3.5) return letGo(body);
  const { up = 0, around = 0, leap: jump = false, yaw = 0 } = command ?? {};
  if (!jump) climb.ready = true;
  else if (climb.ready) return leapClear(body, climb.angle, yaw);
  if (Math.abs(up) > 0.15 || Math.abs(around) > 0.15) climb.sliding = false;

  const speed = climb.sliding ? -CLIMB.slide : up > 0 ? up * CLIMB.up : up * CLIMB.down;
  // In flooded forest the water is the ground: a climber goes down into it and swims.
  const foot = Math.max(0, waterLevel - trunk.y > MOTOR.wadeDepth ? waterLevel - MOTOR.swimSubmerge - trunk.y : 0);
  const before = climb.height;
  // Someone who swims up to a trunk starts lower than that, and is not lifted by it.
  // So does someone who comes off a bough, above where the bare trunk ends.
  climb.height = clamp(climb.height + speed * dt, Math.min(foot, before), Math.max(trunk.top, before));
  if (Math.abs(around) > 0.15) {
    const reach = Math.max(0.3, barkAt(trunk, climb.angle, climb.height + 0.9).reach + CLIMB.standoff);
    climb.angle = clearSide(trunk, climb.angle - (around * CLIMB.around * dt) / reach);
  }
  const at = bodyAt(trunk, climb.angle, climb.height);
  // Eases in from wherever the body stood when it took hold.
  body.x = approach(body.x, at.x, 3 * dt);
  body.z = approach(body.z, at.z, 3 * dt);
  body.y = approach(body.y, trunk.y + climb.height, 6 * dt);
  body.yaw = approachAngle(body.yaw, Math.atan2(-Math.cos(climb.angle), -Math.sin(climb.angle)), 9 * dt);
  body.vx = 0;
  body.vz = 0;
  body.vy = (climb.height - before) / dt;
  body.grounded = false;
  body.airTime = 0;
  if (speed < 0 && climb.height <= foot) {
    body.vy = 0;
    letGo(body, foot === 0);
  }
}

/* ------------------------------- Drops ----------------------------- */

/** Health a drop costs, given how deep the water is where it ends. */
export function fallHarm(drop: number, depth: number): number {
  const soft = clamp(depth / FALL.softWater, 0, 1);
  return Math.max(0, drop - FALL.safe) * FALL.perMetre * (1 - soft);
}
