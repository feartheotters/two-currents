/* ================================================================== */
/*  Draws the forest. Every tree is one of three things by distance:   */
/*  a full tree, a lighter one, or a picture on a card. The lists are  */
/*  rebuilt as the camera moves, and hold only what it can see, plus   */
/*  the near trees behind it, whose shadows still fall in view.        */
/* ================================================================== */

import * as THREE from 'three';
import { leaveOut } from './leaveOut';
import { stretchOf } from '../sim/climb';
import type { Assets } from './assets';
import { impostorMaterial, photograph, THICKET } from './impostors';
import { leafMaterial, leafShadowMaterial, shapeBoughs } from './leafMaterial';
import { QUALITY, type Quality } from './quality';
import { ownShadow } from './thrift';
import { seats, TREES, type Bark, type TreeKind, type TreeParts } from './trees';

export interface Standing {
  kind: TreeKind;
  x: number;
  y: number;
  z: number;
  scale: number;
  yaw: number;
  /** Small plants are simply gone in the distance. */
  far: boolean;
}

interface Level {
  meshes: THREE.InstancedMesh[];
  count: number;
}

interface Stand {
  kind: TreeKind;
  trees: Standing[];
  matrices: Float32Array;
  /** Radius of a ball round the tree, for the view test, and its height. */
  reach: number;
  height: number;
  near: Level;
  middle: Level;
  /** For small plants: where they shrink away. */
  fade: { value: THREE.Vector2 };
}

/** Rebuild after the camera has gone this far, or turned this much (as the cosine of the angle). */
const MOVED = 1.2;
const TURNED = 0.9986;
const SPARE = 5;
/** How far the crowns of tall trees differ from one another, in metres. */
const LOOSE = 0.95;
/** Small plants shrink to nothing over the last of these metres. */
const FADE = 8;

/** What thickets are pictures of. */
export const THICKET_KINDS: readonly TreeKind[] = ['bush', 'cacao'];

export class Forest {
  private readonly stands: Stand[] = [];
  private readonly far: THREE.InstancedMesh;
  private readonly picture: THREE.InstancedBufferAttribute;
  private readonly lastPosition = new THREE.Vector3(Infinity, 0, 0);
  private readonly lastFacing = new THREE.Vector3();
  private readonly frustum = new THREE.Frustum();
  private readonly view = new THREE.Matrix4();
  private readonly ball = new THREE.Sphere();
  private readonly facing = new THREE.Vector3();
  private reach = QUALITY.low.trees;

