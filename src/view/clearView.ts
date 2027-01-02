/* ================================================================== */
/*  Where the camera goes for someone who sits up in a tree. The tree  */
/*  stays whole, so the view goes round the trunk and the limbs to     */
/*  wherever they can be seen from, as near as it can to the way the   */
/*  player looks. What they then aim at is what the camera faces.      */
/* ================================================================== */

import * as THREE from 'three';
import { gap } from '../data/planet';
import { CAMERA } from '../data/rules';
import { CROWNS, TRUNKS } from '../data/trunks';
import { clumpsOf, standing } from '../sim/boughs';
import { trunkOf, trunksNear, type Trunk } from '../sim/climb';
import { angleDelta, clamp } from '../sim/math';
import { seatUnder } from '../sim/perching';
import type { Body } from '../sim/types';
import { limbsOf } from './trees';

/** A straight piece of wood, thinning from one end to the other. Metres from whoever sits. */
interface Limb {
  a: THREE.Vector3;
  b: THREE.Vector3;
  thick: number;
  thin: number;
  /** A clump of leaves, as a ball. To be looked through only if there is no better way, as leaves near the line of sight come apart into dots. */
  leafy?: boolean;
}

/** What has to be seen of someone: how high over their feet and how far in front, how wide it is, and how much it counts. */
const PARTS = [
  { up: 1.6, front: 0.05, wide: 0.15, worth: 3 },
  { up: 1.25, front: 0.02, wide: 0.2, worth: 2 },
  { up: 0.95, front: 0.3, wide: 0.1, worth: 1 },
] as const;

/** Wood nearer than this to the lens fills the picture. */
const LENS = 0.45;
const CHEST = new THREE.Vector3(0, 1.25, 0);
const AROUND = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1.1, 1.3, 1.5];
const OVER = [0, 0.18, -0.18, 0.36, -0.36, 0.55];
const NEAR = [1, 0.78, 0.6];
/** Every way the view can be moved, the least of them first. */
const WAYS = AROUND.flatMap((around) => (around ? [around, -around] : [0]).flatMap((yaw) => OVER.flatMap((pitch) => NEAR.map((share) => ({ yaw, pitch, share, cost: Math.abs(yaw) + Math.abs(pitch) * 1.2 + (1 - share) * 1.1 }))))).sort((a, b) => a.cost - b.cost);

export interface Shift {
  yaw: number;
  pitch: number;
  /** Times the distance the player has chosen. */
  share: number;
}

const [u, v, w] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

/** How much room there is between a line of sight and the bark of a limb. Below 0 it goes through. */
function room(from: THREE.Vector3, to: THREE.Vector3, { a, b, thick, thin }: Limb): number {
  u.subVectors(to, from);
  v.subVectors(b, a);
  w.subVectors(from, a);
  const [uu, uv, vv, uw, vw] = [u.dot(u), u.dot(v), v.dot(v), u.dot(w), v.dot(w)];
  const flat = uu * vv - uv * uv;
  let s = flat > 1e-6 ? clamp((uv * vw - vv * uw) / flat, 0, 1) : 0;
  const t = clamp((uv * s + vw) / Math.max(vv, 1e-6), 0, 1);
  s = clamp((uv * t - uw) / Math.max(uu, 1e-6), 0, 1);
  return w.addScaledVector(u, s).addScaledVector(v, -t).length() - (thick + (thin - thick) * t);
}

const along = (yaw: number, pitch: number, far: number): THREE.Vector3 => new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(far);

/** The wood near someone who sits in a tree: its own down to the twigs, without the bough they are on, and the trunks beside it. */
export function woodRound(body: Body): Limb[] {
  const seat = seatUnder(body);
  const own = body.climb && trunkOf(body.climb.tree);
  if (!seat || !own) return [];
  const from = (at: { x: number; y: number; z: number }): THREE.Vector3 => new THREE.Vector3(gap(at.x - body.x), at.y - body.y, gap(at.z - body.z));
  const scale = (own.size[0] + own.size[2]) / 2;
  const kind = (Object.keys(CROWNS) as Array<keyof typeof CROWNS>).find((key) => TRUNKS[key] === own.form);
  const limbs = kind ? limbsOf(kind).filter(({ bough, thick }) => bough !== seat.bough.nth || thick < seat.bough.thick * 0.39).map(({ a, b, thick, thin }): Limb => ({ a: from(standing(own, a)), b: from(standing(own, b)), thick: thick * scale, thin: thin * scale })) : [];
  const stem = ({ x, y, z, girth, form, size }: Trunk): Limb => ({ a: from({ x, y, z }), b: from({ x, y: y + form.height * size[1], z }), thick: girth, thin: form.top * size[0] });
  limbs.push(...trunksNear(body.x, body.z, 7).filter(({ index }) => index !== own.index).map(stem));
  if (kind) for (const { at, radius } of clumpsOf(own.form, CROWNS[kind])) {
    const middle = from(standing(own, at));
    limbs.push({ a: middle, b: middle, thick: radius * scale, thin: radius * scale, leafy: true });
  }
  const origin = new THREE.Vector3(0, 1.3, 0);
  return limbs.filter((limb) => room(origin, origin, limb) < CAMERA.maxDistance);
}

