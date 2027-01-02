/* ================================================================== */
/*  Sitting and lying down. The body goes from where it stands to the  */
/*  seat, the ground or the bed, and is laid along whatever is under   */
/*  it: hips, back, head, knees and heels each come to rest on the     */
/*  surface, so the same pose fits a platform, a slope or a hammock.   */
/*  Where the bed is comes from sim/repose.ts.                         */
/* ================================================================== */

import * as THREE from 'three';
import { clamp, smoothstep } from '../sim/math';
import { padUnder } from '../sim/pads';
import { reposeOf, type Repose } from '../sim/repose';
import { standingHeight } from '../sim/state';
import type { AgentState, GameState } from '../sim/types';
import type { Holder } from './hold';

/** Seconds to get down, and to get up again. */
const DOWN = { sit: 0.8, lie: 1.5 } as const;
const UP = 0.55;
/** Further than this from where they were, people are simply there. */
const JUMP = 4;
/** Beyond this, hands and heels are too small to see. */
const FINE_WITHIN = 40;
const SIDES = [['l', 1], ['r', -1]] as const;
const Y = new THREE.Vector3(0, 1, 0);

/** Cloth gives and closes round the body, so someone in a hammock is held this much clear of its middle line. */
const NEST = 0.13;
/** From the middle of a joint to what the body lies on, at size 1. The neck does not touch: it is held between the shoulders and the head. */
const FLESH = { pelvis: 0.115, spine_03: 0.078, neck_01: 0.13, Head: 0.103, calf: 0.065, foot: 0.06, seat: 0.1 } as const;

/** Half the length of a hammock's cloth, and the height of its middle line above the floor. */
export const HAMMOCK_HALF = 1.15;
export function hammockSag(along: number): number {
  const t = clamp(along / (HAMMOCK_HALF * 2) + 0.5, 0, 1);
  return 1.16 - 0.66 * Math.pow(Math.sin(t * Math.PI), 0.85);
}

/** How far the chin is tucked from looking straight up, in radians. A hammock holds the head up. */
const TUCK = { bed: 0.08, hammock: 0.3 } as const;

