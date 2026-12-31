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
import type { Rig } from './animals';
import type { Holder } from './hold';
import { Spring } from './spring';

/** In the dolphin's own space, in metres: the top of its fin, and where the hips lie when the hold is good and when it is nearly gone. */
const FIN = new THREE.Vector3(0, 0.2, -0.13);
const HIPS = { firm: new THREE.Vector3(0, 0.27, -1.0), loose: new THREE.Vector3(0, 0.3, -1.22) };
/** How far from flat on the belly the body lies: the chest is held up off the water. */
const PRONE = 1.3;
const SIDES = [['l', 1], ['r', -1]] as const;

/** What a rider's body remembers from one frame to the next. */
export class Trailing {
  private readonly swing = new Spring(6, 0.5);
  private readonly surge = new Spring(6, 0.55);
  private readonly look = new Spring(5, 0.9);
  private pull = 0;
  private speed = 0;
  private mount = '';

  /** Call once the animation has moved on and the root is where the sim says. `steed` is the dolphin as it is drawn, if it is. */
  pose(root: THREE.Object3D, poser: Holder, mount: Mount, ride: Riding, size: number, time: number, dt: number, steed: Rig | null): void {
    const share = smoothstep(0, RIDE.mount, ride.t);
    const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(mount.pitch, mount.yaw, mount.roll, 'YXZ'));
    const back = new THREE.Vector3(mount.x, mount.y, mount.z);
    const at = (spot: THREE.Vector3): THREE.Vector3 => spot.clone().applyQuaternion(turn).add(back);
    const way = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z).applyQuaternion(turn);
    const slack = 1 - ride.grip;

    if (this.mount !== ride.mount) [this.mount, this.speed, this.pull] = [ride.mount, ride.speed, 0];
    if (dt > 1e-4) this.pull += (clamp((ride.speed - this.speed) / dt, -10, 10) - this.pull) * Math.min(1, dt * 10);
    this.speed = ride.speed;
    // Pulled out along it as it darts off, and carried up toward the fin as it slows.
    const surge = this.surge.to(clamp(this.pull * 0.014, -0.08, 0.1), dt);
    // Flung toward the outside of the turn, and shaken harder the less they have hold of.
    const swing = this.swing.to(clamp(-ride.turn * 0.11, -0.3, 0.3) * (0.5 + slack), dt);
    const look = this.look.to(clamp(ride.turn * 0.22, -0.4, 0.4), dt);
    const shake = ride.fit === 'none' ? 0 : slack * 0.05 * Math.sin(time * 17);
    // Each stroke of its tail goes down through them, from the hips to the feet, always a little later.
    const stroke = (steed?.stride?.phase ?? time * 0.8) * Math.PI * 2;
    const effort = steed?.stride?.going ?? 0.5;
    const wave = (late: number): number => effort * Math.sin(stroke - late);

    const hips = HIPS.firm.clone().lerp(HIPS.loose, slack);
    hips.multiplyScalar(lerp(1, size, 0.6));
    hips.x += swing + shake;
    hips.y += 0.032 * wave(0.7) + (ride.fit === 'leap' ? 0.12 * Math.sin(clamp(ride.at, 0, 1) * Math.PI) : 0);
    hips.z -= surge;

    root.updateMatrixWorld(true);
    const from = poser.joint('pelvis');
    // The legs lag behind a turn, so the body lies at an angle to the dolphin.
    const lie = turn.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(PRONE + 0.07 * wave(1.1), swing * 0.8, -swing * 0.5, 'YXZ')));
    root.quaternion.slerp(lie, share);
    root.updateMatrixWorld(true);
    root.position.add(from.lerp(at(hips), share).sub(poser.joint('pelvis')));
    root.updateMatrixWorld(true);

    const [across, up] = [poser.direction(1, 0, 0), way(0, 1, 0)];
    (['spine_01', 'spine_02', 'spine_03'] as const).forEach((name, i) => {
      poser.bend(name, across, (-0.09 - 0.035 * wave(0.9 - i * 0.35)) * share);
      poser.bend(name, up, (look * 0.1 - swing * 0.2) * share);
    });
    // Chin up, to see where it is taking them. The head stays nearly level while the back works.
    poser.bend('neck_01', across, (-0.4 + 0.02 * wave(0.4)) * share);
    poser.bend('Head', across, (-0.42 + 0.02 * wave(0.4)) * share);
    for (const name of ['neck_01', 'Head']) poser.bend(name, up, look * 0.4 * share);

    for (const [side, sign] of SIDES) {
      // The water carries the legs: loose at ease, kicking when it fights.
      const kick = 0.075 * wave(1.9 + sign * 0.3) + (ride.fit === 'none' ? 0.02 * Math.sin(time * 2.3 + sign * 1.5) : 0.1 * Math.sin(time * 9 + sign * 1.5));
      const foot = at(new THREE.Vector3(hips.x + swing * 1.3 + sign * 0.115, hips.y - 0.13 + kick, hips.z - (0.86 - Math.abs(kick) * 0.35) * size));
      const toes = 0.5 * wave(2.7 + sign * 0.3);
      // The knees stay close, and give downward.
      poser.tread(side, foot, way(0, -0.25 + toes * 0.4, -1), way(0, 1, -0.25 + toes * 0.4), way(sign * 0.12, -1, 0.2), share);
      const hand = at(new THREE.Vector3(sign * 0.045, FIN.y - 0.015, FIN.z - (side === 'l' ? 0.02 : 0.09)));
      poser.press(side, hand, way(-sign * 0.35, 0.1, 1), way(-sign * 0.8, -0.6, 0.1), 0.95, share);
    }
  }
}
