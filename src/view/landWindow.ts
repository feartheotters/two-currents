/* ================================================================== */
/*  A picture of the land round the camera, from above, for shaders to */
/*  read. It repeats every WINDOW metres, so a place always has the    */
/*  same spot in it, and it is painted over patch by patch as the      */
/*  camera moves on. Past WINDOW_TRUE metres it may still hold what    */
/*  was painted for somewhere else.                                    */
/* ================================================================== */

import * as THREE from 'three';
import { PATCH } from '../sim/woods';
import { edgeOf, mod, PatchWindow, Roll, spend, WINDOW, WINDOW_REACH, type Patch } from './roll';

/** Paints the dots of one patch. Called for each `row` until it says it is done. Dots are numbered from the patch's north-west corner. */
export type Painter<T> = (x0: number, z0: number, row: number, put: (i: number, j: number, value: T) => void) => boolean;

export class LandWindow<T> {
  readonly texture: THREE.DataTexture;
  readonly side: number;
  private readonly window = new PatchWindow(WINDOW_REACH, WINDOW / PATCH);
  private readonly roll = new Roll();
  private readonly perPatch: number;
  private making: Patch | null = null;
  private row = 0;

  constructor(private readonly dot: number, data: Uint8Array | Uint16Array, private readonly write: (at: number, value: T) => void, private readonly paint: Painter<T>) {
    this.side = WINDOW / dot;
    this.perPatch = PATCH / dot;
    if (!Number.isInteger(this.side) || !Number.isInteger(this.perPatch)) throw new Error(`Dots of ${dot} m do not fit the land.`);
    this.texture = new THREE.DataTexture(data as Uint8Array<ArrayBuffer>, this.side, this.side, THREE.RGBAFormat, data instanceof Uint16Array ? THREE.HalfFloatType : THREE.UnsignedByteType);
    this.texture.wrapS = this.texture.wrapT = THREE.RepeatWrapping;
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
  }

  /** Where in the data the dot at a place starts. */
  at(x: number, z: number): number {
    return (mod(Math.floor(z / this.dot), this.side) * this.side + mod(Math.floor(x / this.dot), this.side)) * 4;
  }

  update(camera: { x: number; z: number }): void {
    const leapt = this.roll.follow(camera);
    this.window.move(this.roll.x, this.roll.z);
    const before = this.window.left;
    if (before === 0) return;
    spend(this.window, () => this.step(), leapt);
    if (this.window.left !== before) this.texture.needsUpdate = true;
  }

  private step(): boolean {
    const wanted = this.window.next();
    if (!wanted) return false;
    if (this.making !== wanted) [this.making, this.row] = [wanted, 0];
    const [x0, z0] = [edgeOf(wanted.i), edgeOf(wanted.j)];
    const [left, up] = [mod(wanted.i * this.perPatch, this.side), mod(wanted.j * this.perPatch, this.side)];
    const done = this.paint(x0, z0, this.row, (i, j, value) => this.write((mod(up + j, this.side) * this.side + mod(left + i, this.side)) * 4, value));
    this.row += 1;
    if (!done) return true;
    this.window.keep(wanted);
    this.making = null;
    return true;
  }
}
