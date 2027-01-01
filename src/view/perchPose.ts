/* ================================================================== */
/*  Sitting on a bough: the hips on the wood, the legs hanging over    */
/*  one side of it or to both, and the hands on the bark beside them.  */
/*  One leg goes over when they turn about. On the way up from the     */
/*  trunk it is blended over the climber's hold (climbPose.ts). Where  */
/*  the body is, and which way it faces, comes from sim/perching.ts.   */
/* ================================================================== */

import * as THREE from 'three';
import { gap } from '../data/planet';
import { PERCH } from '../data/trunks';
import { boughAt } from '../sim/boughs';
import { clamp, lerp, smoothstep } from '../sim/math';
import { seatUnder } from '../sim/perching';
import type { Body } from '../sim/types';
import type { Holder } from './hold';

const SIDES = [['l', 1], ['r', -1]] as const;
const DOWN = new THREE.Vector3(0, -1, 0);
/** From the middle of the pelvis to what it rests on, at size 1. */
const FLESH = 0.1;

/** How far someone is in sitting, 0 on the trunk and 1 on the bough. */
export function seated({ climb }: Body): number {
  const perch = climb?.perch;
  if (!perch || perch.stage === 'reach') return 0;
  const k = smoothstep(0, 1, clamp(perch.t / PERCH.mount, 0, 1));
  return perch.stage === 'sit' ? 1 : perch.stage === 'mount' ? k : 1 - k;
}

/** Call once the animation has moved on and the root is where the sim says. `armed` is the hand that has a weapon in it. */
export function posePerched(root: THREE.Object3D, poser: Holder, body: Body, size: number, time: number, armed: 'l' | 'r' | null): void {
  const under = seatUnder(body);
  const perch = body.climb?.perch;
  const share = seated(body);
  if (!under || !perch || share <= 0) return;
  const { bough, along, heading } = under;
  const out = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  const wood = (d: number): THREE.Vector3 => {
    const { x, y, z, radius } = boughAt(bough, along + d);
    return new THREE.Vector3(body.x + gap(x - body.x), y + radius, body.z + gap(z - body.z));
  };

  /* The hips come down on the wood. */
  root.updateMatrixWorld(true);
  const hips = wood(0).setY(wood(0).y + FLESH * size);
  root.position.add(hips.clone().sub(poser.joint('pelvis')).multiplyScalar(share));
  root.updateMatrixWorld(true);
  const [left, up, front] = [poser.direction(1, 0, 0), new THREE.Vector3(0, 1, 0), poser.direction(0, 0, 1)];
  const at = (x: number, y: number, z: number): THREE.Vector3 => hips.clone().addScaledVector(left, x * size).addScaledVector(up, y * size).addScaledVector(front, z * size);

  /* A back that is at ease, breathing, and a little forward over the drop. */
  const breath = Math.sin(time * 1.6) * 0.012;
  const lean = 0.17 + breath;
  for (const name of ['spine_01', 'spine_02', 'spine_03']) poser.bend(name, left, (lean / 3) * share);
  poser.bend('neck_01', left, -0.05 * share);
  poser.bend('Head', left, -0.03 * share);

  /* Legs over one side, or one to each side. The leg that crosses goes up over the wood on the way. */
  const aside = smoothstep(0.1, 0.95, Math.abs(perch.turn));
  const crossing = perch.turn > 0 ? 'r' : 'l';
  for (const [side, way] of SIDES) {
    const own = side === 'l' ? 0 : 2.1;
    const swing = (Math.sin(time * 1.15 + own) * 0.035 + Math.sin(time * 0.47 + own * 2) * 0.025) * share;
    const over = side === crossing ? Math.sin(aside * Math.PI) : 0;
    const knee = at(way * lerp(0.27, 0.088, aside), lerp(-0.2, -0.02, aside) + over * 0.3, lerp(0.3, 0.44, aside));
    const foot = at(way * lerp(0.25, 0.08, aside), lerp(-0.6, -0.45, aside) + over * 0.5, lerp(0.14, 0.43, aside) + swing + over * 0.1);
    const toes = front.clone().addScaledVector(up, -0.55).addScaledVector(left, way * 0.15);
    poser.tread(side, foot, toes, DOWN.clone().addScaledVector(front, -0.5), knee.sub(poser.joint(`thigh_${side}`)), share);
  }

  /* Hands on the bark to either side, or in front of them when they sit astride. The one with a weapon in it lies on the thigh. */
  for (const [side, way] of SIDES) {
    if (side === armed) {
      const thigh = poser.joint(`thigh_${side}`).lerp(poser.joint(`calf_${side}`), 0.62).addScaledVector(up, 0.1 * size).addScaledVector(left, way * 0.03 * size);
      poser.press(side, thigh, front.clone().addScaledVector(left, -way * 0.5), DOWN, 0.9, share);
      continue;
    }
    // Which way along the bough this hand is, when both legs hang over one side.
    const toward = Math.sign(left.dot(out) * way) || way;
    const spread = lerp(0.3, toward > 0 ? 0.27 : -0.19, aside) * size;
    const hold = wood(spread).addScaledVector(left, way * lerp(0.035, 0, aside) * size).addScaledVector(front, lerp(0, -0.01, aside) * size);
    hold.y += 0.02;
    const fingers = lerp(0, 1, aside) > 0.5 ? front.clone().addScaledVector(left, way * 0.35).addScaledVector(up, -0.35) : front.clone().addScaledVector(left, -way * 0.4).addScaledVector(up, -0.2);
    poser.press(side, hold, fingers, DOWN, 0.55, share);
  }
}
