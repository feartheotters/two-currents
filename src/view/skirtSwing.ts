/* ================================================================== */
/*  Skirts that swing. A skirt hangs from the hips and from four       */
/*  panels: front and back of each thigh. Each panel goes with its     */
/*  thigh, but late, like a weight on a soft spring, so the hem trails */
/*  a step, flies out in a turn and settles when someone stops. It     */
/*  gives way outward freely and hardly at all inward, where the leg   */
/*  is. Four small bones and no more drawing.                          */
/* ================================================================== */

import * as THREE from 'three';

/** The bones a skirt is skinned to, in this order. The last four are the panels. */
export const SKIRT_BONES = ['pelvis', 'spine_01', 'left front', 'left back', 'right front', 'right back'] as const;
const PANELS = [{ thigh: 'thigh_l', left: 1, front: 1 }, { thigh: 'thigh_l', left: 1, front: -1 }, { thigh: 'thigh_r', left: -1, front: 1 }, { thigh: 'thigh_r', left: -1, front: -1 }] as const;

/** How quickly the hem comes back, in radians a second, how soon it stops, how hard the air holds it back, and how far it may stand off its place, in metres at scale 1. Loose fibres are livelier than cloth. */
const LOOSE = { cloth: { quick: 12.5, damping: 0.5, air: 0.5, room: 0.05 }, fibre: { quick: 10, damping: 0.44, air: 0.9, room: 0.065 } };
/** How far it may go into the leg. */
const INWARD = 0.008;
/** The air is never quite still. Metres a second each second. */
const BREEZE = 0.35;
/** Someone who is this far from where they were a frame ago was put there. */
const MOVED = 1.2;
const LONGEST_STEP = 1 / 60;

interface Panel {
  bone: THREE.Bone;
  thigh: THREE.Object3D;
  left: number;
  front: number;
  /** The hem of this panel, in the thigh's own space. */
  hem: THREE.Vector3;
  /** Where the thigh alone would have the hem, last frame. */
  was: THREE.Vector3;
  /** How far the hem is from there, and how fast it goes, in the world. */
  off: THREE.Vector3;
  speed: THREE.Vector3;
  /** How far off its place it is drawn. */
  shown: number;
}

/** Where a skirt ends, in the bind pose: height of the hem, and how far out it is to the side, and from its middle to the front. */
export interface Hem {
  y: number;
  x: number;
  z: number;
  centreZ: number;
}

const [now, carried, hip, along, out, side, turned, inverse] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Quaternion()];

export class SkirtSwing {
  readonly skeleton: THREE.Skeleton;
  private readonly panels: Panel[];
  private fresh = true;
  private seconds = Math.random() * 10;

  /** `body` stands in its bind pose at the origin. The skirt shares the matrices of its bones, so a build stretches it too. */
  constructor(private readonly root: THREE.Object3D, body: THREE.Skeleton, { y, x, z, centreZ }: Hem, private readonly fibre: boolean) {
    const at = (name: string) => body.bones.findIndex((bone) => bone.name === name);
    this.panels = PANELS.map(({ thigh: name, left, front }) => {
      const thigh = body.bones[at(name)];
      const bone = new THREE.Bone();
      thigh.add(bone);
      thigh.updateWorldMatrix(true, true);
      const hem = thigh.worldToLocal(new THREE.Vector3(left * x * 0.6, y, centreZ + front * z * 0.8));
      return { bone, thigh, left, front, hem, was: new THREE.Vector3(), off: new THREE.Vector3(), speed: new THREE.Vector3(), shown: 0 };
    });
    const [pelvis, waist] = [at('pelvis'), at('spine_01')];
    this.skeleton = new THREE.Skeleton([body.bones[pelvis], body.bones[waist], ...this.panels.map(({ bone }) => bone)], [pelvis, waist, ...PANELS.map(({ thigh }) => at(thigh))].map((i) => body.boneInverses[i]));
  }

  /** It will hang still when next seen, and not swing from where it was. */
  drop(): void {
    if (this.fresh) return;
    this.fresh = true;
    for (const { bone } of this.panels) bone.quaternion.identity();
  }

  /** Call once the body has its pose for this frame. */
  update(dt: number): void {
    const size = this.root.scale.x;
    const { quick, damping, air, room } = LOOSE[this.fibre ? 'fibre' : 'cloth'];
    const { elements } = this.root.matrixWorld;
    this.seconds += dt;
    const long = Math.min(dt, 0.06);
    const steps = Math.ceil(long / LONGEST_STEP);
    const gust = BREEZE * (0.5 + Math.sin(this.seconds * 0.8) * 0.6 + Math.sin(this.seconds * 2.3) * 0.4);
    this.panels.forEach((panel, i) => {
      const { bone, thigh, hem, was, off, speed } = panel;
      if (i % 2 === 0) thigh.updateWorldMatrix(true, false);
      thigh.localToWorld(now.copy(hem));
      if (this.fresh || now.distanceTo(was) > MOVED) {
        was.copy(now);
        off.set(0, 0, 0);
        speed.set(0, 0, 0);
      }
      if (long <= 0) return;
      hip.setFromMatrixPosition(thigh.matrixWorld);
      along.subVectors(now, hip).normalize();
      // Square to the leg: away from it to the front or back, and to the side.
      out.set(elements[8], elements[9], elements[10]).multiplyScalar(panel.front);
      out.addScaledVector(along, -out.dot(along)).normalize();
      side.set(elements[0], elements[1], elements[2]).multiplyScalar(panel.left);
      side.addScaledVector(along, -side.dot(along)).normalize();
      carried.subVectors(now, was).divideScalar(long);
      const step = long / steps;
      for (let n = 0; n < steps; n += 1) {
        speed.addScaledVector(off, -quick * quick * step);
        speed.addScaledVector(turned.subVectors(speed, carried), -2 * damping * quick * step);
        speed.addScaledVector(speed, -air * step);
        speed.x += gust * step;
        speed.z += gust * 0.7 * step;
        off.addScaledVector(turned.subVectors(speed, carried), step);
        this.keep(off, speed, out, INWARD * size);
        this.keep(off, speed, side, INWARD * size);
      }
      was.copy(now);
      inverse.setFromRotationMatrix(turnMatrix.extractRotation(thigh.matrixWorld)).invert();
      const from = along.subVectors(now, hip).applyQuaternion(inverse).normalize();
      // Eased to its limit, so the hem never stops with a jerk.
      const most = room * size;
      const far = off.length();
      panel.shown = most * Math.tanh(far / most);
      turned.subVectors(now, hip).addScaledVector(off, far > 0 ? panel.shown / far : 0).applyQuaternion(inverse).normalize();
      bone.quaternion.setFromUnitVectors(from, turned);
    });
    this.fresh = false;
  }

  /** Cloth that meets the leg stays on it, and goes with it. */
  private keep(off: THREE.Vector3, speed: THREE.Vector3, way: THREE.Vector3, room: number): void {
    const into = -off.dot(way) - room;
    if (into <= 0) return;
    off.addScaledVector(way, into);
    const going = turned.subVectors(speed, carried).dot(way);
    if (going < 0) speed.addScaledVector(way, -going);
  }

  /** How far the hem of each panel is off its place, in metres. For tests. */
  get offs(): number[] {
    return this.panels.map(({ shown }) => shown);
  }

  dispose(): void {
    this.panels.forEach(({ bone }) => bone.removeFromParent());
    this.skeleton.dispose();
  }
}

const turnMatrix = new THREE.Matrix4();
