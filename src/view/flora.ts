/* ================================================================== */
/*  Everything that grows: the forest and its bushes, the small plants */
/*  at your feet, the Great Samaúma, and the Victoria lilies.          */
/*  Where trees stand comes from the sim, because they have trunks to  */
/*  bump into. Shapes are in trees.ts, distance rules in forest.ts.    */
/* ================================================================== */

import * as THREE from 'three';
import { BLUFF, PORT, ROUTES, TRAILS } from '../data/places';
import { WORLD_SEED } from '../data/rules';
import { distance, polylineDistance } from '../sim/math';
import { createRng } from '../sim/rng';
import { getLayout, type TreeDef } from '../sim/layout';
import { groundHeight } from '../sim/terrain';
import type { Assets } from './assets';
import { Forest, type Standing } from './forest';
import { Surface3, chance, merge, placement, rgb, tint, turned } from './geo';
import { leafMaterial, updateLeaves } from './leafMaterial';
import type { Quality } from './quality';
import { samauma, type TreeKind } from './trees';
import { Undergrowth } from './undergrowth';

export interface Flora {
  forest: Forest;
  update(camera: THREE.PerspectiveCamera, focus: THREE.Vector3, waterLevel: number, time: number): void;
  setQuality(quality: Quality): void;
}

/* ------------------------------ Placement -------------------------- */

const CANOPY: readonly TreeKind[] = ['canopy_round', 'canopy_tall', 'canopy_flat'];

function kindOf(tree: TreeDef, index: number): TreeKind | null {
  if (tree.species === 'great_samauma') return null;
  if (tree.species === 'igapo_tree') return 'igapo';
  if (tree.species === 'canopy') return CANOPY[Math.floor(chance(index * 1.7) * 3)];
  return tree.species;
}

function polylineNear(x: number, z: number): boolean {
  return TRAILS.some((name) => polylineDistance(x, z, ROUTES[name]) < 2.6) || distance(x, z, BLUFF.x, BLUFF.z) < BLUFF.ditchRadius + 2 || distance(x, z, PORT.x, PORT.z) < 20;
}

function standingPlants(): Standing[] {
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

/* ------------------------------ Lilies ----------------------------- */

/** A Victoria lily: a ribbed pad with an upturned rim, and a flower beside it. */
function lilyGeometry(): THREE.BufferGeometry {
  const surface = new Surface3();
  const sides = 24;
  const rings: Array<readonly [number, number, string]> = [[0, 0.02, '#8fa04a'], [0.45, 0.022, '#6f8f3c'], [0.88, 0.02, '#5f8436'], [0.97, 0.035, '#6c8a3a'], [1.0, 0.13, '#8a5a44']];
  rings.forEach(([r, y, color], ring) => {
    const tone = rgb(color);
    for (let i = 0; i <= sides; i += 1) {
      const a = (i / sides) * Math.PI * 2;
      const rib = ring > 0 && ring < 4 && i % 2 ? 0.8 : 1;
      surface.vertex(Math.cos(a) * r, y + (i % 2 ? 0.006 : 0), Math.sin(a) * r, 0, 0, [tone[0] * rib, tone[1] * rib, tone[2] * rib]);
    }
  });
  for (let r = 0; r < rings.length - 1; r += 1) for (let i = 0; i < sides; i += 1) surface.quad(r * (sides + 1) + i, r * (sides + 1) + i + 1, (r + 1) * (sides + 1) + i + 1, (r + 1) * (sides + 1) + i);
  const petals: THREE.BufferGeometry[] = [];
  for (const [count, tilt, length, color] of [[9, 0.5, 0.2, '#f3d3dd'], [8, 0.95, 0.17, '#fbeef0'], [5, 1.3, 0.12, '#f6e6c0']] as const) {
    for (let i = 0; i < count; i += 1) {
      const petal = turned([[0.001, 0], [0.035, length * 0.4], [0.028, length * 0.75], [0.001, length]], 5).scale(1, 1, 0.35);
      petals.push(tint(petal, color, 0.85).rotateX(Math.PI / 2 - tilt).rotateY((i / count) * Math.PI * 2).translate(1.2, 0.05, 0.25));
    }
  }
  return merge([surface.build(), ...petals]);
}

/* ------------------------------ Create ----------------------------- */

export function createFlora(scene: THREE.Scene, assets: Assets, renderer: THREE.WebGLRenderer | null): Flora {
  const layout = getLayout();
  const forest = new Forest(scene, assets, renderer, standingPlants());
  const undergrowth = new Undergrowth(scene, assets);
  const great = layout.trees.find((tree) => tree.species === 'great_samauma');
  if (great) addGreatSamauma(scene, assets, great);

  const lilies = new THREE.InstancedMesh(lilyGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0, side: THREE.DoubleSide }), layout.lilies.length);
  lilies.receiveShadow = true;
  lilies.frustumCulled = false;
  scene.add(lilies);
  const grounds = layout.lilies.map((lily) => groundHeight(lily.x, lily.z));
  let shownLevel = Number.NaN;

  return {
    forest,
    update(camera, focus, waterLevel, time) {
      updateLeaves(time, camera.position, focus);
      forest.update(camera);
      undergrowth.update(camera, waterLevel);
      // Lilies float on the surface, so they rise with the flood and sit dry until it reaches them.
      if (Math.abs(waterLevel - shownLevel) < 0.01) return;
      shownLevel = waterLevel;
      layout.lilies.forEach((lily, index) => {
        const afloat = waterLevel - grounds[index] > 0.12;
        lilies.setMatrixAt(index, placement(lily.x, afloat ? waterLevel + 0.02 : grounds[index] + 0.02, lily.z, index * 1.9, afloat ? 0.7 + (index % 5) * 0.12 : 0.45));
      });
      lilies.instanceMatrix.needsUpdate = true;
    },
    setQuality(quality) {
      forest.setQuality(quality);
      undergrowth.setQuality(quality);
    },
  };
}
