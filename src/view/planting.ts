/* ================================================================== */
/*  What grows where, patch by patch. Trees stand where the sim puts   */
/*  them, because they have trunks to bump into. Bushes and far        */
/*  thickets have none, so they are placed here.                       */
/* ================================================================== */

import * as THREE from 'three';
import { gap } from '../data/planet';
import { BLUFF, PORT, ROUTES, TRAILS } from '../data/places';
import { WORLD_SEED } from '../data/rules';
import { canopyKind, stretchOf } from '../sim/climb';
import { getLayout, type TreeDef } from '../sim/layout';
import { distance, polylineDistance, roundFbm } from '../sim/math';
import { createRng } from '../sim/rng';
import { farTrailDistance, groundHeight } from '../sim/terrain';
import type { Solid } from '../sim/solids';
import { PATCHES, patchOf, treesIn } from '../sim/woods';
import type { TreeKind } from './trees';

export interface Standing {
  kind: TreeKind;
  x: number;
  y: number;
  z: number;
  scale: number;
  yaw: number;
  /** Which one of its kind it is, for its shape (sim/climb.ts). */
  nth: number;
}

/** Small plants are simply gone in the distance. */
export const SMALL: readonly TreeKind[] = ['bush', 'heliconia', 'manioc', 'cacao'];
const [CLEAR, LOW_BUSH, LOW_THICKET] = [2.6, 0.7, 0.9];

function kindOf(tree: TreeDef, index: number): TreeKind | null {
  if (tree.species === 'great_samauma' || tree.species === 'felled') return null;
  if (tree.species === 'igapo_tree') return 'igapo';
  if (tree.species === 'canopy') return canopyKind(index);
  return tree.species;
}

/** Whether this ground is kept open: trails, the town and the port. */
function kept(x: number, z: number): boolean {
  return TRAILS.some((name) => polylineDistance(x, z, ROUTES[name]) < CLEAR) || farTrailDistance(x, z, CLEAR) < CLEAR || distance(x, z, BLUFF.x, BLUFF.z) < BLUFF.ditchRadius + 2 || distance(x, z, PORT.x, PORT.z) < 20;
}

/** Metres to either side of a trail where nothing bigger than a bush grows, so that the way ahead stays open. */
const OPEN = 4.5;
const nearestTrail = (x: number, z: number): number => Math.min(farTrailDistance(x, z, OPEN + 1), ...TRAILS.map((name) => polylineDistance(x, z, ROUTES[name])));

/** The bushes round one tree. */
function bushes(tree: TreeDef, random: () => number): Standing[] {
  const found: Standing[] = [];
  if (tree.species === 'manioc' || tree.species === 'great_samauma') return found;
  for (let i = 0; i < 3; i += 1) {
    const x = tree.x + (random() - 0.5) * 9;
    const z = tree.z + (random() - 0.5) * 9;
    const h = groundHeight(x, z);
    if (h < LOW_BUSH || random() < 0.25 || kept(x, z)) continue;
    found.push({ kind: random() < 0.3 ? 'heliconia' : 'bush', x, y: h - 0.05, z, yaw: random() * 6.28, scale: 0.6 + random() * random() * 2.2, nth: found.length });
  }
  return found;
}

/** Tall undergrowth by a far tree, where a real forest closes the view. Only ever seen as a picture (impostors.ts). */
function thicket(tree: TreeDef, random: () => number): Standing[] {
  if (['manioc', 'cacao', 'great_samauma', 'igapo_tree'].includes(tree.species)) return [];
  const [turn, off, size, roll] = [random() * 6.28, 2 + random() * 4, random(), random()];
  const [x, z] = [tree.x + Math.cos(turn) * off, tree.z + Math.sin(turn) * off];
  const h = groundHeight(x, z);
  if (h < LOW_THICKET || kept(x, z)) return [];
  const kind = roll < 0.75 ? ('bush' as const) : ('cacao' as const);
  return [{ kind, x, y: h - 0.3, z, yaw: 0, scale: kind === 'bush' ? 2.2 + size * 1.6 : 1.3 + size * 0.7, nth: Math.floor(size * 100) }];
}

