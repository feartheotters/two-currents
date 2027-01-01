/* ================================================================== */
/*  The boughs of every broadleaf tree that can be climbed: where each */
/*  one runs in the world, how thick it is, and where on it there is   */
/*  room for a person to sit. The view grows its trees from the same   */
/*  sums, so whoever is on a bough here is on the one that is drawn.   */
/*  Used by people who sit in trees, and by whatever else lives there. */
/* ================================================================== */

import { gap, wrap } from '../data/planet';
import { BOUGHS_FROM, CROWNS, LOOSE, PERCH, TRUNKS, type CrownForm, type TrunkForm } from '../data/trunks';
import { trunkMiddle, trunkOf, trunkReach, type Trunk } from './climb';
import { chance, clamp, lerp, smoothstep } from './math';

export interface Point {
  x: number;
  y: number;
  z: number;
}

/* --------------------------- In tree space ------------------------- */

/** Where the clumps of leaves are. Uneven on purpose: some boughs reach out, some are sparse, and no crown is a ball. */
export function clumpsOf(form: TrunkForm, { wide, tall, low, clumps, radius, flat = 0 }: Omit<CrownForm, 'branch'>): Array<{ at: Point; radius: number }> {
  const { seed } = form;
  const top = trunkMiddle(form, 1);
  return Array.from({ length: clumps }, (_, i) => {
    const t = (i + 0.5) / clumps;
    const up = flat ? 0.55 + 0.45 * Math.sin(i * 2.1 + seed) * 0.5 : t;
    const a = i * 2.4 + seed;
    const ring = flat ? Math.sqrt(t) : Math.sqrt(Math.max(0.05, 1 - Math.pow(up * 1.9 - 0.75, 2))) * (0.75 + 0.25 * chance(seed + i));
    const bough = 0.72 + chance(seed + i * 5) * 0.62;
    return { at: { x: top.x + Math.cos(a) * wide * ring * bough, y: low + up * tall * 2 + (chance(seed + i * 11) - 0.5) * radius * 0.6, z: top.z + Math.sin(a) * wide * ring * bough }, radius: radius * (0.62 + chance(seed + i * 7) * 0.62) };
  });
}

/** Boughs from the trunk to each clump, forking off at different heights. Drawn as two straight lengths: start to middle to end. */
export function boughLines(form: TrunkForm, clumps: ReadonlyArray<{ at: Point; radius: number }>, from: number): Array<{ start: Point; middle: Point; end: Point; t: number }> {
  return clumps.map(({ at, radius }, i) => {
    const t = from + (1 - from) * (i / clumps.length) * 0.9;
    const start = trunkMiddle(form, t);
    const end = { x: at.x, y: at.y - radius * 0.2, z: at.z };
    const sag = -0.12 * Math.hypot(end.x - start.x, end.y - start.y, end.z - start.z) + 0.3;
    return { start, middle: { x: lerp(start.x, end.x, 0.5), y: lerp(start.y, end.y, 0.5) + sag, z: lerp(start.z, end.z, 0.5) }, end, t };
  });
}

/** A point of a crown after its tree has been given a shape of its own, which goes by where it stands. The shader does the same (`looseShape` in view/leafMaterial.ts). */
export function loosened(at: Point, x: number, z: number): Point {
  const [a, b, c] = [at.x * 0.27 + x * 1.7, at.y * 0.27, at.z * 0.27 + z * 1.7];
  const much = LOOSE * smoothstep(4, 9, at.y) * smoothstep(0.7, 2.6, Math.hypot(at.x, at.z));
  return { x: at.x + Math.sin(b * 1.3 + c * 1.1) * much, y: at.y + 0.75 * Math.sin(a * 1.2 + c * 0.9) * much, z: at.z + Math.sin(a * 1.1 + b * 1.5) * much };
}

/* --------------------------- In the world -------------------------- */

export interface Bough {
  /** The tree's number in the layout, and which of its boughs this is. Both stay the same for good. */
  tree: number;
  nth: number;
  /** The middle of the wood where it leaves the trunk, where it bends, and where its leaves begin. */
  start: Point;
  middle: Point;
  end: Point;
  /** Metres from start to middle, and from there to the end. */
  lengths: readonly [number, number];
  /** Radius of the wood at the start. It thins evenly to 0.4 of that at the end. */
  thick: number;
}

const grown = new Map<number, readonly Bough[]>();

/** Every bough of a tree. None for palms, and for trees that nobody climbs. */
export function boughsOf(tree: number): readonly Bough[] {
  const known = grown.get(tree);
  if (known) return known;
  const trunk = trunkOf(tree);
  const kind = trunk && (Object.keys(CROWNS) as Array<keyof typeof CROWNS>).find((key) => TRUNKS[key] === trunk.form);
  const boughs = trunk && kind ? grow(trunk, CROWNS[kind]) : [];
  grown.set(tree, boughs);
  return boughs;
}

