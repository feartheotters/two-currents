/* ================================================================== */
/*  A dive, head first. From a stand: the arms go back as the knees    */
/*  fold, swing through, and the legs push. On the run it is one more  */
/*  step off one foot. In the air the body turns over at an even rate  */
/*  and closes to a line, hands first, and goes into the water along   */
/*  that line. Under water it stays long until the swimming begins.    */
/*  A long fall leaves time to open the arms wide on the way.          */
/*  The sim says how far along they are and which way the line points: */
/*  see sim/dive.ts. The start and the end run on from, and into,      */
/*  whatever pose the body was really in, so nothing snaps.            */
/* ================================================================== */

import * as THREE from 'three';
import { DIVE } from '../data/rules';
import { diveLean, pushedOff } from '../sim/dive';
import { clamp, lerp, smoothstep } from '../sim/math';
import type { Body, Dive } from '../sim/types';
import type { Held, Holder } from './hold';

const SIDES = [['l', 1], ['r', -1]] as const;
/** From shoulder to palm with the arm out straight, and from the ankle to the sole, at scale 1. */
const ARM = 0.7;
const ANKLE = 0.08;
/** Seconds to leave the pose they were in, by how the dive began, and to go over into swimming. */
const LEAVES: Record<Dive['from'], number> = { stand: 0.2, run: 0.16, air: 0.3, boat: 0.5 };
const TO_SWIM = 0.6;
/** Seconds the feet take to come up behind after the push. */
const TRAILS = 0.2;

/** One value over time: share of the way, then value. The curve through them is level at each peak and dip, and still moving at both ends. */
type Track = ReadonlyArray<readonly [number, number]>;

function read(track: Track, at: number): number {
  let i = 0;
  while (i < track.length - 2 && track[i + 1][0] <= at) i += 1;
  const rate = (k: number): number => (track[k + 1][1] - track[k][1]) / (track[k + 1][0] - track[k][0]);
  const slope = (k: number): number => {
    if (k === 0) return rate(0);
    if (k === track.length - 1) return rate(k - 1);
    const [before, after] = [rate(k - 1), rate(k)];
    // The gentler of the two counts for more, so the curve never swings past a point.
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  };
  const [[from, a], [to, b]] = [track[i], track[i + 1]];
  const t = clamp((at - from) / (to - from), 0, 1);
  const [t2, t3] = [t * t, t * t * t];
  return a * (2 * t3 - 3 * t2 + 1) + b * (3 * t2 - 2 * t3) + ((t3 - 2 * t2 + t) * slope(i) + (t3 - t2) * slope(i + 1)) * (to - from);
}

/** What the body does, apart from where it is and how its line lies. Angles in radians. */
interface Shape {
  /** Lean of the trunk from upright. */
  lean: number;
  /** Fold at the hips: the legs come forward of the line of the trunk. Below 0 the back is arched. */
  fold: number;
  /** The arms, from straight overhead (0) through straight ahead (a quarter turn) and down (a half) to behind. */
  arms: number;
  /** How far the arms are opened out to the sides, 0 to 1. */
  open: number;
  /** Bend of the elbows, as a share of the arm's length. */
  elbows: number;
  /** Curl of the back, and the head: up is less than 0. */
  back: number;
  head: number;
}

/* The crouch and the push. Shares of the time before the feet leave. */
const CROUCH = {
  /** Height of the hips, and how far they sit back, at scale 1. */
  hips: [[0, 0.92], [0.52, 0.66], [0.6, 0.67], [1, 0.96]] as Track,
  behind: [[0, 0], [0.5, 0.13], [1, 0]] as Track,
  lean: [[0, 0.04], [0.5, 0.92], [0.62, 0.9], [1, DIVE.lean]] as Track,
  arms: [[0, 3.05], [0.42, 3.95], [0.72, 2.75], [1, 1.2]] as Track,
  heels: [[0, 0], [0.6, 0.1], [1, 1]] as Track,
};

export class DivePose {
  /** The pose this one runs on from, and how much of it is left. */
  private was: Held | null = null;
  private left = 0;
  private over = 0.2;
  private diving = false;

