/* ================================================================== */
/*  Someone on a vine. The arms are long, one hand over the other, and */
/*  the body hangs from them behind the vine. The legs do the work:    */
/*  they reach out in front as it swings forward and the back leans    */
/*  away, then they fold and trail behind on the way back. In a leap   */
/*  the legs open like a runner's and the hands go out for what comes. */
/*  Whatever pose they were in runs on into this one, and this one     */
/*  into the next, so nothing snaps. The sim says where the hands are: */
/*  see sim/swing.ts.                                                  */
/* ================================================================== */

import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../sim/math';
import { handsOf } from '../sim/swing';
import type { Body, Swing } from '../sim/types';
import type { Held, Holder } from './hold';
import { Spring } from './spring';

const SIDES = [['l', 1], ['r', -1]] as const;
/** How much of the upper arm's length is stretched out, and how far behind the vine the shoulders are, at scale 1. */
const STRETCH = 0.965;
const BEHIND = 0.15;
/** Between the hands. */
const APART = 0.1;
const ANKLE = 0.08;
/** Seconds to run on from the last pose: into a leap, onto the vine, and off it. */
/** The fastest the upper arms, the elbows and the wrists turn meanwhile, in radians a second. */
const ARMS = 13;
const OVER = { fly: 0.22, hold: 0.16, none: 0.34 };

type Stage = Swing['stage'] | 'none';

export class SwingPose {
  private was: Held | null = null;
  /** How the arms were a frame ago, until they have caught up with the pose. */
  private late: Held | null = null;
  private left = 0;
  private over = 0.2;
  private stage: Stage = 'none';
  private readonly fold = new Spring(6, 0.8);
  private readonly bent = new Spring(6, 0.8);
  private readonly pitch = new Spring(5, 0.9);

  constructor(private readonly root: THREE.Object3D, private readonly poser: Holder) {}

  get active(): boolean {
    return this.stage !== 'none' || this.left > 0 || this.late !== null;
  }

  /** Call before anything of this frame's pose is put on the body, while it still stands as it was last drawn. `seen`: it was drawn. */
  begin(body: Body, seen: boolean): void {
    const now: Stage = body.mode === 'swing' && body.swing ? body.swing.stage : 'none';
    if (now === this.stage) return;
    this.stage = now;
    this.left = 0;
    this.late = null;
    if (!seen || body.mode === 'swim' || body.dive) return;
    this.was = this.poser.remember(body);
    this.late = this.was;
    this.left = 1;
    this.over = OVER[now];
  }

  /** Call once the animation has moved on. */
  update(body: Body, size: number, dt: number): void {
    if (!this.active) return;
    if (this.stage !== 'none' && body.swing) this.pose(body, body.swing, size, dt);
    else if (body.mode === 'foot') this.root.rotation.set(0, this.root.rotation.y, 0, 'YXZ');
    this.root.updateMatrixWorld(true);
    if (this.left > 0 && this.was) {
      this.left = Math.max(0, this.left - dt / this.over);
      this.poser.recall(this.was, body, smoothstep(0, 1, this.left), false);
    }
    if (this.late) this.late = this.poser.chase(this.late, ARMS * dt) ? null : this.poser.remember(body);
  }

  private pose(body: Body, swing: Swing, size: number, dt: number): void {
    const { root, poser } = this;
    const holds = swing.stage === 'hold';
    const { x, y, z } = handsOf(body);
    const hands = new THREE.Vector3(x, y, z);
    const up = hands.clone().sub(new THREE.Vector3(body.x, body.y, body.z)).normalize();
    const heading = new THREE.Vector3(Math.sin(root.rotation.y), 0, Math.cos(root.rotation.y));
    const left = up.clone().cross(heading).normalize();
    const front = left.clone().cross(up).normalize();

    // How far out in front the swing is, and how fast it goes that way.
    const speed = body.vx * heading.x + body.vz * heading.z;
    const quick = clamp(speed / 5, -1, 1);
    const out = clamp(-(swing.leanX * -heading.x + swing.leanZ * -heading.z), -0.9, 0.9);
    const going = holds ? smoothstep(0.4, 2.5, Math.hypot(body.vx, body.vz) + Math.abs(out) * 4) : 1;
    const reach = holds ? clamp(0.55 * quick + 0.75 * out, -1, 1) : 0.2;
    const fold = this.fold.to(lerp(0.32, reach > 0 ? 0.3 + 1.05 * reach : 0.3 + 0.55 * reach, going), dt);
    const bent = this.bent.to(lerp(0.2, reach > 0 ? 0.2 - 0.19 * reach : 0.2 - 0.16 * reach, going), dt);
    const pitch = this.pitch.to(holds ? -0.3 * reach * going : 0.16, dt);

    // The hips and the back lean under hands that stay where they are.
    root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(left, up, front)).premultiply(new THREE.Quaternion().setFromAxisAngle(left, pitch));
    root.updateMatrixWorld(true);
    poser.bend('spine_01', left, -pitch * 0.25 + 0.03);
    poser.bend('spine_02', left, -pitch * 0.25 - 0.04);
    poser.bend('spine_03', left, -0.08);
    // They look where they are going, whichever way the body hangs.
    const level = -Math.asin(clamp(front.y, -0.8, 0.8)) + pitch * 0.5;
    poser.bend('neck_01', left, -level * 0.35 + 0.02);
    poser.bend('Head', left, -level * 0.35 + 0.04);

