/* ================================================================== */
/*  A climber's hold on rock, moved the way people climb: three limbs  */
/*  hold while one moves. A foot steps up, the leg pushes until it is  */
/*  nearly straight, and the hand across from it reaches on. The arms  */
/*  hang long, and the weight goes over the foot that stands. Going    */
/*  down, a leg is let down long first. Rock has no regular shape, so  */
/*  each limb finds its own place, straight in from where it would     */
/*  like to be, and keeps it while the body moves past.                */
/* ================================================================== */

import * as THREE from 'three';
import { gap } from '../data/planet';
import { clamp, lerp, smoothstep } from '../sim/math';
import { faceAt } from '../sim/rockClimb';
import type { Body } from '../sim/types';
import type { Holder } from './hold';

/** Metres the body goes in one round of all four limbs, up or down and sideways. */
const ROUND = 0.46;
const ROUND_ASIDE = 0.34;
/** The share of a round that each is on the way. A hand reaches slowly and the foot after it sets off before it is there. */
const SWING = { foot: 0.25, hand: 0.42 } as const;
/** Seconds a limb takes to its next place when the body is still, and how far off the rock it goes on the way. */
const SETTLE = 0.42;
const LIFT = 0.07;
/** A limb at rest this far from its place goes back to it. */
const ASTRAY = 0.13;
/** Metres a knee is kept from the rock, and how fast it turns out or in to stay there. */
const KNEE_ROOM = 0.095;
const KNEE_TURN = 60;

/** Hands hold this far above the shoulder on the whole, as a share of the arm: long, and a little bent. */
const ARMS_UP = 0.71;

interface Spot {
  at: THREE.Vector3;
  out: THREE.Vector3;
}

interface Limb {
  part: 'hand' | 'foot';
  side: 'l' | 'r';
  /** The middle of its travel: metres up along the body from the feet, and out to its side. */
  high: number;
  wide: number;
  /** Where it is held at rest, up from the middle. One leg stands long and the other is bent. */
  rest: number;
  held: Spot | null;
  next: Spot | null;
  /** 0 to 1 on the way to `next`. */
  t: number;
  /** For a leg, how far the knee is turned out: only as far as the rock in front of it asks, 0 to 1. */
  splay: number;
}

const limb = (part: Limb['part'], side: Limb['side'], high: number, wide: number, rest: number): Limb => ({ part, side, high, wide, rest, held: null, next: null, t: 0, splay: 0.3 });

export class RockPose {
  private readonly limbs: Limb[] = [limb('foot', 'r', 0.13, 0.13, 0.13), limb('hand', 'l', 1.88, 0.27, 0.12), limb('foot', 'l', 0.13, 0.13, -0.13), limb('hand', 'r', 1.88, 0.27, 0.02)];
  /** Metres gone since a limb last set off. */
  private since = 0;
  /** How far the body is off its line: to its left, up, and out from the rock. */
  private readonly sway = new THREE.Vector3();
  /** Which way they are going, up and to the left, eased. */
  private readonly going = new THREE.Vector2();

