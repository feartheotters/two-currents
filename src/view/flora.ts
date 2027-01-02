/* ================================================================== */
/*  Everything that grows: the forest and its bushes, the small plants */
/*  at your feet, the Great Samaúma, and the Victoria lilies.          */
/*  Where things stand is in planting.ts, their shapes in trees.ts,    */
/*  and how far off each is drawn in forest.ts.                        */
/* ================================================================== */

import * as THREE from 'three';
import { apart } from '../data/planet';
import { getLayout, type TreeDef } from '../sim/layout';
import { groundHeight } from '../sim/terrain';
import type { Body } from '../sim/types';
import type { Assets } from './assets';
import { Forest } from './forest';
import { MOST_TREES } from './quality';
import { leafMaterial, updateLeaves } from './leafMaterial';
import { LilyPads } from './lilies';
import { Litter } from './litter';
import type { Quality } from './quality';
import { ScannedFloor } from './scans';
import { samauma } from './trees';
import { Undergrowth } from './undergrowth';
import { Vines } from './vines';

export interface Flora {
  forest: Forest;
  /** `bodies` are the people who may be on a lily pad and weigh it down, or on a vine. */
  update(camera: THREE.PerspectiveCamera, focus: THREE.Vector3, waterLevel: number, time: number, bodies?: readonly Body[]): void;
  setQuality(quality: Quality): void;
}

/** The Great Samaúma stands alone and is always drawn in full. */
function addGreatSamauma(scene: THREE.Scene, assets: Assets, tree: TreeDef): THREE.Mesh[] {
  const parts = samauma(1.68, true);
  const bark = new THREE.MeshLambertMaterial({ map: assets.plain.trunk.map, normalMap: assets.plain.trunk.normalMap, vertexColors: true, color: new THREE.Color(1.75, 1.64, 1.5) });
  const meshes = [new THREE.Mesh(parts.wood, bark), new THREE.Mesh(parts.leaves, leafMaterial(assets, { sway: 0.12, tall: 40 }))];
  for (const mesh of meshes) {
    mesh.position.set(tree.x, groundHeight(tree.x, tree.z), tree.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
  return meshes;
}

/* ------------------------------ Create ----------------------------- */

export function createFlora(scene: THREE.Scene, assets: Assets, renderer: THREE.WebGLRenderer | null): Flora {
  const layout = getLayout();
  const forest = new Forest(scene, assets, renderer);
  const undergrowth = new Undergrowth(scene, assets);
  const litter = new Litter(scene);
  const scans = new ScannedFloor(scene, assets);
  const great = layout.trees.find((tree) => tree.species === 'great_samauma');
  const giant = great ? addGreatSamauma(scene, assets, great) : [];

  const vines = new Vines(scene, assets);
  const lilies = new LilyPads(scene, layout.lilies);

  return {
    forest,
    update(camera, focus, waterLevel, time, bodies = []) {
      updateLeaves(time, camera.position, focus);
      // It is three times as tall as the rest, so it shows over the horizon from farther off.
      for (const mesh of giant) mesh.visible = apart(mesh.position, camera.position) < MOST_TREES;
      forest.update(camera);
      undergrowth.update(camera, waterLevel);
      scans.update(camera);
      vines.update(camera, time, bodies);
      litter.update(camera, waterLevel);
      lilies.update(waterLevel, time, bodies);
    },
    setQuality(quality) {
      forest.setQuality(quality);
      undergrowth.setQuality(quality);
      scans.setQuality(quality);
      vines.setQuality(quality);
      litter.setQuality(quality);
    },
  };
}
