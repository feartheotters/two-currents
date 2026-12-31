/* ================================================================== */
/*  Astride. On a tapir the rider sits upright behind its shoulders,   */
/*  with a leg down either side and both hands in the short mane. On   */
/*  the eagle they crouch low along its back, knees drawn up clear of  */
/*  the wings, holding on to the feathers of its neck.                 */
/* ================================================================== */

import * as THREE from 'three';
import { RIDE } from '../data/dolphins';
import { mountKind } from '../sim/bonds';
import { clamp, lerp, smoothstep } from '../sim/math';
import type { Mount } from '../sim/riding';
import type { Riding } from '../sim/types';
import type { Holder } from './hold';

interface Seat {
  /** Where the hips go, in the animal's own space, in metres. */
  hips: THREE.Vector3;
  /** To each side: the ankle, and where the hand takes hold. */
  foot: THREE.Vector3;
  hand: THREE.Vector3;
  /** How far the body leans forward, and how much further at speed. */
  lean: number;
  bow: number;
  /** The way the toes point, and which way the knee goes. */
  toes: THREE.Vector3;
  knee: THREE.Vector3;
}

const SEATS: Record<'tapir' | 'eagle', Seat> = {
  tapir: { hips: new THREE.Vector3(0, 1.17, 0.02), foot: new THREE.Vector3(0.39, 0.5, 0.0), hand: new THREE.Vector3(0.07, 1.16, 0.44), lean: 0.2, bow: 0.4, toes: new THREE.Vector3(0.3, -0.35, 1), knee: new THREE.Vector3(0.75, 0.1, 1) },
  eagle: { hips: new THREE.Vector3(0, 0.51, -0.3), foot: new THREE.Vector3(0.27, 0.26, -0.76), hand: new THREE.Vector3(0.17, 0.4, 0.38), lean: 0.72, bow: 0.2, toes: new THREE.Vector3(0.15, -0.35, -1), knee: new THREE.Vector3(0.8, 0.1, 1) },
};
const SIDES = [['l', 1], ['r', -1]] as const;

/** Call once the animation has moved on and the root is where the sim says. */
export function poseAstride(root: THREE.Object3D, poser: Holder, mount: Mount, ride: Riding, size: number, time: number): void {
  const eagle = mountKind(ride.mount) === 'eagle';
  const seat = SEATS[eagle ? 'eagle' : 'tapir'];
  const share = smoothstep(0, RIDE.mount, ride.t);
  const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(mount.pitch, mount.yaw, mount.roll, 'YXZ'));
  const back = new THREE.Vector3(mount.x, mount.y, mount.z);
  const at = (spot: THREE.Vector3): THREE.Vector3 => spot.clone().applyQuaternion(turn).add(back);
  const way = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z).applyQuaternion(turn);
  const slack = 1 - ride.grip;
  // Thrown toward the outside of a turn, and shaken harder the less they have hold of.
  const swing = clamp(-ride.turn * 0.05, -0.14, 0.14) * (0.4 + slack);
  const shake = ride.fit === 'none' ? 0 : slack * 0.04 * Math.sin(time * 17);
  const quick = smoothstep(3, eagle ? 15 : 8, ride.speed);
  const jog = eagle ? 0 : 0.035 * Math.abs(Math.sin(time * (5 + ride.speed * 0.9))) * smoothstep(0.5, 3, ride.speed);
  const hips = seat.hips.clone();
  hips.y += jog + (ride.fit === 'leap' ? 0.07 : 0) * slack + (lerp(1, size, 0.5) - 1) * 0.1;
  hips.x += swing + shake;

  root.updateMatrixWorld(true);
  const from = poser.joint('pelvis');
  const lean = seat.lean + seat.bow * quick + (ride.fit === 'leap' ? 0.25 : 0);
  const sit = turn.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, 0, clamp(ride.turn * 0.06, -0.15, 0.15), 'YXZ')));
  root.quaternion.slerp(sit, share);
  root.updateMatrixWorld(true);
  root.position.add(from.lerp(at(hips), share).sub(poser.joint('pelvis')));
  root.updateMatrixWorld(true);

  const across = poser.direction(1, 0, 0);
  for (const name of ['spine_01', 'spine_02', 'spine_03']) poser.bend(name, across, (eagle ? 0.06 : 0.04) * share);
  // Whichever way the body leans, they look where they are going.
  poser.bend('neck_01', across, -lean * 0.42 * share);
  poser.bend('Head', across, -lean * 0.4 * share);

  for (const [side, sign] of SIDES) {
    const mirror = (spot: THREE.Vector3): THREE.Vector3 => new THREE.Vector3(spot.x * sign, spot.y, spot.z);
    const foot = mirror(seat.foot);
    foot.y += (1 - size) * 0.3 + jog * 0.5;
    const [toes, knee] = [mirror(seat.toes), mirror(seat.knee)];
    poser.tread(side, at(foot), way(toes.x, toes.y, toes.z), eagle ? way(0, 1, -0.3) : way(-sign * 0.25, -1, -0.3), way(knee.x, knee.y, knee.z), share);
    poser.press(side, at(mirror(seat.hand)), way(-sign * 0.25, -0.35, 1), way(-sign * 0.55, -1, 0), 0.9, share);
  }
}
