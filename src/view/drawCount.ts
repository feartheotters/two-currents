/* ================================================================== */
/*  Counts the draw calls a scene would cost, without a GPU. One per   */
/*  visible mesh and material group, plus one more for each shadow     */
/*  caster. This is the worst case: everything in view, one light.     */
/* ================================================================== */

import * as THREE from 'three';

export interface DrawCount {
  main: number;
  shadow: number;
  total: number;
}

function groupsOf(mesh: THREE.Mesh): number {
  return Array.isArray(mesh.material) ? Math.max(1, mesh.geometry.groups.length) : 1;
}

export function countDrawCalls(root: THREE.Object3D): DrawCount {
  let main = 0;
  let shadow = 0;
  root.traverseVisible((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh && !(node as THREE.Points).isPoints && !(node as THREE.Line).isLine) return;
    const calls = mesh.isMesh ? groupsOf(mesh) : 1;
    main += calls;
    if (mesh.castShadow) shadow += calls;
  });
  return { main, shadow, total: main + shadow };
}
