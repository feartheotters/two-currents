/* ================================================================== */
/*  Tree shapes. A trunk with flared roots, branches, and leaf cards   */
/*  grouped into clumps so the crown has a surface and gaps in it.     */
/*  Each species comes in a close version and a lighter one. One unit  */
/*  is a metre at scale 1; the foot is at y = 0.                       */
/* ================================================================== */

import * as THREE from 'three';
import { BOUGHS_FROM, CROWNS, TRUNKS, type CrownForm, type TrunkForm } from '../data/trunks';
import { boughLines, clumpsOf as clumpsIn } from '../sim/boughs';
import { trunkMiddle, trunkReach } from '../sim/climb';
import { Surface3, chance, mergeIndexed, rgb, tint, tube, v3, type Rgb } from './geo';

/** A tree in two parts, because bark and leaves are different materials. */
export interface TreeParts {
  wood: THREE.BufferGeometry;
  leaves: THREE.BufferGeometry;
}

export type Bark = 'trunk' | 'palm';

/* ------------------------------- Atlas ----------------------------- */

/** Cells of the leaf atlas: row, column, and how many cells wide. Drawn by tools/draw_foliage.py. */
export const LEAF = {
  laurel: [0, 0, 1],
  broad: [0, 1, 1],
  kapok: [0, 2, 1],
  fine: [0, 3, 1],
  cacao: [1, 0, 1],
  sparse: [1, 1, 1],
  vines: [1, 2, 1],
  fern: [1, 3, 1],
  acai: [2, 0, 2],
  peach: [2, 2, 2],
  heart: [3, 0, 1],
  grass: [3, 1, 1],
  manioc: [3, 2, 1],
  paddle: [3, 3, 1],
} as const;

type Cell = readonly [number, number, number];

const atlasU = (cell: Cell, u: number): number => (cell[1] + 0.012 + u * (cell[2] - 0.024)) / 4;
const atlasV = (cell: Cell, v: number): number => 1 - (cell[0] + 1 - 0.012 - v * 0.976) / 4;

/* ------------------------------- Cards ----------------------------- */

interface CardShape {
  centre: THREE.Vector3;
  /** Half extents, as vectors along the card. */
  right: THREE.Vector3;
  up: THREE.Vector3;
  cell: Cell;
  tone: Rgb;
  normal: THREE.Vector3;
  /** Pushes the middle out of the flat, so the card has depth. */
  fold?: number;
}

function card(surface: Surface3, { centre, right, up, cell, tone, normal, fold = 0 }: CardShape): void {
  const columns = fold ? 2 : 1;
  const out = new THREE.Vector3().crossVectors(right, up).normalize().multiplyScalar(fold);
  let previous: [number, number] | null = null;
  for (let i = 0; i <= columns; i += 1) {
    const s = i / columns;
    const bulge = Math.sin(s * Math.PI);
    const at = (k: number): number => {
      const p = centre.clone().addScaledVector(right, s * 2 - 1).addScaledVector(up, k).addScaledVector(out, bulge);
      return surface.vertex(p.x, p.y, p.z, atlasU(cell, s), atlasV(cell, (k + 1) / 2), tone, normal);
    };
    const now: [number, number] = [at(-1), at(1)];
    if (previous) surface.quad(previous[0], now[0], now[1], previous[1]);
    previous = now;
  }
}

/** A long leaf or frond that rises, then hangs. Two halves fold down from the rib. */
function blade(surface: Surface3, from: THREE.Vector3, heading: number, length: number, width: number, rise: number, hang: number, cell: Cell, tone: Rgb, steps: number, lying: boolean, tilt = 0.35): void {
  const forward = v3(Math.cos(heading), 0, Math.sin(heading));
  const side = v3(-forward.z, 0, forward.x);
  const at = (s: number): THREE.Vector3 => from.clone().addScaledVector(forward, length * (s - 0.18 * hang * s * s)).add(v3(0, length * (rise * s - hang * s * s), 0));
  const rows: number[][] = [];
  for (let i = 0; i <= steps; i += 1) {
    const s = i / steps;
    const p = at(s);
    const run = at(Math.min(1, s + 0.05)).sub(at(Math.max(0, s - 0.05))).normalize();
    const up = new THREE.Vector3().crossVectors(side, run).normalize();
    if (up.y < 0) up.negate();
    const light = 0.72 + 0.36 * s;
    const row: number[] = [];
    for (const k of [-1, 0, 1]) {
      const q = p.clone().addScaledVector(side, (k * width) / 2).addScaledVector(up, -Math.abs(k) * width * tilt * 0.5);
      const n = up.clone().addScaledVector(side, k * 0.55).add(v3(0, 0.35, 0)).normalize();
      const [u, v] = lying ? [s, k / 2 + 0.5] : [k / 2 + 0.5, s];
      row.push(surface.vertex(q.x, q.y, q.z, atlasU(cell, u), atlasV(cell, v), [tone[0] * light, tone[1] * light, tone[2] * light], n));
    }
    rows.push(row);
  }
  for (let i = 0; i < steps; i += 1) for (const k of [0, 1]) surface.quad(rows[i][k], rows[i][k + 1], rows[i + 1][k + 1], rows[i + 1][k]);
}

/* ------------------------------- Trunks ---------------------------- */

