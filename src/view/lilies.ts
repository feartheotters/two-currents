/* ================================================================== */
/*  The Victoria lilies: ribbed leaves with an upturned rim, and a     */
/*  flower beside each. They rise with the river and lie on the mud    */
/*  until it reaches them. Under someone's weight a leaf goes down on  */
/*  that side, and its rim keeps the river out. See sim/pads.ts.       */
/* ================================================================== */

import * as THREE from 'three';
import type { Vec2 } from '../sim/math';
import { AT_REST, lieUnder, loadOf, padOf, settle, type Lie, type Pad } from '../sim/pads';
import { groundHeight } from '../sim/terrain';
import type { Body } from '../sim/types';
import { Surface3, merge, placement, rgb, tint, turned } from './geo';

/** Height of the leaf and of the top of its rim in its own space, where its radius is 1. */
const LEAF = 0.022;
const RIM = 0.13;
/** Size of one that lies on the mud. */
const STRANDED = 0.45;
const UP = new THREE.Vector3(0, 1, 0);

/** A Victoria lily: a ribbed pad with an upturned rim, and a flower beside it. */
function lilyGeometry(): THREE.BufferGeometry {
  const surface = new Surface3();
  const sides = 24;
  const rings: Array<readonly [number, number, string]> = [[0, 0.02, '#8fa04a'], [0.45, 0.022, '#6f8f3c'], [0.88, 0.02, '#5f8436'], [0.97, 0.035, '#6c8a3a'], [1.0, 0.13, '#8a5a44']];
  rings.forEach(([r, y, color], ring) => {
    const tone = rgb(color);
    for (let i = 0; i <= sides; i += 1) {
      const a = (i / sides) * Math.PI * 2;
      const rib = ring > 0 && ring < 4 && i % 2 ? 0.8 : 1;
      surface.vertex(Math.cos(a) * r, y + (ring > 0 && i % 2 ? 0.006 : 0), Math.sin(a) * r, 0, 0, [tone[0] * rib, tone[1] * rib, tone[2] * rib]);
    }
  });
  for (let r = 0; r < rings.length - 1; r += 1) for (let i = 0; i < sides; i += 1) surface.quad(r * (sides + 1) + i, r * (sides + 1) + i + 1, (r + 1) * (sides + 1) + i + 1, (r + 1) * (sides + 1) + i);
  const petals: THREE.BufferGeometry[] = [];
  for (const [count, tilt, length, color] of [[9, 0.5, 0.2, '#f3d3dd'], [8, 0.95, 0.17, '#fbeef0'], [5, 1.3, 0.12, '#f6e6c0']] as const) {
    for (let i = 0; i < count; i += 1) {
      const petal = turned([[0.001, 0], [0.035, length * 0.4], [0.028, length * 0.75], [0.001, length]], 5).scale(1, 1, 0.35);
      petals.push(tint(petal, color, 0.85).rotateX(Math.PI / 2 - tilt).rotateY((i / count) * Math.PI * 2).translate(1.2, 0.05, 0.25));
    }
  }
  return merge([surface.build(), ...petals]);
}

/** Fills a leaf up to its rim in the depth buffer only, so that the river is not drawn on a leaf that is pressed below it. */
const lidGeometry = (): THREE.BufferGeometry => new THREE.CircleGeometry(0.985, 24).rotateX(-Math.PI / 2).translate(0, RIM - 0.012, 0);

export class LilyPads {
  private readonly mesh: THREE.InstancedMesh;
  private readonly lids: THREE.Mesh[] = [];
  private readonly lid = lidGeometry();
  private readonly hidden = new THREE.MeshBasicMaterial({ colorWrite: false });
  private readonly grounds: number[];
  /** Leaves with someone on them, or still coming level after them. */
  private readonly moving = new Map<number, Lie>();
  private shownLevel = Number.NaN;
  private last = 0;

  constructor(private readonly scene: THREE.Scene, private readonly spots: readonly Vec2[]) {
    this.mesh = new THREE.InstancedMesh(lilyGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0, side: THREE.DoubleSide }), spots.length);
    this.mesh.name = 'lilies';
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.grounds = spots.map(({ x, z }) => groundHeight(x, z));
  }

  private place(index: number, level: number, lie: Lie): THREE.Matrix4 {
    const { x, z } = this.spots[index];
    const pad = padOf(index, level);
    if (!pad) return placement(x, this.grounds[index] + 0.02, z, index * 1.9, STRANDED);
    const lean = new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(-lie.tiltX, 1, -lie.tiltZ).normalize());
    const turn = new THREE.Quaternion().setFromAxisAngle(UP, index * 1.9);
    return new THREE.Matrix4().compose(new THREE.Vector3(x, level + lie.up - LEAF * pad.r, z), lean.multiply(turn), new THREE.Vector3(pad.r, pad.r, pad.r));
  }

  update(level: number, time: number, bodies: readonly Body[]): void {
    const dt = Math.min(0.1, Math.max(0, time - this.last));
    this.last = time;
    const loads = new Map<number, { pad: Pad; on: Array<{ x: number; z: number; share: number }> }>();
    for (const body of bodies) {
      const load = loadOf(body, level);
      if (!load) continue;
      const { pad } = load;
      loads.set(pad.index, { pad, on: [...(loads.get(pad.index)?.on ?? []), load] });
      if (!this.moving.has(pad.index)) this.moving.set(pad.index, AT_REST);
    }

    if (Math.abs(level - this.shownLevel) >= 0.003 || Number.isNaN(this.shownLevel)) {
      this.shownLevel = level;
      this.spots.forEach((_, index) => this.mesh.setMatrixAt(index, this.place(index, level, AT_REST)));
      this.mesh.instanceMatrix.needsUpdate = true;
    }
    let used = 0;
    for (const [index, was] of this.moving) {
      const load = loads.get(index);
      const lie = settle(was, load ? lieUnder(load.pad, load.on) : AT_REST, dt);
      const flat = !load && Math.abs(lie.up - AT_REST.up) + Math.abs(lie.tiltX) + Math.abs(lie.tiltZ) < 0.002;
      if (flat) this.moving.delete(index);
      else this.moving.set(index, lie);
      const at = this.place(index, flat ? this.shownLevel : level, flat ? AT_REST : lie);
      this.mesh.setMatrixAt(index, at);
      this.mesh.instanceMatrix.needsUpdate = true;
      if (flat || !padOf(index, level)) continue;
      const lid = (this.lids[used] ??= this.newLid());
      used += 1;
      lid.visible = true;
      lid.matrix.copy(at);
      lid.matrixWorldNeedsUpdate = true;
    }
    for (let i = used; i < this.lids.length; i += 1) this.lids[i].visible = false;
  }

  private newLid(): THREE.Mesh {
    const lid = new THREE.Mesh(this.lid, this.hidden);
    // Drawn after everything solid and before the water, whose renderOrder is 2.
    lid.renderOrder = 1;
    lid.matrixAutoUpdate = false;
    lid.frustumCulled = false;
    this.scene.add(lid);
    return lid;
  }
}
