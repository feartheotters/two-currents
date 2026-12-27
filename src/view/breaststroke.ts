/* ================================================================== */
/*  The breaststroke. The library's swimming clip has good arms and    */
/*  legs but a stiff back, and its head never leaves the water. This   */
/*  takes its arms and legs, times them as a swimmer does (pull and    */
/*  breathe, kick, glide), and gives them a back that rises for air    */
/*  once in every stroke. It is made once, when the bodies load.       */
/* ================================================================== */

import * as THREE from 'three';
import { lerp, smoothstep } from '../sim/math';

export const BREASTSTROKE = 'Swim_Breaststroke';
/** Seconds for one stroke at full swimming speed. */
export const STROKE_SECONDS = 1.9;
/** When in the stroke the head clears the water, and when the kick closes. Shares of a stroke, from the end of the glide. */
export const SURFACES = 0.3;
export const KICKS = 0.64;
/** Where the water comes to on a swimmer, as a share of their hips' standing height. */
export const FLOAT_LINE = 1.394;

const SOURCE = 'Swim_Fwd_Loop';
const FRAMES = 48;

/** A smooth curve through points, which starts again where it ends. Points are share of the stroke, then value. */
type Curve = ReadonlyArray<readonly [number, number]>;

export function along(curve: Curve, share: number): number {
  const u = ((share % 1) + 1) % 1;
  const count = curve.length;
  const at = (i: number): [number, number] => {
    const turn = Math.floor(i / count);
    const [when, value] = curve[i - turn * count];
    return [when + turn, value];
  };
  let next = curve.findIndex(([when]) => when > u);
  if (next < 0) next = count;
  const [p0, p1, p2, p3] = [at(next - 2), at(next - 1), at(next), at(next + 1)];
  const span = p2[0] - p1[0];
  const t = (u - p1[0]) / span;
  // Level at every peak and dip, so nothing swings past the values written down.
  const lean = (a: [number, number], b: [number, number], c: [number, number]) => ((b[1] - a[1]) * (c[1] - b[1]) <= 0 ? 0 : (c[1] - a[1]) / (c[0] - a[0]));
  const [m1, m2] = [lean(p0, p1, p2) * span, lean(p1, p2, p3) * span];
  const [t2, t3] = [t * t, t * t * t];
  return p1[1] * (2 * t3 - 3 * t2 + 1) + m1 * (t3 - 2 * t2 + t) + p2[1] * (3 * t2 - 2 * t3) + m2 * (t3 - t2);
}

/** The back and head. Angles are how far each is turned up from the source's level glide, in radians. */
const HIPS_UP: Curve = [[0, -0.04], [0.22, 0.03], [0.42, 0.24], [0.62, 0.0], [0.76, -0.05]];
const BACK_UP: Curve = [[0, 0.0], [0.2, 0.08], [0.4, 0.53], [0.58, 0.04], [0.76, -0.04]];
const HEAD_UP: Curve = [[0, -0.38], [0.12, -0.25], [0.36, 0.34], [0.46, 0.26], [0.62, -0.4], [0.8, -0.45]];
/** Hips: height against the source, and the surge of each kick against the steady speed, in metres. */
const RISE: Curve = [[0, 0.19], [0.42, 0.08], [0.7, 0.17]];
/** The arms, turned up toward the surface: level in the glide, and low while they shoot forward. */
const ARMS_UP: Curve = [[0, 0.24], [0.16, 0.2], [0.34, 0.0], [0.5, -0.26], [0.66, 0.1], [0.8, 0.24]];
const SURGE: Curve = [[0.1, 0.03], [0.48, -0.07], [0.8, 0.07]];

/**
 * Which moment of the source the arms and legs show: share of the stroke, then share of the source clip.
 * In the source: arms are stretched at 0.47, wide at 0.68, under the chest at 1.05. Heels are up at 0.88, legs together from 1.25.
 */
type Timing = ReadonlyArray<readonly [number, number]>;
const ARMS: Timing = [[0, 0.47], [0.1, 0.5], [0.3, 0.655], [0.43, 1.08], [0.53, 1.22], [0.66, 1.38], [0.86, 1.42], [1, 1.47]];
/** Between these the arms go straight from one pose to the other. The source pulls on down to the hips, and a breaststroke does not. */
const CUT = [0.3, 0.43] as const;
const LEGS: Timing = [[0, 0.4], [0.28, 0.5], [0.48, 0.9], [0.55, 1.02], [0.68, 1.27], [1, 1.4]];

