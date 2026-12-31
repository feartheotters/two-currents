/* ================================================================== */
/*  A climber's hold on rock. Rock has no regular shape, so each hand  */
/*  and foot finds its own place on it: straight in from where it      */
/*  would like to be. It keeps that place while the body moves past,   */
/*  whichever way, and lets go for a new one when it is left behind:   */
/*  opposite hand and foot together, and never both pairs at once.     */
/* ================================================================== */

import * as THREE from 'three';
import { gap } from '../data/planet';
import { clamp, lerp, smoothstep } from '../sim/math';
import { faceAt } from '../sim/rockClimb';
import type { Body } from '../sim/types';
import type { Holder } from './hold';

/** Metres a limb is left behind before it moves, how far ahead of its place it reaches, and how long that takes. */
const BEHIND = 0.2;
const AHEAD = 0.2;
const SWING = 0.24;
const LIFT = 0.08;
/** Metres a knee is kept from the rock, and how fast it turns out or in to stay there. */
const KNEE_ROOM = 0.11;
const KNEE_TURN = 60;

interface Spot {
  at: THREE.Vector3;
  out: THREE.Vector3;
}

interface Limb {
  part: 'hand' | 'foot';
  side: 'l' | 'r';
  /** Which pair it moves with. */
  pair: 0 | 1;
  /** Where it likes to be: metres up along the body from the feet, and out to its side. */
  high: number;
  wide: number;
  held: Spot | null;
  next: Spot | null;
  /** 0 to 1 on the way to `next`. */
  t: number;
  /** For a leg, how far the knee is turned out: only as far as the rock in front of it asks, 0 to 1. */
  splay: number;
}

const limb = (part: Limb['part'], side: Limb['side'], pair: Limb['pair'], high: number, wide: number): Limb => ({ part, side, pair, high, wide, held: null, next: null, t: 0, splay: 0.5 });

export class RockPose {
  private readonly limbs: Limb[] = [limb('hand', 'l', 0, 1.72, 0.24), limb('foot', 'r', 0, 0.22, 0.16), limb('hand', 'r', 1, 1.6, 0.24), limb('foot', 'l', 1, 0.34, 0.16)];
  private moving: 0 | 1 = 0;

  /** They have let go. The next hold starts afresh. */
  drop(): void {
    for (const one of this.limbs) Object.assign(one, { held: null, next: null, t: 0 });
  }

  /** The place on the rock straight in from a point. */
  private find(point: THREE.Vector3): Spot {
    const at = point.clone();
    const out = new THREE.Vector3();
    for (let i = 0; i < 3; i += 1) {
      const face = faceAt(at.x, at.y, at.z);
      out.set(face.nx, face.ny, face.nz);
      at.addScaledVector(out, -clamp(face.gap, -0.6, 0.6));
    }
    return { at, out };
  }

  /** Call with the body already tipped to the rock. `share` is how far the limbs have gone there from the animation, 0 to 1. */
  update(root: THREE.Object3D, poser: Holder, body: Body, size: number, share: number, dt: number): void {
    const [left, up, front] = [poser.direction(1, 0, 0), poser.direction(0, 1, 0), poser.direction(0, 0, 1)];
    const speed = new THREE.Vector3(body.vx, body.vy, body.vz);
    const moves = speed.length() > 0.15;
    // Sideways the arms cannot reach as far across the chest.
    const lead = moves ? speed.setLength(AHEAD * size).addScaledVector(left, -0.45 * speed.dot(left)) : speed.set(0, 0, 0);
    const homeOf = ({ high, wide, side }: Limb): THREE.Vector3 => root.position.clone().addScaledVector(up, high * size).addScaledVector(left, (side === 'l' ? wide : -wide) * size).addScaledVector(front, 0.2 * size);

    const left0 = this.limbs.map((one) => {
      const home = homeOf(one);
      if (!one.held) one.held = this.find(home);
      // Round the seam of the world the body's place jumps by the size of it.
      const jump = one.held.at.x - home.x - gap(one.held.at.x - home.x);
      const jumpZ = one.held.at.z - home.z - gap(one.held.at.z - home.z);
      for (const spot of [one.held, one.next]) if (spot && (jump !== 0 || jumpZ !== 0)) spot.at.set(spot.at.x - jump, spot.at.y, spot.at.z - jumpZ);
      const away = one.held.at.clone().sub(home);
      return away.addScaledVector(front, -away.dot(front)).length() / size;
    });
    if (this.limbs.every(({ next }) => !next)) {
      const worst = ([0, 1] as const).map((pair) => Math.max(...this.limbs.map((one, i) => (one.pair === pair ? left0[i] : 0))));
      if (Math.max(...worst) > (moves ? BEHIND : BEHIND + 0.08)) {
        this.moving = worst[0] > worst[1] ? 0 : 1;
        for (const one of this.limbs) if (one.pair === this.moving) Object.assign(one, { next: this.find(homeOf(one).add(lead)), t: 0 });
      }
    }

    poser.bend('neck_01', left, -0.2 * share);
    poser.bend('Head', left, -0.24 * share);
    for (const one of this.limbs) {
      if (one.next) {
        one.t += dt / SWING;
        if (one.t >= 1) Object.assign(one, { held: one.next, next: null, t: 0 });
      }
      const { held, next } = one;
      if (!held) continue;
      const on = next ? smoothstep(0, 1, one.t) : 0;
      const off = next ? Math.sin(one.t * Math.PI) : 0;
      const at = next ? held.at.clone().lerp(next.at, on) : held.at.clone();
      const out = next ? held.out.clone().lerp(next.out, on).normalize() : held.out.clone();
      const aside = left.clone().multiplyScalar(one.side === 'l' ? 1 : -1);
      at.addScaledVector(out, off * LIFT * size);
      // The straight way from one hold to the next may cut through a bulge.
      if (next) at.addScaledVector(out, Math.max(0, off * 0.04 - faceAt(at.x, at.y, at.z).gap));
      // Fingers and toes lie along the rock, not along the body.
      const flat = (way: THREE.Vector3): THREE.Vector3 => way.addScaledVector(out, -way.dot(out));
      const [fingers, toes] = [flat(up.clone().addScaledVector(aside, 0.25)), flat(up.clone().addScaledVector(aside, 0.5))];
      if (one.part === 'hand') poser.press(one.side, at.addScaledVector(out, 0.022), fingers, out.negate(), lerp(0.42, 0.15, off), share, aside.clone().multiplyScalar(0.8).addScaledVector(up, -0.7).addScaledVector(front, -0.7));
      else {
        const knee = aside.clone().multiplyScalar(lerp(0.4, 1.9, one.splay)).addScaledVector(up, lerp(0.85, 0.35, one.splay)).addScaledVector(front, 0.05);
        poser.tread(one.side, at.addScaledVector(out, 0.03), toes, out.negate().addScaledVector(up, -0.5), knee, share);
        const bend = poser.knee(one.side);
        one.splay = clamp(one.splay + clamp((KNEE_ROOM * size - faceAt(bend.x, bend.y, bend.z).gap) * KNEE_TURN, -3, 12) * dt, 0, 1);
      }
    }
  }
}
