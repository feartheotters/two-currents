/* ================================================================== */
/*  The mark on the ground where the player is going by themselves.    */
/*  A soft ring that draws in once and then breathes until they arrive.*/
/* ================================================================== */

import * as THREE from 'three';
import { leaveOut } from './leaveOut';
import { standingHeight } from '../sim/state';

const RADIUS = 0.42;
const LIFT = 0.07;
const SETTLE = 0.35;

export class TravelMark {
  private readonly mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private at: { x: number; z: number } | null = null;
  private since = 0;
  private readonly slope = new THREE.Vector3();
  private readonly flat = new THREE.Vector3(0, 0, 1);

  constructor(scene: THREE.Scene) {
    const material = new THREE.MeshBasicMaterial({ color: 0xf3e9d2, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(new THREE.RingGeometry(RADIUS * 0.8, RADIUS, 40), material);
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
    this.mesh.name = 'travel mark';
    scene.add(leaveOut(this.mesh));
  }

  /** Puts the ring where the player is going, or takes it away with null. */
  update(at: { x: number; z: number } | null, waterLevel: number, time: number): void {
    this.mesh.visible = at !== null;
    if (!at) {
      this.at = null;
      return;
    }
    if (!this.at || this.at.x !== at.x || this.at.z !== at.z) {
      this.at = { x: at.x, z: at.z };
      this.since = time;
    }
    const ground = standingHeight(at.x, at.z);
    const afloat = waterLevel > ground;
    // Lie along the slope, so a ring on a bank is not half buried.
    const rise = (dx: number, dz: number): number => (afloat ? 0 : (standingHeight(at.x + dx, at.z + dz) - standingHeight(at.x - dx, at.z - dz)) / (2 * RADIUS));
    this.slope.set(-rise(RADIUS, 0), 1, -rise(0, RADIUS)).normalize();
    this.mesh.quaternion.setFromUnitVectors(this.flat, this.slope);
    this.mesh.position.set(at.x, Math.max(ground, waterLevel) + LIFT, at.z);
    const age = Math.min(1, (time - this.since) / SETTLE);
    this.mesh.scale.setScalar(1.9 - 0.9 * age + Math.sin(time * 4) * 0.05);
    this.mesh.material.opacity = age * (0.6 + Math.sin(time * 4) * 0.12);
  }
}