function timed(timing: Timing, share: number): number {
  const next = Math.max(1, timing.findIndex(([when]) => when >= share));
  const [[u0, s0], [u1, s1]] = [timing[next - 1], timing[next]];
  return lerp(s0, s1, (share - u0) / (u1 - u0));
}

/** How far the mouth is open for air, 0 to 1, at a share of the stroke. */
export function breathAt(share: number): number {
  return smoothstep(0.31, 0.38, share) * (1 - smoothstep(0.46, 0.54, share));
}

const ARM = /^(clavicle|upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)_/;
const LEG = /^(thigh|calf|foot|ball)_/;
/** A steady pose for the back: the source in its glide. */
const LEVEL = 0.45;

/** Makes the clip for the body the source clip belongs to. `scene` is posed to work it out, and put back as it was. */
export function makeBreaststroke(scene: THREE.Object3D, clips: Map<string, THREE.AnimationClip>): THREE.AnimationClip {
  const source = clips.get(SOURCE);
  if (!source) throw new Error(`The model has no ${SOURCE} clip`);
  const turns = source.tracks.filter((track) => track.name.endsWith('.quaternion')).map((track) => {
    const name = track.name.split('.')[0];
    const bone = scene.getObjectByName(name);
    if (!bone) throw new Error(`No bone called ${name}`);
    return { bone, name, track, read: track.InterpolantFactoryMethodLinear(new Float32Array(4)), was: bone.quaternion.clone(), values: [] as number[] };
  });
  const travel = source.tracks.find((track) => track.name === 'pelvis.position');
  const pelvis = scene.getObjectByName('pelvis');
  if (!travel || !pelvis?.parent) throw new Error(`${SOURCE} does not move the hips`);
  const stood = pelvis.position.clone();
  const level = new THREE.Vector3().fromArray(travel.InterpolantFactoryMethodLinear(new Float32Array(3)).evaluate(LEVEL * source.duration) as Float32Array);
  const times = Array.from({ length: FRAMES + 1 }, (_, i) => (i / FRAMES) * STROKE_SECONDS);
  const places: number[] = [];

  const sample = (one: (typeof turns)[number], share: number) => new THREE.Quaternion().fromArray(one.read.evaluate((share % 1) * source.duration) as Float32Array);
  const armAt = (one: (typeof turns)[number], share: number): THREE.Quaternion => {
    const [from, to] = CUT;
    if (share <= from || share >= to) return sample(one, timed(ARMS, share));
    return sample(one, timed(ARMS, from)).slerp(sample(one, timed(ARMS, to)), (share - from) / (to - from));
  };
  /** Turns a bone about the swimmer's own left, so that its far end comes up. */
  const parentTurn = new THREE.Quaternion();
  const lift = (name: string, angle: number) => {
    const bone = scene.getObjectByName(name);
    if (!bone?.parent) return;
    scene.updateMatrixWorld(true);
    bone.parent.getWorldQuaternion(parentTurn);
    const by = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -angle);
    bone.quaternion.premultiply(parentTurn.clone().invert().multiply(by).multiply(parentTurn));
  };

  for (let i = 0; i <= FRAMES; i += 1) {
    const share = i / FRAMES;
    for (const one of turns) {
      const pose = ARM.test(one.name) ? armAt(one, share) : sample(one, LEG.test(one.name) ? timed(LEGS, share) : LEVEL);
      one.bone.quaternion.copy(pose);
    }
    pelvis.position.copy(level);
    const back = along(BACK_UP, share);
    const head = along(HEAD_UP, share) - along(HIPS_UP, share) - back;
    lift('pelvis', along(HIPS_UP, share));
    for (const name of ['spine_01', 'spine_02', 'spine_03']) lift(name, back / 3);
    lift('neck_01', head * 0.4);
    lift('Head', head * 0.6);
    for (const name of ['upperarm_l', 'upperarm_r']) lift(name, along(ARMS_UP, share));
    scene.updateMatrixWorld(true);
    const at = pelvis.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, along(RISE, share), along(SURGE, share)));
    pelvis.parent.worldToLocal(at).toArray(places, i * 3);
    for (const { bone, values } of turns) bone.quaternion.toArray(values, i * 4);
  }

  turns.forEach(({ bone, was }) => bone.quaternion.copy(was));
  pelvis.position.copy(stood);
  scene.updateMatrixWorld(true);
  return new THREE.AnimationClip(BREASTSTROKE, STROKE_SECONDS, [
    new THREE.VectorKeyframeTrack('pelvis.position', times, places),
    ...turns.map(({ name, values }) => new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, times, values)),
  ]);
}
