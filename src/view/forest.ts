/* ================================================================== */
/*  Draws the forest. Every tree is one of three things by distance:   */
/*  a full tree, a lighter one, or a picture on a card. The lists are  */
/*  rebuilt as the camera moves, and hold only what it can see, plus   */
/*  the near trees behind it, whose shadows still fall in view. The    */
/*  forest goes right round the world, so it is planted patch by patch */
/*  round the camera as it goes.                                       */
/* ================================================================== */

import * as THREE from 'three';
import { leaveOut } from './leaveOut';
import { curveDrop, WORLD_HALF } from '../data/planet';
import { LOOSE } from '../data/trunks';
import { loosened } from '../sim/boughs';
import { getLayout } from '../sim/layout';
import { PATCH, treesNear } from '../sim/woods';
import type { Assets } from './assets';
import { BAND, blended, NEVER } from './blend';
import { Horizon } from './horizon';
import { impostorMaterial, photograph, THICKET } from './impostors';
import { leafMaterial, leafShadowMaterial, shapeBoughs } from './leafMaterial';
import { cardOf, growPatch, matrixOf, SMALL, standingTree, type Standing } from './planting';
import { QUALITY, type Quality } from './quality';
import { edgeOf, inWorld, PatchWindow, Roll, spend, type Patch } from './roll';
import { seats, thickened, TREES, type Bark, type TreeKind, type TreeParts } from './trees';

interface Level {
  meshes: THREE.InstancedMesh[];
  count: number;
}

interface Stand {
  kind: TreeKind;
  small: boolean;
  /** Radius of a ball round the tree, for the view test, and its height. */
  reach: number;
  height: number;
  near: Level;
  middle: Level;
  /** For small plants: where they shrink away. */
  fade: { value: THREE.Vector2 };
}

type Groups = Array<{ trees: Standing[]; matrices: Float32Array } | null>;

/** What grows in one patch (roll.ts). */
interface Grove {
  patch: Patch;
  /** Metres from the middle of the world to its own middle. */
  x: number;
  y: number;
  z: number;
  /** By stand. */
  groups: Groups;
  /** Young trees between the tall ones, for High. */
  young: Groups;
  thickets: Standing[];
  /** All but the young ones, as they came. */
  plants: Standing[];
}

/** Patches to each side of the camera's own where each tree is looked at by itself. All beyond are pictures (horizon.ts). No tree keeps its leaves as far as the nearest of those. */
const REACH = 5;
/** Radius of a ball round a patch and all that grows in it. */
const GROVE = 48;
/** How far young trees keep each level, next to grown ones. */
const YOUNG = 0.45;
/** Plants of a kind there is room for to begin with. */
const ROOM = 64;

/** Rebuild after the camera has gone this far, or turned this much (as the cosine of the angle). */
const MOVED = 1.2;
const TURNED = 0.9986;
const SPARE = 5;
/** No tree keeps its leaves beyond this. The horizon, all pictures, may start that near. */
const LEAFY = (REACH * PATCH) / (1 + BAND) - MOVED;
/** Small plants shrink to nothing over the last of these metres. */
const FADE = 8;
/** Plants lower than this do so. */
const SHRINKS = 2;

/** What thickets are pictures of. */
export const THICKET_KINDS: readonly TreeKind[] = ['bush', 'cacao'];

function grown(from: THREE.InstancedBufferAttribute, room: number): THREE.InstancedBufferAttribute {
  const array = new Float32Array(room * from.itemSize);
  array.set(from.array as Float32Array);
  return new THREE.InstancedBufferAttribute(array, from.itemSize).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
}

