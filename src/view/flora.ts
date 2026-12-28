/* ================================================================== */
/*  Everything that grows: the forest and its bushes, the small plants */
/*  at your feet, the Great Samaúma, and the Victoria lilies.          */
/*  Where trees stand comes from the sim, because they have trunks to  */
/*  bump into. Shapes are in trees.ts, distance rules in forest.ts.    */
/* ================================================================== */

import * as THREE from 'three';
import { BLUFF, PORT, ROUTES, TRAILS } from '../data/places';
import { WORLD_SEED } from '../data/rules';
import { canopyKind } from '../sim/climb';
import { distance, polylineDistance } from '../sim/math';
import { createRng } from '../sim/rng';
import { getLayout, type TreeDef } from '../sim/layout';
import { groundHeight } from '../sim/terrain';
import type { Body } from '../sim/types';
import type { Assets } from './assets';
import { Forest, type Standing } from './forest';
import { leafMaterial, updateLeaves } from './leafMaterial';
import { LilyPads } from './lilies';
import type { Quality } from './quality';
import { samauma, type TreeKind } from './trees';
import { Undergrowth } from './undergrowth';

export interface Flora {
  forest: Forest;
  /** `bodies` are the people who may be on a lily pad and weigh it down. */
  update(camera: THREE.PerspectiveCamera, focus: THREE.Vector3, waterLevel: number, time: number, bodies?: readonly Body[]): void;
  setQuality(quality: Quality): void;
}

/* ------------------------------ Placement -------------------------- */

function kindOf(tree: TreeDef, index: number): TreeKind | null {
  if (tree.species === 'great_samauma') return null;
  if (tree.species === 'igapo_tree') return 'igapo';
  if (tree.species === 'canopy') return canopyKind(index);
  return tree.species;
}

function polylineNear(x: number, z: number): boolean {
  return TRAILS.some((name) => polylineDistance(x, z, ROUTES[name]) < 2.6) || distance(x, z, BLUFF.x, BLUFF.z) < BLUFF.ditchRadius + 2 || distance(x, z, PORT.x, PORT.z) < 20;
}

export function standingPlants(): Standing[] {
  const plants: Standing[] = [];
  getLayout().trees.forEach((tree, index) => {
    const kind = kindOf(tree, index);
    if (kind) plants.push({ kind, x: tree.x, y: groundHeight(tree.x, tree.z) - 0.05, z: tree.z, scale: tree.scale, yaw: tree.yaw, far: tree.species !== 'manioc' && tree.species !== 'cacao' });
  });
  // Bushes have no collision, so they are placed here, not in the sim layout.
  const random = createRng(WORLD_SEED + 7);
  for (const tree of getLayout().trees) {
    if (tree.species === 'manioc' || tree.species === 'great_samauma') continue;
    for (let i = 0; i < 3; i += 1) {
      const x = tree.x + (random() - 0.5) * 9;
      const z = tree.z + (random() - 0.5) * 9;
      const h = groundHeight(x, z);
      if (h < 0.7 || random() < 0.25 || polylineNear(x, z)) continue;
      plants.push({ kind: random() < 0.3 ? 'heliconia' : 'bush', x, y: h - 0.05, z, yaw: random() * 6.28, scale: 0.6 + random() * random() * 2.2, far: false });
    }
  }
  return plants;
}

/** Tall undergrowth among the far trees, where a real forest closes the view. Only ever seen as pictures (impostors.ts). */
export function farThickets(): Standing[] {
  const random = createRng(WORLD_SEED + 19);
  return getLayout().trees.flatMap((tree) => {
    if (['manioc', 'cacao', 'great_samauma', 'igapo_tree'].includes(tree.species)) return [];
    const [turn, off, size, roll] = [random() * 6.28, 2 + random() * 4, random(), random()];
    const [x, z] = [tree.x + Math.cos(turn) * off, tree.z + Math.sin(turn) * off];
    const h = groundHeight(x, z);
    if (h < 0.9 || polylineNear(x, z)) return [];
    const kind = roll < 0.75 ? ('bush' as const) : ('cacao' as const);
    return [{ kind, x, y: h - 0.3, z, yaw: 0, scale: kind === 'bush' ? 2.2 + size * 1.6 : 1.3 + size * 0.7, far: true }];
  });
}

/** The Great Samaúma stands alone and is always drawn in full. */
function addGreatSamauma(scene: THREE.Scene, assets: Assets, tree: TreeDef): void {
  const parts = samauma(1.68, true);
  const bark = new THREE.MeshLambertMaterial({ map: assets.plain.trunk.map, normalMap: assets.plain.trunk.normalMap, vertexColors: true, color: new THREE.Color(1.75, 1.64, 1.5) });
  for (const mesh of [new THREE.Mesh(parts.wood, bark), new THREE.Mesh(parts.leaves, leafMaterial(assets, { sway: 0.12, tall: 40 }))]) {
    mesh.position.set(tree.x, groundHeight(tree.x, tree.z), tree.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}

/* ------------------------------ Create ----------------------------- */

export function createFlora(scene: THREE.Scene, assets: Assets, renderer: THREE.WebGLRenderer | null): Flora {
  const layout = getLayout();
  const forest = new Forest(scene, assets, renderer, standingPlants(), farThickets());
  const undergrowth = new Undergrowth(scene, assets);
  const great = layout.trees.find((tree) => tree.species === 'great_samauma');
  if (great) addGreatSamauma(scene, assets, great);

  const lilies = new LilyPads(scene, layout.lilies);

  return {
    forest,
    update(camera, focus, waterLevel, time, bodies = []) {
      updateLeaves(time, camera.position, focus);
      forest.update(camera);
      undergrowth.update(camera, waterLevel);
      lilies.update(waterLevel, time, bodies);
    },
    setQuality(quality) {
      forest.setQuality(quality);
      undergrowth.setQuality(quality);
    },
  };
}
