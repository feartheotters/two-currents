/* ================================================================== */
/*  How the tapir and the giant eagle move. The tapir grazes, walks,   */
/*  trots and gallops, bucks under a rider, and swims with its snout   */
/*  up. The eagle stands with its wings along its sides, and opens     */
/*  them to beat and to glide. It has two sets of wings, folded and    */
/*  open, and shows one of them.                                       */
/* ================================================================== */

import * as THREE from 'three';
import type { AnimalDef } from '../data/species';
import { WINGS } from '../data/flight';
import { EAGLE, TAPIR } from '../data/steeds';
import { bankOf, beatRate, effortOf, slowest } from '../sim/flight';
import { liesAt } from '../sim/steeds';
import type { Mount } from '../sim/riding';
import { standingHeight } from '../sim/state';
import type { AnimalRecord } from '../sim/types';
import { reach, tip, type Rig, type Side } from './animals';
import type { Moment } from './fauna';
import { drift, glance, now_and_then, pawAt, smooth, type Gait } from './gait';
import { chance } from './geo';
import { landRoute } from './routes';

const { sin, cos, PI, min, max } = Math;
const { clamp, lerp, euclideanModulo } = THREE.MathUtils;

export interface SteedView {
  live(now: Moment): boolean;
  tended(animal: AnimalRecord, mount: Mount | null, now: Moment): boolean;
}

type At = { x: number; y: number; z: number; yaw: number };

/** How fast something goes, up and along, and how fast it turns, eased from where it was drawn last. */
export function pacer(): (at: At, time: number) => { dt: number; went: number; speed: number; rise: number; turned: number; gain: number } {
  const was = { x: 0, y: 0, z: 0, yaw: 0, time: -1 };
  let [speed, rise, turned, gain] = [0, 0, 0, 0];
  return (at, time) => {
    const step = time - was.time;
    const jumped = was.time < 0 || step > 0.5 || step < 0 || Math.hypot(at.x - was.x, at.z - was.z) > 6;
    const dt = clamp(step, 0.001, 0.1);
    const went = jumped ? 0 : Math.hypot(at.x - was.x, at.z - was.z);
    // The screen may draw more often than the animal moves.
    const ease = 1 - Math.exp(-dt * 8);
    const before = speed;
    speed += (jumped && was.time < 0 ? 0 : (jumped ? speed : went / dt) - speed) * ease;
    gain += ((speed - before) / dt - gain) * ease;
    rise += ((jumped ? 0 : (at.y - was.y) / dt) - rise) * ease;
    turned += ((jumped ? 0 : Math.atan2(sin(at.yaw - was.yaw), cos(at.yaw - was.yaw)) / dt) - turned) * ease;
    Object.assign(was, { x: at.x, y: at.y, z: at.z, yaw: at.yaw, time });
    return { dt, went, speed, rise, turned, gain };
  };
}

/* ------------------------------ The tapir -------------------------- */

const WALK: Gait = { down: 0.64, stride: 0.62, lift: 0.07, start: { hind_l: 0, fore_l: 0.25, hind_r: 0.5, fore_r: 0.75 } };
/** Opposite feet together. */
const TROT: Gait = { down: 0.46, stride: 0.84, lift: 0.13, start: { hind_l: 0, fore_l: 0.5, hind_r: 0.5, fore_r: 0 } };
const GALLOP: Gait = { down: 0.33, stride: 0.95, lift: 0.2, start: { hind_l: 0, hind_r: 0.1, fore_l: 0.45, fore_r: 0.56 } };
const AMBLE = 0.55;