export class Forest {
  private readonly stands: Stand[] = [];
  private readonly kinds: Map<TreeKind, number>;
  private readonly far: THREE.InstancedMesh;
  /** The forest beyond the patches kept here. */
  private readonly horizon: Horizon;
  private readonly roll = new Roll();
  private readonly window = new PatchWindow(REACH);
  private readonly groves: Array<Grove | null>;
  private readonly lastPosition = new THREE.Vector3(Infinity, 0, 0);
  private readonly lastFacing = new THREE.Vector3();
  private readonly frustum = new THREE.Frustum();
  private readonly view = new THREE.Matrix4();
  private readonly ball = new THREE.Sphere();
  private readonly facing = new THREE.Vector3();
  private reach = QUALITY.low.trees;
  private understory = QUALITY.low.understory;

  constructor(scene: THREE.Scene, assets: Assets, renderer: THREE.WebGLRenderer | null) {
    const barks: Record<Bark, THREE.MeshLambertMaterial> = {
      trunk: new THREE.MeshLambertMaterial({ map: assets.plain.trunk.map, normalMap: assets.plain.trunk.normalMap, vertexColors: true, color: new THREE.Color(1.75, 1.64, 1.5) }),
      palm: new THREE.MeshLambertMaterial({ map: assets.plain.palm.map, normalMap: assets.plain.palm.normalMap, vertexColors: true, color: new THREE.Color(1.3, 1.24, 1.15) }),
    };
    this.groves = new Array<Grove | null>(this.window.side ** 2).fill(null);
    const kinds = Object.keys(TREES) as TreeKind[];
    this.kinds = new Map(kinds.map((kind, i) => [kind, i]));
    const close = new Map<TreeKind, TreeParts>();
    for (const kind of kinds) {
      const spec = TREES[kind];
      const parts = spec.build(true);
      close.set(kind, parts);
      const fade = { value: new THREE.Vector2() };
      const loose = spec.tall > 5 && spec.bark === 'trunk' ? LOOSE : undefined;
      const bark = blended(spec.boughs ? shapeBoughs(barks[spec.bark].clone(), LOOSE) : barks[spec.bark].clone());
      const barkShadow = blended(spec.boughs ? shapeBoughs(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), LOOSE) : new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }));
      const leafOptions = { sway: spec.sway, tall: spec.tall, loose, boughs: spec.boughs, fade: spec.tall < SHRINKS ? fade : undefined };
      const leaves = blended(leafMaterial(assets, leafOptions));
      const leafShadow = blended(leafShadowMaterial(assets, leafOptions));
      const level = (built: TreeParts, casts: boolean): Level => ({
        count: 0,
        meshes: ([[built.wood, bark], [built.leaves, leaves]] as const).map(([geometry, material]) => {
          geometry.setAttribute('shown', new THREE.InstancedBufferAttribute(new Float32Array(ROOM * 2), 2).setUsage(THREE.DynamicDrawUsage));
          const mesh = new THREE.InstancedMesh(geometry, material, ROOM);
          // Shadows of leaves stay with the leaves.
          if (material === leaves) mesh.customDepthMaterial = leafShadow;
          else mesh.customDepthMaterial = barkShadow;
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
      this.stands.push({ kind, small: SMALL.includes(kind), height: box.max.y, reach: Math.max(box.max.y / 2, box.max.x, -box.min.x) * 1.1, near: level(parts, true), middle: level(spec.build(false), false), fade });
    }
    // Pictures of the kinds that are still worth seeing far away.
    const distant = kinds.filter((kind) => THICKET_KINDS.includes(kind) || !SMALL.includes(kind));
    const pictures = renderer
      ? photograph(renderer, distant.map((kind) => ({ parts: THICKET_KINDS.includes(kind) ? thickened(kind) : (close.get(kind) as TreeParts), bark: { map: assets.plain[TREES[kind].bark].map, light: barks[TREES[kind].bark].color } })), assets.foliage)
      : { texture: new THREE.Texture(), sizes: distant.map(() => [1, 1, 1] as const) };
    const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    quad.setAttribute('picture', new THREE.InstancedBufferAttribute(new Float32Array(ROOM * 3), 3).setUsage(THREE.DynamicDrawUsage));
    quad.setAttribute('shown', new THREE.InstancedBufferAttribute(new Float32Array(ROOM * 2), 2).setUsage(THREE.DynamicDrawUsage));
    this.far = new THREE.InstancedMesh(quad, blended(impostorMaterial(pictures)), ROOM);
    this.far.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.far.frustumCulled = false;
    this.far.count = 0;
    scene.add(this.far);
    this.seats = new Map(distant.map((kind, i) => [kind, i]));
    this.horizon = new Horizon(scene, pictures, this.seats);
    this.setQuality(QUALITY.low);
  }

  /** Which picture each kind is. */
  private readonly seats: Map<TreeKind, number>;

  setQuality({ trees, leafShadows, understory, farTrees }: Quality): void {
    this.horizon.setReach(farTrees);
    this.reach = trees;
    this.understory = understory;
    for (const { kind, middle, fade } of this.stands) {
      const end = TREES[kind].middle * trees.middle;
      fade.value.set(end - FADE, end);
      for (const mesh of middle.meshes) mesh.castShadow = leafShadows;
    }
    // Sorts the trees again on the next frame, even if the camera is still.
    this.lastPosition.set(Infinity, 0, 0);
  }

  /** Sorts plants by stand, each with its place ready to draw. */
  private sorted(plants: readonly Standing[]): Groups {
    const matrix = new THREE.Matrix4();
    const groups: Groups = this.stands.map(() => null);
    for (const plant of plants) {
      const at = this.kinds.get(plant.kind) as number;
      (groups[at] ??= { trees: [], matrices: new Float32Array(0) }).trees.push(plant);
    }
    for (const group of groups) {
      if (!group) continue;
      group.matrices = new Float32Array(group.trees.length * 16);
      group.trees.forEach((tree, i) => matrixOf(tree, matrix).toArray(group.matrices, i * 16));
    }
    return groups;
  }

  /** Plants the nearest patch that is still bare. False once there are none. */
  private plant(): boolean {
    const patch = this.window.next();
    if (!patch) return false;
    const [across, down] = [inWorld(patch.i), inWorld(patch.j)];
    const { plants, young, thickets } = growPatch(across, down);
    const heights = plants.map(({ y }) => y);
    const y = plants.length > 0 ? (Math.min(...heights) + Math.max(...heights)) / 2 + 8 : 8;
    this.groves[this.window.slotOf(patch)] = { patch, x: edgeOf(patch.i) + PATCH / 2, y, z: edgeOf(patch.j) + PATCH / 2, groups: this.sorted(plants), young: this.sorted(young), thickets, plants };
    this.window.keep(patch);
    return true;
  }

  /** Makes sure there is room for this many. The numbers already there are kept. */
  private widen(mesh: THREE.InstancedMesh, count: number, others: readonly string[]): void {
    const { instanceMatrix, geometry } = mesh;
    if (count <= instanceMatrix.count) return;
    const room = Math.ceil(count * 1.5);
    // Lets go of the old memory on the graphics card. The mesh itself lives on.
    mesh.dispose();
    geometry.dispose();
    mesh.instanceMatrix = grown(instanceMatrix, room);
    for (const name of others) geometry.setAttribute(name, grown(geometry.attributes[name] as THREE.InstancedBufferAttribute, room));
  }

  update(camera: THREE.PerspectiveCamera): void {
    camera.updateMatrixWorld();
    const leapt = this.roll.follow(camera.position);
    this.window.move(this.roll.x, this.roll.z);
    const before = this.window.left;
    if (before > 0) spend(this.window, () => this.plant(), leapt);
    const planted = this.window.left !== before;
    this.horizon.update(camera.position, (patch) => {
      const grove = this.window.wants(patch) && this.window.has(patch) ? this.groves[this.window.slotOf(patch)] : null;
      return grove && { plants: grove.plants, thickets: grove.thickets };
    }, planted && this.window.left === 0);
    camera.getWorldDirection(this.facing);
    if (!planted && camera.position.distanceToSquared(this.lastPosition) < MOVED * MOVED && this.facing.dot(this.lastFacing) > TURNED) return;
    this.lastPosition.copy(camera.position);
    this.lastFacing.copy(this.facing);
    this.frustum.setFromProjectionMatrix(this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const { x: ex, z: ez } = camera.position;
    /** Whether a ball can be seen, once it has sunk with the curve of the world. */
    const seen = (x: number, y: number, z: number, radius: number, away: number): boolean => {
      this.ball.center.set(x, y - curveDrop(away), z);
      this.ball.radius = radius;
      return this.frustum.intersectsSphere(this.ball);
    };
    let farCount = 0;
    const place = (plant: Standing, dx: number, dz: number, cell: number, way: number, from: number, until: number) => {
      this.widen(this.far, farCount + 1, ['picture', 'shown']);
      const matrices = this.far.instanceMatrix.array as Float32Array;
      const at = farCount * 16;
      const { x, y, z } = plant;
      const [tall, wide] = cardOf(plant);
      matrices.fill(0, at, at + 16);
      matrices[at] = matrices[at + 5] = matrices[at + 10] = tall;
      matrices[at + 12] = x + dx;
      matrices[at + 13] = y;
      matrices[at + 14] = z + dz;
      matrices[at + 15] = 1;
      (this.far.geometry.attributes.picture.array as Float32Array).set([cell, way, wide], farCount * 3);
      (this.far.geometry.attributes.shown.array as Float32Array).set([from, until], farCount * 2);
      farCount += 1;
    };
    for (const { near, middle } of this.stands) near.count = middle.count = 0;
    const put = (level: Level, matrices: Float32Array, first: number, dx: number, dz: number, from: number, until: number) => {
      const at = level.count * 16;
      for (const mesh of level.meshes) {
        this.widen(mesh, level.count + 1, ['shown']);
        const array = mesh.instanceMatrix.array as Float32Array;
        for (let k = 0; k < 16; k += 1) array[at + k] = matrices[first + k];
        array[at + 12] += dx;
        array[at + 14] += dz;
        const shown = mesh.geometry.attributes.shown.array as Float32Array;
        shown[level.count * 2] = from;
        shown[level.count * 2 + 1] = until;
      }
      level.count += 1;
    };
    /** Whether a tree this far off shows a level now, or may before the trees are next sorted. */
    const shows = (away: number, from: number, until: number): boolean => away > from * (1 - BAND) - MOVED && away < until * (1 + BAND) + MOVED;
    for (const grove of this.groves) {
      if (!grove || !this.window.wants(grove.patch)) continue;
      const [gx, gz] = [grove.x + this.roll.offX, grove.z + this.roll.offZ];
      const off = Math.hypot(gx - ex, gz - ez);
      const nearest = off - GROVE;
      // The plants know their places inside the world. This patch may be drawn once more round it.
      const [dx, dz] = [gx - PATCH / 2 - (inWorld(grove.patch.i) * PATCH - WORLD_HALF), gz - PATCH / 2 - (inWorld(grove.patch.j) * PATCH - WORLD_HALF)];
      const inView = seen(gx, grove.y, gz, GROVE + SPARE, off);
      const draw = (group: Groups[number], k: number, young: boolean): void => {
        if (!group) return;
        const stand = this.stands[k];
        // Young ones are smaller, so less of them shows from as far. Beyond their end, the thickets stand in for them.
        const near = TREES[stand.kind].near * this.reach.near * (young ? YOUNG : 1);
        const last = Math.min(TREES[stand.kind].middle * this.reach.middle, LEAFY);
        const end = stand.small || young ? last : NEVER;
        // The smallest shrink away at their end. Others turn into pictures.
        const middle = TREES[stand.kind].tall < SHRINKS ? NEVER : young && !stand.small ? last * YOUNG : last;
        if (!shows(Math.max(0, nearest), 0, inView ? end : near)) return;
        const seat = this.seats.get(stand.kind);
        group.trees.forEach((tree, i) => {
          const away = Math.hypot(tree.x + dx - ex, tree.z + dz - ez);
          if (shows(away, 0, near)) put(stand.near, group.matrices, i * 16, dx, dz, 0, near);
          if (!inView || !shows(away, near, end)) return;
          if (!seen(tree.x + dx, tree.y + (stand.height * tree.scale) / 2, tree.z + dz, stand.reach * tree.scale + SPARE, away)) return;
          if (shows(away, near, middle)) put(stand.middle, group.matrices, i * 16, dx, dz, near, middle);
          if (seat !== undefined && !stand.small && shows(away, middle, end)) place(tree, dx, dz, seat, tree.nth % 2 ? 1 : -1, middle, end);
        });
      };
      grove.groups.forEach((group, k) => draw(group, k, false));
      if (this.understory) grove.young.forEach((group, k) => draw(group, k, true));
      // Far off, the gaps between the trunks are closed by thickets. A picture each, in the same draw as the far trees.
      if (!inView) continue;
      grove.thickets.forEach((plant) => {
        const seat = this.seats.get(plant.kind);
        const away = Math.hypot(plant.x + dx - ex, plant.z + dz - ez);
        if (seat === undefined || away < THICKET.gone - MOVED || !seen(plant.x + dx, plant.y + 5, plant.z + dz, 8 + SPARE, away)) return;
        place(plant, dx, dz, seat, plant.nth % 2 ? 2 : -2, 0, NEVER);
      });
    }
    for (const { near, middle } of this.stands) {
      for (const { meshes, count } of [near, middle]) {
        for (const mesh of meshes) this.send(mesh, count);
      }
    }
    this.send(this.far, farCount);
  }

  private send(mesh: THREE.InstancedMesh, count: number): void {
    mesh.count = count;
    mesh.visible = count > 0;
    if (count === 0) return;
    for (const numbers of [mesh.instanceMatrix, mesh.geometry.attributes.picture, mesh.geometry.attributes.shown] as Array<THREE.InstancedBufferAttribute | undefined>) {
      if (!numbers) continue;
      numbers.clearUpdateRanges();
      numbers.addUpdateRange(0, count * numbers.itemSize);
      numbers.needsUpdate = true;
    }
  }

  /** Seats on real boughs near a spot, one to a tree, nearest trees first. For the howlers. */
  boughs(x: number, z: number, range: number, count: number): Array<{ at: THREE.Vector3; along: number }> {
    const found: Array<{ away: number; at: THREE.Vector3; along: number }> = [];
    const matrix = new THREE.Matrix4();
    const { trees } = getLayout();
    for (const index of treesNear(x, z, range)) {
      const away = Math.hypot(trees[index].x - x, trees[index].z - z);
      const tree = away > range ? null : standingTree(index);
      const options = tree ? seats(tree.kind) : [];
      if (!tree || options.length === 0) continue;
      const { at, along } = options[tree.nth % options.length];
      const way = along.clone().transformDirection(matrixOf(tree, matrix));
      found.push({ away, at: at.copy(loosened(at, tree.x, tree.z) as THREE.Vector3).applyMatrix4(matrix), along: Math.atan2(way.x, way.z) });
    }
    return found.sort((a, b) => a.away - b.away).slice(0, count);
  }

  /** Whether all the forest in reach has been planted. */
  get ready(): boolean {
    return this.window.left === 0 && this.horizon.ready;
  }

  /** How many trees are drawn at each level. For tests and the performance notes. */
  counts(): { near: number; middle: number; far: number; horizon: number } {
    return { near: this.stands.reduce((sum, stand) => sum + stand.near.count, 0), middle: this.stands.reduce((sum, stand) => sum + stand.middle.count, 0), far: this.far.count, horizon: this.horizon.count };
  }
}