/** How badly the person is hidden from a camera there, 0 for not at all. */
export function hidden(wood: readonly Limb[], camera: THREE.Vector3, facing: number, limit = Infinity): number {
  let total = 0;
  for (const limb of wood) {
    if (limb.leafy) continue;
    const lens = room(camera, camera, limb);
    if (lens < LENS) total += (1 - Math.max(0, lens) / LENS) * 4;
  }
  for (const { up, front, wide, worth } of PARTS) {
    const part = new THREE.Vector3(Math.sin(facing) * front, up, Math.cos(facing) * front);
    for (const limb of wood) {
      if (total >= limit) return total;
      if (limb.leafy) continue;
      const clear = room(camera, part, limb);
      // A twig across them matters less than a limb does.
      if (clear < wide) total += worth * (1 - Math.max(0, clear) / wide) * clamp(limb.thick / 0.08, 0.3, 1);
    }
  }
  return total;
}

/** How much of the line of sight goes through leaves, as a sum over the clumps. */
export function veiled(wood: readonly Limb[], camera: THREE.Vector3): number {
  return wood.reduce((sum, limb) => (limb.leafy ? sum + clamp(-room(camera, CHEST, limb) / limb.thick, 0, 1) : sum), 0);
}

/** The least the view has to move to see them. `now` is where it is, which it leaves only for something better. */
export function clearest(wood: readonly Limb[], facing: number, yaw: number, pitch: number, distance: number, now: Shift): Shift {
  let best: Shift = now;
  let least = Infinity;
  for (const way of WAYS) {
    const look = clamp(pitch + way.pitch, CAMERA.minPitch, CAMERA.maxPitch);
    if (way.cost >= least) break;
    let cost = way.cost + Math.abs(way.yaw - now.yaw) * 0.25;
    if (cost >= least) continue;
    const camera = along(yaw + way.yaw, look, distance * way.share);
    camera.y += CAMERA.height + CAMERA.perch.above;
    cost += veiled(wood, camera) * 0.8;
    if (cost >= least) continue;
    const all = cost + hidden(wood, camera, facing, (least - cost) / 2.5) * 2.5;
    if (all < least) [best, least] = [{ yaw: way.yaw, pitch: look - pitch, share: way.share }, all];
  }
  return best;
}

const NONE: Shift = { yaw: 0, pitch: 0, share: 1 };
const EVERY = 0.15;

/** Keeps the view clear from frame to frame. */
export class ClearView {
  /** Where the view is now, beside where the player would have it. */
  readonly shift: Shift = { ...NONE };
  private goal: Shift = NONE;
  private wood: Limb[] = [];
  private seat = '';
  private wait = 0;
  private lastYaw = 0;

  update(dt: number, body: Body, yaw: number, pitch: number, distance: number): Shift {
    const perch = body.climb?.perch;
    const seat = perch && seatUnder(body) && perch.stage !== 'reach' ? `${body.climb?.tree}:${perch.bough}:${perch.along.toFixed(1)}:${perch.stage}` : '';
    if (!seat) {
      this.goal = NONE;
      this.wood = [];
    } else if (perch?.stage === 'sit' || seat !== this.seat) {
      if (seat !== this.seat) this.wood = woodRound(body);
      // The view stays where it is while they look about, as long as it is clear there.
      const turned = angleDelta(yaw, this.lastYaw);
      this.wait -= dt;
      if (this.wait <= 0 || seat !== this.seat) {
        this.wait = EVERY;
        this.goal = clearest(this.wood, body.yaw, yaw, pitch, distance, { ...this.goal, yaw: this.goal.yaw + turned });
        this.lastYaw = yaw;
      }
    }
    if (!seat) this.lastYaw = yaw;
    this.seat = seat;
    const ease = 1 - Math.exp(-5 * dt);
    this.shift.yaw += (this.goal.yaw - this.shift.yaw) * ease;
    this.shift.pitch += (this.goal.pitch - this.shift.pitch) * ease;
    this.shift.share += (this.goal.share - this.shift.share) * ease;
    return this.shift;
  }

  /** Forgets where the view was, for a new world or after a scene. */
  reset(): void {
    Object.assign(this.shift, NONE);
    this.goal = NONE;
    this.seat = '';
  }
}
