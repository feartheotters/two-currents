/* ================================================================== */
/*  Small plants on the forest floor, only where you are. The ground   */
/*  is a grid; each square always grows the same plant, so walking     */
/*  back finds the same fern. Plants shrink away at the edge of the    */
/*  circle, which hides that there is one.                             */
/* ================================================================== */

import * as THREE from 'three';
import { nearTo, WORLD_SIZE } from '../data/planet';
import { leaveOut } from './leaveOut';
import { getLayout } from '../sim/layout';
import { deckAt, groundBlend, groundHeight } from '../sim/terrain';
import type { Assets } from './assets';
import { Surface3, chance, v3 } from './geo';
import { leafMaterial, leafShadowMaterial } from './leafMaterial';
import { MOST_UNDERGROWTH, QUALITY, type Quality } from './quality';
import { mod } from './roll';
import { LEAF, blade, card } from './trees';

/** How far the small plants reach. Beyond it the ground itself turns green where they would stand (terrainMesh.ts). */
export const plantsReach = { value: QUALITY.low.undergrowth.reach };
/** Waves to a metre. Each goes a whole number of times into the world, so that they meet at the seam. */
const WAVES = [60, 39, 49, 18].map((times) => ((times * 2 * Math.PI) / WORLD_SIZE).toPrecision(8));
/** Where they grow thick, 0 to 1. Thickets and bare patches, not an even lawn. The same sum works here and in a shader. */
export const THICK = `0.5 + 0.5 * sin(x * ${WAVES[0]} + sin(z * ${WAVES[1]}) * 2.0) * cos(z * ${WAVES[2]} - x * ${WAVES[3]})`;

/** Goes evenly into the world. */
const SQUARE = 1.375;
const AROUND = WORLD_SIZE / SQUARE;
/** More squares than this are not remembered. */
const REMEMBERED = 30000;
const [AX, AZ, BZ, BX] = WAVES.map(Number);
const MOVED = 2;

type Plant = 'fern' | 'heart' | 'grass' | 'seedling';
const PLANTS: readonly Plant[] = ['fern', 'heart', 'grass', 'seedling'];

function build(plant: Plant): THREE.BufferGeometry {
  const surface = new Surface3();
  if (plant === 'fern') {
    for (let i = 0; i < 8; i += 1) {
      const light = 0.62 + chance(i) * 0.3;
      blade(surface, v3(0, 0.02, 0), i * 2.4, 0.62 + chance(i * 3) * 0.3, 0.27, 1.05, 1.0, LEAF.fern, [light * 0.85, light, light], 4, false, 0.2);
    }
    return surface.build();
  }
  const [cell, half, tall] = plant === 'heart' ? ([LEAF.heart, 0.42, 0.36] as const) : plant === 'grass' ? ([LEAF.grass, 0.42, 0.34] as const) : ([LEAF.broad, 0.34, 0.3] as const);
  for (let i = 0; i < 3; i += 1) {
    const a = (i / 3) * Math.PI + 0.3;
    const right = v3(Math.cos(a) * half, 0, Math.sin(a) * half);
    if (plant === 'seedling') {
      // A young tree: a few flat leaves on a thin stem.
      const turn = i * 2.1;
      card(surface, { centre: v3(Math.cos(turn) * 0.12, 0.26 + i * 0.13, Math.sin(turn) * 0.12), right, up: v3(-Math.sin(a) * half, 0.1, Math.cos(a) * half), cell, tone: [1.8, 1.8, 1.7], normal: v3(0, 1, 0) });
    } else card(surface, { centre: v3(0, tall - 0.03, 0), right, up: v3(0, tall, 0), cell, tone: plant === 'grass' ? [0.8, 0.86, 0.85] : [1.15, 1.2, 1.15], normal: v3(-Math.sin(a) * 0.3, 1, Math.cos(a) * 0.3).normalize(), fold: 0.1 });
  }
  return surface.build();
}

interface Square {
  plant: number;
  y: number;
  /** Where it stands, how big and which way round, ready to draw. Plants do not move, so it is worked out once. */
  matrix: Float32Array;
  /** Grows only where plants stand at least this thick. Up to 1 is the usual forest floor. */
  rank: number;
}

export class Undergrowth {
  private readonly meshes: THREE.InstancedMesh[];
  private readonly squares = new Map<number, Square | null>();
  private readonly last = new THREE.Vector3(Infinity, 0, 0);
  private lastLevel = Number.NaN;
  private readonly fade = { value: new THREE.Vector2() };
  private readonly shadow: THREE.MeshDepthMaterial;
  private spread = QUALITY.low.undergrowth;
  private readonly matrix = new THREE.Matrix4();
  private readonly spin = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly place = new THREE.Vector3();
  private readonly size = new THREE.Vector3();