interface TrunkShape extends TrunkForm {
  sides: number;
  rings: number;
  color: string;
  moss?: number;
  /** Metres one bark tile covers. */
  tile?: number;
}

function trunkLine(shape: TrunkForm, t: number): THREE.Vector3 {
  const { x, y, z } = trunkMiddle(shape, t);
  return v3(x, y, z);
}

function trunk(shape: TrunkShape): THREE.BufferGeometry {
  const { height, foot, sides, rings, flare = 0, roots = 5, seed, color, moss = 0, tile = 1.5 } = shape;
  const surface = new Surface3();
  const tone = rgb(color);
  const around = Math.max(1, Math.round((foot * 6.28) / tile));
  const normal = new THREE.Vector3();
  for (let i = 0; i <= rings; i += 1) {
    // Rings sit closer together near the ground, where the shape changes.
    const t = Math.pow(i / rings, flare ? 1.7 : 1);
    const y = t * height - 0.35 * (i === 0 ? 1 : 0);
    const c = trunkLine(shape, t);
    const spread = flare * Math.exp((-Math.max(0, y) * 2.2) / (foot * 5));
    for (let j = 0; j <= sides; j += 1) {
      const a = (j / sides) * Math.PI * 2;
      const lobe = Math.pow(0.5 + 0.5 * Math.cos(a * roots + seed), 1.6);
      const reach = trunkReach(shape, a, t);
      normal.set(Math.cos(a), 0.12 * spread, Math.sin(a)).normalize();
      const green = moss * Math.max(0, Math.cos(a - seed)) * Math.max(0, 1 - y / 5);
      const shade = (0.5 + 0.5 * Math.min(1, (y + 0.3) / 1.4)) * (1 - 0.35 * spread * (1 - lobe) * 0.6) * (1 - 0.3 * Math.pow(t, 3));
      surface.vertex(c.x + Math.cos(a) * reach, y, c.z + Math.sin(a) * reach, (j / sides) * around, y / tile, [tone[0] * shade * (1 - green * 0.45), tone[1] * shade * (1 - green * 0.05), tone[2] * shade * (1 - green * 0.6)], normal);
    }
  }
  for (let i = 0; i < rings; i += 1) for (let j = 0; j < sides; j += 1) surface.quad(i * (sides + 1) + j, (i + 1) * (sides + 1) + j, (i + 1) * (sides + 1) + j + 1, i * (sides + 1) + j + 1);
  return surface.build();
}

/** Tall thin roots that stand out from the foot of a kapok like planks. */
function buttress(angle: number, reach: number, height: number, thick: number, color: string, start: number): THREE.BufferGeometry {
  const surface = new Surface3();
  const [r, g, b] = rgb(color);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const steps = 7;
  for (const side of [-1, 1]) {
    const base = surface.positions.length / 3;
    const normal = v3(-s * side, 0.15, c * side).normalize();
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const out = start + reach * t;
      const top = height * Math.pow(1 - t, 2.1) + 0.12;
      const half = thick * (1 - t * 0.55);
      const sway = Math.sin(t * 3 + angle * 5) * 0.16 * reach * t * 0.4;
      for (const [y, w] of [[-0.4, 1.5], [top * 0.55, 0.8], [top, 0.18]] as const) {
        const x = out * c - s * (half * w * side + sway);
        const z = out * s + c * (half * w * side + sway);
        const shade = 0.55 + 0.45 * Math.min(1, (y + 0.4) / 2);
        surface.vertex(x, y, z, out / 1.6, y / 1.6, [r * shade, g * shade, b * shade], normal);
      }
    }
    for (let i = 0; i < steps; i += 1) {
      for (let j = 0; j < 2; j += 1) {
        const k = base + i * 3 + j;
        if (side > 0) surface.quad(k, k + 3, k + 4, k + 1);
        else surface.quad(k, k + 1, k + 4, k + 3);
      }
    }
  }
  return surface.build();
}

/* ------------------------------- Crowns ---------------------------- */

interface Clump {
  at: THREE.Vector3;
  radius: number;
}

const vec = ({ x, y, z }: { x: number; y: number; z: number }): THREE.Vector3 => v3(x, y, z);

/* ------------------------------ Hangers-on ------------------------- */