  /** They have let go. The next hold starts afresh. */
  drop(): void {
    for (const one of this.limbs) Object.assign(one, { held: null, next: null, t: 0 });
    this.sway.set(0, 0, 0);
    this.going.set(0, 0);
    this.since = 0;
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
    const [rising, aside] = [speed.dot(up), speed.dot(left)];
    const pace = Math.hypot(rising, aside);
    const moves = pace > 0.12;
    const way = moves ? new THREE.Vector2(rising / pace, aside / pace) : new THREE.Vector2();
    this.going.lerp(way, 1 - Math.exp(-7 * dt));
    const round = Math.hypot(way.x * ROUND, way.y * ROUND_ASIDE) * size;
    /** How far the body goes while a limb moves, and half of how far it goes while that limb holds: the limb is as far ahead when it takes hold as behind when it lets go. */
    const swing = ({ part }: Limb): number => round * SWING[part];
    const half = ({ part }: Limb): number => (round * (1 - SWING[part])) / 2;

    const from = root.position.clone();
    // Sideways they stand taller, on long legs. On the way down they hang lower from their hands.
    const taller = { foot: -0.06 * Math.abs(way.y), hand: 0.04 * Math.max(0, -way.x) };
    const homeOf = ({ part, high, wide, rest, side }: Limb, settled: boolean): THREE.Vector3 =>
      from.clone().addScaledVector(up, (high + (settled ? rest : taller[part])) * size).addScaledVector(left, (side === 'l' ? wide : -wide) * size).addScaledVector(front, 0.2 * size);
    const onward = (far: number): THREE.Vector3 => up.clone().multiplyScalar(way.x * far).addScaledVector(left, way.y * far);

    // How high the hands go is measured on the body itself: one has longer arms than another.
    for (const one of this.limbs) {
      if (one.held || one.part === 'foot') continue;
      const { shoulder, length } = poser.arm(one.side);
      one.high = (shoulder.sub(from).dot(up) + ARMS_UP * length) / size;
    }

    /** How far each has been left behind. On the move, 1 is when it should let go. */
    const behind = this.limbs.map((one) => {
      const home = homeOf(one, !moves);
      if (!one.held) one.held = this.find(homeOf(one, true));
      // Round the seam of the world the body's place jumps by the size of it.
      const jump = one.held.at.x - home.x - gap(one.held.at.x - home.x);
      const jumpZ = one.held.at.z - home.z - gap(one.held.at.z - home.z);
      for (const spot of [one.held, one.next]) if (spot && (jump !== 0 || jumpZ !== 0)) spot.at.set(spot.at.x - jump, spot.at.y, spot.at.z - jumpZ);
      const away = home.sub(one.held.at);
      if (moves) return (away.dot(up) * way.x + away.dot(left) * way.y) / half(one);
      return away.addScaledVector(front, -away.dot(front)).length();
    });

    this.since += pace * dt;
    const busy = this.limbs.filter(({ next }) => next).length;
    const last = behind.reduce((most, far, i) => (!this.limbs[i].next && (most < 0 || far > behind[most]) ? i : most), -1);
    // They set off one after another. Only someone who has just turned back, and is stretched, moves sooner.
    const due = busy < 2 && last >= 0 && (moves ? (this.since >= round / 4 && behind[last] > 0) || (this.since >= round / 8 && behind[last] > 1.5) : busy === 0 && behind[last] > ASTRAY * size);
    if (due) {
      const one = this.limbs[last];
      Object.assign(one, { next: this.find(homeOf(one, !moves).add(onward(moves ? half(one) + swing(one) : 0))), t: 0 });
      this.since = 0;
    }

    // The weight goes over the foot that stands. The hips come out a little to let a knee past, and the body stretches after a hand.
    const stepping = this.limbs.find(({ part, next }) => part === 'foot' && next);
    const reaching = this.limbs.find(({ part, next }) => part === 'hand' && next);
    const mover = stepping ?? reaching;
    const over = mover ? (mover.side === 'l' ? -1 : 1) * (stepping ? 0.055 : 0.03) : this.limbs[2].held && !moves ? 0.03 : 0;
    this.sway.lerp(new THREE.Vector3(over, reaching ? 0.03 : stepping ? -0.02 : 0, stepping ? 0.03 : 0), 1 - Math.exp(-7 * dt));
    root.position.addScaledVector(left, this.sway.x * size * share).addScaledVector(up, this.sway.y * size * share).addScaledVector(front, -this.sway.z * size * share);
    root.updateMatrixWorld(true);

    // Hips in and shoulders back, so that the arms hang long. The side that reaches goes up, and they look where they are going.
    const roll = this.sway.x / 0.055;
    for (const name of ['spine_01', 'spine_02', 'spine_03']) poser.bend(name, left, -0.06 * share);
    poser.bend('spine_02', front, -0.07 * roll * share);
    for (const { part, side, held } of this.limbs) {
      if (part !== 'hand' || !held) continue;
      // The shoulder goes up after a hand that is far above it.
      const far = held.at.clone().sub(root.position).dot(up) / size;
      poser.bend(`clavicle_${side}`, front, (side === 'l' ? 1 : -1) * 0.32 * smoothstep(1.65, 1.95, far) * share);
    }
    const down = clamp(-this.going.x, 0, 1);
    poser.bend('neck_01', left, lerp(-0.16, 0.12, down) * share);
    poser.bend('Head', left, lerp(-0.2, 0.2, down) * share);
    poser.bend('neck_01', up, (0.35 * down + 0.4 * this.going.y) * share);
    poser.bend('Head', up, (0.35 * down + 0.3 * this.going.y) * share);

    for (const one of this.limbs) {
      if (one.next) {
        one.t += Math.max(moves ? pace / swing(one) : 0, 1 / SETTLE) * dt;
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
      const flat = (toward: THREE.Vector3): THREE.Vector3 => toward.addScaledVector(out, -toward.dot(out));
      const [fingers, toes] = [flat(up.clone().addScaledVector(aside, 0.15)), flat(up.clone().addScaledVector(aside, 0.5))];
      if (one.part === 'hand') {
        at.addScaledVector(out, 0.022);
        const elbow = aside.clone().multiplyScalar(0.5).addScaledVector(up, -0.8).addScaledVector(front, -0.8);
        const press = (): void => poser.press(one.side, at.clone(), fingers.clone(), out.clone().negate(), lerp(0.42, 0.15, off), share, elbow.clone());
        press();
        // An arm too short for the way round a bulge would cut through it.
        const palm = poser.partAt(`hand_${one.side}`);
        const short = 0.015 - faceAt(palm.x, palm.y, palm.z).gap;
        if (short > 0 && share === 1) {
          at.addScaledVector(out, short * 2);
          press();
        }
        continue;
      }
      at.addScaledVector(out, 0.03);
      const sole = out.clone().negate().addScaledVector(up, -0.5);
      const tread = (): number => {
        const knee = aside.clone().multiplyScalar(lerp(0.25, 1.9, one.splay)).addScaledVector(up, lerp(0.85, 0.35, one.splay)).addScaledVector(front, 0.05);
        poser.tread(one.side, at.clone(), toes.clone(), sole.clone(), knee, share);
        const bend = poser.knee(one.side);
        return faceAt(bend.x, bend.y, bend.z).gap;
      };
      const room = tread();
      one.splay = clamp(one.splay + clamp((KNEE_ROOM * size - room) * KNEE_TURN, -3, 12) * dt, 0, 1);
      if (room < KNEE_ROOM * 0.4 && share === 1) {
        one.splay = Math.min(1, one.splay + 0.25);
        tread();
      }
    }
  }
}