  constructor(scene: THREE.Scene, assets: Assets) {
    const options = { sway: 0.035, tall: 0.8, fade: this.fade, light: new THREE.Color(0.95, 1.02, 1.05) };
    const material = leafMaterial(assets, options);
    this.shadow = leafShadowMaterial(assets, options);
    const most = Math.ceil((Math.PI * MOST_UNDERGROWTH * MOST_UNDERGROWTH) / (SQUARE * SQUARE));
    this.meshes = PLANTS.map((plant) => {
      const mesh = new THREE.InstancedMesh(build(plant), material, most);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.name = `undergrowth_${plant}`;
      mesh.count = 0;
      scene.add(leaveOut(mesh));
      return mesh;
    });
    this.setQuality(QUALITY.low);
  }

  setQuality({ undergrowth, leafShadows }: Quality): void {
    this.spread = undergrowth;
    plantsReach.value = undergrowth.reach;
    this.fade.value.set(undergrowth.reach - 8, undergrowth.reach - 1);
    for (const mesh of this.meshes) {
      mesh.castShadow = leafShadows;
      mesh.customDepthMaterial = leafShadows ? this.shadow : undefined;
    }
    // Plants the ground again on the next frame, even if the camera is still.
    this.last.set(Infinity, 0, 0);
  }

  /** What grows in a square. Worked out once: paths, houses and water edges do not move. */
  private square(across: number, down: number): Square | null {
    // Counted from the middle of the world, so the same whichever way round you came.
    const [i, j] = [mod(across + AROUND / 2, AROUND) - AROUND / 2, mod(down + AROUND / 2, AROUND) - AROUND / 2];
    const key = (i + AROUND / 2) * AROUND + j + AROUND / 2;
    const known = this.squares.get(key);
    if (known !== undefined) return known;
    const seed = i * 57.3 + j * 131.7;
    const x = (i + chance(seed)) * SQUARE;
    const z = (j + chance(seed + 1)) * SQUARE;
    const { earth, mud } = groundBlend(x, z);
    // As in THICK.
    const thick = 0.5 + 0.5 * Math.sin(x * AX + Math.sin(z * AZ) * 2) * Math.cos(z * BZ - x * BX);
    const room = (0.2 + 0.6 * thick) * (1 - earth * 1.6);
    const grows = room > 0 && deckAt(x, z) === null && getLayout().colliders.clearance(x, z) > 0.05;
    let found: Square | null = null;
    if (grows) {
      const roll = chance(seed + 3);
      const plant = mud > 0.5 ? (roll < 0.6 ? 2 : roll < 0.85 ? 1 : 0) : roll < 0.36 ? 0 : roll < 0.58 ? 1 : roll < 0.7 ? 2 : 3;
      const y = groundHeight(x, z);
      this.matrix.compose(this.place.set(x, y - 0.03, z), this.spin.setFromAxisAngle(this.up, chance(seed + 5) * 6.28), this.size.setScalar(0.65 + chance(seed + 4) * 0.8));
      found = { plant, y, matrix: new Float32Array(this.matrix.elements), rank: chance(seed + 2) / room };
    }
    this.squares.set(key, found);
    return found;
  }

  update(camera: THREE.Camera, waterLevel: number): void {
    const { x, z } = camera.position;
    if (Math.hypot(x - this.last.x, z - this.last.z) < MOVED && Math.abs(waterLevel - this.lastLevel) < 0.05) return;
    this.last.copy(camera.position);
    this.lastLevel = waterLevel;
    if (this.squares.size > REMEMBERED) this.squares.clear();
    const counts = PLANTS.map(() => 0);
    const span = Math.ceil(this.spread.reach / SQUARE);
    const [ci, cj] = [Math.floor(x / SQUARE), Math.floor(z / SQUARE)];
    for (let i = ci - span; i <= ci + span; i += 1) {
      for (let j = cj - span; j <= cj + span; j += 1) {
        if ((i - ci) ** 2 + (j - cj) ** 2 > span * span) continue;
        const grown = this.square(i, j);
        if (!grown || grown.rank >= this.spread.density || grown.y < waterLevel - 0.12) continue;
        const array = this.meshes[grown.plant].instanceMatrix.array as Float32Array;
        const from = counts[grown.plant] * 16;
        array.set(grown.matrix, from);
        array[from + 12] = nearTo(array[from + 12], x);
        array[from + 14] = nearTo(array[from + 14], z);
        counts[grown.plant] += 1;
      }
    }
    this.meshes.forEach((mesh, plant) => {
      mesh.count = counts[plant];
      mesh.visible = counts[plant] > 0;
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, counts[plant] * 16);
      mesh.instanceMatrix.needsUpdate = true;
    });
  }
}
