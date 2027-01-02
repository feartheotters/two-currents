/* ================================================================== */
/*  A forest floor of scanned plants and dead wood, in one piece of    */
/*  forest so far (SCANNED in sim/deadwood.ts). The shapes and their   */
/*  sheet are packed by scripts/packScans.mjs.                         */
/* ================================================================== */

import * as THREE from 'three';
import { ROUTES } from '../data/places';
import { apart, nearTo } from '../data/planet';
import { listDeadwood, scannedAt, SCANNED, type WoodKind } from '../sim/deadwood';
import { getLayout } from '../sim/layout';
import { polylineDistance } from '../sim/math';
import type { Assets } from './assets';
import { BAND, blended, NEVER } from './blend';
import { chance, merge } from './geo';
import { leafMaterial, leafShadowMaterial } from './leafMaterial';
import { leaveOut } from './leaveOut';
import { drawnGround } from './litter';
import { QUALITY, type Quality } from './quality';
import { swap } from './shaderEdit';

const PLANTS = ['calathea_big', 'calathea_small', 'anthurium_big', 'anthurium_small', 'sapling_tall', 'sapling_low'] as const;
type Plant = (typeof PLANTS)[number];
/** Plants that grow together, the large and the small one of a kind. */
const COLONIES: ReadonlyArray<readonly [Plant, Plant]> = [['calathea_big', 'calathea_small'], ['anthurium_big', 'anthurium_small'], ['sapling_tall', 'sapling_low']];
/** The scans are of young or potted plants. This is how much larger they grow in a forest. */
const GROWN: Record<Plant, number> = { calathea_big: 1.45, calathea_small: 1.3, anthurium_big: 1.3, anthurium_small: 1.2, sapling_tall: 1.15, sapling_low: 1.2 };

/** Metres between plants, before they are shaken out of line. */
const SPACING = 1.05;
/** Metres the camera goes before the lists are made again. */
const MOVED = 1;
/** Plants are gone this far short of the reach, so that none shows when the lists are made again. */
const MARGIN = 2.5;
/** How deep each scan's own ragged edge is sunk, in metres at full size. */
const SUNK: Record<WoodKind, number> = { log: 0.05, stump: 0.1, roots: 0.62 };

export interface Planted {
  plant: Plant;
  x: number;
  z: number;
  matrix: THREE.Matrix4;
  /** Grows only where the setting's density is above this. */
  rank: number;
}

/** Slow waves over the ground, 0 to 1: where colonies are, and which kind each is. */
const wave = (x: number, z: number, turn: number): number => 0.5 + 0.25 * (Math.sin(x * 0.61 + turn * 2.1 + Math.sin(z * 0.37 + turn) * 1.7) + Math.cos(z * 0.53 - x * 0.19 + turn * 3.3));

/** Every scanned plant there is. Always the same ones. */
export function plantScans(): Planted[] {
  const { colliders } = getLayout();
  const found: Planted[] = [];
  const span = Math.ceil(SCANNED.reach / SPACING);
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = -span; i <= span; i += 1) {
    for (let j = -span; j <= span; j += 1) {
      const seed = i * 71.7 + j * 193.3 + 9;
      const x = SCANNED.x + (i + chance(seed) - 0.5) * SPACING;
      const z = SCANNED.z + (j + chance(seed + 1) - 0.5) * SPACING;
      const trail = polylineDistance(x, z, ROUTES.ridge);
      const room = scannedAt(x, z) * THREE.MathUtils.smoothstep(trail, 1.5, 2.8);
      if (room <= 0) continue;
      const thick = wave(x, z, 0);
      const rank = chance(seed + 2) / (room * (0.2 + 0.85 * thick));
      if (rank >= 1 || colliders.clearance(x, z) < 0.12) continue;
      const kinds = [1, 2, 3].map((turn) => wave(x * 0.8, z * 0.8, turn) + chance(seed + 2 + turn) * 0.3);
      // Saplings stand alone more than in crowds.
      kinds[2] -= 0.12;
      const [large, small] = COLONIES[kinds.indexOf(Math.max(...kinds))];
      // By the trail, where feet pass, only small ones.
      const plant = chance(seed + 7) < (trail < 2.6 ? 0.1 : 0.55) ? large : small;
      const { y, normal } = drawnGround(x, z);
      const stands = new THREE.Quaternion().setFromUnitVectors(up, normal.lerp(up, 0.5).normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(up, chance(seed + 8) * 6.28));
      const size = GROWN[plant] * (0.75 + chance(seed + 9) * 0.55);
      found.push({ plant, x, z, rank, matrix: new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.015, z), stands, new THREE.Vector3().setScalar(size)) });
    }
  }
  return found;
}

/** All the dead wood as one shape, so that it is one draw. */
export function shapeDeadwood(shapes: Assets['scans']['shapes'], level: 'near' | 'far'): THREE.BufferGeometry {
  const up = new THREE.Vector3(0, 1, 0);
  const parts = listDeadwood().map(({ kind, x, z, yaw, scale }) => {
    const shape = shapes.get(`${kind}_${level}`);
    if (!shape) throw new Error(`Missing scan: ${kind}`);
    const { y, normal } = drawnGround(x, z);
    const stands = new THREE.Quaternion().setFromUnitVectors(up, normal).multiply(new THREE.Quaternion().setFromAxisAngle(up, yaw));
    const geometry = new THREE.BufferGeometry().setIndex(shape.index);
    // Plain numbers: packed ones would be rounded once more when they are turned.
    for (const name of ['position', 'normal', 'uv', 'color']) {
      const { count, itemSize } = shape.attributes[name];
      geometry.setAttribute(name, new THREE.BufferAttribute(Float32Array.from({ length: count * itemSize }, (_, i) => shape.attributes[name].getComponent(Math.floor(i / itemSize), i % itemSize)), itemSize));
    }
    return geometry.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x - SCANNED.x, y - SUNK[kind] * scale, z - SCANNED.z), stands, new THREE.Vector3().setScalar(scale)));
  });
  return merge(parts);
}

