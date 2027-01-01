/* ================================================================== */
/*  The pods on the cacao trees. They are drawn apart from the trees,  */
/*  so that they go when somebody picks them and hang there again once */
/*  they have grown back. Only a tree that can be picked has any.      */
/* ================================================================== */

import * as THREE from 'three';
import { gap } from '../data/planet';
import { inFruit } from '../sim/forage';
import { notYet } from '../sim/handling';
import { getLayout } from '../sim/layout';
import type { GameState } from '../sim/types';
import { leaveOut } from './leaveOut';
import { matrixOf, standingTree } from './planting';
import { ownShadow } from './thrift';
import { cacaoPods } from './trees';

/** Metres from the eye at which pods are too small to tell. */
const SEEN = 60;
/** Trees with pods there is room for at once. */
const ROOM = 96;

export class CacaoPods {
  readonly mesh: THREE.InstancedMesh;
  private readonly trees: Array<{ id: string; matrix: THREE.Matrix4 }>;
  private shown = '';

  constructor(scene: THREE.Scene) {
    const { trees, objects } = getLayout();
    const at = new Map(trees.flatMap((tree, index) => (tree.species === 'cacao' ? [[`${tree.x},${tree.z}`, index] as const] : [])));
    this.trees = objects.filter(({ type }) => type === 'cacao').flatMap(({ id, x, z }) => {
      const tree = standingTree(at.get(`${x},${z}`) ?? -1);
      return tree ? [{ id, matrix: matrixOf(tree, new THREE.Matrix4()) }] : [];
    });
    this.mesh = ownShadow(new THREE.InstancedMesh(cacaoPods(), new THREE.MeshLambertMaterial({ vertexColors: true }), ROOM));
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.count = 0;
    this.mesh.visible = false;
    scene.add(leaveOut(this.mesh));
  }

  update(state: GameState, eye: { x: number; z: number }): void {
    const array = this.mesh.instanceMatrix.array as Float32Array;
    let [count, shown] = [0, ''];
    for (const { id, matrix } of this.trees) {
      const [x, z] = [matrix.elements[12], matrix.elements[14]];
      const [dx, dz] = [gap(x - eye.x), gap(z - eye.z)];
      if (count === ROOM || dx * dx + dz * dz > SEEN * SEEN) continue;
      // They stay until the hand that is taking them has closed.
      if (!inFruit(state, id) && !notYet(state, id, 'taken')) continue;
      matrix.toArray(array, count * 16);
      // Across the seam they are drawn where they look to be.
      array[count * 16 + 12] = eye.x + dx;
      array[count * 16 + 14] = eye.z + dz;
      count += 1;
      shown += `${id}:${Math.round(eye.x + dx)},${Math.round(eye.z + dz)} `;
    }
    if (shown === this.shown) return;
    this.shown = shown;
    this.mesh.count = count;
    this.mesh.visible = count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
