/* ================================================================== */
/*  Feet that stay where they are put. Runs right after the animation, */
/*  for people near enough to see it:                                  */
/*  - a stride is as long as the speed asks for, so feet do not skate  */
/*  - a foot on the ground stays on its spot until it lifts            */
/*  - each foot stands on the ground under it, on a slope or a stair   */
/*  - someone standing about stands at ease, not braced for a fight,   */
/*    and takes small steps to turn or settle                          */
/*  Poses that need the feet run later and start from these.           */
/* ================================================================== */

import * as THREE from 'three';
import { featuresOf } from '../data/features';
import { angleDelta, clamp, smoothstep } from '../sim/math';
import { surfaceHeight } from '../sim/terrain';
import type { AgentState, AnimKey } from '../sim/types';
import { hash, seedOf } from './faceMotion';
import type { Holder } from './hold';
import { Standing } from './standing';

type Side = 'l' | 'r';
const SIDES: readonly Side[] = ['l', 'r'];

/** Clips of someone on the move, and of someone on both feet who could stand at ease. */
const MOVES: ReadonlySet<AnimKey> = new Set<AnimKey>(['walk', 'run', 'sprint', 'carry']);
const STANDS: ReadonlySet<AnimKey> = new Set<AnimKey>(['idle', 'talk', 'gesture', 'interact', 'pickup', 'foldArms', 'eat']);

/** Of those, the ones whose hands have nothing to do. */
const HANGS: ReadonlySet<AnimKey> = new Set<AnimKey>(['idle']);
/** Of those, the ones where someone stands on one leg more than the other. */
const RESTS: ReadonlySet<AnimKey> = new Set<AnimKey>(['idle', 'talk', 'foldArms']);
/** How far the hips go over the leg that bears the weight, and how straight that leg is. `off` is how little a foot without weight need be out of place to move. */
const WEIGHT = { shift: 0.042, bears: 0.996, off: 0.03 };
/** How far the arms come in to the sides, in radians. */
const HANG = 0.1;

/** Lengths are for a body at scale 1, in metres. */
const EASE = { apart: 0.105, stagger: 0.05, toesOut: 0.2, sway: 0.016 };
/** A standing foot this far from where it should be, or turned this far, takes a step. */
const STEP = { off: 0.075, turned: 0.45, seconds: 0.3, high: 0.055 };
/** A moving foot is let go when the body has left it this far behind. */
const LET_GO = 0.2;
/** The ball of a foot this near the ground bears weight. */
const DOWN = 0.03;
/** Coming down past this, it is heard to land. Higher than DOWN: in a sprint one foot rolls lower than the other, and steps would sound like a limp. */
const LANDS = 0.055;
/** Ground this much higher or lower than the body's is an edge, not a slope. */
const EDGE = 0.34;
/** From the ball of the foot back to the heel. */
const SOLE = 0.17;
const STRAIGHT = { standing: 0.988, moving: 0.996 };
/** A long step lowers the hips this much at most. After that the heel comes up. */
const DIP = 0.05;

interface Foot {
  /** Where the ball of the foot was drawn, on the level, and the way the body faced when the foot came down. */
  x: number;
  z: number;
  yaw: number;
  planted: boolean;
  /** As low as a foot that has landed, when last looked at. */
  low: boolean;
  /** How far it is from where the clip has it. */
  offX: number;
  offZ: number;
  /** Seconds into a step, or null. */
  step: number | null;
  fromX: number;
  fromZ: number;
  fromYaw: number;
  /** The ground under it, and where that was read. */
  ground: number;
  slope: number;
  readX: number;
  readZ: number;
}

const blank = (): Foot => ({ x: 0, z: 0, yaw: 0, planted: false, low: true, offX: 0, offZ: 0, step: null, fromX: 0, fromZ: 0, fromYaw: 0, ground: 0, slope: 0, readX: Infinity, readZ: Infinity });
const UP = new THREE.Vector3(0, 1, 0);

export class FootingPose {
  private readonly feet: Record<Side, Foot> = { l: blank(), r: blank() };
  /** How far this layer has taken over, and how far they stand at ease, 0 to 1. */
  private share = 0;
  private ease = 0;
  private lift = 0;
  private seconds: number;
  private fresh = true;
  /** The foot of a walker or runner that came down in the last update. */
  landed: Side | null = null;
  /** How far they stand with their weight on one leg, 0 to 1. */
  private rest = 0;
  private readonly standing: Standing;
  private readonly habit: { apart: number; stagger: number; toes: number };

  constructor(id: string, private readonly root: THREE.Object3D, private readonly poser: Holder) {
    const seed = seedOf(id);
    this.seconds = hash(seed, 0) * 20;
    this.standing = new Standing(seed, featuresOf(id).weight);
    this.habit = { apart: 0.85 + 0.4 * hash(seed, 1), stagger: hash(seed, 2) * 2 - 1, toes: 0.6 + 0.9 * hash(seed, 3) };
  }