/** Lianas looped from the crown to the ground, and leafy vines hung from the branches. */
function lianas(into: { wood: THREE.BufferGeometry[]; leaves: Surface3; limb: (a: THREE.Vector3, b: THREE.Vector3, thick: number, thin: number, bough: null) => void }, clumps: Clump[], seed: number, count: number): void {
  for (let i = 0; i < count; i += 1) {
    const clump = clumps[Math.floor(chance(seed + i) * clumps.length)];
    const top = clump.at.clone().add(v3(0, -clump.radius * 0.4, 0));
    const a = chance(seed + i * 3) * 6.28;
    const foot = v3(top.x * 0.7 + Math.cos(a) * 1.3, -0.2, top.z * 0.7 + Math.sin(a) * 1.3);
    const points = Array.from({ length: 11 }, (_, k) => {
      const t = k / 10;
      const loose = Math.sin(t * Math.PI);
      return top.clone().lerp(foot, t).add(v3((Math.sin(t * 9 + seed + i) * 0.28 + Math.sin(t * 3.1 + i) * 0.5) * loose, 0, (Math.cos(t * 8 + i * 2) * 0.28 + Math.cos(t * 2.7 + seed) * 0.5) * loose));
    });
    const thick = 0.024 + chance(seed + i * 5) * 0.024;
    points.slice(1).forEach((point, k) => into.limb(points[k], point, thick, thick, null));
    into.wood.push(tube(points, thick, { sides: 3, seed: i, color: '#b5a68c', tile: 0.8 }));
  }
  for (let i = 0; i < count; i += 1) {
    const clump = clumps[Math.floor(chance(seed + i + 9) * clumps.length)];
    const turn = chance(seed + i * 7) * 6.28;
    const height = 1.5 + chance(seed + i * 11) * 1.1;
    const right = v3(Math.cos(turn), 0, Math.sin(turn)).multiplyScalar(0.95);
    card(into.leaves, { centre: clump.at.clone().add(v3(0, -clump.radius * 0.45 - height, 0)), right, up: v3(0, height, 0), cell: LEAF.vines, tone: [0.75, 0.78, 0.7], normal: v3(-right.z * 0.5, 0.7, right.x * 0.5).normalize(), fold: 0.25 });
  }
}

/** Ferns that have taken root on a trunk. */
function epiphytes(into: Surface3, shape: TrunkShape, seed: number, count: number): void {
  for (let i = 0; i < count; i += 1) {
    const t = 0.25 + chance(seed + i) * 0.35;
    const a = chance(seed + i * 5) * 6.28;
    const p = trunkLine(shape, t).add(v3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(shape.foot * 0.75));
    for (let k = 0; k < 6; k += 1) blade(into, p, a + (k - 2.5) * 0.5, 0.65 + chance(k + seed) * 0.3, 0.3, 0.7, 1.1, LEAF.fern, [0.85, 0.85, 0.8], 3, false);
  }
}

/* ------------------------------ Broadleaf -------------------------- */

/** A straight piece of a tree's wood: its two ends, how thick it is at each, and the bough that it is part of or grows from. None for the trunk and for lianas. */
export interface LimbLine {
  a: THREE.Vector3;
  b: THREE.Vector3;
  thick: number;
  thin: number;
  bough: number | null;
}

/** The wood of each kind of tree that has been drawn, by its seed. The camera goes round it (clearView.ts). */
const drawn = new Map<number, LimbLine[]>();

export function limbsOf(kind: keyof typeof CROWNS): readonly LimbLine[] {
  const { seed } = TRUNKS[kind];
  if (!drawn.has(seed)) TREES[kind].build(true);
  return drawn.get(seed) ?? [];
}

interface BroadleafShape {
  trunk: Omit<TrunkShape, 'sides' | 'rings'>;
  /** Clumps round the crown, and rings of them. */
  crown: Omit<CrownForm, 'branch'>;
  cells: readonly Cell[];
  tone: string;
  branch: number;
  vines?: number;
  ferns?: number;
  /** Where it grows differently from `HABIT`. */
  habit?: Partial<Habit>;
}

/** How a kind of tree grows from its boughs outward. */
interface Habit {
  /** Branches on each bough, sprays of leaves on each branch, and half the width of a spray in metres. */
  branches: number;
  sprays: number;
  size: number;
  /** How steeply branches rise: the least, and how much more by chance. */
  rise: readonly [number, number];
  /** How far a branch carries on the way its bough runs. */
  onward: number;
  /** Where on the branch the sprays begin, 0 to 1. */
  bare: number;
  /** How far the tip of a branch hangs, as a share of its length. */
  hang: number;
  /** How much a spray turns its face up. Low: it stands or hangs. */
  level: number;
  /** How far sprays point down. */
  droop: number;
}
const HABIT: Habit = { branches: 6, sprays: 5, size: 0.62, rise: [0.12, 0.75], onward: 0.7, bare: 0.36, hang: 0.06, level: 0.8, droop: 0 };

/** Where the clumps are, from sim/boughs.ts, which also tells people where they can sit. */
const clumpsOf = ({ trunk: form, crown }: BroadleafShape): Clump[] => clumpsIn(form, crown).map(({ at, radius }) => ({ at: vec(at), radius }));

/** A branch as thin as a finger, three-sided and ending in a point. There are some seventy on a tree. */
function twigWood(from: THREE.Vector3, bend: THREE.Vector3, tip: THREE.Vector3, radius: number, color: string, u: number): THREE.BufferGeometry {
  const surface = new Surface3();
  const tone = rgb(color);
  const way = tip.clone().sub(from).normalize();
  const side = new THREE.Vector3().crossVectors(Math.abs(way.y) > 0.8 ? v3(1, 0, 0) : v3(0, 1, 0), way).normalize();
  const up = new THREE.Vector3().crossVectors(way, side);
  const rim = (at: THREE.Vector3, reach: number, v: number): number[] => Array.from({ length: 4 }, (_, j) => {
    const a = (j / 3) * Math.PI * 2;
    const normal = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
    return surface.vertex(at.x + normal.x * reach, at.y + normal.y * reach, at.z + normal.z * reach, u + j / 6, v, tone, normal);
  });
  const [first, second] = [rim(from, radius, 0), rim(bend, radius * 0.65, from.distanceTo(bend) / 0.9)];
  const end = surface.vertex(tip.x, tip.y, tip.z, u, from.distanceTo(tip) / 0.9, tone, way);
  for (let j = 0; j < 3; j += 1) {
    surface.quad(first[j], first[j + 1], second[j + 1], second[j]);
    surface.indices.push(second[j], second[j + 1], end);
  }
  return surface.build();
}