/** Where a point of a kind of tree is on one that stands in the world. */
export function standing({ x: tx, y: ty, z: tz, size: [sx, sy, sz], yaw }: Trunk, at: Point): Point {
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  const own = loosened(at, tx, tz);
  const [x, z] = [own.x * sx, own.z * sz];
  return { x: wrap(tx + x * cos + z * sin), y: ty + own.y * sy, z: wrap(tz + z * cos - x * sin) };
}

function grow(trunk: Trunk, crown: CrownForm): Bough[] {
  const { form, size: [sx, sy, sz] } = trunk;
  const place = (at: Point): Point => standing(trunk, at);
  return boughLines(form, clumpsOf(form, crown), BOUGHS_FROM).map((line, nth) => {
    const [start, middle, end] = [place(line.start), place(line.middle), place(line.end)];
    return { tree: trunk.index, nth, start, middle, end, lengths: [between(start, middle), between(middle, end)], thick: (crown.branch * (1 - 0.3 * line.t) * (sx + sy + sz)) / 3 };
  });
}

const between = (a: Point, b: Point): number => Math.hypot(gap(b.x - a.x), b.y - a.y, gap(b.z - a.z));

/** The middle of a bough this many metres along it from the trunk's middle, how thick it is there, and the way it runs: a unit vector, outward. */
export function boughAt({ start, middle, end, lengths, thick }: Bough, along: number): Point & { radius: number; way: Point } {
  const second = along > lengths[0];
  const [from, to, long] = second ? [middle, end, lengths[1]] : [start, middle, lengths[0]];
  const t = clamp((second ? along - lengths[0] : along) / long, 0, 1);
  const [dx, dy, dz] = [gap(to.x - from.x), to.y - from.y, gap(to.z - from.z)];
  return { x: wrap(from.x + dx * t), y: from.y + dy * t, z: wrap(from.z + dz * t), radius: thick * (1 - 0.3 * (t + (second ? 1 : 0))), way: { x: dx / long, y: dy / long, z: dz / long } };
}

/* ------------------------------ Perches ---------------------------- */

/** A length of a bough that someone can sit on. */
export interface Perch {
  bough: Bough;
  /** From here to there along it, in metres from the trunk's middle. */
  from: number;
  to: number;
}

const perches = new Map<number, readonly Perch[]>();

/** Where someone who has climbed this tree can sit, the lowest first. */
export function perchesOf(tree: number): readonly Perch[] {
  const known = perches.get(tree);
  if (known) return known;
  const trunk = trunkOf(tree);
  const found = trunk ? boughsOf(tree).flatMap((bough) => roomOn(trunk, bough) ?? []).sort((a, b) => boughAt(a.bough, a.from).y - boughAt(b.bough, b.from).y) : [];
  perches.set(tree, found);
  return found;
}

function roomOn(trunk: Trunk, bough: Bough): Perch | null {
  const up = (bough.start.y - trunk.y) / (trunk.form.height * trunk.size[1]);
  const from = trunkReach(trunk.form, 0, up) * Math.max(trunk.size[0], trunk.size[2]) + PERCH.fromTrunk;
  // On the first length only: past the bend the twigs begin.
  const last = Math.min(bough.lengths[0] - 0.1, from + PERCH.longest);
  const seat = boughAt(bough, from);
  const lift = seat.y - trunk.y - trunk.top;
  if (Math.abs(seat.way.y) > PERCH.steepest || lift < PERCH.reach[0] || lift > PERCH.reach[1]) return null;
  let to = from - 1;
  for (let along = from; along <= last; along += 0.1) {
    if (boughAt(bough, along).radius < PERCH.thinnest || !isRoomy(bough, along)) break;
    to = along;
  }
  return to >= from ? { bough, from, to } : null;
}

/** Whether no other bough goes through someone who sits here, or through their lap. */
function isRoomy(bough: Bough, along: number): boolean {
  const seat = boughAt(bough, along);
  for (const other of boughsOf(bough.tree)) {
    if (other.nth === bough.nth) continue;
    const long = other.lengths[0] + other.lengths[1];
    for (let s = 0; s < long; s += 0.12) {
      const { x, y, z } = boughAt(other, s);
      const above = y - seat.y;
      if (above > -0.1 && above < PERCH.headroom && Math.hypot(gap(x - seat.x), gap(z - seat.z)) < PERCH.elbowRoom) return false;
    }
  }
  return true;
}