export function scannedWood(assets: Assets): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ map: assets.scans.map, normalMap: assets.scans.data, side: THREE.DoubleSide });
  // The sheet keeps only how the surface leans. The third direction follows from the two.
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = swap(shader.fragmentShader, ['#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replaceAll('texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0', 'vec3( texture2D( normalMap, vNormalMapUv ).rb * 2.0 - 1.0, 1.0 )')]);
  };
  material.customProgramCacheKey = () => 'scanned-wood';
  return material;
}

export class ScannedFloor {
  private readonly plants = plantScans();
  private readonly meshes: Record<'near' | 'far', THREE.InstancedMesh[]>;
  private readonly wood: Record<'near' | 'far', THREE.Mesh>;
  private readonly shadow: THREE.MeshDepthMaterial;
  private readonly fade = { value: new THREE.Vector2() };
  private readonly last = new THREE.Vector3(Infinity, 0, 0);
  private spread = QUALITY.low.scans;

  constructor(scene: THREE.Scene, assets: Assets) {
    const sheet = { foliage: assets.scans };
    const options = { sway: 0.02, tall: 0.8, fade: this.fade, light: new THREE.Color(1.5, 1.5, 1.45) };
    const leaves = blended(leafMaterial(sheet, options));
    this.shadow = blended(leafShadowMaterial(sheet, options));
    const bark = scannedWood(assets);
    const level = (name: 'near' | 'far') => PLANTS.map((plant) => {
      const mesh = new THREE.InstancedMesh(assets.scans.shapes.get(`${plant}_${name}`), leaves, this.plants.filter((one) => one.plant === plant).length);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.geometry.setAttribute('shown', new THREE.InstancedBufferAttribute(new Float32Array(mesh.count * 2), 2));
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.name = `scan_${plant}_${name}`;
      mesh.count = 0;
      mesh.visible = false;
      scene.add(leaveOut(mesh));
      return mesh;
    });
    this.meshes = { near: level('near'), far: level('far') };
    const lay = (name: 'near' | 'far') => {
      const mesh = new THREE.Mesh(shapeDeadwood(assets.scans.shapes, name), bark);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.name = `scan_wood_${name}`;
      scene.add(leaveOut(mesh));
      return mesh;
    };
    this.wood = { near: lay('near'), far: lay('far') };
    this.setQuality(QUALITY.low);
  }

  setQuality({ scans, leafShadows }: Quality): void {
    this.spread = scans;
    this.fade.value.set(scans.reach - 9, scans.reach - MARGIN);
    for (const [meshes, from, to] of [[this.meshes.near, 0, scans.near], [this.meshes.far, scans.near, NEVER]] as const) {
      for (const { geometry } of meshes) {
        const shown = geometry.attributes.shown as THREE.InstancedBufferAttribute;
        for (let i = 0; i < shown.count; i += 1) shown.setXY(i, from, to);
        shown.needsUpdate = true;
      }
    }
    for (const mesh of this.meshes.near) {
      mesh.castShadow = leafShadows;
      mesh.customDepthMaterial = leafShadows ? this.shadow : undefined;
    }
    this.last.set(Infinity, 0, 0);
  }

  update({ position }: THREE.Camera): void {
    if (Math.hypot(position.x - this.last.x, position.z - this.last.z) < MOVED) return;
    this.last.copy(position);
    const { reach, near, density, fineWood } = this.spread;
    const away = apart(position, SCANNED);
    for (const name of ['near', 'far'] as const) {
      const mesh = this.wood[name];
      mesh.visible = away < SCANNED.reach + 60 && fineWood === (name === 'near');
      mesh.position.set(nearTo(SCANNED.x, position.x), 0, nearTo(SCANNED.z, position.z));
      mesh.updateMatrixWorld();
      for (const plants of this.meshes[name]) plants.count = 0;
    }
    if (away < SCANNED.reach + reach) {
      for (const { plant, matrix, rank, x, z } of this.plants) {
        if (rank >= density) continue;
        const far = apart(position, { x, z });
        if (far > reach) continue;
        // Near the change both are drawn (blend.ts), and a little beyond, for the steps until the lists are made again.
        for (const name of ['near', 'far'] as const) {
          if (name === 'near' ? near === 0 || far > near * (1 + BAND) + MOVED : far < near * (1 - BAND) - MOVED) continue;
          const mesh = this.meshes[name][PLANTS.indexOf(plant)];
          mesh.setMatrixAt(mesh.count, matrix);
          const array = mesh.instanceMatrix.array;
          array[mesh.count * 16 + 12] = nearTo(x, position.x);
          array[mesh.count * 16 + 14] = nearTo(z, position.z);
          mesh.count += 1;
        }
      }
    }
    for (const mesh of [...this.meshes.near, ...this.meshes.far]) {
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