/**
 * A crown that has grown: each bough forks into branches, and each branch carries sprays of leaves toward its end, turned
 * up to the light. Climbers stop under the lowest bough and monkeys sit on them, so both ask `clumpsOf` where they are.
 */
function branching(shape: BroadleafShape, close: boolean, extraWood: THREE.BufferGeometry[] = []): TreeParts {
  const habit = { ...HABIT, ...shape.habit };
  const full: TrunkShape = { ...shape.trunk, sides: close ? 11 : 6, rings: close ? 9 : 3 };
  const clumps = clumpsOf(shape);
  const { wide, tall, low, radius } = shape.crown;
  const top = trunkLine(full, 1);
  const centre = v3(top.x, low + tall * 0.8, top.z);
  const [spanX, spanY] = [wide + radius, tall + radius];
  const base = rgb(shape.tone);
  const wood = [trunk(full), ...extraWood];
  const surface = new Surface3();
  const limbs: LimbLine[] = [];
  const limb = (a: THREE.Vector3, b: THREE.Vector3, thick: number, thin: number, bough: number | null): void => void limbs.push({ a, b, thick, thin, bough });
  for (let i = 0; i < 8; i += 1) limb(trunkLine(full, i / 8), trunkLine(full, (i + 1) / 8), full.foot + (full.top - full.foot) * Math.pow(i / 8, 0.8), full.foot + (full.top - full.foot) * Math.pow((i + 1) / 8, 0.8), null);
  boughLines(full, clumps, BOUGHS_FROM).forEach((line, c) => {
    const { t } = line;
    const [start, middle, end] = [vec(line.start), vec(line.middle), vec(line.end)];
    const { seed } = full;
    const bough = shape.branch * (1 - 0.3 * t);
    if (close || c % 2 === 0) wood.push(tube([start, middle, end], bough, { sides: close ? 5 : 3, taper: 0.4, seed: c + seed, color: full.color, tile: 1.4 }));
    limb(start, middle, bough, bough * 0.7, c);
    limb(middle, end, bough * 0.7, bough * 0.4, c);
    const curve = new THREE.QuadraticBezierCurve3(start, middle, end);
    const run = end.clone().sub(middle).normalize();
    const reach = clumps[c].radius;
    const hue = 0.86 + chance(seed + c * 3.1) * 0.28;
    for (let b = 0; b < habit.branches; b += 1) {
      const k = seed + c * 41 + b * 2.7;
      const along = 0.5 + (0.5 * (b + 0.6)) / habit.branches;
      const from = curve.getPoint(along);
      const turn = b * 2.4 + c * 1.3;
      const way = v3(Math.cos(turn), habit.rise[0] + habit.rise[1] * chance(k), Math.sin(turn)).addScaledVector(run, habit.onward).normalize();
      const long = reach * (0.75 + 0.6 * chance(k + 1));
      // Up first, then level under the weight of its own leaves.
      const bend = from.clone().addScaledVector(way, long * 0.55).add(v3(0, long * 0.12, 0));
      const tip = from.clone().addScaledVector(way, long).add(v3(0, -long * habit.hang, 0));
      if (close) wood.push(twigWood(from, bend, tip, bough * 0.36, full.color, chance(k + 6)));
      limb(from, bend, bough * 0.36, bough * 0.23, c);
      limb(bend, tip, bough * 0.23, 0, c);
      const twig = new THREE.QuadraticBezierCurve3(from, bend, tip);
      const sprays = close ? habit.sprays : 2;
      for (let i = 0; i < sprays; i += 1) {
        const n = k + i * 1.71;
        const last = i + 1 === sprays;
        const at = twig.getPoint(habit.bare + ((1 - habit.bare) * (i + 0.5)) / sprays).add(v3(0, 0.02 + 0.06 * chance(n + 1), 0));
        // Sprays stand out to the left and right by turns, and the last one goes on where the twig ends.
        const aside = v3(-way.z, 0, way.x).multiplyScalar(last ? (chance(n) - 0.5) * 0.4 : (i % 2 ? 1 : -1) * (0.8 + 0.5 * chance(n)));
        const lie = v3(way.x * 0.35 + aside.x * 0.35 + (chance(n + 2) - 0.5) * 0.9, habit.level, way.z * 0.35 + aside.z * 0.35 + (chance(n + 3) - 0.5) * 0.9).normalize();
        const up = way.clone().add(aside).add(v3(0, -habit.droop, 0)).projectOnPlane(lie).normalize();
        const right = new THREE.Vector3().crossVectors(up, lie);
        const half = (close ? habit.size : habit.size * 1.5) * (0.75 + 0.5 * chance(n + 4));
        at.addScaledVector(up, half * 0.8);
        const [x, y, z] = [(at.x - centre.x) / spanX, (at.y - centre.y) / spanY, (at.z - centre.z) / spanX];
        const normal = v3(x, y * 1.1 + 0.25, z).normalize().multiplyScalar(0.6).addScaledVector(lie, 0.6).normalize();
        const light = (0.45 + 0.55 * Math.min(1, Math.hypot(x, y, z))) * (0.72 + 0.34 * THREE.MathUtils.clamp(y / 2 + 0.5, 0, 1)) * hue * (0.9 + 0.2 * chance(n + 5));
        card(surface, { centre: at, right: right.multiplyScalar(half), up: up.multiplyScalar(half), cell: shape.cells[(i + b + c) % shape.cells.length], tone: [base[0] * light, base[1] * light, base[2] * light], normal, fold: close && i % 2 ? half * 0.3 : 0 });
      }
    }
  });
  if (close) {
    drawn.set(full.seed, limbs);
    lianas({ wood, leaves: surface, limb }, clumps, full.seed, shape.vines ?? 0);
    epiphytes(surface, full, full.seed + 4, shape.ferns ?? 0);
  }
  return { wood: mergeIndexed(wood), leaves: surface.build() };
}

