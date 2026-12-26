/* ================================================================== */
/*  Third-person follow rig. The camera orbits a point above the       */
/*  followed body at a boom distance, eases after it, and shortens     */
/*  the boom rather than clip through ground, walls or water.          */
/* ================================================================== */

import * as THREE from 'three';
import { CAMERA } from '../data/rules';
import { getLayout } from '../sim/layout';
import { standingHeight } from '../sim/state';

const SAMPLES = 12;

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  /** Smoothed point the camera looks at. */
  readonly focus = new THREE.Vector3();
  private boom: number = CAMERA.distance;
  private started = false;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(58, aspect, 0.15, 900);
  }

  /** Longest clear boom toward the wanted camera position. */
  private clearBoom(target: THREE.Vector3, direction: THREE.Vector3, wanted: number, waterLevel: number): number {
    const colliders = getLayout().colliders;
    for (let i = 1; i <= SAMPLES; i += 1) {
      const d = (wanted * i) / SAMPLES;
      const x = target.x + direction.x * d;
      const y = target.y + direction.y * d;
      const z = target.z + direction.z * d;
      const floor = Math.max(standingHeight(x, z), waterLevel) + 0.3;
      const nearWall = y - floor < 2.1 && colliders.clearance(x, z) < 0.22;
      if (y < floor || nearWall) return Math.max(CAMERA.minDistance * 0.6, d - wanted / SAMPLES);
    }
    return wanted;
  }

  /** Places the camera for this frame. `yaw`/`pitch` come from the look intent. */
  update(dt: number, follow: THREE.Vector3, yaw: number, pitch: number, distance: number, waterLevel: number): void {
    const target = new THREE.Vector3(follow.x, follow.y + CAMERA.height, follow.z);
    if (!this.started) {
      this.focus.copy(target);
      this.started = true;
    }
    this.focus.lerp(target, 1 - Math.exp(-CAMERA.follow * dt));
    // A big jump (teleport, respawn) should not drag the camera across the map.
    if (this.focus.distanceTo(target) > 12) this.focus.copy(target);

    const cosPitch = Math.cos(pitch);
    const direction = new THREE.Vector3(-Math.sin(yaw) * cosPitch, Math.sin(pitch), -Math.cos(yaw) * cosPitch);
    const clear = this.clearBoom(this.focus, direction, distance, waterLevel);
    const rate = clear < this.boom ? 26 : 5;
    this.boom += (clear - this.boom) * (1 - Math.exp(-rate * dt));
    this.camera.position.copy(this.focus).addScaledVector(direction, this.boom);
    this.camera.lookAt(this.focus.x, this.focus.y + 0.15, this.focus.z);
  }

  /** Puts the camera somewhere outright, for menus and scenes. */
  place(position: THREE.Vector3, lookAt: THREE.Vector3): void {
    this.camera.position.copy(position);
    this.camera.lookAt(lookAt);
    this.focus.copy(lookAt);
    this.started = false;
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 0.8 ? 68 : 58;
    this.camera.updateProjectionMatrix();
  }
}
