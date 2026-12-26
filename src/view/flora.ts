/* ================================================================== */
/*  Flora. One procedural, vertex-coloured model per species, drawn    */
/*  with instancing in map tiles so off-screen forest is culled.       */
/*  Species: samaúma (kapok), canopy and flood-forest trees, açaí and  */
/*  peach palms, wild cacao, copaíba, manioc, Victoria lilies.         */
/* ================================================================== */

import * as THREE from 'three';
import { BLUFF, ISLAND, PORT, ROUTES, TRAILS } from '../data/places';
import { WORLD_SEED } from '../data/rules';
import { distance, polylineDistance } from '../sim/math';
import { createRng } from '../sim/rng';
import { getLayout, type Species, type TreeDef } from '../sim/layout';
import { groundHeight } from '../sim/terrain';
import { surfaceMaterial, type Assets } from './assets';
import { Surface3, instanced, merge, placement, pole, tint, v3 } from './geo';

export interface Flora {
  update(waterLevel: number): void;
}

const TILE = 150;

/* ------------------------------ Parts ------------------------------ */

function blob(radius: number, x: number, y: number, z: number, squash: number, color: string, detail = 1): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(radius, detail).scale(1, squash, 1).translate(x, y, z);
  return tint(geometry, color, 0.55);
}

function trunk(height: number, baseRadius: number, topRadius: number, color: string, lean = 0): THREE.BufferGeometry {
  return tint(pole(v3(0, -0.3, 0), v3(lean, height, lean * 0.4), baseRadius, 7, topRadius / baseRadius), color, 0.6);
}

/** An arching palm frond: a tapering strip that rises, then droops. */
function frond(angle: number, length: number, rise: number, droop: number, color: string, y: number): THREE.BufferGeometry {
  const surface = new Surface3();
  const steps = 5;
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  for (let i = 0; i <= steps; i += 1) {
    const s = i / steps;
    const out = length * s;
    const up = y + rise * Math.sin(s * Math.PI * 0.8) - droop * s * s;
    const half = 0.34 * length * 0.22 * (1 - s * 0.85) + 0.02;
    surface.vertex(dx * out - dz * half, up, dz * out + dx * half, s, 0, 0.7 + 0.3 * s);
    surface.vertex(dx * out + dz * half, up, dz * out - dx * half, s, 1, 0.7 + 0.3 * s);
  }
  for (let i = 0; i < steps; i += 1) surface.quad(i * 2, i * 2 + 2, i * 2 + 3, i * 2 + 1);
  return tint2(surface.build(), color);
}

/** Multiplies existing vertex shading by a colour. */
function tint2(geometry: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const base = new THREE.Color(color);
  const colors = geometry.attributes.color as THREE.BufferAttribute;
  for (let i = 0; i < colors.count; i += 1) colors.setXYZ(i, colors.getX(i) * base.r, colors.getY(i) * base.g, colors.getZ(i) * base.b);
  return geometry;
}

function crown(count: number, length: number, rise: number, droop: number, color: string, y: number): THREE.BufferGeometry[] {
  return Array.from({ length: count }, (_, i) => frond((i / count) * Math.PI * 2 + (i % 2) * 0.2, length * (0.85 + (i % 3) * 0.1), rise, droop, color, y));
}

/** Plank-like buttress roots flaring from the base of a kapok. */
function buttresses(count: number, reach: number, height: number, color: string): THREE.BufferGeometry[] {
  const fins: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2 + 0.3;
    const shape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(reach, 0), new THREE.Vector2(reach * 0.35, height * 0.3), new THREE.Vector2(0, height)]);
    const fin = new THREE.ExtrudeGeometry(shape, { depth: 0.22, bevelEnabled: false }).translate(0.4, -0.3, -0.11).rotateY(-angle);
    fins.push(tint(fin, color, 0.5));
  }
  return fins;
}

/* ----------------------------- Species ----------------------------- */

function samaumaParts(scale: number): { wood: THREE.BufferGeometry[]; leaves: THREE.BufferGeometry[] } {
  const height = 24 * scale;
  const wood = [trunk(height, 1.25 * scale, 0.8 * scale, '#9a8f84'), ...buttresses(7, 4.2 * scale, 6 * scale, '#8f8479')];
  const leaves: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2;
    const reach = 7.5 * scale;
    wood.push(tint(pole(v3(0, height * 0.86, 0), v3(Math.cos(angle) * reach, height * 1.02, Math.sin(angle) * reach), 0.34 * scale, 5, 0.4), '#8f8479'));
    leaves.push(blob(5.2 * scale, Math.cos(angle) * reach, height * 1.07, Math.sin(angle) * reach, 0.42, i % 2 ? '#3f6b34' : '#4c7a3a'));
  }
  leaves.push(blob(6.4 * scale, 0, height * 1.12, 0, 0.42, '#527f3d'));
  return { wood, leaves };
}

