/* ================================================================== */
/*  Ways to save our own time on each frame, which a phone is shorter  */
/*  of than graphics (PERF.md). None of them changes the picture.      */
/* ================================================================== */

import * as THREE from 'three';

const { updateMatrixWorld } = THREE.Object3D.prototype;

/**
 * For things that are placed once and never moved again, with all their parts. three.js works out where everything is on
 * every frame; this does it now, and not again. Their shapes may still change, and parts may still be hidden.
 */
export function settle<T extends THREE.Object3D>(root: T): T {
  root.updateMatrixWorld(true);
  root.updateMatrixWorld = () => {};
  return root;
}

/** Works out anew where a settled thing is, after it has been moved. */
export function resettle(root: THREE.Object3D): void {
  updateMatrixWorld.call(root, true);
}

/** For people and animals: while hidden, their bones are left where they were. Asking by name, with `true`, still works. */
export function restWhileHidden<T extends THREE.Object3D>(root: T): T {
  root.updateMatrixWorld = function (this: THREE.Object3D, force?: boolean) {
    if (this.visible || force) updateMatrixWorld.call(this, force);
  };
  return root;
}

/**
 * One material cannot serve a plain mesh, one drawn many times over and one with bones, without three.js looking its
 * shader up again at each change from one to the other. So each sort gets a material of its own.
 */
const doubles = new WeakMap<THREE.Material, THREE.Material>();
export function forMany<M extends THREE.Material>(material: M): M {
  let double = doubles.get(material);
  if (!double) {
    double = material.clone();
    // `clone` leaves these two out.
    double.onBeforeCompile = material.onBeforeCompile;
    double.customProgramCacheKey = material.customProgramCacheKey;
    doubles.set(material, double);
  }
  return double as M;
}

const manyDepth = new THREE.MeshDepthMaterial();
/** By how many shapes the mesh can take: a face that moves needs another shader than a body in the crowd. */
const bonedDepth = new Map<number, THREE.MeshDepthMaterial>();

/** The same for the shadow pass, where everything solid shares one material. Cut-outs have their own already. */
export function ownShadow<T extends THREE.Mesh>(mesh: T): T {
  const { alphaTest, alphaToCoverage } = mesh.material as THREE.Material;
  if (alphaTest > 0 || alphaToCoverage) return mesh;
  if ((mesh as unknown as THREE.InstancedMesh).isInstancedMesh) mesh.customDepthMaterial = manyDepth;
  else if ((mesh as unknown as THREE.SkinnedMesh).isSkinnedMesh) {
    const shapes = mesh.geometry.morphAttributes.position?.length ?? 0;
    if (!bonedDepth.has(shapes)) bonedDepth.set(shapes, new THREE.MeshDepthMaterial());
    mesh.customDepthMaterial = bonedDepth.get(shapes);
  }
  return mesh;
}
