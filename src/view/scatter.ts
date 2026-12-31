/* ================================================================== */
/*  Small things strewn over the ground, only where you are. The       */
/*  ground is a grid; each square always holds the same thing, so      */
/*  walking back finds the same fern and the same stone. They shrink   */
/*  away at the edge of the circle, which hides that there is one.     */
/* ================================================================== */

import * as THREE from 'three';
import { nearTo, WORLD_SIZE } from '../data/planet';
import { mod } from './roll';

/** More squares than this are not remembered. */
const REMEMBERED = 30000;
/** Metres the camera goes before the ground is strewn again. */
const MOVED = 2;

export interface Strewn {
  /** Which of the meshes. */
  kind: number;
  y: number;
  /** Where it lies, how big and which way round, ready to draw. It never moves, so it is worked out once. */
  matrix: Float32Array;
  /** Lies here only where the setting's density is above this. */
  rank: number;
}

export interface Spread {
  /** Metres around the camera. */
  reach: number;
  density: number;
}

export class Scatter {
  private readonly around: number;
  private readonly squares = new Map<number, Strewn | null>();
  private readonly last = new THREE.Vector3(Infinity, 0, 0);
  private lastLevel = Number.NaN;

  /**
   * `square` is metres a side, and goes evenly into the world. `find` says what lies in one, counted from the middle of
   * the world. `under` is how many metres of water still leave it in sight.
   */
  constructor(
    private readonly square: number,
    private readonly meshes: readonly THREE.InstancedMesh[],
    private readonly under: number,
    private readonly find: (i: number, j: number) => Strewn | null,
  ) {
    this.around = Math.round(WORLD_SIZE / square);
  }

  /** The most that can lie within this many metres. */
  static most(square: number, reach: number): number {
    return Math.ceil((Math.PI * (reach + square) ** 2) / (square * square));
  }

  /** Strews the ground again on the next frame, even if the camera is still. */
  again(): void {
    this.last.set(Infinity, 0, 0);
  }

  /** What lies in a square. Worked out once: paths, houses and water edges do not move. */
  private at(across: number, down: number): Strewn | null {
    const { around } = this;
    // Counted from the middle of the world, so the same whichever way round you came.
    const [i, j] = [mod(across + around / 2, around) - around / 2, mod(down + around / 2, around) - around / 2];
    const key = (i + around / 2) * around + j + around / 2;
    let found = this.squares.get(key);
    if (found === undefined) this.squares.set(key, (found = this.find(i, j)));
    return found;
  }

  update(camera: THREE.Camera, waterLevel: number, { reach, density }: Spread): void {
    const { x, z } = camera.position;
    if (Math.hypot(x - this.last.x, z - this.last.z) < MOVED && Math.abs(waterLevel - this.lastLevel) < 0.05) return;
    this.last.copy(camera.position);
    this.lastLevel = waterLevel;
    if (this.squares.size > REMEMBERED) this.squares.clear();
    const counts = this.meshes.map(() => 0);
    const span = Math.ceil(reach / this.square);
    const [ci, cj] = [Math.floor(x / this.square), Math.floor(z / this.square)];
    for (let i = ci - span; i <= ci + span; i += 1) {
      for (let j = cj - span; j <= cj + span; j += 1) {
        if ((i - ci) ** 2 + (j - cj) ** 2 > span * span) continue;
        const found = this.at(i, j);
        if (!found || found.rank >= density || found.y < waterLevel - this.under) continue;
        const array = this.meshes[found.kind].instanceMatrix.array as Float32Array;
        const from = counts[found.kind] * 16;
        array.set(found.matrix, from);
        array[from + 12] = nearTo(array[from + 12], x);
        array[from + 14] = nearTo(array[from + 14], z);
        counts[found.kind] += 1;
      }
    }
    this.meshes.forEach((mesh, kind) => {
      mesh.count = counts[kind];
      mesh.visible = counts[kind] > 0;
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, counts[kind] * 16);
      mesh.instanceMatrix.needsUpdate = true;
    });
  }
}
