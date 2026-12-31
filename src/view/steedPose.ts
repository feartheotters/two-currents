/* ================================================================== */
/*  Astride. On a tapir the rider sits behind its shoulders with their */
/*  thighs along its sides, their shins hanging, and both hands in the */
/*  short mane. On the eagle they crouch low along its back, knees     */
/*  tucked in clear of the wings, holding the feathers of its neck.    */
/*  Nobody sits like a post: the hips go with the animal's back, the   */
/*  spine gives, the head stays nearly still, and the legs swing. The  */
/*  weight of the body lags behind a start, a stop and a turn.         */
/* ================================================================== */

import * as THREE from 'three';
import { RIDE } from '../data/dolphins';
import { mountKind } from '../sim/bonds';
import { clamp, lerp, smoothstep } from '../sim/math';
import type { Mount } from '../sim/riding';
import type { Riding } from '../sim/types';
import type { Rig } from './animals';
import type { Holder } from './hold';
import { Spring } from './spring';

interface Seat {
  /** Where the hips go, in the animal's own space, in metres. */
  hips: THREE.Vector3;
  /** To each side: the knee, the ankle, and where the hand takes hold. */
  knee: THREE.Vector3;
  foot: THREE.Vector3;
  hand: THREE.Vector3;
  /** How far the body leans forward, and how much further at speed. */
  lean: number;
  bow: number;
  /** The way the toes and the sole point. */
  toes: THREE.Vector3;
  sole: THREE.Vector3;
}

const SEATS: Record<'tapir' | 'eagle', Seat> = {
  tapir: { hips: new THREE.Vector3(0, 1.15, 0.04), knee: new THREE.Vector3(0.33, 0.86, 0.34), foot: new THREE.Vector3(0.325, 0.47, 0.13), hand: new THREE.Vector3(0.07, 1.16, 0.44), lean: 0.14, bow: 0.34, toes: new THREE.Vector3(0.16, -0.42, 1), sole: new THREE.Vector3(0, -1, -0.42) },
  eagle: { hips: new THREE.Vector3(0, 0.51, -0.3), knee: new THREE.Vector3(0.3, 0.33, 0.1), foot: new THREE.Vector3(0.24, 0.26, -0.72), hand: new THREE.Vector3(0.17, 0.4, 0.38), lean: 0.72, bow: 0.2, toes: new THREE.Vector3(0.08, -0.3, -1), sole: new THREE.Vector3(0, 1, -0.3) },
};
const SIDES = [['l', 1], ['r', -1]] as const;
const TURN = Math.PI * 2;
const { sin } = Math;

/** What a rider's body remembers from one frame to the next. */
export class Astride {
  private readonly surge = new Spring(8, 0.45);
  private readonly sway = new Spring(7, 0.5);
  private readonly look = new Spring(5, 0.9);
  private pull = 0;
  private speed = 0;
  private mount = '';

  /** Call once the animation has moved on and the root is where the sim says. `steed` is the animal as it is drawn, if it is. */
  pose(root: THREE.Object3D, poser: Holder, mount: Mount, ride: Riding, size: number, time: number, dt: number, steed: Rig | null): void {
    const eagle = mountKind(ride.mount) === 'eagle';
    const seat = SEATS[eagle ? 'eagle' : 'tapir'];
    const stride = steed?.stride ?? null;
    const share = smoothstep(0, RIDE.mount, ride.t);
    const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(mount.pitch, mount.yaw, mount.roll, 'YXZ'));
    const back = new THREE.Vector3(mount.x, mount.y, mount.z);
    if (steed && stride) {
      steed.root.updateMatrixWorld(true);
      turn.copy(steed.root.quaternion);
      back.copy(steed.root.position);
    }
    const at = (spot: THREE.Vector3): THREE.Vector3 => spot.clone().applyQuaternion(turn).add(back);
    const way = (spot: THREE.Vector3): THREE.Vector3 => spot.clone().applyQuaternion(turn);

    /* How the weight shifts. */
    if (this.mount !== ride.mount) [this.mount, this.speed, this.pull] = [ride.mount, ride.speed, 0];
    if (dt > 1e-4) this.pull += (clamp((ride.speed - this.speed) / dt, -14, 14) - this.pull) * Math.min(1, dt * 10);
    this.speed = ride.speed;
    const surge = this.surge.to(clamp(-this.pull * (eagle ? 0.016 : 0.028), -0.24, 0.26), dt);
    const quick = smoothstep(3, eagle ? 15 : 8, ride.speed);
    const sway = this.sway.to(clamp(ride.turn * (0.05 + 0.05 * quick), -0.2, 0.2), dt);
    const look = this.look.to(clamp(ride.turn * 0.3, -0.5, 0.5), dt);
    const slack = 1 - ride.grip;
    // Thrown toward the outside of a turn, and shaken harder the less they have hold of.
    const swing = clamp(-ride.turn * 0.04, -0.12, 0.12) * slack;
    const shake = ride.fit === 'none' ? 0 : slack * 0.04 * sin(time * 17);

    /* How the animal's back moves under them. A walk and a trot rock twice in a stride, a gallop and a wing beat once. */
    const { phase, going, gallop } = stride ?? { phase: 0, going: 0, gallop: 0 };
    const p = phase * TURN;
    const step = going * (1 - gallop) * (eagle ? 0 : 1);
    const bound = going * gallop;
    const beat = eagle ? going : 0;
    const breath = sin(time * 1.7) * 0.012;
    const rock = step * (0.05 + 0.03 * quick) * sin(2 * p - 0.5) + bound * 0.17 * sin(p + 2.6) + beat * 0.07 * sin(p - 2.1);
    const roll = step * 0.055 * sin(p - 0.35);
    const twist = step * 0.07 * sin(p + 0.5);
    // Late to come down with it, so for a moment they are off its back.
    const lift = step * 0.02 * Math.max(0, sin(2 * p - 2.4)) * (0.4 + quick) + bound * 0.045 * Math.max(0, sin(p + 0.9)) + beat * 0.012 * sin(p - 0.4);

