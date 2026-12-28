import type * as THREE from 'three';

/** Leaves something out of the mirrored picture (mirror.ts): what lies in or on the water, and what is too small to tell. */
export function leaveOut<T extends THREE.Object3D>(object: T): T {
  object.userData.unmirrored = true;
  return object;
}