  /** Seeing to the length of a step. */
  get active(): boolean {
    return this.share > 0;
  }

  /** Out of sight, or too far off to see. */
  drop(): void {
    this.fresh = true;
    this.share = 0;
    this.landed = null;
  }

  /**
   * Call once the root is where the sim says and the animation has moved on. `stride` is how much longer a step has to
   * be than the clip's. `braced` people keep the clip's wide stance. On something `afloat` the floor is level with the body.
   * `hands` says whether they are free to rest somewhere. Null for people who are too far off for how they stand to show.
   */
  update(agent: AgentState, stride: number, braced: boolean, dt: number, afloat = false, hands: 'free' | 'busy' | null = null): void {
    const { root, poser, feet } = this;
    const { body, anim } = agent;
    this.landed = null;
    const wanted = body.mode === 'foot' && (MOVES.has(anim) || STANDS.has(anim));
    // Whoever jumps or sits down lets go of the ground at once. What is left of the pose then fades.
    const moving = MOVES.has(anim) || !wanted;
    this.share = this.fresh ? Number(wanted) : clamp(this.share + (wanted ? dt : -dt) / 0.2, 0, 1);
    this.ease = this.fresh ? Number(!moving && !braced) : clamp(this.ease + (!moving && !braced ? dt / 0.35 : -dt / 0.2), 0, 1);
    this.seconds += dt;
    if (this.share === 0) {
      this.fresh = true;
      return;
    }
    poser.freshLegs();
    const size = root.scale.x;
    const yaw = root.rotation.y;
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    const ease = smoothstep(0, 1, this.ease);
    const atRest = hands !== null && !moving && !braced && RESTS.has(anim);
    this.rest = this.fresh ? Number(atRest) : clamp(this.rest + (atRest ? dt / 0.9 : -dt / 0.3), 0, 1);
    const rest = smoothstep(0, 1, this.rest) * ease * this.share;
    if (hands !== null) this.standing.update(dt, atRest && hands === 'free' && anim === 'idle', anim === 'talk');
    const on = this.standing.on * rest;
    const base = root.position.y;
    const legs = { l: poser.leg('l'), r: poser.leg('r') };
    const aims = {} as Record<Side, { at: THREE.Vector3; turn: THREE.Quaternion }>;

    for (const side of SIDES) {
      const foot = feet[side];
      const { ankle, ball } = legs[side];
      const [dx, dz] = [ball.x - root.position.x, ball.z - root.position.z];
      let left = dx * cos - dz * sin;
      let front = (dx * sin + dz * cos) * (moving ? stride : 1);
      const way = side === 'l' ? 1 : -1;
      left += (way * EASE.apart * this.habit.apart * size - left) * ease;
      front += (way * EASE.stagger * this.habit.stagger * size - front) * ease;
      const slack = this.standing.foots(side);
      if (slack) {
        left += way * slack.out * size * rest;
        front += slack.front * size * rest;
      }
      // A foot is moved only once it is off its weight.
      const light = rest > 0.9 && way * on < -0.3;
      const x = root.position.x + left * cos + front * sin;
      const z = root.position.z - left * sin + front * cos;
      // Some clips sink a little. The ball of the foot never goes under the ground.
      const above = Math.max(ball.y - base, poser.ballHeight(side) * size * 0.8);
      const bearing = ball.y - base < DOWN * size;
      const low = ball.y - base < LANDS * size;
      const other = feet[side === 'l' ? 'r' : 'l'];
      if (this.fresh || Math.hypot(foot.x - x, foot.z - z) > 0.9) Object.assign(foot, { x, z, yaw, planted: true, step: null });
      let high = 0;
      if (moving) {
        if (wanted && low && !foot.low && !this.fresh) this.landed = side;
        foot.step = null;
        const off = Math.hypot(foot.x - x, foot.z - z);
        foot.planted = wanted && bearing && (foot.planted ? off < LET_GO * size : off < LET_GO * size * 0.5);
        if (!foot.planted) {
          // In the air it makes up what it lost on the ground.
          const left = Math.exp(-14 * dt);
          foot.x = x + foot.offX * left;
          foot.z = z + foot.offZ * left;
          foot.yaw = yaw + angleDelta(yaw, foot.yaw) * left;
        }
      } else if (foot.step === null) {
        const off = Math.hypot(foot.x - x, foot.z - z) > (light ? WEIGHT.off : STEP.off) * size || Math.abs(angleDelta(foot.yaw, yaw)) > STEP.turned;
        foot.planted = true;
        if (off && other.step === null) Object.assign(foot, { step: 0, fromX: foot.x, fromZ: foot.z, fromYaw: foot.yaw });
      }
      foot.low = low;
      if (foot.step !== null) {
        foot.step += dt / STEP.seconds;
        const t = smoothstep(0, 1, Math.min(1, foot.step));
        foot.x = foot.fromX + (x - foot.fromX) * t;
        foot.z = foot.fromZ + (z - foot.fromZ) * t;
        foot.yaw = foot.fromYaw + angleDelta(foot.fromYaw, yaw) * t;
        high = Math.sin(Math.PI * Math.min(1, foot.step)) * STEP.high * size;
        if (foot.step >= 1) foot.step = null;
      }
      [foot.offX, foot.offZ] = [foot.x - x, foot.z - z];
      if (wanted) this.read(foot, body.y, size, afloat);
      else Object.assign(foot, { ground: base, slope: 0, readX: Infinity });

      const facing = foot.yaw + way * EASE.toesOut * this.habit.toes;
      const flat = poser.soleTurn(side, new THREE.Vector3(Math.sin(facing), 0, Math.cos(facing)));
      const turn = legs[side].turn.clone();
      turn.premultiply(new THREE.Quaternion().setFromAxisAngle(UP, angleDelta(yaw, foot.yaw) * this.share)).slerp(flat, ease * this.share);
      // Tilted to the slope while it bears weight.
      const bears = clamp(1 - (ball.y - base) / 0.1, 0, 1) * this.share;
      if (foot.slope !== 0) turn.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.cos(foot.yaw), 0, -Math.sin(foot.yaw)), -foot.slope * bears));
      // The foot turns about its ball, so the ankle goes round with it.
      const heel = ankle.clone().sub(ball).applyQuaternion(turn.clone().multiply(legs[side].turn.clone().invert()));
      // At ease the sole is flat, whatever the clip has it do.
      const rise = above + (poser.ballHeight(side) * size - above) * ease;
      const at = new THREE.Vector3(foot.x, foot.ground + rise + high, foot.z).add(heel);
      aims[side] = { at: ankle.clone().lerp(at, this.share), turn };
    }

    // Weight moves slowly from one foot to the other.
    const sway = ((Math.sin(this.seconds * 0.42) + 0.5 * Math.sin(this.seconds * 0.97 + 1)) * EASE.sway * (1 - 0.7 * rest) + on * WEIGHT.shift) * size * ease * this.share;
    root.position.x += sway * cos;
    root.position.z -= sway * sin;
    if (rest > 0) {
      this.standing.hips(poser, rest);
      poser.freshLegs();
      for (const side of SIDES) legs[side].hip.copy(poser.joint(`thigh_${side}`));
    }
    // The hips go as low as the lower foot needs, and stand up straight at ease.
    const low = Math.min(0, feet.l.ground - base, feet.r.ground - base);
    let room = Infinity;
    let tall = Infinity;
    for (const side of SIDES) {
      const { hip, length } = legs[side];
      const [ax, az] = [aims[side].at.x - hip.x - sway * cos, aims[side].at.z - hip.z + sway * sin];
      const up = (share: number) => Math.sqrt(Math.max(0.01, (length * share) ** 2 - ax * ax - az * az)) - (hip.y - aims[side].at.y);
      room = Math.min(room, up(STRAIGHT.moving));
      // The leg that bears the weight is nearly straight, and the other slack.
      const bears = (side === 'l' ? 1 : -1) * on;
      const straight = STRAIGHT.standing + (bears > 0 ? (WEIGHT.bears - STRAIGHT.standing) * bears : 0.008 * -bears);
      if (feet[side].step === null) tall = Math.min(tall, up(straight));
    }
    const lift = (low + ((tall === Infinity ? this.lift : tall) - low) * ease) * this.share;
    this.lift = this.fresh ? lift : this.lift + (lift - this.lift) * (1 - Math.exp(-11 * dt));
    this.lift = clamp(Math.min(this.lift, Math.max(room, low - DIP)), -0.4, 0.12);
    root.position.y += this.lift;
    poser.freshLegs();

    for (const side of SIDES) poser.setFoot(side, aims[side].at, aims[side].turn, ease);
    if (rest > 0) this.standing.trunk(poser, rest);
    if (ease > 0 && HANGS.has(anim)) poser.hang(HANG * ease * this.share);
    if (rest > 0 && this.standing.resting) this.standing.rest(poser, size, rest);
    this.fresh = false;
  }

  /** The ground is read again only when the foot has moved. */
  private read(foot: Foot, bodyY: number, size: number, afloat: boolean): void {
    if (afloat) {
      Object.assign(foot, { ground: bodyY, slope: 0, readX: Infinity });
      return;
    }
    if (Math.hypot(foot.x - foot.readX, foot.z - foot.readZ) < 0.012) return;
    const level = (x: number, z: number): number => {
      const y = surfaceHeight(x, z, bodyY, EDGE);
      return Math.abs(y - bodyY) > EDGE ? bodyY : y;
    };
    [foot.readX, foot.readZ] = [foot.x, foot.z];
    foot.ground = level(foot.x, foot.z);
    const heel = level(foot.x - Math.sin(foot.yaw) * SOLE * size, foot.z - Math.cos(foot.yaw) * SOLE * size);
    foot.slope = clamp(Math.atan2(foot.ground - heel, SOLE * size), -0.5, 0.5);
  }
}