  constructor(private readonly root: THREE.Object3D, private readonly poser: Holder) {}

  /** Whether this has any say in how the body is posed this frame. */
  get active(): boolean {
    return this.diving || this.left > 0;
  }

  /** Call before anything of this frame's pose is put on the body, while it still stands as it was last drawn. `seen`: it was drawn. */
  begin(body: Body, seen: boolean): void {
    const now = body.dive != null;
    if (now !== this.diving) {
      this.diving = now;
      // Someone taken off elsewhere in mid dive has nothing to run on into.
      if (seen && (now || body.mode === 'swim')) {
        this.was = this.poser.remember(body);
        this.left = 1;
        this.over = body.dive ? LEAVES[body.dive.from] : TO_SWIM;
      } else this.left = 0;
    }
  }

  /** Call once the animation has moved on. */
  update(body: Body, level: number, size: number, dt: number): void {
    if (!this.active) return;
    if (body.dive) this.pose(body, body.dive, level, size);
    else this.root.rotation.set(0, this.root.rotation.y, 0, 'YXZ');
    this.root.updateMatrixWorld(true);
    if (this.left <= 0 || !this.was) return;
    this.left = Math.max(0, this.left - dt / this.over);
    const share = smoothstep(0, 1, this.left);
    this.poser.recall(this.was, body, share, body.dive != null);
    // Both arms are stretched ahead as the first stroke begins. They go over into it straight, not round by the shoulder.
    if (!body.dive && share > 0) this.stretch(size, share);
  }

  /** Holds the hands together ahead of the head, whichever way the chest now points. */
  private stretch(size: number, share: number): void {
    const { poser } = this;
    const [left, right] = [poser.joint('upperarm_l'), poser.joint('upperarm_r')];
    const across = left.clone().sub(right).normalize();
    const middle = left.add(right).multiplyScalar(0.5);
    const line = middle.clone().sub(poser.joint('spine_01')).normalize();
    const front = across.clone().cross(line).normalize();
    for (const [side, way] of SIDES) poser.press(side, middle.clone().addScaledVector(line, ARM * size).addScaledVector(across, way * 0.035 * size), line.clone(), front, 0.06, share);
  }

  private pose(body: Body, dive: Dive, level: number, size: number): void {
    const { root, poser } = this;
    const s = clamp(dive.t / dive.seconds, 0, 1);
    const shape = dive.stage === 'gather' ? gather(dive, s) : dive.stage === 'fly' ? fly(dive, s, level) : under(dive, s, level);
    const face = new THREE.Vector3(Math.sin(root.rotation.y), 0, Math.cos(root.rotation.y));
    const across = new THREE.Vector3(face.z, 0, -face.x);
    const up = new THREE.Vector3(0, 1, 0);
    const line = up.clone().multiplyScalar(Math.cos(shape.lean)).addScaledVector(face, Math.sin(shape.lean));
    const front = face.clone().multiplyScalar(Math.cos(shape.lean)).addScaledVector(up, -Math.sin(shape.lean));

    // The hips: over the feet to begin with, then on the path the sim gives.
    const feet = new THREE.Vector3(body.x, body.y, body.z);
    const hips = feet.clone().addScaledVector(up, DIVE.hips);
    if (dive.stage === 'gather') {
      const step = dive.from === 'run';
      hips.y = body.y + (step ? 0.9 - 0.05 * Math.sin(s * Math.PI) : read(CROUCH.hips, s)) * size;
      if (!step) hips.addScaledVector(face, -read(CROUCH.behind, s) * size);
    } else if (dive.stage === 'fly') hips.y += lerp(DIVE.hips * size - DIVE.hips + (dive.from === 'air' ? 0 : 0.03), 0, smoothstep(0, 0.6, s));
    root.rotation.set(shape.lean, root.rotation.y, 0, 'YXZ');
    root.updateMatrixWorld(true);
    root.position.add(hips.sub(poser.joint('pelvis')));
    root.updateMatrixWorld(true);

    for (const name of ['spine_01', 'spine_02', 'spine_03']) poser.bend(name, across, shape.back / 3);
    poser.bend('neck_01', across, shape.head * 0.45);
    poser.bend('Head', across, shape.head * 0.55);

    this.legs(body, dive, s, shape, size, { face, across, up, line, front });
    this.arms(shape, size, { across, line, front });
  }