    const remains = holds ? 0 : swing.seconds - swing.t;
    const near = holds ? 1 : 1 - smoothstep(0.1, 0.42, remains);
    for (const [side, way] of SIDES) poser.bend(`clavicle_${side}`, front, way * 0.4 * near);
    root.updateMatrixWorld(true);
    const shoulders = (): THREE.Vector3 => poser.joint('upperarm_l').add(poser.joint('upperarm_r')).multiplyScalar(0.5);
    const { shoulder, length } = poser.arm('r');
    const aside = shoulder.clone().sub(shoulders()).dot(left);
    const hangs = Math.sqrt(Math.max(0.04, (length * STRETCH) ** 2 - aside ** 2 - (BEHIND * size) ** 2));
    const hung = hands.clone().addScaledVector(up, -hangs).addScaledVector(front, -BEHIND * size);
    root.position.addScaledVector(hung.sub(shoulders()), holds ? 1 : near);
    root.updateMatrixWorld(true);

    this.legs(swing, size, { up, left, front }, { fold, bent, going, near, holds });
    this.arms(hands, size, { up, left, front }, { near, holds }, shoulders());
  }

  private legs(swing: Swing, size: number, { up, left, front }: Record<'up' | 'left' | 'front', THREE.Vector3>, at: { fold: number; bent: number; going: number; near: number; holds: boolean }): void {
    const { poser } = this;
    // On a leap one leg drives forward and the other trails, until both come up for the landing.
    const stride = at.holds ? 0 : Math.sin(clamp(swing.t / swing.seconds, 0, 1) * Math.PI) * smoothstep(0.3, 0.6, swing.seconds);
    for (const [side, way] of SIDES) {
      const { hip, length } = poser.leg(side);
      const lead = side === 'l' ? 1 : -1;
      const angle = at.fold + lead * (at.holds ? 0.13 * at.going : 0.72 * stride);
      const straight = clamp(1 - at.bent * (side === 'l' ? 1.2 : 0.85) - (side === 'l' ? 0.12 : 0.04) * stride, 0.55, 0.985);
      const down = up.clone().multiplyScalar(-Math.cos(angle)).addScaledVector(front, Math.sin(angle));
      // The more the knee bends, the further the foot is behind the line of the thigh.
      const ankle = hip.clone().addScaledVector(down, length * straight).addScaledVector(front, -(1 - straight) * 0.55 * size);
      const middle = poser.joint('pelvis').addScaledVector(left, way * lerp(0.075, 0.1, at.going) * size);
      ankle.addScaledVector(left, middle.sub(ankle).dot(left));
      const back = up.clone().multiplyScalar(-Math.sin(angle)).addScaledVector(front, -Math.cos(angle));
      const toes = down.clone().addScaledVector(back, -0.55);
      poser.tread(side, ankle.addScaledVector(back, ANKLE * size), toes, back.clone().addScaledVector(down, 0.5), front.clone().addScaledVector(up, 0.35).addScaledVector(left, way * 0.12), 1);
    }
  }

  private arms(hands: THREE.Vector3, size: number, { up, left, front }: Record<'up' | 'left' | 'front', THREE.Vector3>, { near, holds }: { near: number; holds: boolean }, shoulders: THREE.Vector3): void {
    const { poser } = this;
    for (const [side, way] of SIDES) {
      // Near enough first, about the shoulders alone, so that the arm never has to find its own way round.
      poser.bend(`upperarm_${side}`, left, -lerp(side === 'r' ? 1.9 : 1.0, 2.7, near));
      const high = side === 'r' ? 0 : -APART;
      const on = hands.clone().addScaledVector(up, high * size);
      if (holds) {
        poser.grasp(side, on, up, front.clone().addScaledVector(left, -way * 0.25), 1);
        continue;
      }
      // In the air the right hand goes out ahead for the hold and the left one balances.
      const free = shoulders.clone().addScaledVector(left, way * (side === 'r' ? 0.2 : 0.42) * size).addScaledVector(front, (side === 'r' ? 0.42 : 0.28) * size).addScaledVector(up, (side === 'r' ? 0.34 : 0.02) * size);
      const palm = left.clone().multiplyScalar(-way * 0.6).addScaledVector(front, 0.5).addScaledVector(up, -0.3);
      poser.press(side, free.lerp(on, near), up.clone().multiplyScalar(lerp(0.4, 0.9, near)).addScaledVector(front, 0.8), palm, lerp(0.15, 0.45, near), 1);
    }
  }
}