/** How close the forest stands at a place: about -0.4 in its gaps, 0.4 in its thickest clumps. */
const clump = (x: number, z: number): number => roundFbm(x, z, 46, 83);

/** A spot beside a tree with room for something bigger than a bush, or null. */
function beside(tree: TreeDef, random: () => number, near: number, far: number): { x: number; y: number; z: number } | null {
  const [turn, off] = [random() * 6.28, near + random() * (far - near)];
  const [x, z] = [tree.x + Math.cos(turn) * off, tree.z + Math.sin(turn) * off];
  const h = groundHeight(x, z);
  const roomy = h >= LOW_THICKET && !kept(x, z) && nearestTrail(x, z) > OPEN && getLayout().colliders.clearance(x, z) > 0.5;
  return roomy ? { x, y: h - 0.1, z } : null;
}

const IN_FOREST: ReadonlyArray<TreeDef['species']> = ['canopy', 'copaiba', 'samauma'];

/** Young trees and palms under the tall ones, in clumps, for High. Their stems are in the way there: see `youngStems`. */
function understory(tree: TreeDef, random: () => number): Standing[] {
  const found: Standing[] = [];
  const thick = clump(tree.x, tree.z);
  for (let i = 0; i < 4; i += 1) {
    const [roll, size, yaw, spot] = [random(), random(), random() * 6.28, beside(tree, random, 1.8, 6.5)];
    if (!spot || !IN_FOREST.includes(tree.species) || random() > 0.45 + thick * 1.4) continue;
    const [kind, scale]: [TreeKind, number] = roll < 0.26 ? ['acai', 0.3 + size * 0.35] : roll < 0.52 ? [canopyKind(Math.floor(size * 997)), 0.28 + size * 0.3] : roll < 0.78 ? ['cacao', 0.8 + size * 0.9] : roll < 0.92 ? ['bush', 1.7 + size * 0.9] : ['heliconia', 1.2 + size * 0.4];
    found.push({ kind, ...spot, yaw, scale, nth: Math.floor(size * 100) });
  }
  return found;
}

/** Half-grown trees far off, in layers under the tall ones, so that no bare sky shows between the trunks. Pictures, like `thicket`. */
function layers(tree: TreeDef, random: () => number): Standing[] {
  const found: Standing[] = [];
  const thick = clump(tree.x, tree.z);
  for (let i = 0; i < 3; i += 1) {
    const [roll, size, spot] = [random(), random(), beside(tree, random, 2.5, 7)];
    if (!spot || !IN_FOREST.includes(tree.species) || random() > 0.75 + thick) continue;
    const [kind, scale]: [TreeKind, number] = roll < 0.55 ? [canopyKind(Math.floor(size * 997)), 0.4 + size * 0.42] : roll < 0.7 ? ['acai', 0.45 + size * 0.35] : ['bush', 2.6 + size * 1.8];
    found.push({ kind, ...spot, yaw: 0, scale, nth: Math.floor(size * 100) });
  }
  return found;
}

interface Known {
  /** For each tree, which one of its kind it is, and its kind. */
  kinds: Array<TreeKind | null>;
  nths: Uint32Array;
  /** The valley was planted from one long row of chances, so its bushes are all placed together. By tree. */
  bushes: Standing[][];
  thickets: Standing[][];
}
let known: Known | null = null;

function know(): Known {
  if (known) return known;
  const { trees, wildFrom } = getLayout();
  const counts = new Map<TreeKind, number>();
  const nths = new Uint32Array(trees.length);
  const kinds = trees.map((tree, index) => {
    const kind = kindOf(tree, index);
    if (!kind) return null;
    nths[index] = counts.get(kind) ?? 0;
    counts.set(kind, nths[index] + 1);
    return kind;
  });
  const [bushRandom, thicketRandom] = [createRng(WORLD_SEED + 7), createRng(WORLD_SEED + 19)];
  const valley = trees.slice(0, wildFrom);
  known = { kinds, nths, bushes: valley.map((tree) => bushes(tree, bushRandom)), thickets: valley.map((tree) => thicket(tree, thicketRandom)) };
  return known;
}