  private legs(body: Body, dive: Dive, s: number, shape: Shape, size: number, axes: Record<'face' | 'across' | 'up' | 'line' | 'front', THREE.Vector3>): void {
    const { poser } = this;
    const { face, across, up, line, front } = axes;
    for (const [side, way] of SIDES) {
      const { hip, length } = poser.leg(side);
      /** The feet stay where they stood while the hips go forward, up onto the toes. */
      const plant = (heels: number, moved: number, share: number): void => {
        const ankle = new THREE.Vector3(body.x, dive.y, body.z).addScaledVector(face, -moved + 0.07 * heels * size).addScaledVector(across, way * 0.1 * size).addScaledVector(up, (ANKLE + 0.09 * heels) * size);
        const tip = 1.0 * heels;
        const toes = face.clone().multiplyScalar(Math.cos(tip)).addScaledVector(up, -Math.sin(tip));
        const sole = up.clone().multiplyScalar(-Math.cos(tip)).addScaledVector(face, -Math.sin(tip));
        poser.tread(side, ankle.addScaledVector(sole, ANKLE * size), toes, sole, face.clone().addScaledVector(up, 0.3).addScaledVector(across, way * 0.12), share);
      };
      if (dive.stage === 'gather' && dive.from !== 'run') {
        plant(read(CROUCH.heels, s), pushedOff(dive), 1);
        continue;
      }
      let [angle, straight] = [shape.fold, 0.985];
      if (dive.from === 'run' && dive.stage !== 'under') {
        // Off the right foot: the left knee drives up, and the two come together behind.
        const apart = dive.stage === 'gather' ? 1 : 1 - smoothstep(0.02, 0.6, s);
        if (side === 'l') [angle, straight] = [lerp(angle, 1.25, apart), lerp(straight, 0.72, apart)];
        else [angle, straight] = [lerp(angle, -0.12, apart), lerp(straight, 0.97, apart)];
      } else if (dive.stage === 'fly') angle += 0.05 * way * Math.sin(s * Math.PI);
      if (dive.stage === 'under') {
        // A slow beat with both legs, and the knees a little after the hips.
        const beat = Math.sin(dive.t * 6.5) * smoothstep(0.25, 0.5, s) * (1 - smoothstep(0.8, 1, s));
        angle += 0.16 * beat;
        straight -= 0.05 * Math.max(0, beat);
      }
      const down = line.clone().multiplyScalar(-Math.cos(angle)).addScaledVector(front, Math.sin(angle));
      const ankle = hip.clone().addScaledVector(down, length * straight);
      // Legs together, down the middle.
      const middle = poser.joint('pelvis').addScaledVector(across, way * 0.055 * size);
      ankle.addScaledVector(across, middle.sub(ankle).dot(across));
      const back = line.clone().multiplyScalar(-Math.sin(angle)).addScaledVector(front, -Math.cos(angle));
      // Toes pointed. The sole then looks back and a little down.
      const toes = down.clone().addScaledVector(back, -0.22);
      poser.tread(side, ankle.addScaledVector(back, ANKLE * size), toes, back, front.clone().addScaledVector(line, 0.2), 1);
      // The toes are the last to leave, and are drawn up into line.
      if (dive.stage === 'fly' && dive.t < TRAILS && (dive.from === 'stand' || dive.from === 'boat')) plant(1, dive.speed * (DIVE.push / 2 + dive.t), 1 - smoothstep(0, TRAILS, dive.t));
    }
  }