    const hips = seat.hips.clone();
    hips.y += lift + (ride.fit === 'leap' ? 0.07 : 0) * slack + (lerp(1, size, 0.5) - 1) * 0.1;
    hips.x += swing + shake + step * 0.018 * sin(p - 0.2);
    hips.z += -surge * 0.08 + bound * 0.035 * sin(p + 1.9) + step * 0.012 * sin(2 * p);

    root.updateMatrixWorld(true);
    const from = poser.joint('pelvis');
    const lean = seat.lean + seat.bow * quick + (ride.fit === 'leap' ? 0.25 : 0);
    // The hips take up part of the lean, and the back the rest of it.
    const tilt = lean * (eagle ? 1 : 0.7) + rock + surge * 0.4;
    const sit = turn.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, twist, roll - sway * 0.45, 'YXZ')));
    root.quaternion.slerp(sit, share);
    root.updateMatrixWorld(true);
    root.position.add(from.lerp(at(hips), share).sub(poser.joint('pelvis')));
    root.updateMatrixWorld(true);

    /* The back gives a little more at each joint, each a little later, so a jolt dies away before it gets to the head. */
    const [across, up, front] = [poser.direction(1, 0, 0), poser.direction(0, 1, 0), poser.direction(0, 0, 1)];
    let [bent, tipped, turned] = [tilt, roll - sway * 0.45, twist];
    (['spine_01', 'spine_02', 'spine_03'] as const).forEach((name, i) => {
      const late = 0.5 + i * 0.45;
      const give = -0.42 * (step * (0.05 + 0.03 * quick) * sin(2 * p - 0.5 - late) + bound * 0.17 * sin(p + 2.6 - late * 0.7) + beat * 0.07 * sin(p - 2.1 - late));
      const pitch = (eagle ? 0.06 : lean * 0.1 + 0.035) + give + surge * 0.2 + breath * (i === 2 ? 1 : 0.4);
      const side = -0.4 * step * 0.055 * sin(p - 0.35 - late) - sway * 0.18;
      const yaw = -0.62 * step * 0.07 * sin(p + 0.5 - late * 0.6) + look * 0.07;
      poser.bend(name, across, pitch * share);
      poser.bend(name, front, side * share);
      poser.bend(name, up, yaw * share);
      [bent, tipped, turned] = [bent + pitch, tipped + side, turned + yaw];
    });
    // Whichever way the body leans, they look where they are going, with a small nod left in it.
    const nod = 0.02 * step * sin(2 * p - 2.6) + 0.045 * bound * sin(p + 0.8) + 0.02 * beat * sin(p - 3.4);
    const steady = -(bent - (eagle ? 0.1 : 0.05)) * (eagle ? 0.8 : 0.85) + nod;
    for (const [name, part] of [['neck_01', 0.5], ['Head', 0.5]] as const) {
      poser.bend(name, across, steady * part * share);
      poser.bend(name, front, -tipped * 0.8 * part * share);
      poser.bend(name, up, (look - turned * 0.8) * part * share);
    }

    for (const [side, sign] of SIDES) {
      const mirror = (spot: THREE.Vector3): THREE.Vector3 => new THREE.Vector3(spot.x * sign, spot.y, spot.z);
      const own = sign > 0 ? 0 : Math.PI;
      const foot = mirror(seat.foot);
      foot.y += (1 - size) * 0.3 + lift * 0.4;
      // The shin hangs from the knee. It lags behind every step, start and stop, and swings out when they are thrown about.
      const dangle = step * (0.022 * sin(p + own - 0.9) + 0.022 * quick * sin(2 * p - 1.6)) + bound * 0.075 * sin(p + 0.5) + surge * (eagle ? 0.06 : 0.3) + (eagle ? 0 : 0.008 * sin(time * 1.1 + own));
      foot.z += dangle;
      foot.y += Math.abs(dangle) * 0.12;
      foot.x += sign * (step * 0.008 * (1 + sin(2 * p - 1.2)) + slack * 0.05 * (ride.fit === 'none' ? 0 : 1)) - sway * (eagle ? 0 : 0.12);
      const knee = mirror(seat.knee);
      knee.y += lift * 0.5 + step * 0.012 * sin(p + own - 0.5);
      const flex = step * 0.1 * sin(2 * p - 2.2) + bound * 0.2 * sin(p - 0.4);
      const toes = mirror(seat.toes);
      toes.y += eagle ? 0 : flex;
      const sole = mirror(seat.sole);
      sole.z += eagle ? 0 : flex;
      const bend = at(knee).sub(poser.joint(`thigh_${side}`));
      poser.tread(side, at(foot), way(toes), way(sole), bend, share);
      // The hands stay with the neck they hold, whatever the shoulders do.
      const grip = mirror(seat.hand);
      const held = steed && stride ? stride.neck.localToWorld(grip.sub(steed.rest('neck'))) : at(grip);
      poser.press(side, held, way(new THREE.Vector3(-sign * 0.25, -0.35, 1)), way(new THREE.Vector3(-sign * 0.55, -1, 0)), 0.9, share);
    }
  }
}