const BUILDERS: Record<Exclude<Species, 'great_samauma'>, () => THREE.BufferGeometry> = {
  samauma: () => {
    const parts = samaumaParts(1);
    return merge([...parts.wood, ...parts.leaves]);
  },
  canopy: () => merge([trunk(9.5, 0.42, 0.24, '#5b4636', 0.3), blob(3.6, 0.3, 10.6, 0, 0.72, '#2f5d2c'), blob(2.9, -1.9, 9.6, 1.2, 0.7, '#3a6b31'), blob(2.6, 1.8, 9.2, -1.4, 0.7, '#27502a')]),
  igapo_tree: () =>
    merge([
      trunk(12, 0.26, 0.14, '#4a4038', 0.5),
      ...[0, 1.6, 3.1, 4.7].map((a) => tint(pole(v3(Math.cos(a) * 0.9, -0.4, Math.sin(a) * 0.9), v3(0, 1.9, 0), 0.07, 4), '#3f362f')),
      blob(2.5, 0.5, 12.3, 0.2, 0.6, '#2c5230'),
      blob(1.9, -0.9, 11.2, -0.6, 0.6, '#24472a'),
    ]),
  acai: () =>
    merge([
      trunk(8.6, 0.085, 0.07, '#8c8478', 0.7),
      ...crown(9, 2.5, 1.0, 2.3, '#3f7a33', 8.6).map((g) => g.translate(0.7, 0, 0.28)),
      tint(new THREE.SphereGeometry(0.2, 6, 5).scale(1, 1.6, 1).translate(0.78, 8.0, 0.3), '#2a1630'),
    ]),
  peach_palm: () => {
    const rings = Array.from({ length: 7 }, (_, i) => tint(new THREE.CylinderGeometry(0.17, 0.17, 0.12, 7).translate(0, 0.8 + i * 0.85, 0), '#3b3329'));
    const fruit = tint(new THREE.SphereGeometry(0.26, 6, 5).scale(1, 1.4, 1).translate(0.22, 6.0, 0), '#d2612a');
    return merge([trunk(6.8, 0.14, 0.12, '#6f6558'), ...rings, ...crown(11, 2.9, 1.3, 1.7, '#4a8236', 6.8), fruit]);
  },
  cacao: () => {
    const pods = [0.7, 1.1, 1.5, 1.9, 1.3].map((y, i) => tint(new THREE.SphereGeometry(0.08, 6, 5).scale(1, 1.9, 1).translate(Math.cos(i * 2.3) * 0.17, y, Math.sin(i * 2.3) * 0.17), ['#d9a521', '#b5482a', '#c9762b'][i % 3]));
    return merge([trunk(2.7, 0.11, 0.07, '#4d3d30', 0.2), blob(1.7, 0.1, 3.2, 0, 0.7, '#2a5a2b'), blob(1.2, 0.9, 2.7, 0.6, 0.7, '#35672f'), ...pods]);
  },
  copaiba: () => merge([trunk(10.5, 0.45, 0.3, '#7a4a35'), blob(4.3, 0, 12.2, 0, 0.78, '#356a35'), blob(3.2, 2.2, 10.8, 1.1, 0.75, '#2c5c30')]),
  manioc: () => {
    const stems = [0, 2.1, 4.2].map((a) => tint(pole(v3(0, 0, 0), v3(Math.cos(a) * 0.3, 1.35, Math.sin(a) * 0.3), 0.022, 4), '#7a5a48'));
    const leaves = [0, 2.1, 4.2].map((a, i) => blob(0.34, Math.cos(a) * 0.32, 1.42 + i * 0.05, Math.sin(a) * 0.32, 0.4, i % 2 ? '#4f8a3a' : '#5d9a42', 0));
    return merge([...stems, ...leaves]);
  },
};

/* ----------------------------- Placement --------------------------- */

function treeMatrix(tree: TreeDef): THREE.Matrix4 {
  return placement(tree.x, groundHeight(tree.x, tree.z) - 0.05, tree.z, tree.yaw, tree.scale);
}

function addSpecies(scene: THREE.Scene, species: Exclude<Species, 'great_samauma'>, trees: TreeDef[], material: THREE.Material): void {
  const geometry = BUILDERS[species]();
  const tiles = new Map<string, THREE.Matrix4[]>();
  for (const tree of trees) {
    const key = `${Math.floor(tree.x / TILE)}:${Math.floor(tree.z / TILE)}`;
    const bucket = tiles.get(key) ?? [];
    bucket.push(treeMatrix(tree));
    tiles.set(key, bucket);
  }
  tiles.forEach((matrices) => scene.add(instanced(geometry, material, matrices, species !== 'manioc', 0.22)));
}