export function tapir(rig: Rig, def: AnimalDef, seed: number): SteedView {
  const route = landRoute(def.x, def.z, def.range, seed, 1);
  const side = (name: string): Side => ({ y: rig.rest(name).y, z: rig.rest(name).z });
  const [arm, fore, hand] = ['arm_l', 'fore_l', 'hand_l'].map(side);
  const [thigh, shin, foot, toes] = ['thigh_l', 'shin_l', 'foot_l', 'toes_l'].map(side);
  const pace = pacer();
  let [phase, along, last, graze, wet, fast] = [0, seed * 7, 0, 0, 0, 0];

  const pose = (at: At, mount: Mount | null, alarmed: boolean, now: Moment): boolean => {
    const { time, level, person, call } = now;
    const { dt, went, speed, turned } = pace(at, time);
    const gait = speed > 5.6 ? GALLOP : speed > 1.6 ? TROT : WALK;
    phase += (went / gait.stride) * gait.down;
    const going = smooth(0.08, 0.5, speed);
    const deep = level - standingHeight(at.x, at.z) > TAPIR.floats + 0.02 && at.y < level;
    wet += ((deep ? 1 : 0) - wet) * min(1, dt * 5);
    fast += ((gait === GALLOP ? going : 0) - fast) * min(1, dt * 7);
    const steps = going * (1 - wet);
    // The back is lowest while the feet carry it, and highest just before they come down again.
    const trot = smooth(1, 2.6, speed) * (1 - fast);
    const rise = steps * (-(0.008 + 0.02 * trot) * (1 - fast) * cos(4 * PI * (phase - gait.down / 2)) + 0.045 * fast * cos(2 * PI * (phase - 0.95)));
    // It rolls a little toward the hind foot that bears it.
    const roll = 0.035 * steps * (1 - fast) * (1 - 0.5 * trot) * sin(2 * PI * phase);
    const [fx, fz] = [sin(at.yaw) * 0.6, cos(at.yaw) * 0.6];
    const slope = deep ? 0 : -Math.atan2(standingHeight(at.x + fx, at.z + fz) - standingHeight(at.x - fx, at.z - fz), 1.2);
    const rock = 0.075 * sin(phase * 2 * PI + 1) * fast;
    rig.root.position.set(at.x, at.y + rise, at.z);
    rig.root.rotation.set((mount ? mount.pitch : clamp(slope, -0.6, 0.6)) + rock * (mount ? 0.5 : 1) - wet * 0.1, at.yaw, (mount?.roll ?? 0) + roll);
    for (const tag of ['l', 'r'] as const) {
      const still = tag === 'l' ? 0.05 : -0.04;
      const paddle = time * 6 + (tag === 'l' ? 0 : PI);
      const step = (which: 'fore' | 'hind'): ReturnType<typeof pawAt> => pawAt(phase + gait.start[`${which}_${tag}`], gait);
      const [front, back] = [step('fore'), step('hind')];
      const swim = (by: number): Side => ({ y: 0.16 + 0.1 * sin(paddle + by), z: 0.2 * cos(paddle + by) });
      const mix = (own: Side, by: number, rest: number): Side => ({ y: lerp(own.y * going - rise, swim(by).y, wet), z: lerp(own.z * going + rest * (1 - going), swim(by).z, wet) });
      const [f, b] = [mix(front, 0, still), mix(back, 2, -still)];
      const bend = reach(arm, fore, hand, { y: hand.y + f.y, z: hand.z + f.z });
      rig.turn(`arm_${tag}`, bend.upper);
      rig.turn(`fore_${tag}`, bend.lower);
      rig.turn(`hand_${tag}`, -bend.upper - bend.lower + front.swing * 0.7 * going);
      const heel = (0.45 * back.push ** 2.2 - 0.04 + back.swing * 0.25) * going * (1 - wet);
      const shank = tip({ y: foot.y - toes.y, z: foot.z - toes.z }, heel);
      const leg = reach(thigh, shin, foot, { y: toes.y + b.y + shank.y, z: toes.z + b.z + shank.z });
      rig.turn(`thigh_${tag}`, leg.upper);
      rig.turn(`shin_${tag}`, leg.lower);
      rig.turn(`foot_${tag}`, heel - leg.upper - leg.lower);
      rig.turn(`toes_${tag}`, -heel + back.swing * 0.4 * going);
    }
    const seen = mount ? { yaw: 0, pitch: 0, keen: 0 } : glance(rig.root, 0.9, person, 14);
    // It feeds with its nose down until somebody is near.
    const feeding = !mount && !deep && going < 0.3 && seen.keen < 0.35 && now_and_then(time + seed * 9, 19, 14) > 0.5;
    graze += ((feeding ? 1 : 0) - graze) * min(1, dt * 1.8);
    const nod = 0.05 * sin(phase * 4 * PI) * going;
    const bendy = clamp(turned * 0.12, -0.3, 0.3);
    const breath = sin(time * 1.6 + seed) * 0.01;
    rig.turn('spine', breath - rock * 0.6, bendy * 0.4);
    rig.turn('chest', -breath + rock * 0.5, bendy * 0.5);
    rig.turn('neck', 0.72 * graze + nod - wet * 0.32 + fast * 0.12 + seen.pitch * 0.3 + (alarmed ? -0.12 : 0), bendy * 0.7 + seen.yaw * 0.4 + drift(time * 0.4, seed) * 0.12 * (1 - seen.keen) * (1 - going));
    rig.turn('head', 0.42 * graze - nod * 0.7 - wet * 0.22 - fast * 0.1 + seen.pitch * 0.4, seen.yaw * 0.5 + bendy * 0.3);
    // The snout is never still: it feels for leaves, and tastes the air when someone comes.
    rig.turn('snout', 0.14 * sin(time * 2.3 + seed) + 0.2 * graze * sin(time * 5) - 0.4 * seen.keen * now_and_then(time, 5, 1.6) - wet * 0.45, 0.16 * drift(time * 1.4, seed + 2));
    rig.turn('jaw', graze * 0.07 * (1 + sin(time * 7)));
    for (const [tag, sign] of [['l', 1], ['r', -1]] as const) {
      const flick = now_and_then(time + seed + (sign > 0 ? 0 : 2.1), 5.3, 0.35);
      rig.turn(`ear_${tag}`, 0.1 * sin(time * 0.8 + sign) - fast * 0.5, sign * (flick * 0.7 - seen.keen * 0.2), 0);
    }
    rig.turn('tail', 0.1, 0.3 * sin(time * 2.2) * (0.4 + going));
    rig.tell({ phase, going: steps, gallop: fast, rise, speed, turned });
    // Only a wild one has anything to say about being watched.
    if (!mount && euclideanModulo(time + seed * 13, 47) < dt) call('tapir_whistle', rig.root.position);
    return true;
  };
  return {
    live(now) {
      const step = clamp(now.time - last, 0, 0.1);
      last = now.time;
      const near = glance(rig.root, 0.9, now.person, 12).keen;
      // A few steps, then a long while with its nose in the leaves.
      along += step * AMBLE * smooth(0.55, 0.35, now_and_then(now.time + seed * 9, 19, 14)) * (1 - near);
      const { x, z, heading } = route.at(along);
      return pose({ x, y: max(standingHeight(x, z), now.level - TAPIR.floats), z, yaw: heading }, null, false, now);
    },
    tended: (animal, mount, now) => pose(mount ?? animal, mount, animal.mode === 'flee', now),
  };
}

