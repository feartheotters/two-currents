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
import { isUnder } from '../sim/floors';
import { standingHeight } from '../sim/state';
import { deckAt, groundHeight } from '../sim/terrain';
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

  /** Longest clear boom toward the wanted camera position. `lid` is as high as it may go, for someone under a deck. */
  private clearBoom(target: THREE.Vector3, direction: THREE.Vector3, wanted: number, waterLevel: number, lid: number): number {
    const colliders = getLayout().colliders;
    const room = lid < Infinity ? null : buildingAt(target.x, target.z, target.y);
    const ceiling = room ? headroom(room) : lid;
    const over = lid < Infinity ? CAMERA.underDeck.over : 0.3;
    let outside = room === null;
    let beneath = lid < Infinity;
    for (let i = 1; i <= SAMPLES; i += 1) {
      const d = (wanted * i) / SAMPLES;
      const x = target.x + direction.x * d;
      const y = Math.min(target.y + direction.y * d, ceiling);
      const z = target.z + direction.z * d;
      // A deck is a floor to a view above it and a ceiling to one below. The way never goes through its boards.
      const deck = deckAt(x, z);
      const under = deck !== null && deck > groundHeight(x, z) && y <= deck - CAMERA.underDeck.below + 1e-6;
      const through = deck !== null && beneath && !under;
      beneath = under || (beneath && deck === null);
      const floor = Math.max(under ? groundHeight(x, z) : standingHeight(x, z), waterLevel) + over;
      const nearWall = y - floor < 2.1 && colliders.clearance(x, z, false, under ? -Infinity : undefined) < 0.22;
      // Indoors, stay below the thatch. The view may leave only by the open door.
      if (room && !outside && !underRoof(room, x, y, z, 0.35)) {
        if (inDoorway(room, x, y, z)) outside = true;
        else return Math.max(CAMERA.minDistance * 0.6, d - wanted / SAMPLES);
      }
      if (y < floor || nearWall || through) return Math.max(CAMERA.minDistance * 0.6, d - wanted / SAMPLES);
    }
    return wanted;
  }

  /** Stays up on the edge they dived from, looking over it, and comes down to them once they are in the water. */
  private lookDown(dt: number, y: number, diving: Course, under: boolean): void {
    // Back in under the edge they dived from: the view comes down to them at once, for from above only boards are to be seen.
    if (under && this.started) this.high = y + (this.high - y) * Math.exp(-CAMERA.dive.eases * dt);
    else if (!this.started || diving === 'swing' || (diving === null && this.high - y < 0.02)) this.high = y;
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
    const under = isUnder(follow);
    this.lookDown(dt, follow.y, course, under);
    const lid = under ? Math.max((deckAt(follow.x, follow.z) as number) - CAMERA.underDeck.below, Math.max(waterLevel, groundHeight(follow.x, follow.z)) + CAMERA.underDeck.over + 0.01) : Infinity;
    const target = new THREE.Vector3(follow.x, Math.min(this.high + CAMERA.height, lid), follow.z);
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
    const clear = this.clearBoom(this.focus, direction, distance, waterLevel, lid);
    const rate = clear < this.boom ? 26 : 5;
    this.boom += (clear - this.boom) * (1 - Math.exp(-rate * dt));
    this.camera.position.copy(this.focus).addScaledVector(direction, this.boom);
    const room = under ? null : buildingAt(this.focus.x, this.focus.z, this.focus.y);
    const stoop = Math.max(0, this.camera.position.y - (room ? headroom(room) : lid));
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