/** The Great Samaúma gets real bark and its own, larger model. */
function addGreatSamauma(scene: THREE.Scene, assets: Assets, leafMaterial: THREE.Material): void {
  const parts = samaumaParts(1.75);
  const wood = new THREE.Mesh(merge(parts.wood), surfaceMaterial(assets.surfaces.bark, { vertexColors: true, color: new THREE.Color(3.4, 3.1, 2.8) }));
  const leaves = new THREE.Mesh(merge(parts.leaves), leafMaterial);
  for (const mesh of [wood, leaves]) {
    mesh.position.set(ISLAND.x, groundHeight(ISLAND.x, ISLAND.z), ISLAND.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}

/* ---------------------------- Undergrowth -------------------------- */

/** Low shrubs and ferns under the trees. They have no collision, so they are placed here, not in the sim layout. */
function addUndergrowth(scene: THREE.Scene, material: THREE.Material): void {
  const shrub = merge([blob(0.75, 0, 0.5, 0, 0.65, '#3d6f33', 0), blob(0.55, 0.6, 0.38, 0.3, 0.6, '#356330', 0), ...crown(5, 1.1, 0.5, 0.5, '#4d8a3c', 0.2)]);
  const random = createRng(WORLD_SEED + 7);
  const tiles = new Map<string, THREE.Matrix4[]>();
  for (const tree of getLayout().trees) {
    if (tree.species === 'manioc' || tree.species === 'great_samauma') continue;
    for (let i = 0; i < 2; i += 1) {
      const x = tree.x + (random() - 0.5) * 9;
      const z = tree.z + (random() - 0.5) * 9;
      const h = groundHeight(x, z);
      if (h < 0.7 || random() < 0.25 || polylineNear(x, z)) continue;
      const key = `${Math.floor(x / TILE)}:${Math.floor(z / TILE)}`;
      const bucket = tiles.get(key) ?? [];
      bucket.push(placement(x, h - 0.05, z, random() * 6.28, 0.7 + random() * 0.9));
      tiles.set(key, bucket);
    }
  }
  tiles.forEach((matrices) => scene.add(instanced(shrub, material, matrices, false, 0.25)));
}

function polylineNear(x: number, z: number): boolean {
  return TRAILS.some((name) => polylineDistance(x, z, ROUTES[name]) < 2.6) || distance(x, z, BLUFF.x, BLUFF.z) < BLUFF.ditchRadius + 2 || distance(x, z, PORT.x, PORT.z) < 20;
}

/* ------------------------------ Lilies ----------------------------- */

function lilyGeometry(): THREE.BufferGeometry {
  const pad = tint(new THREE.CylinderGeometry(0.95, 0.95, 0.03, 16), '#4c8a3c');
  const rim = tint(new THREE.TorusGeometry(0.95, 0.045, 4, 16).rotateX(Math.PI / 2).translate(0, 0.05, 0), '#3c7230');
  const flower = tint(new THREE.SphereGeometry(0.16, 7, 5).scale(1, 0.7, 1).translate(0.35, 0.12, 0.2), '#f3dfe6');
  return merge([pad, rim, flower]);
}

/* ------------------------------ Create ----------------------------- */

export function createFlora(scene: THREE.Scene, assets: Assets): Flora {
  const layout = getLayout();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
  const bySpecies = new Map<Species, TreeDef[]>();
  for (const tree of layout.trees) bySpecies.set(tree.species, [...(bySpecies.get(tree.species) ?? []), tree]);
  bySpecies.forEach((trees, species) => {
    if (species === 'great_samauma') addGreatSamauma(scene, assets, material);
    else addSpecies(scene, species, trees, material);
  });

  addUndergrowth(scene, material);

  const lilies = new THREE.InstancedMesh(lilyGeometry(), material, layout.lilies.length);
  lilies.receiveShadow = true;
  lilies.frustumCulled = false;
  scene.add(lilies);
  const grounds = layout.lilies.map((lily) => groundHeight(lily.x, lily.z));
  let shownLevel = Number.NaN;

  return {
    /** Lilies float on the surface, so they rise with the flood and sit dry until it reaches them. */
    update(waterLevel) {
      if (Math.abs(waterLevel - shownLevel) < 0.01) return;
      shownLevel = waterLevel;
      layout.lilies.forEach((lily, index) => {
        const afloat = waterLevel - grounds[index] > 0.12;
        lilies.setMatrixAt(index, placement(lily.x, afloat ? waterLevel + 0.02 : grounds[index] + 0.02, lily.z, index * 1.9, afloat ? 0.7 + (index % 5) * 0.12 : 0.45));
      });
      lilies.instanceMatrix.needsUpdate = true;
    },
  };
}