/* ------------------------------ The eagle -------------------------- */

/** Below this its wings begin to let go of the air, and it beats them to stop itself. */
const WINGS_SLOW = slowest(WINGS.eagle);
/** How it leans when it stands by itself: upright, as they do. */
const UPRIGHT = -0.72;

export function eagle(rig: Rig, def: AnimalDef, seed: number): SteedView {
  const pace = pacer();
  const hip = rig.rest('thigh_l');
  /** How high the hips are over the middle of a body that leans this far. */
  const hips = (pitch: number): number => hip.y * cos(pitch) - hip.z * sin(pitch);
  const facing = chance(def.x * 0.37 + def.z) * PI * 2;
  let [open, beat, power, legs] = [0, 0, 0, 0];

  const pose = (at: At, mount: Mount | null, now: Moment): boolean => {
    const { time, level, person, call } = now;
    const { dt, speed, rise, turned, gain } = pace(at, time);
    const ground = standingHeight(at.x, at.z);
    const up = at.y > ground + EAGLE.stands + 0.12 || level - ground > 0.4;
    open = clamp(open + (up ? dt / 0.35 : -dt / 0.5), 0, 1);
    const spread = smooth(0, 1, open);
    const stoop = mount ? EAGLE.stoops : UPRIGHT;
    const air = Math.hypot(speed, rise);
    const flight = mount ? mount.pitch : liesAt(WINGS.eagle, air, rise);
    const pitch = lerp(stoop, flight, spread);
    // It stands on its feet however far it leans.
    const lift = (hips(EAGLE.stoops) - hips(pitch)) * (1 - spread);
    // Each beat lifts it a little, and it sinks between them.
    const heave = -0.09 * sin(beat - 1.1) * power * spread;
    rig.root.position.set(at.x, at.y + lift + heave, at.z);
    rig.root.rotation.set(pitch, at.yaw, (mount ? mount.roll : -bankOf(air, turned)) * spread);

    // It beats only as hard as the air asks: not at all on a long glide, a few strokes now and then to hold its height,
    // and without a pause to climb, to carry something, or to stop itself over the ground.
    const load = now.load;
    const slowing = smooth(WINGS_SLOW * 1.02, WINGS_SLOW * 0.7, air);
    const asks = effortOf(WINGS.eagle, air, rise, gain, turned, load);
    const bout = asks > 0.55 ? 1 : asks < 0.06 ? 0 : smooth(0, 0.16, asks / 0.6 - euclideanModulo((time + seed) / 6.2, 1)) * 0.85;
    power += (max(asks > 0.55 ? min(1, 0.55 + asks * 0.5) : bout * 0.8, slowing * 0.95) * spread - power) * min(1, dt * 3.5);
    beat += dt * 2 * PI * beatRate(WINGS.eagle, load) * (1 + 0.25 * slowing);
    const stroke = (lag: number): number => cos(beat - lag) * power;
    // Wide open on the way down, half closed on the way up. In a stoop they are drawn in, and the faster it goes the more.
    const lifting = max(0, sin(beat + PI)) * power;
    const drawn = clamp(smooth(16, 25, air) * 0.55 + smooth(-3, -9, rise) * 0.7, 0, 1) * (1 - slowing) * (1 - power * 0.7);
    const shut = 1 - spread;
    rig.turnPair('wing', 0.1 * stroke(-PI / 2) - 0.25 * slowing, drawn * 0.12 + lifting * 0.12 - slowing * 0.18 + shut * 0.9, 0.1 + 0.16 * slowing + drawn * 0.1 + 0.5 * stroke(0) + shut * 0.5);
    rig.turnPair('elbow', 0, drawn * 0.62 + lifting * 0.3 + shut * 0.7, 0.02 + 0.24 * stroke(0.7) - lifting * 0.22 - drawn * 0.06);
    rig.turnPair('tip', 0.12 * stroke(1.5), drawn * 0.72 + lifting * 0.34, 0.1 * (1 - drawn) + 0.34 * stroke(1.25) + 0.02 * sin(time * 9));
    for (const tag of ['l', 'r']) {
      rig.size(`wing_${tag}`, up || open > 0.35 ? lerp(0.35, 1, spread) : 0);
      rig.size(`fold_${tag}`, up || open > 0.35 ? 0 : 1);
    }
    rig.turnPair('fold', 0.015 * sin(time * 1.4), 0, now_and_then(time + seed * 3, 23, 1.2) * 0.14);

    const seen = mount ? { yaw: 0, pitch: 0, keen: 0 } : glance(rig.root, 0.8, person, 34);
    // An eagle looks at one thing, and then at another.
    const look = Math.floor(time / 2.6 + seed);
    const from = chance(look) - 0.5;
    const stare = lerp(chance(look - 1) - 0.5, from, smooth(0, 0.12, (time / 2.6 + seed) % 1)) * 1.7;
    const even = -pitch * (1 - 0.35 * spread);
    rig.turn('neck', even * 0.5 + seen.pitch * 0.3 * (1 - spread), (stare * (1 - seen.keen) * 0.4 + seen.yaw * 0.5) * (1 - spread * 0.7) + clamp(turned * 0.2, -0.3, 0.3) * spread);
    rig.turn('head', even * 0.45 + 0.1 * (1 - spread) + seen.pitch * 0.4 * (1 - spread), (stare * (1 - seen.keen) * 0.5 + seen.yaw * 0.55) * (1 - spread * 0.7));
    rig.turn('crest', -0.35 * seen.keen + 0.55 * spread + 0.05 * sin(time * 1.1));
    const screams = now_and_then(time + seed * 11, 58, 1.5);
    rig.turn('jaw', 0.4 * screams);
    if (!mount && euclideanModulo(time + seed * 11, 58) < dt) call('eagle_scream', rig.root.position);
    // The tail goes down and across the air to stop, and twists into a turn.
    rig.turn('tail', lerp(0.25, 0.04 + 0.62 * slowing + 0.07 * stroke(1) - clamp(rise * 0.02, -0.12, 0.1), spread), 0, clamp(turned * 0.35, -0.45, 0.45) * spread);
    rig.tell({ phase: beat / (2 * PI), going: power * spread, gallop: 0, rise: heave, speed, turned });
    // Under its tail while it flies. Straight down to stand, or to hold something. Swung out in front to take hold of it, or of the ground.
    const grasp = max(now.strikes, load > 1 ? 1 : 0);
    legs += (grasp - legs) * min(1, dt * 9);
    const nears = slowing * smooth(5, 1.5, at.y - ground - EAGLE.stands);
    const tuck = smooth(0.2, 1, open) * smooth(0.6, 2.2, at.y - ground - EAGLE.stands + 0.6) * (1 - legs) * (1 - nears);
    const thrown = (load > 1 ? 0 : 0.75 * now.strikes) + 0.55 * nears * spread;
    const gone = speed > 0.2 && !up ? sin(time * 9) * 0.3 : 0;
    for (const [tag, sign] of [['l', 1], ['r', -1]] as const) {
      rig.turn(`thigh_${tag}`, lerp(-pitch - thrown + gone * sign, 1.15 - pitch * 0.3, tuck));
      rig.turn(`shin_${tag}`, lerp(max(0, -gone * sign), 0.2, tuck));
      rig.turn(`foot_${tag}`, lerp(-gone * sign * 0.5 - thrown * 0.5 + (load > 1 ? 0.35 : 0), 0.5, tuck));
    }
    return true;
  };
  return {
    live: (now) => pose({ x: def.x, y: standingHeight(def.x, def.z) + EAGLE.stands, z: def.z, yaw: facing }, null, now),
    tended: (animal, mount, now) => pose(mount ?? animal, mount, now),
  };
}