/* -------------------------------- Palms ---------------------------- */

interface PalmStem {
  x: number;
  z: number;
  height: number;
  lean: number;
  seed: number;
}

function palm(stems: PalmStem[], radius: number, color: string, fronds: number, length: number, width: number, cell: Cell, rise: number, hang: number, close: boolean, bunch: { color: string; size: number; drop: number; strands?: number }): TreeParts {
  const wood: THREE.BufferGeometry[] = [];
  const surface = new Surface3();
  for (const stem of stems) {
    const shape: TrunkShape = { height: stem.height, foot: radius * 1.25, top: radius * 0.8, sides: close ? 8 : 5, rings: close ? 7 : 2, lean: stem.lean, seed: stem.seed, color, flare: 0.5, roots: 7, tile: 0.9 };
    const top = trunkLine(shape, 1).add(v3(stem.x, 0, stem.z));
    wood.push(trunk(shape).translate(stem.x, 0, stem.z));
    // A smooth green sheath where the fronds leave the stem.
    wood.push(tube([top.clone().add(v3(0, -0.15, 0)), top.clone().add(v3(0, 0.75, 0))], radius * 1.05, { sides: close ? 7 : 4, taper: 0.5, color: '#7f8f4c', seed: stem.seed, tile: 3 }));
    const count = close ? fronds : Math.ceil(fronds * 0.7);
    for (let i = 0; i < count; i += 1) {
      const k = stem.seed + i * 1.37;
      const age = i / count;
      const heading = i * 2.4 + stem.seed;
      const light = 0.95 + chance(k) * 0.3;
      blade(surface, top.clone().add(v3(0, 0.62 - age * 0.35, 0)), heading, length * (0.85 + chance(k + 1) * 0.3), width, rise * (1.15 - age * 0.9), hang * (0.75 + age * 0.5), cell, [light, light, light * 0.95], close ? 6 : 3, true, 0.5);
    }
    for (const side of [0.6, 3.4]) {
      const at = top.clone().add(v3(Math.cos(stem.seed + side) * radius * 2.4, -bunch.drop, Math.sin(stem.seed + side) * radius * 2.4));
      if (close && bunch.strands) {
        // Berries sit so close along the strands that each looks like one dark cord. They hang like the hairs of a broom.
        for (let i = 0; i < bunch.strands; i += 1) {
          const a = i * 2.4 + side;
          const out = v3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(0.05 + 0.13 * chance(i + side));
          const long = 0.42 + 0.22 * chance(i * 3 + side);
          wood.push(tube([at, at.clone().add(out).add(v3(0, -long * 0.3, 0)), at.clone().addScaledVector(out, 1.25).add(v3(0, -long, 0))], bunch.size, { sides: 3, taper: 0.7, seed: i, color: bunch.color, tile: 0.3 }));
        }
      } else if (close) for (let i = 0; i < 16; i += 1) wood.push(tint(new THREE.SphereGeometry(bunch.size, 5, 3), bunch.color, 0.7).translate(at.x + (chance(i + side) - 0.5) * 0.2, at.y - i * 0.036, at.z + (chance(i * 2 + side) - 0.5) * 0.2));
      else wood.push(tint(new THREE.SphereGeometry(0.16, 5, 4).scale(1, 2, 1), bunch.color, 0.7).translate(at.x, at.y - 0.3, at.z));
    }
  }
  return { wood: mergeIndexed(wood), leaves: surface.build() };
}

/* ------------------------------ Species ---------------------------- */

export type TreeKind = 'canopy_round' | 'canopy_tall' | 'canopy_flat' | 'copaiba' | 'igapo' | 'samauma' | 'acai' | 'peach_palm' | 'cacao' | 'manioc' | 'bush' | 'heliconia';