const flat = (yaw: number) => new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
const turned = (from: number, to: number, share: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * share;

export class ReposePose {
  private place: Repose | null = null;
  /** How far down they are, 0 standing to 1 settled. */
  private share = 0;
  /** Where they stood when they began, and the way they faced. */
  private readonly from = new THREE.Vector3();
  private fromYaw = 0;
  private fresh = true;
  /** Where they were drawn last: the ground under them. */
  private readonly last = new THREE.Vector3();
  private lastYaw = 0;
  private under: number | null = null;
  /** They are on a lily pad, which is level and not where the ground is. */
  private onPad = false;

  constructor(private readonly root: THREE.Object3D, private readonly poser: Holder) {}

  /** Lying, or on the way there or back. */
  get lying(): boolean {
    return this.share > 0 && this.place !== null && this.place.kind !== 'seat' && this.place.kind !== 'floor';
  }

  /** How high the bed or the ground is under the shoulders of someone who lies there, or null. Their hair lies on it. */
  get bed(): number | null {
    return this.lying ? this.under : null;
  }

  /** Call once the animation has moved on and the root is where the sim says. `seen` is false for anyone out of view. */
  update(state: GameState, agent: AgentState, distance: number, seen: boolean, dt: number): void {
    const { root } = this;
    const wanted = state.combat.moves[agent.id]?.kind === 'down' ? null : reposeOf(agent);
    if (wanted) {
      const moved = !this.place || this.place.kind !== wanted.kind || Math.hypot(this.place.x - wanted.x, this.place.z - wanted.z) > 0.8;
      if (moved || this.share === 0) {
        this.from.copy(this.fresh ? root.position : this.last);
        this.fromYaw = this.fresh ? root.rotation.y : this.lastYaw;
        if (this.from.distanceTo(root.position) > JUMP) this.from.copy(root.position);
        this.share = 0;
      }
      this.place = wanted;
      const lies = wanted.kind !== 'seat' && wanted.kind !== 'floor';
      // Whoever is already down when they first appear does not get down again.
      this.share = this.fresh ? 1 : Math.min(1, this.share + dt / DOWN[lies ? 'lie' : 'sit']);
    } else if (this.share > 0) {
      // Up again, to wherever they are now. Walking off or being knocked down does not wait for it.
      const near = this.place !== null && Math.hypot(this.place.x - root.position.x, this.place.z - root.position.z) < JUMP;
      this.share = near && agent.body.mode === 'foot' && !state.combat.moves[agent.id] ? Math.max(0, this.share - dt / UP) : 0;
      this.from.copy(root.position);
      this.fromYaw = root.rotation.y;
    }
    this.fresh = false;
    this.onPad = padUnder(agent.body, state.world.waterLevel) !== null;
    if (this.share === 0 || !this.place) {
      this.place = null;
      this.last.copy(root.position);
      this.lastYaw = root.rotation.y;
      return;
    }
    if (!seen) return;
    if (this.lying) this.lie(this.place, agent.appearance.scale, distance < FINE_WITHIN);
    else this.sit(this.place, agent.appearance.scale);
    const hips = this.poser.joint('pelvis');
    this.last.set(hips.x, this.from.y, hips.z);
    this.lastYaw = root.rotation.y;
  }

  private floorAt(place: Repose, x: number, z: number): number {
    return this.onPad ? place.y : standingHeight(x, z);
  }

  /** Moves the whole body so that the hips are at a point. */
  private hipsTo(at: THREE.Vector3): void {
    this.root.updateMatrixWorld(true);
    this.root.position.add(at.clone().sub(this.poser.joint('pelvis')));
    this.root.updateMatrixWorld(true);
  }

  /** Where the hips are when standing at the start. */
  private standing(): THREE.Vector3 {
    this.root.position.copy(this.from);
    this.root.rotation.set(0, this.fromYaw, 0, 'YXZ');
    this.root.updateMatrixWorld(true);
    return this.poser.joint('pelvis');
  }

  private sit(place: Repose, size: number): void {
    const { poser, root } = this;
    const share = smoothstep(0, 1, this.share);
    const up = this.standing();
    root.rotation.y = turned(this.fromYaw, place.yaw, share);
    const front = flat(place.yaw);
    const left = new THREE.Vector3(front.z, 0, -front.x);
    const onSeat = place.kind === 'seat';
    this.hipsTo(up.lerp(new THREE.Vector3(place.x, place.y + FLESH.seat * size, place.z).addScaledVector(front, onSeat ? 0 : -0.12 * size), share));
    const hips = poser.joint('pelvis');
    const across = poser.direction(1, 0, 0);
    // Leaning forward a little, and the head up again. More on the way down.
    const lean = (onSeat ? 0.2 : 0.14) * share + Math.sin(this.share * Math.PI) * 0.35;
    for (const name of ['spine_01', 'spine_02', 'spine_03']) poser.bend(name, across, lean / 3);
    poser.bend('neck_01', across, -lean * 0.8);

    for (const [side, way] of SIDES) {
      if (onSeat) {
        const at = hips.clone().addScaledVector(front, 0.43 * size).addScaledVector(left, way * 0.13 * size);
        at.y = this.floorAt(place, at.x, at.z);
        poser.tread(side, at, front.clone().addScaledVector(left, way * 0.2), new THREE.Vector3(0, -1, 0), front.clone().addScaledVector(Y, 1).addScaledVector(left, way * 0.25), share);
      } else {
        // Shins cross in front, each foot on its outer edge under the other knee.
        const at = hips.clone().addScaledVector(front, (side === 'l' ? 0.33 : 0.23) * size).addScaledVector(left, -way * 0.17 * size);
        at.y = this.floorAt(place, at.x, at.z) + 0.045 * size;
        poser.tread(side, at, front.clone().multiplyScalar(0.55).addScaledVector(left, -way * 0.8), front.clone().multiplyScalar(0.55).addScaledVector(left, -way * 0.35).addScaledVector(Y, -0.65), left.clone().multiplyScalar(way).addScaledVector(front, 0.45).addScaledVector(Y, 0.12), share);
      }
    }
    for (const [side, way] of SIDES) {
      const knee = poser.joint(`calf_${side}`).lerp(poser.joint(`thigh_${side}`), onSeat ? 0.2 : 0.1).addScaledVector(Y, 0.075 * size);
      poser.press(side, knee, front.clone().addScaledVector(left, -way * 0.15).addScaledVector(Y, -0.35), new THREE.Vector3(0, -1, 0).addScaledVector(front, -0.3), 0.35, share);
    }
  }

  private lie(place: Repose, size: number, fine: boolean): void {
    const { poser, root } = this;
    // Down onto the edge first, then back, with the legs coming up last.
    const lower = smoothstep(0, 0.6, this.share);
    const back = smoothstep(0.35, 0.95, this.share);
    const legs = smoothstep(0.5, 1, this.share);
    const hammock = place.kind === 'hammock';
    const feet = flat(place.yaw);
    const surface = (point: THREE.Vector3): number => {
      if (hammock) return place.y + hammockSag((point.x - place.x) * feet.x + (point.z - place.z) * feet.z);
      return place.kind === 'ground' ? this.floorAt(place, point.x, point.z) : place.y;
    };
    const hips = new THREE.Vector3(place.x, 0, place.z).addScaledVector(feet, 0.03);
    const nest = hammock ? NEST : 0;
    hips.y = surface(hips) + (FLESH.pelvis + nest) * size;
    const up = this.standing();
    root.rotation.set((-Math.PI / 2) * back, turned(this.fromYaw, place.yaw, lower), 0, 'YXZ');
    this.hipsTo(up.lerp(hips, lower));

    /** Turns a bone in the upright plane it lies in, until the joint at its end is as high as it should be. */
    const rest = (bone: string, end: string, above: number, share: number): void => {
      for (let pass = 0; pass < 2; pass += 1) {
        const start = poser.joint(bone);
        const along = poser.joint(end).sub(start);
        const length = along.length();
        const want = Math.asin(clamp((surface(start.clone().add(along)) + above * size - start.y) / length, -0.95, 0.95));
        const now = Math.asin(clamp(along.y / length, -1, 1));
        poser.bend(bone, along.cross(Y), (want - now) * share);
      }
    };
    // One link at a time up to the head. People stand with the shoulders rounded and the neck forward, and a link left like
    // that lifts the shoulders off the bed and hangs the head from them.
    rest('spine_01', 'spine_03', FLESH.spine_03 + nest, back);
    rest('spine_03', 'neck_01', FLESH.neck_01 + nest, back);
    rest('neck_01', 'Head', FLESH.Head + nest, back);
    // The cloth of a hammock comes up at the sides, so what slips off the shoulders does not get down to its middle line.
    this.under = surface(poser.joint('neck_01')) + nest;
    const across = poser.direction(1, 0, 0);
    const tuck = TUCK[hammock ? 'hammock' : 'bed'];
    poser.face(poser.direction(0, -Math.sin(tuck), Math.cos(tuck)), poser.direction(0, Math.cos(tuck), Math.sin(tuck)), back);
    if (!fine) return;

    const curl = Math.sin(back * Math.PI) * 0.5;
    poser.bend('spine_02', across, curl);
    for (const [side, way] of SIDES) {
      rest(`thigh_${side}`, `calf_${side}`, FLESH.calf + nest * 2, legs);
      rest(`calf_${side}`, `foot_${side}`, FLESH.foot + nest, legs);
      poser.bend(`thigh_${side}`, Y, way * (hammock ? -0.05 : -0.04) * legs);
      // Feet fall outward and point a little.
      poser.bend(`foot_${side}`, across, 0.45 * legs);
      poser.bend(`foot_${side}`, poser.direction(0, 1, 0), way * (hammock ? 0.12 : 0.3) * legs);
      if (legs < 1) {
        // Until the legs come up, the feet stay on the ground beside the bed.
        const ground = this.from.clone();
        // On open ground they step over to where they will lie.
        if (place.kind === 'ground') ground.lerp(new THREE.Vector3(place.x, 0, place.z).addScaledVector(feet, 0.38 * size), lower);
        ground.addScaledVector(new THREE.Vector3(feet.z, 0, -feet.x), way * 0.1);
        ground.y = this.floorAt(place, ground.x, ground.z);
        poser.tread(side, ground, feet.clone(), new THREE.Vector3(0, -1, 0), feet.clone().addScaledVector(Y, 1), 1 - legs);
      }
    }
    const front = (left: number, headward: number, out: number) => poser.direction(left, headward, out);
    const belly = poser.joint('spine_01');
    const onBelly = (side: 'l' | 'r', way: number, headward: number, out: number) => poser.press(side, belly.clone().add(front(way * 0.05 * size, headward * size, out * size)), front(-way, -0.15, -0.05), front(0, 0, -1), 0.22, back);
    onBelly('r', -1, hammock ? -0.06 : 0.07, 0.15);
    if (hammock) onBelly('l', 1, -0.11, 0.15);
    else {
      const side = poser.joint('pelvis').add(front(0.33 * size, 0.02 * size, 0));
      side.y = surface(side) + 0.025;
      poser.press('l', side, front(0.18, -1, 0), new THREE.Vector3(0, -1, 0), 0.25, back);
    }
  }
}