export function standingTree(index: number): Standing | null {
  const { kinds, nths } = know();
  const kind = kinds[index];
  if (!kind) return null;
  const { x, z, scale, yaw } = getLayout().trees[index];
  return { kind, x, y: groundHeight(x, z) - 0.05, z, scale, yaw, nth: nths[index] };
}

/** All that grows in one patch, with its thickets apart. Always the same for the same patch. */
export function growPatch(across: number, down: number): { plants: Standing[]; young: Standing[]; thickets: Standing[] } {
  const { trees, wildFrom } = getLayout();
  const { bushes: valley, thickets: valleyThickets } = know();
  const random = createRng(WORLD_SEED + 2200 + down * PATCHES + across);
  // Chances of their own, so that they move nothing that grew here before them.
  const more = createRng(WORLD_SEED + 9100 + down * PATCHES + across);
  const [plants, young, thickets]: [Standing[], Standing[], Standing[]] = [[], [], []];
  for (const index of treesIn(across, down)) {
    const tree = standingTree(index);
    if (tree) plants.push(tree);
    plants.push(...(index < wildFrom ? valley[index] : bushes(trees[index], random)));
    thickets.push(...(index < wildFrom ? valleyThickets[index] : thicket(trees[index], random)));
    young.push(...understory(trees[index], more));
    thickets.push(...layers(trees[index], more));
  }
  return { plants, young, thickets };
}

/** How thick the stem of each kind is at the knee, before its scale, and for a palm the whole clump. Leafy plants are pushed aside. */
const STEM: Partial<Record<TreeKind, number>> = { acai: 0.3, cacao: 0.12, canopy_round: 0.42, canopy_tall: 0.42, canopy_flat: 0.42 };
const stems = new Map<number, Solid[]>();

/** The stems of the young trees within a step of a point, for whoever walks where they are drawn. Each belongs to the patch of the tree it grew beside, up to 7 metres off. */
export function youngStems(x: number, z: number): Solid[] {
  const found: Solid[] = [];
  const patches = new Set([-8, 8].flatMap((dx) => [-8, 8].map((dz) => patchOf(z + dz) * PATCHES + patchOf(x + dx))));
  for (const patch of patches) {
    let known = stems.get(patch);
    if (!known) {
      known = growPatch(patch % PATCHES, Math.floor(patch / PATCHES)).young.flatMap((tree) => {
        const r = (STEM[tree.kind] ?? 0) * tree.scale;
        return r ? [{ ax: tree.x, az: tree.z, bx: tree.x, bz: tree.z, r, low: tree.y - 1, high: tree.y + 3 }] : [];
      });
      if (stems.size > 40) stems.clear();
      stems.set(patch, known);
    }
    for (const stem of known) if (Math.abs(gap(stem.ax - x)) < 1.5 && Math.abs(gap(stem.az - z)) < 1.5) found.push(stem);
  }
  return found;
}

/** The plants of the first valley, trees first. */
export function standingPlants(): Standing[] {
  const { wildFrom } = getLayout();
  return [...Array.from({ length: wildFrom }, (_, index) => standingTree(index)).filter((tree) => tree !== null), ...know().bushes.flat()];
}

/** The far thickets of the first valley. */
/** Every young tree in the world. For tests. */
export const youngTrees = (): Standing[] => Array.from({ length: PATCHES * PATCHES }, (_, i) => growPatch(i % PATCHES, Math.floor(i / PATCHES)).young).flat();

export const farThickets = (): Standing[] => know().thickets.flat();

const [place, turn, up, size] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3(0, 1, 0), new THREE.Vector3()];

/** How high a plant's far picture is, next to one of size 1, and how wide for that height. The same tree up close is as high. */
export function cardOf({ scale, nth }: Standing): readonly [tall: number, wide: number] {
  const [sx, sy, sz] = stretchOf(nth);
  return [scale * sy, (sx + sz) / 2 / sy];
}

/** Where a plant stands, how big, and which way round. */
export function matrixOf({ x, y, z, yaw, scale, nth }: Standing, into: THREE.Matrix4): THREE.Matrix4 {
  return into.compose(place.set(x, y, z), turn.setFromAxisAngle(up, yaw), size.set(...stretchOf(nth)).multiplyScalar(scale));
}
