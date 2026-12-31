/* ================================================================== */
/*  On a dolphin's back. The rider lies along it behind the fin with   */
/*  both hands on that, head up, and the legs trail either side of the */
/*  tail. A lurch swings them out to the far side; a loose hold lets   */
/*  them slide back to the length of their arms.                       */
/* ================================================================== */

import * as THREE from 'three';
import { RIDE } from '../data/dolphins';
import { clamp, lerp, smoothstep } from '../sim/math';
import type { Mount } from '../sim/riding';
import type { Riding } from '../sim/types';
import type { Holder } from './hold';

/** In the dolphin's own space, in metres: the top of its fin, and where the hips lie when the hold is good and when it is nearly gone. */
const FIN = new THREE.Vector3(0, 0.2, -0.13);
const HIPS = { firm: new THREE.Vector3(0, 0.27, -1.0), loose: new THREE.Vector3(0, 0.3, -1.22) };
/** How far from flat on the belly the body lies: the chest is held up off the water. */
const PRONE = 1.3;
const SIDES = [['l', 1], ['r', -1]] as const;

/** Call once the animation has moved on and the root is where the sim says. */
export function poseRider(root: THREE.Object3D, poser: Holder, mount: Mount, ride: Riding, size: number, time: number): void {
  const share = smoothstep(0, RIDE.mount, ride.t);
  const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(mount.pitch, mount.yaw, mount.roll, 'YXZ'));
  const back = new THREE.Vector3(mount.x, mount.y, mount.z);
  const at = (spot: THREE.Vector3): THREE.Vector3 => spot.clone().applyQuaternion(turn).add(back);
  const way = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z).applyQuaternion(turn);
  const slack = 1 - ride.grip;
  // Flung toward the outside of the turn, and shaken harder the less they have hold of.
  const swing = clamp(-ride.turn * 0.11, -0.3, 0.3) * (0.5 + slack);
  const shake = ride.fit === 'none' ? 0 : slack * 0.05 * Math.sin(time * 17);
  const hips = HIPS.firm.clone().lerp(HIPS.loose, slack);
  hips.multiplyScalar(lerp(1, size, 0.6));
  hips.x += swing + shake;
  hips.y += 0.03 * Math.sin(time * 5) + (ride.fit === 'leap' ? 0.12 * Math.sin(clamp(ride.at, 0, 1) * Math.PI) : 0);

  root.updateMatrixWorld(true);
  const from = poser.joint('pelvis');
  // The legs lag behind a turn, so the body lies at an angle to the dolphin.
  const lie = turn.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(PRONE, swing * 0.8, 0, 'YXZ')));
  root.quaternion.slerp(lie, share);
  root.updateMatrixWorld(true);
  root.position.add(from.lerp(at(hips), share).sub(poser.joint('pelvis')));
  root.updateMatrixWorld(true);

  const across = poser.direction(1, 0, 0);
  for (const name of ['spine_01', 'spine_02', 'spine_03']) poser.bend(name, across, -0.09 * share);
  // Chin up, to see where it is taking them.
  poser.bend('neck_01', across, -0.4 * share);
  poser.bend('Head', across, -0.42 * share);

  for (const [side, sign] of SIDES) {
    // Slow and loose at ease, kicking when it fights.
    const kick = (ride.fit === 'none' ? 0.05 : 0.12) * Math.sin(time * (ride.fit === 'none' ? 4 : 9) + sign * 1.5);
    const foot = at(new THREE.Vector3(hips.x * 1.8 + sign * 0.2, hips.y - 0.12 + kick, hips.z - 0.84 * size));
    poser.tread(side, foot, way(0, -0.25, -1), way(0, 1, -0.25), way(sign * 0.35, -1, 0.2), share);
    const hand = at(new THREE.Vector3(sign * 0.045, FIN.y - 0.015, FIN.z - (side === 'l' ? 0.02 : 0.09)));
    poser.press(side, hand, way(-sign * 0.35, 0.1, 1), way(-sign * 0.8, -0.6, 0.1), 0.95, share);
  }
}