const CANOPY: Record<'canopy_round' | 'canopy_tall' | 'canopy_flat', BroadleafShape> = {
  canopy_round: { trunk: { ...TRUNKS.canopy_round, color: '#a39a8c', moss: 0.8 }, crown: CROWNS.canopy_round, cells: [LEAF.laurel, LEAF.sparse], tone: '#eef2e4', branch: CROWNS.canopy_round.branch, vines: 2, ferns: 1 },
  canopy_tall: { trunk: { ...TRUNKS.canopy_tall, color: '#8f8577', moss: 0.6 }, crown: CROWNS.canopy_tall, cells: [LEAF.broad], tone: '#e6efdc', branch: CROWNS.canopy_tall.branch, vines: 3, ferns: 1, habit: { branches: 5, sprays: 4, size: 0.72, rise: [0.5, 0.8], onward: 0.9, hang: 0 } },
  canopy_flat: { trunk: { ...TRUNKS.canopy_flat, color: '#b3a897', moss: 1 }, crown: CROWNS.canopy_flat, cells: [LEAF.laurel], tone: '#fbfbe6', branch: CROWNS.canopy_flat.branch, vines: 1, ferns: 2, habit: { branches: 5, sprays: 4, size: 0.68, rise: [0.05, 0.3], onward: 1, bare: 0.3, hang: 0, level: 1.3 } },
};

/** Where a monkey could sit: the middle of the most level boughs, with the way each bough runs. */
export function seats(kind: TreeKind): Array<{ at: THREE.Vector3; along: THREE.Vector3 }> {
  if (!(kind in CANOPY)) return [];
  const shape = CANOPY[kind as keyof typeof CANOPY];
  const clumps = clumpsOf(shape);
  return boughLines(shape.trunk, clumps, BOUGHS_FROM)
    .map(({ start, middle }) => [vec(start), vec(middle)] as const)
    .sort(([a, b], [c, d]) => (b.y - a.y) / b.distanceTo(a) - (d.y - c.y) / d.distanceTo(c))
    .slice(0, 3)
    .map(([start, middle]) => ({ at: start.clone().lerp(middle, 0.8).add(v3(0, shape.branch * 0.75, 0)), along: middle.clone().sub(start).normalize() }));
}

function igapo(close: boolean): TreeParts {
  const roots = Array.from({ length: close ? 9 : 5 }, (_, i) => {
    const a = i * 0.72;
    const reach = 0.75 + chance(i) * 0.6;
    return tube([v3(Math.cos(a) * reach, -0.5, Math.sin(a) * reach), v3(Math.cos(a) * reach * 0.8, 0.8, Math.sin(a) * reach * 0.8), v3(0, 2.1 + chance(i * 3) * 0.6, 0)], 0.05, { sides: close ? 5 : 3, taper: 1.5, seed: i, color: '#7d7263', foot: 0.5 });
  });
  return branching(
    { trunk: { ...TRUNKS.igapo, color: '#857a6b', moss: 0.9 }, crown: CROWNS.igapo, cells: [LEAF.sparse, LEAF.laurel], tone: '#d6e4d2', branch: CROWNS.igapo.branch, vines: 1, habit: { branches: 5, sprays: 4, size: 0.6, rise: [0, 0.6], hang: 0.22, level: 0.6, droop: 0.5 } },
    close,
    roots,
  );
}

/** Kapok: a pale column above the forest, plank roots, and a wide flat crown. */
export function samauma(scale: number, close: boolean): TreeParts {
  const color = '#c4bbad';
  const count = close ? 8 : 6;
  const fins = Array.from({ length: count }, (_, i) => buttress((i / count) * Math.PI * 2 + 0.3, 3.4 + chance(i) * 1.6, 4.6 + chance(i * 2) * 2.4, 0.2, color, 0.7));
  const parts = branching(
    { trunk: { height: 25, foot: 1.05, top: 0.62, flare: 0.35, roots: 8, lean: 0.6, seed: 3.3, color, moss: 0.35, tile: 2 }, crown: { wide: 9, tall: 1.9, low: 23.2, clumps: 20, radius: 3.0, flat: 1 }, cells: [LEAF.kapok], tone: '#f4f6e6', branch: 0.4, vines: 3, ferns: 3, habit: { branches: 5, sprays: 6, size: 1.2, rise: [0.1, 0.5], onward: 1, bare: 0.42, hang: 0, level: 1.1 } },
    close,
    fins,
  );
  parts.wood.scale(scale, scale, scale);
  parts.leaves.scale(scale, scale, scale);
  return parts;
}

const CACAO: TrunkForm = { height: 3.0, foot: 0.12, top: 0.06, flare: 0.3, roots: 4, lean: 0.3, seed: 5.2 };
/** Across half a pod, and how far up the trunk each one hangs. */
const POD = 0.075;
export const POD_HEIGHTS = [0.7, 1.0, 1.35, 1.7, 1.2, 2.0] as const;

/** The pods of one cacao tree, each against the bark. Apart from the tree, because they can be picked (pods.ts). */
export function cacaoPods(): THREE.BufferGeometry {
  return mergeIndexed(POD_HEIGHTS.map((y, i) => {
    const [turn, t] = [i * 2.3, y / CACAO.height];
    // The trunk leans, so each pod is measured from the middle of the trunk at its own height.
    const at = trunkLine(CACAO, t).add(v3(Math.cos(turn), 0, Math.sin(turn)).multiplyScalar(trunkReach(CACAO, turn, t) + POD * 0.75));
    return tint(new THREE.SphereGeometry(POD, 8, 6).scale(1, 2, 1), ['#d9a02a', '#a8452a', '#c4702c'][i % 3], 0.7).translate(at.x, y, at.z);
  }));
}

