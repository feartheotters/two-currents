/* ================================================================== */
/*  A climber's hold on a trunk. Each hand and foot stays where it is  */
/*  on the bark while the body goes past it, then reaches for the next */
/*  place: opposite hand and foot together. It is worked out from the  */
/*  real shape of the trunk, so it fits a palm or a broad old tree.    */
/* ================================================================== */

import * as THREE from 'three';
import { CLIMB } from '../data/trunks';
import { barkAt, trunkOf } from '../sim/climb';
import { lerp, smoothstep } from '../sim/math';
import type { Body } from '../sim/types';
import type { Holder } from './hold';

/** Metres climbed in one round of all four limbs, and the share of it each limb spends holding on. */
const STRIDE = 0.64;
const HOLDS = 0.62;
/** How far a limb comes away from the bark to move. */
const LIFT = 0.07;

interface Limb {
  side: 'l' | 'r';
  /** When in the round it moves. */
  beat: number;
  /** Middle of its travel, in metres above the feet, and how far round the trunk it holds, sideways from the climber. */
  height: number;
  wide: number;
}

const HANDS: readonly Limb[] = [{ side: 'l', beat: 0, height: 1.8, wide: 0.22 }, { side: 'r', beat: 0.5, height: 1.8, wide: 0.22 }];
const FEET: readonly Limb[] = [{ side: 'l', beat: 0.5, height: 0.34, wide: 0.17 }, { side: 'r', beat: 0, height: 0.34, wide: 0.17 }];

/** Where a limb is against the middle of its travel, in metres, and how far off the bark, 0 to 1. */
export function limbAt(round: number, beat: number): { along: number; off: number } {
  const u = (((round + beat) % 1) + 1) % 1;
  const travel = STRIDE * HOLDS;
  if (u < HOLDS) return { along: travel * (0.5 - u / HOLDS), off: 0 };
  const swing = (u - HOLDS) / (1 - HOLDS);
  return { along: travel * (smoothstep(0, 1, swing) - 0.5), off: Math.sin(swing * Math.PI) };
}

export function poseClimber(poser: Holder, body: Body, size: number, share: number): void {
  const climb = body.climb;
  const trunk = climb && trunkOf(climb.tree);
  if (!climb || !trunk) return;
  const girth = barkAt(trunk, climb.angle, climb.height + 0.9).reach;
  const round = (climb.height + climb.angle * (girth + CLIMB.standoff)) / STRIDE;
  const sway = Math.sin(round * Math.PI * 2);
  const [left, up, front] = [poser.direction(1, 0, 0), new THREE.Vector3(0, 1, 0), poser.direction(0, 0, 1)];

  poser.bend('spine_01', left, 0.06 * share);
  poser.bend('spine_02', front, 0.05 * sway * share);
  poser.bend('neck_01', left, -0.16 * share);
  poser.bend('Head', left, -0.2 * share);

  const spot = (limb: Limb) => {
    const { along, off } = limbAt(round, limb.beat);
    const height = Math.max(0.03, climb.height + (limb.height + along) * size);
    const reach = barkAt(trunk, climb.angle, height).reach;
    // The climber's left is the way the angle grows.
    const way = limb.side === 'l' ? 1 : -1;
    const turn = Math.asin(Math.min(0.97, (limb.wide * size) / reach));
    const angle = climb.angle + way * turn;
    const at = barkAt(trunk, angle, height);
    const out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
    const on = new THREE.Vector3(-Math.sin(angle), 0, Math.cos(angle)).multiplyScalar(way);
    return { at: new THREE.Vector3(at.x, at.y, at.z).addScaledVector(out, off * LIFT), out, on, off, way };
  };
  for (const limb of HANDS) {
    const { at, out, on, off } = spot(limb);
    const fingers = on.multiplyScalar(0.55).addScaledVector(up, 0.8);
    poser.press(limb.side, at.addScaledVector(out, 0.02), fingers, out.negate(), lerp(0.32, 0.15, off), share);
  }
  for (const limb of FEET) {
    const { at, out, on, way } = spot(limb);
    const toes = on.clone().multiplyScalar(0.55).addScaledVector(up, 0.7);
    const knee = left.clone().multiplyScalar(way * 0.9).addScaledVector(front, 0.25).addScaledVector(up, 0.5);
    poser.tread(limb.side, at.addScaledVector(out, 0.01), toes, out.multiplyScalar(-1).addScaledVector(up, -0.35), knee, share);
  }
}