  constructor(scene: THREE.Scene, assets: Assets, renderer: THREE.WebGLRenderer | null, standing: Standing[], private readonly thickets: readonly Standing[] = []) {
    const barks: Record<Bark, THREE.MeshLambertMaterial> = {
      trunk: new THREE.MeshLambertMaterial({ map: assets.plain.trunk.map, normalMap: assets.plain.trunk.normalMap, vertexColors: true, color: new THREE.Color(1.75, 1.64, 1.5) }),
      palm: new THREE.MeshLambertMaterial({ map: assets.plain.palm.map, normalMap: assets.plain.palm.normalMap, vertexColors: true, color: new THREE.Color(1.3, 1.24, 1.15) }),
    };
    const kinds = Object.keys(TREES) as TreeKind[];
    const close = new Map<TreeKind, TreeParts>();
    const matrix = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    for (const kind of kinds) {
      const trees = standing.filter((tree) => tree.kind === kind);
      if (trees.length === 0) continue;
      const spec = TREES[kind];
      const parts = spec.build(true);
      close.set(kind, parts);
      const fade = { value: new THREE.Vector2() };
      const loose = spec.tall > 5 && spec.bark === 'trunk' ? LOOSE : undefined;
      const bark = spec.boughs ? shapeBoughs(barks[spec.bark].clone(), LOOSE) : barks[spec.bark];
      const barkShadow = spec.boughs ? shapeBoughs(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), LOOSE) : null;
      const leafOptions = { sway: spec.sway, tall: spec.tall, loose, boughs: spec.boughs, fade: spec.tall < 2 ? fade : undefined };
      const leaves = leafMaterial(assets, leafOptions);
      const leafShadow = leafShadowMaterial(assets, leafOptions);
      const level = (built: TreeParts, casts: boolean): Level => ({
        count: 0,
        meshes: ([[built.wood, bark], [built.leaves, leaves]] as const).map(([geometry, material]) => {
          const mesh = ownShadow(new THREE.InstancedMesh(geometry, material, trees.length));
          // Shadows of leaves stay with the leaves.
          if (material === leaves) mesh.customDepthMaterial = leafShadow;
          else if (barkShadow) mesh.customDepthMaterial = barkShadow;
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          mesh.frustumCulled = false;
          mesh.castShadow = casts;
          mesh.receiveShadow = true;
          mesh.count = 0;
          mesh.visible = false;
          // Shrubs are lost in the ripples.
          scene.add(spec.tall < 5 ? leaveOut(mesh) : mesh);
          return mesh;
        }),
      });
      const box = new THREE.Box3().setFromBufferAttribute(parts.leaves.attributes.position as THREE.BufferAttribute);
      const matrices = new Float32Array(trees.length * 16);
      trees.forEach((tree, i) => matrix.compose(new THREE.Vector3(tree.x, tree.y, tree.z), turn.setFromAxisAngle(up, tree.yaw), new THREE.Vector3(...stretchOf(i)).multiplyScalar(tree.scale)).toArray(matrices, i * 16));
      this.stands.push({ kind, trees, matrices, height: box.max.y, reach: Math.max(box.max.y / 2, box.max.x, -box.min.x) * 1.1, near: level(parts, true), middle: level(spec.build(false), false), fade });
    }
    // Pictures of the kinds that are still worth seeing far away.
    const distant = kinds.filter((kind) => close.has(kind) && (THICKET_KINDS.includes(kind) || standing.some((tree) => tree.kind === kind && tree.far)));
    const pictures = renderer
      ? photograph(renderer, distant.map((kind) => ({ parts: close.get(kind) as TreeParts, bark: { map: assets.plain[TREES[kind].bark].map, light: barks[TREES[kind].bark].color } })), assets.foliage)
      : { texture: new THREE.Texture(), sizes: distant.map(() => [1, 1] as const) };
    const total = standing.filter((tree) => tree.far).length + thickets.length;
    const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    this.picture = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, total) * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    quad.setAttribute('picture', this.picture);
    this.far = new THREE.InstancedMesh(quad, impostorMaterial(pictures), Math.max(1, total));
    this.far.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.far.frustumCulled = false;
    this.far.count = 0;
    scene.add(this.far);
    this.setQuality(QUALITY.low);
    this.seats = new Map(distant.map((kind, i) => [kind, [i, ...pictures.sizes[i]] as const]));
  }

  private readonly seats: Map<TreeKind, readonly [number, number, number]>;

  setQuality({ trees, leafShadows }: Quality): void {
    this.reach = trees;
    for (const { kind, middle, fade } of this.stands) {
      const end = TREES[kind].middle * trees.middle;
      fade.value.set(end - FADE, end);
      for (const mesh of middle.meshes) mesh.castShadow = leafShadows;
    }
    // Sorts the trees again on the next frame, even if the camera is still.
    this.lastPosition.set(Infinity, 0, 0);
  }

  update(camera: THREE.PerspectiveCamera): void {
    camera.updateMatrixWorld();
    camera.getWorldDirection(this.facing);
    if (camera.position.distanceToSquared(this.lastPosition) < MOVED * MOVED && this.facing.dot(this.lastFacing) > TURNED) return;
    this.lastPosition.copy(camera.position);
    this.lastFacing.copy(this.facing);
    this.frustum.setFromProjectionMatrix(this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const { x: ex, z: ez } = camera.position;
    const farMatrices = this.far.instanceMatrix.array as Float32Array;
    const farPictures = this.picture.array as Float32Array;
    let farCount = 0;
    const place = ({ x, y, z, scale }: Standing, [cell, wide, high]: readonly [number, number, number], way: number) => {
      const at = farCount * 16;
      farMatrices.fill(0, at, at + 16);
      farMatrices[at] = farMatrices[at + 5] = farMatrices[at + 10] = scale;
      farMatrices[at + 12] = x;
      farMatrices[at + 13] = y;
      farMatrices[at + 14] = z;
      farMatrices[at + 15] = 1;
      farPictures[farCount * 4] = cell;
      farPictures[farCount * 4 + 1] = wide;
      farPictures[farCount * 4 + 2] = high;
      farPictures[farCount * 4 + 3] = way;
      farCount += 1;
    };
    for (const stand of this.stands) {
      const near = TREES[stand.kind].near * this.reach.near;
      const middle = TREES[stand.kind].middle * this.reach.middle;
      const nearArrays = stand.near.meshes.map((mesh) => mesh.instanceMatrix.array as Float32Array);
      const middleArrays = stand.middle.meshes.map((mesh) => mesh.instanceMatrix.array as Float32Array);
      const seat = this.seats.get(stand.kind);
      let n = 0;
      let m = 0;
      for (let i = 0; i < stand.trees.length; i += 1) {
        const tree = stand.trees[i];
        const away = Math.hypot(tree.x - ex, tree.z - ez);
        if (away > middle && !tree.far) continue;
        if (away > near) {
          this.ball.center.set(tree.x, tree.y + (stand.height * tree.scale) / 2, tree.z);
          this.ball.radius = stand.reach * tree.scale + SPARE;
          if (!this.frustum.intersectsSphere(this.ball)) continue;
        }
        const from = i * 16;
        if (away <= near) {
          for (const array of nearArrays) for (let k = 0; k < 16; k += 1) array[n * 16 + k] = stand.matrices[from + k];
          n += 1;
        } else if (away <= middle) {
          for (const array of middleArrays) for (let k = 0; k < 16; k += 1) array[m * 16 + k] = stand.matrices[from + k];
          m += 1;
        } else if (seat) {
          place(tree, seat, i % 2 ? 1 : -1);
        }
      }
      for (const [level, count] of [[stand.near, n], [stand.middle, m]] as const) {
        level.count = count;
        for (const mesh of level.meshes) {
          mesh.count = count;
          mesh.visible = count > 0;
          if (count === 0) continue;
          mesh.instanceMatrix.clearUpdateRanges();
          mesh.instanceMatrix.addUpdateRange(0, count * 16);
          mesh.instanceMatrix.needsUpdate = true;
        }
      }
    }
    // Far off, the gaps between the trunks are closed by thickets. A picture each, in the same draw as the far trees.
    this.thickets.forEach((plant, i) => {
      const seat = this.seats.get(plant.kind);
      if (!seat || Math.hypot(plant.x - ex, plant.z - ez) < THICKET.gone - MOVED) return;
      this.ball.center.set(plant.x, plant.y + 3, plant.z);
      this.ball.radius = 6 + SPARE;
      if (!this.frustum.intersectsSphere(this.ball)) return;
      place(plant, seat, i % 2 ? 2 : -2);
    });
    this.far.count = farCount;
    this.far.visible = farCount > 0;
    this.far.instanceMatrix.clearUpdateRanges();
    this.far.instanceMatrix.addUpdateRange(0, farCount * 16);
    this.far.instanceMatrix.needsUpdate = true;
    this.picture.clearUpdateRanges();
    this.picture.addUpdateRange(0, farCount * 4);
    this.picture.needsUpdate = true;
  }

  /** Seats on real boughs near a spot, one to a tree, nearest trees first. For the howlers. */
  boughs(x: number, z: number, range: number, count: number): Array<{ at: THREE.Vector3; along: number }> {
    const found: Array<{ away: number; at: THREE.Vector3; along: number }> = [];
    const matrix = new THREE.Matrix4();
    for (const stand of this.stands) {
      const options = seats(stand.kind);
      if (options.length === 0) continue;
      stand.trees.forEach((tree, i) => {
        const away = Math.hypot(tree.x - x, tree.z - z);
        if (away > range) return;
        const { at, along } = options[i % options.length];
        matrix.fromArray(stand.matrices, i * 16);
        const way = along.clone().transformDirection(matrix);
        found.push({ away, at: at.clone().applyMatrix4(matrix), along: Math.atan2(way.x, way.z) });
      });
    }
    return found.sort((a, b) => a.away - b.away).slice(0, count);
  }

  /** How many trees are drawn at each level. For tests and the performance notes. */
  counts(): { near: number; middle: number; far: number } {
    return { near: this.stands.reduce((sum, stand) => sum + stand.near.count, 0), middle: this.stands.reduce((sum, stand) => sum + stand.middle.count, 0), far: this.far.count };
  }
}
