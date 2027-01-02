/* ================================================================== */
/*  The forest from a few hundred metres off to the horizon. All of it */
/*  is pictures (impostors.ts), all round the camera at once, in one   */
/*  draw. The list is made anew only when the camera comes into        */
/*  another patch, so turning and walking about cost nothing here.     */
/* ================================================================== */

import * as THREE from 'three';
import { PATCH } from '../sim/woods';
import { WORLD_HALF } from '../data/planet';
import { BUSHES, impostorMaterial, type Pictures } from './impostors';
import { leaveOut } from './leaveOut';
import { cardOf, growPatch, type Standing } from './planting';
import { MOST_TREES } from './quality';
import { edgeOf, inWorld, PatchWindow, Roll, spend, type Patch } from './roll';
import type { TreeKind } from './trees';

/** What grows in a patch, if someone has it at hand already. */
export type Known = (patch: Patch) => { plants: readonly Standing[]; thickets: readonly Standing[] } | null;

/** Numbers for each card: where its foot is, how big, its picture, which way round, and how wide for its height. */
const EACH = 7;
/** Frames between two lists while far patches are still being planted. */
const WAIT = 20;

export class Horizon {
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly mesh: THREE.Mesh;
  private readonly roll = new Roll();
  private window = new PatchWindow(1);
  /** By slot of the window. Places are counted without wrapping, as patches are. */
  private blocks: Array<Float32Array | null> = [];
  private readonly end = { value: 0 };
  private stale = false;
  private waited = 0;
  private cards = new THREE.InstancedInterleavedBuffer(new Float32Array(EACH), EACH);

  constructor(scene: THREE.Scene, pictures: Pictures, private readonly seats: ReadonlyMap<TreeKind, number>) {
    const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    for (const name of ['position', 'normal', 'uv']) this.geometry.setAttribute(name, quad.attributes[name]);
    this.geometry.setIndex(quad.index);
    this.geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geometry, impostorMaterial(pictures, { end: this.end }));
    this.mesh.name = 'horizon';
    this.mesh.frustumCulled = false;
    // The river finds the far woods in its map of the land.
    scene.add(leaveOut(this.mesh));
    this.make(1);
  }

  /** Room for `count` cards. What was there is lost. */
  private make(count: number): void {
    this.geometry.dispose();
    this.cards = new THREE.InstancedInterleavedBuffer(new Float32Array(count * EACH), EACH).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedInterleavedBuffer;
    this.geometry.setAttribute('spot', new THREE.InterleavedBufferAttribute(this.cards, 4, 0));
    this.geometry.setAttribute('picture', new THREE.InterleavedBufferAttribute(this.cards, 3, 4));
  }

  /** Metres to the last trees. */
  setReach(metres: number): void {
    if (metres === this.end.value) return;
    if (metres > MOST_TREES) throw new Error(`Trees at ${metres} m are farther than any setting draws them.`);
    this.end.value = metres;
    this.window = new PatchWindow(Math.ceil(metres / PATCH));
    this.blocks = new Array<Float32Array | null>(this.window.side ** 2).fill(null);
  }

  private block(patch: Patch, known: Known): Float32Array {
    const [across, down] = [inWorld(patch.i), inWorld(patch.j)];
    const { plants, thickets } = known(patch) ?? growPatch(across, down);
    const [dx, dz] = [edgeOf(patch.i) - (across * PATCH - WORLD_HALF), edgeOf(patch.j) - (down * PATCH - WORLD_HALF)];
    const out: number[] = [];
    const add = (all: readonly Standing[], way: number): void => {
      for (const plant of all) {
        const { kind, x, y, z, nth } = plant;
        const seat = this.seats.get(kind);
        // Bushes near the trees are for close by. Thickets stand in for them.
        if (seat === undefined || (way === 1 && (kind === 'bush' || kind === 'cacao'))) continue;
        const [tall, wide] = cardOf(plant);
        out.push(x + dx, y, z + dz, tall, seat, (nth % 2 ? 1 : -1) * (kind === 'bush' ? 3 : way), wide);
      }
    };
    add(plants, 1);
    add(thickets, 2);
    return new Float32Array(out);
  }

  /** Lists every card but those of patches that `known` has: they are drawn elsewhere. */
  private list(camera: { x: number; z: number }, known: Known): void {
    const shown: Array<{ block: Float32Array; bushes: boolean }> = [];
    let most = 0;
    this.window.each((patch, slot) => {
      const block = this.blocks[slot];
      if (!block || known(patch)) return;
      const off = Math.hypot(edgeOf(patch.i) + PATCH / 2 + this.roll.offX - camera.x, edgeOf(patch.j) + PATCH / 2 + this.roll.offZ - camera.z);
      // The camera may come this much nearer before the next list.
      if (off > this.end.value + PATCH * 1.5) return;
      shown.push({ block, bushes: off < BUSHES + PATCH * 1.5 });
      most += block.length / EACH;
    });
    if (most > this.cards.count) this.make(Math.ceil(most * 1.2));
    const array = this.cards.array as Float32Array;
    const bush = this.seats.get('bush');
    let at = 0;
    for (const { block, bushes } of shown) {
      if (bushes) {
        array.set(block, at);
        at += block.length;
        continue;
      }
      for (let k = 0; k < block.length; k += EACH) {
        if (block[k + 4] === bush) continue;
        for (let n = 0; n < EACH; n += 1) array[at + n] = block[k + n];
        at += EACH;
      }
    }
    this.geometry.instanceCount = at / EACH;
    this.mesh.visible = at > 0;
    this.cards.clearUpdateRanges();
    this.cards.addUpdateRange(0, at);
    this.cards.needsUpdate = true;
  }

  /** `changed` says that `known` has come to know more since the last call. */
  update(camera: { x: number; z: number }, known: Known, changed: boolean): void {
    this.stale ||= changed;
    const leapt = this.roll.follow(camera);
    this.mesh.position.set(this.roll.offX, 0, this.roll.offZ);
    const moved = this.window.move(this.roll.x, this.roll.z);
    const before = this.window.left;
    if (before > 0) {
      const plant = (): boolean => {
        const patch = this.window.next();
        if (!patch) return false;
        this.blocks[this.window.slotOf(patch)] = this.block(patch, known);
        this.window.keep(patch);
        return true;
      };
      spend(this.window, plant, leapt);
      this.stale ||= this.window.left !== before;
    }
    this.waited += 1;
    if (!moved && !(this.stale && (this.window.left === 0 || this.waited > WAIT))) return;
    this.list(camera, known);
    this.stale = this.window.left > 0;
    this.waited = 0;
  }

  get ready(): boolean {
    return this.window.left === 0 && !this.stale;
  }

  get count(): number {
    return this.geometry.instanceCount;
  }
}