function cacao(close: boolean, habit: Partial<Habit> = { branches: 4, sprays: 3 }): TreeParts {
  return branching({ trunk: { ...CACAO, color: '#8a7864', moss: 1, tile: 1 }, crown: { wide: 1.2, tall: 0.75, low: 2.3, clumps: 7, radius: 0.95 }, cells: [LEAF.cacao], tone: '#f0f0e0', branch: 0.05, habit: { size: 0.42, rise: [0, 0.5], bare: 0.3, hang: 0.25, level: 0.55, droop: 0.9, ...habit } }, close);
}

function manioc(close: boolean): TreeParts {
  const wood: THREE.BufferGeometry[] = [];
  const surface = new Surface3();
  for (let s = 0; s < 3; s += 1) {
    const a = s * 2.1;
    const top = v3(Math.cos(a) * 0.3, 1.25 + s * 0.12, Math.sin(a) * 0.3);
    wood.push(tube([v3(Math.cos(a) * 0.04, -0.1, Math.sin(a) * 0.04), top], 0.02, { sides: close ? 5 : 3, taper: 0.7, color: '#a07a5e', seed: s }));
    const leaves = close ? 9 : 5;
    for (let i = 0; i < leaves; i += 1) {
      const turn = i * 2.4 + s;
      const t = i / leaves;
      const reach = 0.16 + t * 0.26;
      const centre = top.clone().add(v3(Math.cos(turn) * reach, 0.18 - t * 0.42, Math.sin(turn) * reach));
      const out = v3(Math.cos(turn), 0, Math.sin(turn));
      const lie = out.clone().multiplyScalar(0.55).add(v3(0, 0.84, 0));
      const right = v3(-out.z, 0, out.x);
      const half = close ? 0.24 : 0.32;
      const light = 0.85 + chance(i + s * 5) * 0.4;
      card(surface, { centre, right: right.clone().multiplyScalar(half), up: new THREE.Vector3().crossVectors(right, lie).multiplyScalar(-half), cell: LEAF.manioc, tone: [light, light, light], normal: lie.clone().add(v3(0, 0.5, 0)).normalize(), fold: close ? -0.05 : 0 });
    }
  }
  return { wood: mergeIndexed(wood), leaves: surface.build() };
}

/** Knee-high to head-high growth under the trees: a few stems from one foot, each with sprays of its own kind of leaf. */
function bush(close: boolean, stems = 7, sprays = close ? 6 : 3): TreeParts {
  const wood: THREE.BufferGeometry[] = [];
  const surface = new Surface3();
  const base = rgb('#f2f4e4');
  const cells = [LEAF.broad, LEAF.sparse, LEAF.cacao];
  for (let s = 0; s < stems; s += 1) {
    const a = s * 2.4;
    const out = v3(Math.cos(a), 0, Math.sin(a));
    // The outer stems lean over and are shorter, so that it makes a mound.
    const lean = 0.95 * Math.sqrt(s / stems) * (0.85 + 0.3 * chance(s));
    const tall = 1.5 - 0.85 * lean + 0.25 * (chance(s + 3) - 0.5);
    const [foot, bend, tip] = [v3(0, -0.1, 0), out.clone().multiplyScalar(lean * 0.4).add(v3(0, tall * 0.6, 0)), out.clone().multiplyScalar(lean).add(v3(0, tall, 0))];
    wood.push(tube([foot, bend, tip], 0.02, { sides: 3, taper: 0.4, color: '#85755e', seed: s }));
    const stem = new THREE.QuadraticBezierCurve3(foot, bend, tip);
    for (let i = 0; i < sprays; i += 1) {
      const n = s * 7 + i * 1.71;
      const t = 0.12 + (0.88 * (i + 0.8)) / sprays;
      const turn = a + i * 2.4;
      const way = i + 1 === sprays ? out.clone().multiplyScalar(0.7).add(v3(0, 0.7, 0)) : v3(Math.cos(turn), 0.25 + 0.4 * chance(n), Math.sin(turn));
      const lie = v3(-way.x * 0.5 + (chance(n + 1) - 0.5) * 0.5, 1, -way.z * 0.5 + (chance(n + 2) - 0.5) * 0.5).normalize();
      const up = way.projectOnPlane(lie).normalize();
      const half = (close ? 0.44 : 0.62) * (0.8 + 0.45 * chance(n + 3));
      const at = stem.getPoint(Math.min(1, t)).addScaledVector(up, half * 0.85);
      const light = (0.6 + 0.4 * Math.min(1, at.y / 1.3)) * (0.86 + 0.28 * chance(n + 4));
      card(surface, { centre: at, right: new THREE.Vector3().crossVectors(up, lie).multiplyScalar(half), up: up.multiplyScalar(half), cell: cells[s % 3], tone: [base[0] * light, base[1] * light, base[2] * light], normal: v3(at.x, 0.7, at.z).normalize().multiplyScalar(0.6).addScaledVector(lie, 0.6).normalize(), fold: 0 });
    }
  }
  return { wood: mergeIndexed(wood), leaves: surface.build() };
}

