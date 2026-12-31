/* ================================================================== */
/*  Third-person follow rig. The camera orbits a point above the       */
/*  followed body at a boom distance, eases after it, and shortens     */
/*  the boom rather than clip through ground, walls, roofs or water.   */
/* ================================================================== */

import * as THREE from 'three';
import { nearTo } from '../data/planet';
import { CAMERA } from '../data/rules';
import { buildingAt, getLayout } from '../sim/layout';
import { clamp } from '../sim/math';
import { standingHeight } from '../sim/state';
import { headroom, inDoorway, underRoof } from './roofShape';

const SAMPLES = 12;

/** What the view has to keep up with, besides walking. On a vine it goes all the way down and up with them. */
type Course = 'air' | 'under' | 'swing' | null;

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  /** Smoothed point the camera looks at. */
  readonly focus = new THREE.Vector3();
  private boom: number = CAMERA.distance;
  /** How far the camera is stooping to stay under the beams of a house, in metres. */
  private stoop = 0;
  /** The height it stays at while someone dives away below it, and how far under that the view is turned down after them. */
  private high = 0;
  private dip = 0;
  private started = false;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(58, aspect, 0.15, 900);
  }

  /** Longest clear boom toward the wanted camera position. */
  private clearBoom(target: THREE.Vector3, direction: THREE.Vector3, wanted: number, waterLevel: number): number {
    const colliders = getLayout().colliders;
    const room = buildingAt(target.x, target.z);
    const ceiling = room ? headroom(room) : Infinity;
    let outside = room === null;
    for (let i = 1; i <= SAMPLES; i += 1) {
      const d = (wanted * i) / SAMPLES;
      const x = target.x + direction.x * d;
      const y = Math.min(target.y + direction.y * d, ceiling);
      const z = target.z + direction.z * d;
      const floor = Math.max(standingHeight(x, z), waterLevel) + 0.3;
      const nearWall = y - floor < 2.1 && colliders.clearance(x, z, false) < 0.22;
      // Indoors, stay below the thatch. The view may leave only by the open door.
      if (room && !outside && !underRoof(room, x, y, z, 0.35)) {
        if (inDoorway(room, x, y, z)) outside = true;
        else return Math.max(CAMERA.minDistance * 0.6, d - wanted / SAMPLES);
      }
      if (y < floor || nearWall) return Math.max(CAMERA.minDistance * 0.6, d - wanted / SAMPLES);
    }
    return wanted;
  }

  /** Stays up on the edge they dived from, looking over it, and comes down to them once they are in the water. */
  private lookDown(dt: number, y: number, diving: Course): void {
    if (!this.started || diving === 'swing' || (diving === null && this.high - y < 0.02)) this.high = y;
    else if (diving === 'air') this.high = clamp(this.high, y, y + CAMERA.dive.above);
    else {
      // Not down onto the pier or the bank itself: first it has to be past the edge.
      const { x, y: eye, z } = this.camera.position;
      const clear = standingHeight(x, z) + CAMERA.dive.clear - (eye - this.high);
      this.high = Math.max(y, Math.min(this.high, clear), y + (this.high - y) * Math.exp(-CAMERA.dive.down * dt));
    }
    this.dip += ((this.high - y) * CAMERA.dive.turn - this.dip) * (1 - Math.exp(-CAMERA.dive.eases * dt));
  }

  /** Places the camera for this frame. `yaw`/`pitch` come from the look intent. `course` says how far along someone is who dives in, or that they swing on a vine. */
  update(dt: number, follow: THREE.Vector3, yaw: number, pitch: number, distance: number, waterLevel: number, course: Course = null): void {
    this.lookDown(dt, follow.y, course);
    const target = new THREE.Vector3(follow.x, this.high + CAMERA.height, follow.z);
    if (!this.started) {
      this.focus.copy(target);
      this.started = true;
    }
    // Across the seam of the world the body's place jumps by the size of it. The view goes along.
    this.focus.x = nearTo(this.focus.x, target.x);
    this.focus.z = nearTo(this.focus.z, target.z);
    this.focus.lerp(target, 1 - Math.exp(-CAMERA.follow * dt));
    // A big jump (teleport, respawn) should not drag the camera across the map.
    if (this.focus.distanceTo(target) > 12) this.focus.copy(target);

    const cosPitch = Math.cos(pitch);
    const direction = new THREE.Vector3(-Math.sin(yaw) * cosPitch, Math.sin(pitch), -Math.cos(yaw) * cosPitch);
    const clear = this.clearBoom(this.focus, direction, distance, waterLevel);
    const rate = clear < this.boom ? 26 : 5;
    this.boom += (clear - this.boom) * (1 - Math.exp(-rate * dt));
    this.camera.position.copy(this.focus).addScaledVector(direction, this.boom);
    const room = buildingAt(this.focus.x, this.focus.z);
    const stoop = room ? Math.max(0, this.camera.position.y - headroom(room)) : 0;
    // Stoop at once on the way in, and straighten up slowly on the way out.
    this.stoop = stoop > this.stoop ? stoop : this.stoop + (stoop - this.stoop) * (1 - Math.exp(-4 * dt));
    this.camera.position.y -= this.stoop;
    this.camera.lookAt(this.focus.x, this.focus.y + 0.15 - this.dip, this.focus.z);
  }

  /** Puts the camera somewhere outright, for menus and scenes. */
  place(position: THREE.Vector3, lookAt: THREE.Vector3): void {
    this.camera.position.copy(position);
    this.camera.lookAt(lookAt);
    this.focus.copy(lookAt);
    this.started = false;
  }

  /** Sets the vertical field of view in degrees. Null goes back to the ordinary one. */
  zoom(fov: number | null): void {
    const wanted = fov ?? (this.camera.aspect < 0.8 ? 68 : 58);
    if (wanted === this.camera.fov) return;
    this.camera.fov = wanted;
    this.camera.updateProjectionMatrix();
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 0.8 ? 68 : 58;
    this.camera.updateProjectionMatrix();
  }
}
