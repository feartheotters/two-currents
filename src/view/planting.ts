/* ================================================================== */
/*  What grows where, patch by patch. Trees stand where the sim puts   */
/*  them, because they have trunks to bump into. Bushes and far        */
/*  thickets have none, so they are placed here.                       */
/* ================================================================== */

import * as THREE from 'three';
import { BLUFF, PORT, ROUTES, TRAILS } from '../data/places';
import { WORLD_SEED } from '../data/rules';
import { canopyKind, stretchOf } from '../sim/climb';
import { getLayout, type TreeDef } from '../sim/layout';
import { distance, polylineDistance } from '../sim/math';
import { createRng } from '../sim/rng';
import { farTrailDistance, groundHeight } from '../sim/terrain';
import { PATCHES, treesIn } from '../sim/woods';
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
export function growPatch(across: number, down: number): { plants: Standing[]; thickets: Standing[] } {
  const { trees, wildFrom } = getLayout();
  const { bushes: valley, thickets: valleyThickets } = know();
  const random = createRng(WORLD_SEED + 2200 + down * PATCHES + across);
  const [plants, thickets]: [Standing[], Standing[]] = [[], []];
  for (const index of treesIn(across, down)) {
    const tree = standingTree(index);
    if (tree) plants.push(tree);
    plants.push(...(index < wildFrom ? valley[index] : bushes(trees[index], random)));
    thickets.push(...(index < wildFrom ? valleyThickets[index] : thicket(trees[index], random)));
  }
  return { plants, thickets };
}

/** The plants of the first valley, trees first. */
export function standingPlants(): Standing[] {
  const { wildFrom } = getLayout();
  return [...Array.from({ length: wildFrom }, (_, index) => standingTree(index)).filter((tree) => tree !== null), ...know().bushes.flat()];
}

/** The far thickets of the first valley. */
export const farThickets = (): Standing[] => know().thickets.flat();

const [place, turn, up, size] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3(0, 1, 0), new THREE.Vector3()];

/** Where a plant stands, how big, and which way round. */
export function matrixOf({ x, y, z, yaw, scale, nth }: Standing, into: THREE.Matrix4): THREE.Matrix4 {
  return into.compose(place.set(x, y, z), turn.setFromAxisAngle(up, yaw), size.set(...stretchOf(nth)).multiplyScalar(scale));
}