/** Wild heliconia: tall paddle leaves and a few red bracts. */
function heliconia(close: boolean): TreeParts {
  const surface = new Surface3();
  const wood: THREE.BufferGeometry[] = [];
  const count = close ? 9 : 6;
  for (let i = 0; i < count; i += 1) {
    const heading = i * 2.4;
    const stalk = 0.5 + chance(i) * 0.7;
    const foot = v3(Math.cos(heading) * 0.12, 0, Math.sin(heading) * 0.12);
    const from = foot.clone().add(v3(Math.cos(heading) * 0.12, stalk, Math.sin(heading) * 0.12));
    wood.push(tube([foot, from], 0.018, { sides: 3, color: '#6f8a3e', seed: i }));
    const light = 1.0 + chance(i * 3) * 0.45;
    blade(surface, from, heading, 1.0 + chance(i * 2) * 0.5, 0.36, 0.95, 0.75, LEAF.paddle, [light, light * 1.02, light * 0.9], close ? 5 : 3, false, 0.3);
  }
  if (close) {
    for (let i = 0; i < 7; i += 1) wood.push(tint(new THREE.ConeGeometry(0.045, 0.2, 4), i % 2 ? '#c8321e' : '#dc6a22', 0.8).rotateZ((i % 2 ? 1 : -1) * 1.1).translate((i % 2 ? -1 : 1) * 0.07, 1.15 + i * 0.075, 0.05));
    wood.push(tube([v3(0, 0, 0.05), v3(0, 1.7, 0.05)], 0.012, { sides: 3, color: '#a83a20' }));
  }
  return { wood: mergeIndexed(wood), leaves: surface.build() };
}

/** What each kind is made of, and how far away it changes to a lighter version. */
export const TREES: Record<TreeKind, { bark: Bark; build(close: boolean): TreeParts; near: number; middle: number; sway: number; tall: number; /** Its branches show, so they bend with its leaves (leafMaterial.ts). */ boughs?: boolean }> = {
  canopy_round: { bark: 'trunk', build: (close) => branching(CANOPY.canopy_round, close), near: 44, middle: 112, sway: 0.09, tall: 14, boughs: true },
  canopy_tall: { bark: 'trunk', build: (close) => branching(CANOPY.canopy_tall, close), near: 44, middle: 112, sway: 0.09, tall: 14, boughs: true },
  canopy_flat: { bark: 'trunk', build: (close) => branching(CANOPY.canopy_flat, close), near: 44, middle: 112, sway: 0.09, tall: 14, boughs: true },
  copaiba: { bark: 'trunk', build: (close) => branching({ trunk: { ...TRUNKS.copaiba, color: '#b08a72', moss: 0.4 }, crown: CROWNS.copaiba, cells: [LEAF.fine], tone: '#eef0dc', branch: CROWNS.copaiba.branch, vines: 2, ferns: 1, habit: { sprays: 4, size: 0.66, rise: [0.1, 0.6], hang: 0.16, droop: 0.2 } }, close), near: 44, middle: 112, sway: 0.09, tall: 14, boughs: true },
  igapo: { bark: 'trunk', build: igapo, near: 44, middle: 112, sway: 0.09, tall: 14, boughs: true },
  samauma: { bark: 'trunk', build: (close) => samauma(1, close), near: 80, middle: 170, sway: 0.09, tall: 14, boughs: true },
  acai: { bark: 'palm', build: (close) => palm([{ x: 0, z: 0, height: 9.4, lean: 0.7, seed: 1 }, { x: 0.28, z: -0.2, height: 7.4, lean: -0.8, seed: 3.1 }, { x: -0.22, z: 0.26, height: 5.6, lean: 0.9, seed: 5.3 }], 0.075, '#bdb3a4', 10, 2.7, 1.35, LEAF.acai, 0.75, 1.35, close, { color: '#2a1a36', size: 0.02, drop: 0.25, strands: 9 }), near: 44, middle: 112, sway: 0.09, tall: 14 },
  peach_palm: { bark: 'palm', build: (close) => palm([{ x: 0, z: 0, height: 8.2, lean: 0.4, seed: 2 }], 0.13, '#9c8f7c', 15, 3.1, 1.5, LEAF.peach, 0.95, 1.2, close, { color: '#d2622a', size: 0.04, drop: 0.35 }), near: 44, middle: 112, sway: 0.09, tall: 14 },
  cacao: { bark: 'trunk', build: cacao, near: 34, middle: 90, sway: 0.03, tall: 4 },
  manioc: { bark: 'trunk', build: manioc, near: 22, middle: 70, sway: 0.04, tall: 1.6 },
  bush: { bark: 'trunk', build: bush, near: 26, middle: 70, sway: 0.04, tall: 1.6 },
  heliconia: { bark: 'trunk', build: heliconia, near: 26, middle: 70, sway: 0.06, tall: 1.6 },
};

/** Far thickets are pictures of these. A picture costs the same however much is in it, and they have to close the view. */
export function thickened(kind: TreeKind): TreeParts {
  const mound = bush(true, 22, 8);
  if (kind === 'bush') return mound;
  const tree = cacao(true, { branches: 9, sprays: 6, size: 0.5 });
  return { wood: tree.wood, leaves: mergeIndexed([tree.leaves, mound.leaves.scale(1.5, 1.6, 1.5)]) };
}

/** Shared with the plants on the forest floor. */
export { blade, card };