  private arms(shape: Shape, size: number, { across, line, front }: Record<'across' | 'line' | 'front', THREE.Vector3>): void {
    const { poser } = this;
    // Near enough first, about the shoulders alone, so that the arm never has to find its own way round.
    const raised = Math.PI - Math.min(Math.PI, shape.arms);
    const high = smoothstep(1.4, 0.2, shape.arms);
    for (const [side, way] of SIDES) {
      poser.bend(`clavicle_${side}`, front, way * 0.42 * high);
      poser.bend(`upperarm_${side}`, across, -raised * 0.92 + Math.max(0, shape.arms - Math.PI) * 0.8);
    }
    const middle = poser.joint('upperarm_l').add(poser.joint('upperarm_r')).multiplyScalar(0.5);
    const half = poser.joint('upperarm_l').sub(middle).length();
    const spread = shape.open * 1.35;
    const swing = line.clone().multiplyScalar(Math.cos(shape.arms)).addScaledVector(front, Math.sin(shape.arms));
    const lie = line.clone().multiplyScalar(-Math.sin(shape.arms)).addScaledVector(front, Math.cos(shape.arms));
    const reach = ARM * size * (1 - shape.elbows);
    // One hand over the other when they are stretched ahead, and as wide as the shoulders otherwise.
    const together = high * (1 - shape.open);
    for (const [side, way] of SIDES) {
      const out = lerp(half + 0.05 * size + Math.sin(spread) * reach, 0.035 * size, together);
      const at = middle.clone().addScaledVector(swing, reach * Math.cos(spread)).addScaledVector(across, way * out).addScaledVector(lie, (side === 'l' ? 0.02 : -0.01) * together * size);
      const fingers = swing.clone().multiplyScalar(Math.cos(spread)).addScaledVector(across, way * (Math.sin(spread) - 0.12 * together));
      poser.press(side, at, fingers, lie, 0.06, 1);
    }
  }
}

/** Longer falls give time for the arms to open: 0 off a low bank, 1 from about three metres up. */
const airy = (dive: Dive): number => smoothstep(0.85, 1.25, dive.seconds);

function gather(dive: Dive, s: number): Shape {
  if (dive.from === 'run') return { lean: lerp(0.2, DIVE.lean, s), fold: 0, arms: lerp(2.6, 1.0, s), open: 0, elbows: 0.12, back: 0.08, head: -0.25 };
  const low = Math.sin(clamp(s / 0.95, 0, 1) * Math.PI);
  return { lean: read(CROUCH.lean, s), fold: 0, arms: read(CROUCH.arms, s), open: 0.06, elbows: 0.03 + 0.06 * low, back: 0.32 * low, head: -0.5 * low - 0.1 };
}

function fly(dive: Dive, s: number, level: number): Shape {
  const wide = airy(dive);
  const lean = diveLean(dive, level);
  // Over the top the hips fold a little and open again. With more time the back arches instead.
  const fold = lerp(read([[0, 0.02], [0.42, 0.5], [0.86, 0.02], [1, 0]], s), read([[0, 0], [0.4, -0.2], [0.75, -0.1], [1, 0]], s), wide);
  const start = dive.from === 'air' ? 2.7 : dive.from === 'run' ? 1.0 : 1.2;
  return {
    lean,
    fold,
    arms: read([[0, start], [lerp(0.4, 0.3, wide), lerp(0.28, 0.75, wide)], [lerp(0.6, 0.62, wide), lerp(0.1, 0.55, wide)], [0.92, 0], [1, 0]], s),
    open: wide * read([[0, 0], [0.3, 1], [0.6, 1], [0.92, 0], [1, 0]], s),
    elbows: 0.12 * (1 - smoothstep(0, 0.35, s)),
    back: lerp(read([[0, 0], [0.42, 0.25], [0.86, 0.03], [1, 0.03]], s), read([[0, 0], [0.4, -0.3], [0.8, -0.05], [1, 0.03]], s), wide),
    // They watch where they are going, and tuck the head between the arms at the last.
    head: read([[0, -0.1], [0.4, -0.3], [0.68, -0.25], [0.93, 0.16], [1, 0.16]], s),
  };
}

function under(dive: Dive, s: number, level: number): Shape {
  // Lifting the hands and the chest is what brings them up again.
  const lifts = Math.sin(clamp((s - 0.05) / 0.75, 0, 1) * Math.PI);
  return { lean: diveLean(dive, level), fold: -0.1 * lifts, arms: 0, open: 0, elbows: 0, back: -0.22 * lifts, head: lerp(0.16, -0.25, smoothstep(0.1, 0.55, s)) };
}
