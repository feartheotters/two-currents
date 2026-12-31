/* ================================================================== */
/*  Where the vines hang. A liana is strung between two tall trees     */
/*  that stand near each other, and one hangs down from the middle of  */
/*  it, in the open between them. They are worked out near a place     */
/*  when someone comes there, and are always the same.                 */
/* ================================================================== */

import { gap, wrap } from '../data/planet';
import { VINES } from '../data/vines';
import { barkAt, trunkOf, trunksNear, type Trunk } from './climb';
import { getLayout } from './layout';
import { chance, distance } from './math';
import { groundHeight } from './terrain';
import type { WorldObject } from './types';

interface Spot {
  x: number;
  y: number;
  z: number;
}

export interface Vine {
  /** The lower of its two trees' numbers, times `SHARES`, and which of that tree's vines it is. */
  id: number;
  /** Where it is tied. It hangs straight down from here. */
  x: number;
  y: number;
  z: number;
  /** From the knot to its end. */
  length: number;
  ground: number;
  /** Where the liana that carries it holds the two trees. */
  from: Spot;
  to: Spot;
}

/** The most neighbours one tree is asked about. */
const SHARES = 16;
const CELL = 16;

const tall = (trunk: Trunk): boolean => getLayout().trees[trunk.index].species !== 'acai';

function neighbours(trunk: Trunk): Trunk[] {
  return trunksNear(trunk.x, trunk.z, VINES.span[1])
    .filter((other) => other.index > trunk.index && tall(other))
    .sort((a, b) => a.index - b.index)
    .slice(0, SHARES);
}

function string(id: number, a: Trunk, b: Trunk): Vine | null {
  const [dx, dz] = [gap(b.x - a.x), gap(b.z - a.z)];
  const across = Math.hypot(dx, dz);
  if (across < VINES.span[0] || across > VINES.span[1]) return null;
  const angle = Math.atan2(dz, dx);
  const middle = (share: number): { from: Spot; to: Spot; x: number; y: number; z: number } => {
    const from = barkAt(a, angle, a.form.height * a.size[1] * share);
    const to = barkAt(b, angle + Math.PI, b.form.height * b.size[1] * share);
    return { from, to, x: from.x + gap(to.x - from.x) / 2, z: from.z + gap(to.z - from.z) / 2, y: (from.y + to.y) / 2 - VINES.sag * distance(from.x, from.z, to.x, to.z) };
  };
  let hung = middle(VINES.attach);
  const ground = groundHeight(hung.x, hung.z);
  const [least, most] = VINES.height;
  if (hung.y - ground > most) hung = middle((VINES.attach * most) / (hung.y - ground));
  if (hung.y - ground < least) return null;
  const { colliders } = getLayout();
  if (colliders.clearance(wrap(hung.x), wrap(hung.z)) < VINES.room) return null;
  for (let i = 0; i < 8; i += 1) {
    const turn = (i / 8) * Math.PI * 2;
    if (groundHeight(hung.x + Math.cos(turn) * VINES.swing, hung.z + Math.sin(turn) * VINES.swing) > ground + VINES.rise) return null;
  }
  return { ...hung, id, x: wrap(hung.x), z: wrap(hung.z), ground, length: hung.y - ground - VINES.ends };
}

const strung = new Map<number, Array<Vine | null>>();

/** Every vine there could be from this tree to one with a higher number. */
function vinesOf(trunk: Trunk): Array<Vine | null> {
  let list = strung.get(trunk.index);
  if (!list) {
    list = tall(trunk) ? neighbours(trunk).map((other, i) => string(trunk.index * SHARES + i, trunk, other)) : [];
    strung.set(trunk.index, list);
  }
  return list;
}

const around = (x: number, z: number, range: number): Vine[] =>
  trunksNear(x, z, range + VINES.span[1] / 2 + 1).flatMap((trunk) => vinesOf(trunk).filter((vine): vine is Vine => vine !== null && distance(vine.x, vine.z, x, z) <= range));

const rank = (id: number): number => chance(id * 0.731 + 3.7);
const kept = new Map<number, boolean>();

/** Of vines too near each other, the one with the highest rank hangs there. */
function hangs(vine: Vine): boolean {
  const known = kept.get(vine.id);
  if (known !== undefined) return known;
  const own = rank(vine.id);
  const answer = !around(vine.x, vine.z, VINES.spacing).some((other) => other.id !== vine.id && (rank(other.id) > own || (rank(other.id) === own && other.id > vine.id)) && hangs(other));
  kept.set(vine.id, answer);
  return answer;
}

export function vineOf(id: number): Vine | null {
  const trunk = id >= 0 ? trunkOf(Math.floor(id / SHARES)) : null;
  const vine = trunk && vinesOf(trunk)[id % SHARES];
  return vine && hangs(vine) ? vine : null;
}

const cells = new Map<string, Vine[]>();

function inCell(i: number, j: number): Vine[] {
  const [x, z] = [wrap((i + 0.5) * CELL), wrap((j + 0.5) * CELL)];
  const key = `${x},${z}`;
  let list = cells.get(key);
  if (!list) {
    list = around(x, z, CELL * 0.75).filter((vine) => {
      const [dx, dz] = [gap(vine.x - x) / CELL, gap(vine.z - z) / CELL];
      return dx >= -0.5 && dx < 0.5 && dz >= -0.5 && dz < 0.5 && hangs(vine);
    });
    cells.set(key, list);
  }
  return list;
}

/** Vines that hang within `range` of a point. */
export function vinesNear(x: number, z: number, range: number): Vine[] {
  const found = new Map<number, Vine>();
  for (let i = Math.floor((x - range) / CELL); i <= Math.floor((x + range) / CELL); i += 1) {
    for (let j = Math.floor((z - range) / CELL); j <= Math.floor((z + range) / CELL); j += 1) {
      for (const vine of inCell(i, j)) if (distance(vine.x, vine.z, x, z) <= range) found.set(vine.id, vine);
    }
  }
  return [...found.values()];
}

/* ------------------------------ Targets ---------------------------- */

const VINE_ID = /^vine_(\d+)$/;

export const vineId = (vine: Vine): string => `vine_${vine.id}`;

export function vineAt(id: string): Vine | null {
  return vineOf(Number(VINE_ID.exec(id)?.[1] ?? -1));
}

/** A vine as something to act on. */
export function vineObject(id: string): WorldObject | null {
  const vine = vineAt(id);
  return vine && { id, type: 'vine', x: vine.x, z: vine.z, lift: 1.7, yaw: 0, standX: vine.x, standZ: vine.z, label: 'Vine', settlement: null, tag: '' };
}
