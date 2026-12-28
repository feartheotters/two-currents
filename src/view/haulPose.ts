/* ================================================================== */
/*  Climbing out of the river onto a lily pad. Both palms go on the    */
/*  leaf, the arms press the chest up over the rim, one knee comes up  */
/*  and then the other, a foot goes under the body, and they stand.    */
/*  The sim says how far along they are: see sim/pads.ts.              */
/* ================================================================== */

import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../sim/math';
import { haulEnd, padOf, padTop } from '../sim/pads';
import { groundHeight } from '../sim/terrain';
import type { Haul } from '../sim/types';
import type { Holder } from './hold';

/** Metres in from the edge of the leaf, and up from the leaf. */
type Point = readonly [number, number];

interface Limb {
  at: Point;
  /** How far the foot points back and lies on its top, 0 (sole down) to 1. */
  back: number;
}

interface Moment {
  hips: Point;
  /** How far the trunk leans forward, in radians. */
  lean: number;
  hands: Point;
  left: Limb;
  right: Limb;
}

/** For a body at size 1. The last moment is on their feet, `END` in from the edge. */
const END = 0.85;
const MOMENTS: ReadonlyArray<readonly [number, Moment]> = [
  [0, { hips: [-0.4, -0.52], lean: 0.12, hands: [0.2, 0.02], left: { at: [-0.5, -1.24], back: 0.3 }, right: { at: [-0.4, -1.2], back: 0.3 } }],
  [0.16, { hips: [-0.34, -0.46], lean: 0.2, hands: [0.24, 0.02], left: { at: [-0.62, -1.14], back: 0.5 }, right: { at: [-0.36, -1.18], back: 0.3 } }],
  // A kick, and the arms straighten.
  [0.36, { hips: [-0.16, 0.1], lean: 0.95, hands: [0.3, 0.02], left: { at: [-0.72, -0.5], back: 0.9 }, right: { at: [-0.52, -0.42], back: 0.9 } }],
  [0.5, { hips: [0.06, 0.39], lean: 1.62, hands: [0.5, 0.02], left: { at: [-0.62, -0.06], back: 1 }, right: { at: [-0.2, 0.17], back: 1 } }],
  [0.62, { hips: [0.3, 0.41], lean: 1.68, hands: [0.76, 0.02], left: { at: [-0.24, 0.1], back: 1 }, right: { at: [-0.2, 0.1], back: 1 } }],
  // One foot under the body, and up.
  [0.75, { hips: [0.42, 0.5], lean: 0.95, hands: [0.82, 0.06], left: { at: [0.0, 0.1], back: 1 }, right: { at: [0.7, 0.09], back: 0 } }],
  [0.88, { hips: [0.68, 0.76], lean: 0.45, hands: [0.86, 0.4], left: { at: [0.5, 0.16], back: 0.35 }, right: { at: [0.84, 0.09], back: 0 } }],
  [1, { hips: [END, 0.92], lean: 0, hands: [0.95, 0.8], left: { at: [END, 0.09], back: 0 }, right: { at: [END, 0.09], back: 0 } }],
];

/** Hips clear of the water. */
export const OUT_OF_WATER = 0.34;
const SIDES = [['l', 1], ['r', -1]] as const;
const mix = (a: Point, b: Point, t: number): Point => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
const mixLimb = (a: Limb, b: Limb, t: number): Limb => ({ at: mix(a.at, b.at, t), back: lerp(a.back, b.back, t) });

function momentAt(t: number): Moment {
  let i = 0;
  while (i < MOMENTS.length - 2 && MOMENTS[i + 1][0] <= t) i += 1;
  const [[from, a], [to, b]] = [MOMENTS[i], MOMENTS[i + 1]];
  const share = smoothstep(0, 1, (t - from) / (to - from));
  return { hips: mix(a.hips, b.hips, share), lean: lerp(a.lean, b.lean, share), hands: mix(a.hands, b.hands, share), left: mixLimb(a.left, b.left, share), right: mixLimb(a.right, b.right, share) };
}

/** Call once the animation has moved on and the root is where the sim says. */
export function poseHaul(root: THREE.Object3D, poser: Holder, haul: Haul, level: number, size: number): void {
  const pad = padOf(haul.pad, level);
  if (!pad) return;
  const now = momentAt(haul.t);
  // Out of the swimmer's pose, and at the end into the standing one.
  const share = smoothstep(0, 0.12, haul.t) * (1 - smoothstep(0.86, 1, haul.t));
  const inward = haul.angle + Math.PI;
  const face = new THREE.Vector3(Math.sin(inward), 0, Math.cos(inward));
  const left = new THREE.Vector3(face.z, 0, -face.x);
  const up = new THREE.Vector3(0, 1, 0);
  const leaf = padTop(level);
  // A narrow leaf has less room, and what is past its edge stays as it is.
  const room = haulEnd(pad.r) / END;
  const spot = ([along, high]: Point, way = 0, apart = 0): THREE.Vector3 =>
    new THREE.Vector3(pad.x, leaf + high * size, pad.z).addScaledVector(face, -pad.r + along * (along > 0 ? room : size)).addScaledVector(left, way * apart * size);

  root.updateMatrixWorld(true);
  const hips = poser.joint('pelvis').lerp(spot(now.hips), share);
  const lean = now.lean * share;
  root.rotation.set(lean * 0.6, root.rotation.y, 0, 'YXZ');
  root.updateMatrixWorld(true);
  root.position.add(hips.sub(poser.joint('pelvis')));
  root.updateMatrixWorld(true);
  const across = poser.direction(1, 0, 0);
  for (const name of ['spine_01', 'spine_02', 'spine_03']) poser.bend(name, across, (lean * 0.4) / 3);
  // They look where they are going, not at the leaf.
  poser.bend('neck_01', across, -lean * 0.35);
  poser.bend('Head', across, -lean * 0.3);

  // The knees come out to the sides to clear the rim.
  const splay = 0.2 + 1.1 * Math.sin(clamp((haul.t - 0.34) / 0.3, 0, 1) * Math.PI);
  const holds = share * (1 - smoothstep(0.64, 0.78, haul.t));
  for (const [side, way] of SIDES) {
    const { at, back } = side === 'l' ? now.left : now.right;
    const foot = spot(at, way, 0.12);
    // In the shallows the bed is nearer than the feet would hang.
    foot.y = Math.max(foot.y, groundHeight(foot.x, foot.z) + 0.09 * size);
    const toes = face.clone().multiplyScalar(1 - 1.9 * back).addScaledVector(up, -0.35 * Math.sin(back * Math.PI));
    const sole = up.clone().multiplyScalar(-1 + 1.9 * back).addScaledVector(face, -Math.sin(back * Math.PI));
    const knee = face.clone().addScaledVector(up, lerp(0.7, -0.9, back)).addScaledVector(left, way * splay);
    poser.tread(side, foot, toes, sole, knee, share);
    if (holds > 0) poser.press(side, spot(now.hands, way, 0.24), face.clone().addScaledVector(left, -way * 0.25), up.clone().negate(), 0.12, holds);
  }
}
