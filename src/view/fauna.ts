/* ================================================================== */
/*  The animals, alive. Botos roll up to breathe, otters travel in     */
/*  line, caimans float or lie in the sun, howlers sit in real trees   */
/*  and call at dawn, macaws flap and glide in pairs, morphos drift    */
/*  over the ridge, and a jaguar sleeps by day and walks from dusk.    */
/*  Left alone they are scenery, and move themselves. Once one is      */
/*  attacked, the sim says where it is and this only draws it.         */
/* ================================================================== */

import * as THREE from 'three';
import { ANIMALS, BASKING, ROOF_MACAWS, WILD_ANIMALS, type AnimalDef } from '../data/species';
import { CLOCK } from '../data/rules';
import type { Call, VoiceId } from '../data/sounds';
import type { Quarry } from '../data/weapons';
import type { Sighting } from '../sim/combat';
import { findBuilding } from '../sim/layout';
import { TALONS, WINGS } from '../data/flight';
import { bankOf, beatRate, effortOf, slowest } from '../sim/flight';
import { liesAt } from '../sim/steeds';
import { loadOf, preyAt } from '../sim/talons';
import { MORPHO as FOLLOWED } from '../data/wildlife';
import { riderOf } from '../sim/bonds';
import { mountOf, type Mount } from '../sim/riding';
import { playerAgent } from '../sim/state';
import { groundHeight } from '../sim/terrain';
import type { AnimalRecord, GameState } from '../sim/types';
import { waterLevelAt } from '../sim/water';
import { animalMaterial, reach, Rig, tip, type AnimalModel, type Side } from './animals';
import type { Assets } from './assets';
import type { Forest } from './forest';
import { chance } from './geo';
import { QUALITY, type Quality } from './quality';
import { Ripples } from './ripples';
import { HOUSE, MALOCA } from './roofShape';
import { drift, glance, now_and_then, pawAt, smooth, type Gait } from './gait';
import { eagle, pacer, tapir } from './steeds';
import { airRoute, landRoute, waterRoute, type Route } from './routes';
import { swap } from './shaderEdit';

export interface Fauna {
  rigs: ReadonlyArray<{ model: AnimalModel; rig: Rig }>;
  /** Sounds made since they were last taken. The sound engine empties this every frame. */
  calls: Call[];
  /** Rings on the water. The fish add theirs to the same set. */
  ripples: Ripples;
  /** The living, calm animals close enough to the player to be hunted, and where they are. */
  sightings(state: GameState): Sighting[];
  /** The body of an animal that is drawn and has someone on it. */
  steed(id: string): Rig | null;
  update(state: GameState, time: number, hour: number, eye: THREE.Vector3): void;
  /** Sets the birds on the shoulders under them. Call once people have been posed. */
  settle(shoulderOf: (id: string) => { at: THREE.Vector3; yaw: number } | null): void;
  setQuality(quality: Quality): void;
}

/** What an animal knows each frame. */
export interface Moment {
  time: number;
  hour: number;
  level: number;
  /** Where the player's head is, if there is a player. */
  person: THREE.Vector3 | null;
  /** The canoe the dolphins have come to, and the way it is heading. */
  escort: { x: number; z: number; heading: number } | null;
  ripples: Ripples;
  /** This animal after someone has attacked it, and the clock its times are in. Null while it is calm. */
  hunted: AnimalRecord | null;
  seconds: number;
  /** For an eagle: how many times its own weight it carries, and how near it is to closing its feet on something, 0 to 1. */
  load: number;
  strikes: number;
  /** Makes a sound where the animal is. */
  call(voice: VoiceId, at: THREE.Vector3): void;
}

interface Animal {
  id: string;
  model: AnimalModel;
  rig: Rig;
  /** Poses the animal. Returns false when it is out of sight for its own reasons. */
  live(now: Moment): boolean;
  /** Poses one that has to do with someone: a dolphin that is ridden, otters that lead, a macaw that comes to a hand. */
  tended?(animal: AnimalRecord, mount: Mount | null, now: Moment): boolean;
  /** Its voice carries further than it can be seen, so it lives on out of sight. */
  carries: boolean;
}

/** What an animal does while someone has to do with it. */
const TENDED: ReadonlySet<AnimalRecord['mode']> = new Set(['carry', 'come', 'stay', 'leave', 'lead', 'perch']);
/** These run or fly from someone the way they do everything else. */
const STEEDS: ReadonlySet<AnimalModel> = new Set(['tapir', 'eagle']);

/** Beyond this the haze hides them, so they are neither moved nor drawn. */
const SEEN = 150;
/** Metres past which even the loudest are not heard. */
const EARSHOT = 600;
/** Close enough to the player to be shot at. */
const HUNTED = 48;

const { sin, cos, PI, max, min } = Math;

/** Tells you the moment something begins, once each time. */
const onset = (): ((on: boolean) => boolean) => {
  let was = false;
  return (on) => {
    const began = on && !was;
    was = on;
    return began;
  };
};
/** Seconds into a cycle that repeats `every` seconds. */
const into = (t: number, every: number): number => THREE.MathUtils.euclideanModulo(t, every);

/* ----------------------------- When hunted ------------------------- */

/** Up and back once, `length` seconds long, from the moment something happened. */
const since = (now: number, at: number, length: number): number => (now < at || now > at + length ? 0 : sin(((now - at) / length) * PI));

/** How far each lies above where the sim puts it, and how far over it has rolled. */
const DEAD: Record<AnimalModel, { lift: number; roll: number }> = {
  jaguar: { lift: 0.19, roll: 1.5 },
  caiman: { lift: 0.06, roll: 2.9 },
  howler: { lift: 0.16, roll: 1.45 },
  otter: { lift: 0.08, roll: 2.6 },
  boto: { lift: 0.0, roll: 1.9 },
  tapir: { lift: 0.3, roll: 1.5 },
  eagle: { lift: 0.4, roll: 2.7 },
  macaw: { lift: 0.07, roll: 2.7 },
  macaw_perched: { lift: 0.07, roll: 2.7 },
};

function lifeless(model: AnimalModel, rig: Rig, animal: AnimalRecord, seconds: number): boolean {
  const { lift, roll } = DEAD[model];
  const over = smooth(0, 0.7, seconds - animal.since);
  rig.root.position.set(animal.x, animal.y + lift * over, animal.z);
  rig.root.rotation.set(0, animal.yaw, roll * over);
  // Wings on some, legs on others, neither on a dolphin.
  const bones = new Set(rig.boneNames());
  const limp = (name: string, x: number, y = 0, z = 0) => bones.has(name) && rig.turn(name, x * over, y * over, z * over);
  // Heads hang toward the ground, whichever way up the body is.
  const hang = cos(roll);
  limp('neck', 0.3 * hang, 0.2);
  limp('head', 0.25 * hang, 0.1);
  limp('jaw', 0.25);
  limp('tail1', 0.15, 0.2);
  limp('tail2', 0.1, 0.2);
  for (const tag of ['l', 'r'] as const) {
    const side = tag === 'l' ? 1 : -1;
    limp(`arm_${tag}`, -0.35 - 0.2 * side);
    limp(`fore_${tag}`, 0.3);
    limp(`thigh_${tag}`, 0.35 - 0.2 * side);
    limp(`shin_${tag}`, 0.2);
    limp(`wing_${tag}`, 0, 0.5 * side, 0.3 * side);
    limp(`elbow_${tag}`, 0, 0, -0.5 * side);
  }
  return true;
}

/** Swimming for its life, along the bottom. */
function bolt(model: 'otter' | 'boto', rig: Rig, animal: AnimalRecord, time: number): boolean {
  rig.root.position.set(animal.x, animal.y, animal.z);
  rig.root.rotation.set(0.15, animal.yaw, 0);
  const beat = (lag: number) => sin(time * 13 - lag);
  if (model === 'boto') {
    rig.turn('spine', beat(0) * 0.1);
    rig.turn('tail1', beat(0.7) * 0.2);
    rig.turn('tail2', beat(1.4) * 0.28);
    rig.turn('fluke', beat(2.2) * 0.45);
  } else {
    rig.turn('spine', beat(0) * 0.16);
    rig.turn('hips', beat(0.9) * 0.2);
    ['tail1', 'tail2', 'tail3'].forEach((name, i) => rig.turn(name, beat(1.8 + i * 0.8) * 0.3));
  }
  return true;
}

/** Up on its legs or swimming hard, tail lashing, and a snap of the jaws when it bites. */
function lunging(rig: Rig, animal: AnimalRecord, now: Moment): boolean {
  const { time, seconds, level } = now;
  const bite = since(seconds, animal.biteAt, 0.55);
  const afloat = level - groundHeight(animal.x, animal.z) > 0.3;
  const [fx, fz] = [sin(animal.yaw), cos(animal.yaw)];
  const lunge = bite * 0.2;
  rig.root.position.set(animal.x + fx * lunge, animal.y + (afloat ? 0 : 0.07) + bite * 0.12, animal.z + fz * lunge);
  const slope = afloat ? 0 : -Math.atan2(groundHeight(animal.x + fx, animal.z + fz) - groundHeight(animal.x - fx, animal.z - fz), 2);
  rig.root.rotation.set(slope - bite * 0.18, animal.yaw + 0.07 * sin(time * 9), 0);
  const lash = (lag: number, size: number) => sin(time * 9 - lag) * size;
  rig.turn('hips', 0, lash(0.6, 0.14));
  rig.turn('tail1', 0, lash(1.3, 0.22));
  rig.turn('tail2', 0, lash(2.0, 0.3));
  rig.turn('tail3', 0, lash(2.7, 0.36));
  rig.turn('tail4', 0, lash(3.4, 0.4));
  rig.turn('neck', -bite * 0.2, lash(0, -0.08));
  rig.turn('head', -0.12 - bite * 0.25);
  // Open on the way in, shut at the end of it.
  rig.turn('jaw', 0.25 + 0.55 * bite);
  for (const tag of ['l', 'r'] as const) {
    const step = sin(time * 9 + (tag === 'l' ? 0 : PI));
    rig.turn(`arm_${tag}`, afloat ? 0.5 : step * 0.5, 0, 0);
    rig.turn(`thigh_${tag}`, afloat ? 0.5 : -step * 0.5, 0, 0);
  }
  return true;
}

/** A caiman before it strikes: sliding in with only its eyes out, or up on the bank with its jaws wide. Or it has a fish to deal with. */
function menacing(rig: Rig, animal: AnimalRecord, now: Moment): boolean {
  const { time, level, seconds, ripples } = now;
  const eating = animal.mode === 'feed' ? smooth(0, 0.4, seconds - animal.since) : 0;
  const chew = eating * max(0, sin(time * 9)) * smooth(-0.3, 0.4, sin(time * 1.7));
  const ground = groundHeight(animal.x, animal.z);
  if (level - ground > 0.3) {
    floating(rig, animal.x, animal.z, animal.yaw, time, level, 1, 0.9);
    rig.root.rotation.x -= eating * 0.12;
    rig.turn('head', -eating * 0.25, 0, 0);
    rig.turn('jaw', eating * 0.1 + chew * 0.4);
    if (into(time, 0.7) < 0.03) ripples.add(animal.x + sin(animal.yaw) * 0.9, animal.z + cos(animal.yaw) * 0.9, time, 1.3, 2);
    return true;
  }
  const [fx, fz] = [sin(animal.yaw), cos(animal.yaw)];
  const slope = -Math.atan2(groundHeight(animal.x + fx, animal.z + fz) - groundHeight(animal.x - fx, animal.z - fz), 2);
  rig.root.position.set(animal.x, ground + 0.22, animal.z);
  rig.root.rotation.set(slope - 0.06, animal.yaw, 0);
  const lash = (lag: number, size: number) => sin(time * 3.2 - lag) * size;
  rig.turn('neck', -0.16);
  rig.turn('head', -0.26 * (1 - eating));
  rig.turn('jaw', eating > 0 ? 0.1 + chew * 0.4 : 0.62 + 0.03 * sin(time * 5));
  rig.turn('hips', 0, lash(0.4, 0.06));
  ['tail1', 'tail2', 'tail3', 'tail4'].forEach((name, i) => rig.turn(name, 0, lash(1 + i * 0.7, 0.14 + i * 0.07)));
  rig.turnPair('arm', 0, 0.25, 0.12);
  rig.turnPair('fore', 0, 0.2);
  rig.turnPair('thigh', 0, 0.3, 0.12);
  rig.turnPair('shin', 0, 0.2);
  return true;
}

/** A macaw's wings, tail and body, from how it goes. They beat without a pause: shallow and quick along the way, deep to climb, and deep and slow to stop. */
function wingbeat(rig: Rig, beat: number, { air, rise, turned, effort }: { air: number; rise: number; turned: number; effort: number }): void {
  const slowing = smooth(MACAW_SLOW * 0.95, MACAW_SLOW * 0.55, air);
  const deep = THREE.MathUtils.clamp(0.42 + effort * 0.5 + slowing * 0.3, 0.3, 1);
  const flap = sin(beat);
  const fold = max(0, cos(beat)) * deep;
  rig.root.rotation.x = liesAt(WINGS.macaw, air, rise);
  rig.root.rotation.z = -bankOf(air, turned);
  rig.turnPair('wing', -0.2 * slowing, fold * 0.3 - slowing * 0.12, 0.1 + 0.12 * slowing + 0.72 * deep * flap);
  rig.turnPair('elbow', 0, -fold * 0.28, -fold * 0.62 + deep * 0.14 * sin(beat - 0.7));
  rig.turnPair('tip', 0, fold * 0.7, 0.06 + deep * 0.42 * sin(beat - 1.2));
  rig.turn('tail', 0.04 + 0.05 * flap * deep + 0.5 * slowing, THREE.MathUtils.clamp(turned * 0.25, -0.3, 0.3));
  rig.turn('neck', 0.04 - rig.root.rotation.x * 0.5, THREE.MathUtils.clamp(turned * 0.2, -0.3, 0.3));
}

/** Wherever the sim has it: on its way to someone, home, or away from whoever shot at it. */
const winged = new WeakMap<Rig, { pace: ReturnType<typeof pacer>; beat: number }>();
function onTheWing(rig: Rig, animal: AnimalRecord, time: number): boolean {
  let own = winged.get(rig);
  if (!own) winged.set(rig, (own = { pace: pacer(), beat: 0 }));
  const { dt, speed, rise, turned, gain } = own.pace(animal, time);
  own.beat += dt * 2 * PI * beatRate(WINGS.macaw);
  const air = Math.hypot(speed, rise);
  rig.root.position.set(animal.x, animal.y - sin(own.beat) * 0.03, animal.z);
  rig.root.rotation.set(0, animal.yaw, 0);
  wingbeat(rig, own.beat, { air, rise, turned, effort: effortOf(WINGS.macaw, air, rise, gain, turned) });
  return true;
}

/** Held by the back in an eagle's feet, or on the way down from them, legs going. */
function dangling(model: AnimalModel, rig: Rig, animal: AnimalRecord, time: number): boolean {
  const falls = animal.mode === 'falling';
  const fight = falls ? 15 : 8 + 3 * sin(time * 0.9);
  const swing = sin(time * 2.1);
  // A cat comes down on its feet. The rest turn over as they will.
  const over = falls && animal.fall && model !== 'jaguar' ? (animal.fall.top - animal.y) * 0.12 : 0;
  rig.root.position.set(animal.x, animal.y, animal.z);
  rig.root.rotation.set(0.22 + 0.1 * swing + over, animal.yaw + 0.12 * sin(time * 1.3), 0.1 * sin(time * 1.7));
  const bones = new Set(rig.boneNames());
  const turn = (name: string, x: number, y = 0, z = 0) => bones.has(name) && rig.turn(name, x, y, z);
  for (const [tag, sign] of [['l', 1], ['r', -1]] as const) {
    const kick = sin(time * fight * 0.9 + (sign > 0 ? 0 : 2.4));
    turn(`arm_${tag}`, -0.25 + 0.4 * kick, 0, 0.12 * sign);
    turn(`fore_${tag}`, 0.35 - 0.3 * kick);
    turn(`hand_${tag}`, 0.35);
    turn(`thigh_${tag}`, 0.4 - 0.4 * sin(time * fight * 0.9 + (sign > 0 ? 1.2 : 3.9)), 0, 0.1 * sign);
    turn(`shin_${tag}`, 0.2 + 0.3 * kick);
    turn(`foot_${tag}`, 0.35);
  }
  turn('neck', -0.2 + 0.15 * sin(time * 3.1), 0.3 * sin(time * 2.3));
  turn('head', -0.1, 0.25 * sin(time * 2.9 + 1));
  turn('jaw', 0.18 + 0.16 * sin(time * 6));
  turn('spine', 0.06 * swing, 0.1 * sin(time * 4));
  turn('hips', 0.18, 0.14 * sin(time * 4 - 0.8));
  ['tail1', 'tail2', 'tail3', 'tail4'].forEach((name, i) => turn(name, 0.16, sin(time * (falls ? 12 : 5) - i * 0.8) * (0.2 + i * 0.05)));
  return true;
}

/** An otter humping over dry land, or a howler out of its tree, on all fours. */
function scurrying(model: AnimalModel, rig: Rig, animal: AnimalRecord, time: number): boolean {
  const beat = time * 13;
  const [fx, fz] = [sin(animal.yaw) * 0.4, cos(animal.yaw) * 0.4];
  const slope = -Math.atan2(groundHeight(animal.x + fx, animal.z + fz) - groundHeight(animal.x - fx, animal.z - fz), 0.8);
  const otters = model === 'otter';
  rig.root.position.set(animal.x, animal.y + (otters ? 0.13 : 0.3) + 0.06 * max(0, sin(beat)), animal.z);
  rig.root.rotation.set(slope + 0.12 * sin(beat + 1), animal.yaw, 0);
  const bones = new Set(rig.boneNames());
  const turn = (name: string, x: number, y = 0) => bones.has(name) && rig.turn(name, x, y);
  turn('spine', 0.2 * sin(beat));
  turn('hips', -0.22 * sin(beat));
  turn('neck', -0.25 + 0.1 * sin(beat));
  for (const [tag, lag] of [['l', 0], ['r', 0.5]] as const) {
    turn(`arm_${tag}`, 0.55 * sin(beat - lag));
    turn(`thigh_${tag}`, -0.55 * sin(beat - lag));
  }
  ['tail1', 'tail2', 'tail3'].forEach((name, i) => turn(name, -0.12 + 0.12 * sin(beat - i * 0.7)));
  return true;
}

/** What is in the eagle's feet, and how near they are to closing on something. */
function feetOf(state: GameState, id: string): { load: number; strikes: number } {
  const talons = state.talons[id];
  const eagle = state.combat.animals[id];
  if (!talons || !eagle) return { load: 1, strikes: 0 };
  if (talons.holds) return { load: loadOf(state, talons.holds), strikes: 1 };
  const prey = talons.aim ? preyAt(state, talons.aim) : null;
  if (!prey) return { load: 1, strikes: 0 };
  const away = Math.hypot(prey.x - eagle.x, prey.z - eagle.z, prey.y + TALONS.reach - eagle.y);
  return { load: 1, strikes: smooth(TALONS.strikes * TALONS.reaches * 1.5, TALONS.strikes * TALONS.reaches * 0.4, away) };
}

/** Draws an attacked animal. The jaguar has its own way of running, so it is not here. */
function drawHunted(model: AnimalModel, rig: Rig, animal: AnimalRecord, now: Moment, live: (now: Moment) => boolean): boolean {
  if (animal.mode === 'gone') return false;
  if (animal.mode === 'down') return lifeless(model, rig, animal, now.seconds);
  if (animal.mode === 'held' || animal.mode === 'falling') return dangling(model, rig, animal, now.time);
  if (animal.mode === 'scurry') return scurrying(model, rig, animal, now.time);
  if (model === 'jaguar') return live(now);
  if (model === 'caiman') return animal.mode === 'stalk' || animal.mode === 'feed' ? menacing(rig, animal, now) : lunging(rig, animal, now);
  if (model === 'macaw') return onTheWing(rig, animal, now.time);
  if (model === 'macaw_perched') {
    rig.root.position.set(animal.x, animal.y, animal.z);
    rig.root.rotation.set(0, animal.yaw, 0.25 * sin(now.time * 19));
    return true;
  }
  return model === 'otter' || model === 'boto' ? bolt(model, rig, animal, now.time) : live(now);
}

/* ------------------------------- Boto ------------------------------ */

/** Where the dolphins swim beside a canoe: metres to the right of it, and ahead. Two close, two behind. */
const BESIDE = [[2.3, 1.6], [-2.7, -0.8], [3.6, -4.2], [-3.4, -5.4]];

function boto(rig: Rig, route: Route, seed: number, place: number): Animal['live'] {
  const every = 8.5 + chance(seed) * 4;
  let above = false;
  // 0 on its own round of the river, 1 alongside the canoe.
  let beside = 0;
  let last = 0;
  const at = { x: 0, z: 0, heading: 0, turn: 0 };
  return ({ time, level, ripples, call, escort }) => {
    const own = route.at(time * 1.25 + seed * 31);
    const slot = BESIDE[place];
    const step = THREE.MathUtils.clamp(time - last, 0, 0.1);
    last = time;
    beside = THREE.MathUtils.clamp(beside + (escort && slot ? step / 5 : -step / 7), 0, 1);
    Object.assign(at, own);
    if (beside > 0 && escort && slot) {
      const [c, s] = [cos(escort.heading), sin(escort.heading)];
      const weave = sin(time * 0.7 + seed) * 0.5;
      const k = smooth(0, 1, beside);
      at.x = THREE.MathUtils.lerp(own.x, escort.x + c * (slot[0] + weave) + s * slot[1], k);
      at.z = THREE.MathUtils.lerp(own.z, escort.z - s * (slot[0] + weave) + c * slot[1], k);
      at.heading = own.heading + Math.atan2(sin(escort.heading - own.heading), cos(escort.heading - own.heading)) * k;
      at.turn = own.turn * (1 - k);
    }
    // On the way over it stays under: a dolphin crossing the river does not do it in the air.
    const there = beside === 0 || beside === 1;
    // Up for a breath: snout, melon and back in one slow roll.
    const u = THREE.MathUtils.euclideanModulo(time + seed * 5.3, every) / 3.4;
    const roll = u < 1 && there ? smooth(0, 0.42, u) * smooth(1, 0.55, u) : 0;
    // Nose up as the beak breaks the surface, over the top, then nose down so the back follows.
    const pitch = u < 1 ? THREE.MathUtils.lerp(-0.34, 0.5, smooth(0.34, 0.86, u)) * smooth(0, 0.16, u) * smooth(1, 0.86, u) : 0;
    rig.root.position.set(at.x, level - 1.0 + roll * 1.02, at.z);
    rig.root.rotation.set(pitch, at.heading, -at.turn * 1.2);
    const beat = sin(time * 5.2 + seed);
    const arch = roll * 0.24 * smooth(0.25, 0.6, u);
    rig.turn('neck', arch * 0.9 - 0.12 * roll * smooth(0.55, 0.3, u) - 0.02 * beat);
    rig.turn('spine', -arch + beat * 0.03, at.turn * 0.5);
    rig.turn('tail1', -arch + sin(time * 5.2 + seed - 0.7) * 0.09, at.turn * 0.6);
    rig.turn('tail2', -arch + sin(time * 5.2 + seed - 1.4) * 0.15, at.turn * 0.5);
    rig.turn('fluke', sin(time * 5.2 + seed - 2.2) * 0.3);
    rig.turnPair('fin', 0.15 * beat, -0.2, -0.25 - 0.1 * sin(time * 0.8));
    const out = roll > 0.72;
    if (out !== above) {
      call(out ? 'boto_blow' : 'boto_dive', rig.root.position);
      ripples.add(at.x + sin(at.heading) * (out ? 0.7 : -0.6), at.z + cos(at.heading) * (out ? 0.7 : -0.6), time, 2.4, 3.4);
    }
    above = out;
    return true;
  };
}

/** A dolphin that has to do with someone: under them, or on its way to them, or about them. The sim says where it is. */
function tended(rig: Rig, seed: number): (animal: AnimalRecord, mount: Mount | null, now: Moment) => boolean {
  const was = { x: 0, y: 0, z: 0, yaw: 0, time: -1 };
  let [speed, pitch, roll, stroke, wake] = [0, 0, 0, 0, 0];
  let [out, high] = [false, false];
  let blew = -99;
  return (animal, mount, { time, level, ripples, call }) => {
    const at = mount ?? animal;
    const step = time - was.time;
    const fresh = was.time < 0 || step > 0.5 || step < 0 || Math.hypot(at.x - was.x, at.z - was.z) > 4;
    if (fresh) Object.assign(was, { x: at.x, y: at.y, z: at.z, yaw: at.yaw });
    const dt = THREE.MathUtils.clamp(step, 0.001, 0.1);
    const ease = 1 - Math.exp(-dt * 7);
    const turned = Math.atan2(sin(at.yaw - was.yaw), cos(at.yaw - was.yaw)) / dt;
    const gone = Math.hypot(at.x - was.x, at.z - was.z) / dt;
    if (!fresh) speed += (gone - speed) * ease;
    // Waiting, it comes up for air every few seconds.
    const breath = mount || animal.y < level - 0.5 ? 0 : now_and_then(time + seed * 5, 6.5, 1.8);
    pitch += ((mount ? mount.pitch : -Math.atan2((at.y - was.y) / dt, max(1.5, speed)) * 0.7) - pitch) * (mount ? 1 : ease);
    roll += ((mount ? mount.roll : THREE.MathUtils.clamp(-turned * 0.2, -0.5, 0.5)) - roll) * (mount ? 1 : ease);
    Object.assign(was, { x: at.x, y: at.y, z: at.z, yaw: at.yaw, time });
    const y = at.y + breath * 0.2;
    rig.root.position.set(at.x, y, at.z);
    rig.root.rotation.set(pitch - breath * 0.12, at.yaw, roll);
    stroke += dt * (2.6 + speed * 1.35);
    const beat = (lag: number): number => sin(stroke - lag);
    const effort = 0.5 + min(1, speed / 6) * 0.6;
    const bend = THREE.MathUtils.clamp(turned * 0.07, -0.28, 0.28);
    rig.turn('neck', -0.02 * beat(0) - breath * 0.12, bend);
    rig.turn('spine', beat(0) * 0.03 * effort, -bend * 0.4);
    rig.turn('tail1', beat(0.7) * 0.1 * effort, -bend * 0.7);
    rig.turn('tail2', beat(1.4) * 0.17 * effort, -bend * 0.7);
    rig.turn('fluke', beat(2.2) * 0.34 * effort);
    rig.turnPair('fin', 0.12 * beat(0.5), -0.2, -0.25 - 0.1 * sin(time * 0.8));
    rig.tell({ phase: stroke / (Math.PI * 2), going: effort, gallop: 0, rise: 0, speed, turned });
    const [fx, fz] = [sin(at.yaw), cos(at.yaw)];
    const above = y > level - 0.42;
    if (above !== out && !fresh) {
      call(above ? 'boto_blow' : 'boto_dive', rig.root.position);
      ripples.add(at.x + fx * (above ? 0.7 : -0.5), at.z + fz * (above ? 0.7 : -0.5), time, 2.6, 3);
    }
    out = above;
    // Clear of the water, and back into it with a crash.
    const flying = y > level + 0.3;
    if (flying !== high && !fresh) {
      call('boto_dive', rig.root.position);
      for (const side of [-0.6, 0, 0.6]) ripples.add(at.x + fz * side, at.z - fx * side, time, flying ? 2 : 3.2, 2.8);
    }
    high = flying;
    wake += dt * min(speed, 8);
    if (above && !flying && wake > 1.5) {
      wake = 0;
      ripples.add(at.x - fx * 0.5, at.z - fz * 0.5, time, 1 + speed * 0.16, 1.9);
    }
    if (breath > 0.9 && time - blew > 3) {
      blew = time;
      call('boto_blow', rig.root.position);
    }
    return true;
  };
}

/* ------------------------------ Otters ----------------------------- */

function otter(rig: Rig, route: Route, place: number): Animal['live'] {
  let last = 0;
  const [snorts, cries] = [onset(), onset()];
  return ({ time, level, ripples, call }) => {
    // One family, nose to tail. A dive passes down the line.
    const at = route.at(time * 0.95 - place * 1.75);
    const t = time - place * 1.6;
    const dive = now_and_then(t, 15, 3.6);
    const peer = now_and_then(t + 7, 21, 3.2) * (1 - dive);
    if (snorts(place === 1 && peer > 0.3)) call('otter_snort', rig.root.position);
    if (cries(place === 0 && dive < 0.1 && into(time, 26) < 1)) call('otter_call', rig.root.position);
    const wave = (lag: number) => sin(time * 4.4 - lag - place);
    rig.root.position.set(at.x, level - 0.035 - dive * 0.75 + wave(0) * 0.014, at.z);
    rig.root.rotation.set(0.5 * now_and_then(t, 15, 1.7) - 0.35 * now_and_then(t - 2.2, 15, 1.4) - 0.04 - peer * 0.3, at.heading + 0.05 * sin(time * 2.2 - place), -at.turn * 0.8);
    rig.turn('neck', -0.12 - peer * 0.45 + wave(-0.6) * 0.03, at.turn * 0.8);
    rig.turn('head', 0.1 + peer * 0.5, at.turn * 0.6 + peer * drift(time * 1.4, place) * 0.8);
    rig.turn('spine', wave(0.9) * 0.10, -at.turn * 0.5);
    rig.turn('hips', wave(1.8) * 0.13 + peer * 0.25, -at.turn * 0.5);
    rig.turn('tail1', wave(2.6) * 0.17, -at.turn * 0.5);
    rig.turn('tail2', wave(3.4) * 0.22);
    rig.turn('tail3', wave(4.2) * 0.26);
    rig.turn('arm_l', sin(time * 6 + place) * 0.35, 0.2);
    rig.turn('arm_r', -sin(time * 6 + place) * 0.35, -0.2);
    rig.turn('thigh_l', -sin(time * 6 + place) * 0.4);
    rig.turn('thigh_r', sin(time * 6 + place) * 0.4);
    if (dive < 0.3 && time - last > 0.55) {
      last = time;
      ripples.add(at.x + sin(at.heading) * 0.35, at.z + cos(at.heading) * 0.35, time, 0.95, 1.9);
    }
    return true;
  };
}

/** Otters with someone behind them. They swim, stop to look back, play over the shoal, and dive away. The sim says where they are. */
function guiding(rig: Rig, place: number): NonNullable<Animal['tended']> {
  const was = { x: 0, z: 0, yaw: 0, time: -1 };
  let [speed, stroke, last, turn] = [0, 0, 0, 0];
  const cries = onset();
  return (animal, _mount, { time, level, person, ripples, call }) => {
    const step = time - was.time;
    const fresh = was.time < 0 || step > 0.5 || step <= 0;
    const dt = THREE.MathUtils.clamp(step, 0.001, 0.1);
    const ease = 1 - Math.exp(-dt * 5);
    if (!fresh) {
      speed += (min(8, Math.hypot(animal.x - was.x, animal.z - was.z) / dt) - speed) * ease;
      turn += (THREE.MathUtils.clamp(Math.atan2(sin(animal.yaw - was.yaw), cos(animal.yaw - was.yaw)) / dt, -2.5, 2.5) - turn) * ease;
    }
    Object.assign(was, { x: animal.x, z: animal.z, yaw: animal.yaw, time });
    stroke += dt * (3 + speed * 1.8);
    // Stopped, it rises to look back. Over the shoal it tumbles after fish.
    const playing = animal.mode === 'stay';
    const peer = playing ? now_and_then(time + place * 2.3, 7, 2.4) : smooth(0.9, 0.2, speed);
    const dive = playing ? now_and_then(time + place * 2.3 + 3.5, 7, 2.6) : 0;
    const wave = (lag: number) => sin(stroke - lag - place);
    const look = glance(rig.root, 0.2, person, 40);
    rig.root.position.set(animal.x, animal.y - dive * 0.7 - peer * 0.04 + wave(0) * 0.014, animal.z);
    rig.root.rotation.set(-0.04 - peer * 0.26 + dive * 0.4, animal.yaw, -turn * 0.2);
    rig.turn('neck', -0.12 - peer * 0.4, turn * 0.15 + look.yaw * 0.3 * peer);
    rig.turn('head', 0.1 + peer * 0.65, turn * 0.1 + look.yaw * 0.6 * peer);
    rig.turn('spine', wave(0.9) * 0.1 + peer * 0.2, -turn * 0.12);
    rig.turn('hips', wave(1.8) * 0.13 + peer * 0.3, -turn * 0.12);
    ['tail1', 'tail2', 'tail3'].forEach((name, i) => rig.turn(name, wave(2.6 + i * 0.8) * (0.17 + i * 0.045)));
    for (const [tag, way] of [['l', 1], ['r', -1]] as const) {
      rig.turn(`arm_${tag}`, way * sin(stroke * 1.4 + place) * 0.35, way * 0.2);
      rig.turn(`thigh_${tag}`, -way * sin(stroke * 1.4 + place) * 0.4);
    }
    if (cries(into(time + place * 2, 9) < 0.5)) call(place % 2 ? 'otter_snort' : 'otter_call', rig.root.position);
    if (dive < 0.3 && animal.y > level - 0.3 && time - last > 0.5) {
      last = time;
      ripples.add(animal.x + sin(animal.yaw) * 0.35, animal.z + cos(animal.yaw) * 0.35, time, 0.95 + speed * 0.12, 1.9);
    }
    return true;
  };
}

/* ------------------------------ Caimans ---------------------------- */

function floating(rig: Rig, x: number, z: number, heading: number, time: number, level: number, seed: number, effort: number): void {
  const sink = 0.02 + 0.03 * smooth(-0.2, 0.6, drift(time * 0.21, seed));
  rig.root.position.set(x, level - 0.03 - sink, z);
  rig.root.rotation.set(-0.02, heading, 0.015 * sin(time * 0.6 + seed));
  const sweep = (lag: number, size: number) => sin(time * (0.7 + effort) - lag + seed) * size * (0.35 + effort);
  rig.turn('hips', 0, sweep(0.4, 0.06));
  rig.turn('tail1', 0, sweep(1.0, 0.16));
  rig.turn('tail2', 0, sweep(1.8, 0.24));
  rig.turn('tail3', 0, sweep(2.6, 0.30));
  rig.turn('tail4', 0, sweep(3.4, 0.34));
  rig.turn('neck', 0, drift(time * 0.17, seed + 4) * 0.12);
  rig.turn('head', 0, 0);
  rig.turn('jaw', 0);
  // Legs trail along the body.
  rig.turnPair('arm', 0, 1.0, -0.1);
  rig.turnPair('fore', 0, 0.5);
  rig.turnPair('thigh', 0, 0.9, -0.1);
  rig.turnPair('shin', 0, 0.5);
}

function caiman(rig: Rig, def: AnimalDef, index: number): Animal['live'] {
  const seed = index * 2.7 + def.x;
  const routes = new Map<number, Route | null>();
  return ({ time, level }) => {
    // The flooded forest is only theirs once the river is in it. Look again each time the water has risen by a hand.
    const step = Math.floor(level / 0.15);
    if (!routes.has(step)) routes.set(step, waterRoute(def.x + (chance(seed) - 0.5) * def.range, def.z + (chance(seed + 1) - 0.5) * def.range, def.range * 0.5, seed, level - 0.05, 0.38));
    const route = routes.get(step);
    if (!route) return false;
    // Mostly they hang still, then slide on a little.
    const push = 0.5 + 0.5 * sin(time * 0.09 + seed);
    const at = route.at(time * 0.16 + 1.6 * sin(time * 0.09 + seed - PI / 2) + seed * 13);
    floating(rig, at.x, at.z, at.heading, time, level, seed, push * 0.7);
    return true;
  };
}

/** The lowest ground near a spot that is still dry at first light. */
function mudbank(x: number, z: number, level: number): { x: number; z: number; heading: number } {
  let best = { x, z, heading: 0, cost: Infinity };
  for (let i = -14; i <= 14; i += 1) {
    for (let j = -14; j <= 14; j += 1) {
      const [px, pz] = [x + i, z + j];
      const h = groundHeight(px, pz) - level;
      const [sx, sz] = [groundHeight(px + 1, pz) - groundHeight(px - 1, pz), groundHeight(px, pz + 1) - groundHeight(px, pz - 1)];
      const cost = Math.abs(h - 0.35) * 4 + Math.hypot(sx, sz) * 3 + Math.hypot(i, j) * 0.05;
      // Facing the water, a little aslant.
      if (cost < best.cost) best = { x: px, z: pz, heading: Math.atan2(-sx, -sz) + 0.5, cost };
    }
  }
  return best;
}

function basker(rig: Rig, spot: { x: number; z: number }, seed: number, dawn: number): Animal['live'] {
  const bank = mudbank(spot.x, spot.z, dawn);
  const [fx, fz] = [sin(bank.heading), cos(bank.heading)];
  const ground = (along: number, across: number) => groundHeight(bank.x + fx * along + fz * across, bank.z + fz * along - fx * across);
  const middle = ground(0, 0);
  const pitch = -Math.atan2(ground(0.9, 0) - ground(-0.9, 0), 1.8);
  const roll = Math.atan2(ground(0, 0.35) - ground(0, -0.35), 0.7);
  const [hisses, rumbles] = [onset(), onset()];
  return ({ time, hour, level, person, call }) => {
    // They rumble to each other in the dark before dawn, and at dusk.
    if (rumbles((hour > 4 && hour < 5.6 || hour > 18.3 && hour < 19.5) && into(time + seed * 13, 37) < 1)) call('caiman_bellow', rig.root.position);
    if (level - middle > 0.32) {
      floating(rig, bank.x + drift(time * 0.05, seed) * 1.5, bank.z + drift(time * 0.04, seed + 9) * 1.5, bank.heading + drift(time * 0.03, seed) * 0.6, time, level, seed, 0.2);
      return true;
    }
    const wary = glance(rig.root, 0.1, person, 11).keen;
    if (hisses(wary > 0.75)) call('caiman_hiss', rig.root.position);
    rig.root.position.set(bank.x, middle + 0.205, bank.z);
    rig.root.rotation.set(pitch, bank.heading, roll);
    // Mouth open to cool down. It shuts when somebody comes close.
    const gape = now_and_then(time + seed * 11, 34, 21) * (1 - wary);
    rig.turn('neck', -0.05 - gape * 0.10, drift(time * 0.12, seed) * 0.12);
    rig.turn('head', -0.02 - gape * 0.20);
    rig.turn('jaw', gape * 0.52);
    rig.turn('hips', 0, 0.12);
    rig.turn('tail1', 0, 0.16);
    rig.turn('tail2', 0.02, 0.20 + drift(time * 0.2, seed) * 0.05);
    rig.turn('tail3', 0.02, 0.22 + drift(time * 0.3, seed) * 0.12);
    rig.turn('tail4', 0, 0.20 + drift(time * 0.4, seed) * 0.2);
    rig.turnPair('arm', 0, 0.25, 0.12);
    rig.turnPair('fore', 0, 0.2);
    rig.turnPair('thigh', 0, 0.3, 0.12);
    rig.turnPair('shin', 0, 0.2);
    return true;
  };
}

/* ------------------------------ Howlers ---------------------------- */

function howler(rig: Rig, seat: { at: THREE.Vector3; along: number }, seed: number): Animal['live'] {
  const [roars, deep] = [onset(), chance(seed + 4) > 0.45];
  const facing = seat.along + (chance(seed) > 0.5 ? PI / 2 : -PI / 2) + (chance(seed + 1) - 0.5) * 0.5;
  return ({ time, hour, person, call }) => {
    rig.root.position.copy(seat.at);
    rig.root.rotation.set(0.04, facing, 0);
    // The whole troop calls together at first light and again before dusk.
    const chorus = (hour > 5.3 && hour < 7.4) || (hour > 16.6 && hour < 17.8);
    const howl = chorus ? now_and_then(time + seed * 0.35, 13, 7.5) : 0;
    if (roars(chorus && into(time + seed * 0.35, 13) < 0.5)) call(deep ? 'howl_deep' : 'howl_high', rig.root.position);
    const look = glance(rig.root, 0.45, person, 22);
    const scratch = now_and_then(time + seed * 17, 41, 3.4) * (1 - howl);
    const breath = sin(time * (1.3 + howl * 2.2) + seed);
    rig.turn('spine', 0.03 * breath - howl * 0.10, drift(time * 0.2, seed) * 0.12);
    rig.turn('chest', 0.02 * breath - howl * 0.12, 0);
    rig.turn('neck', -howl * 0.42 + look.pitch * 0.4, look.yaw * 0.4 + drift(time * 0.33, seed + 2) * 0.35 * (1 - look.keen));
    rig.turn('head', -howl * 0.38 + look.pitch * 0.5 + scratch * 0.15, look.yaw * 0.6 + drift(time * 0.41, seed + 5) * 0.5 * (1 - look.keen), scratch * 0.2);
    rig.turn('jaw', howl * (0.42 + 0.06 * sin(time * 21)));
    const rub = scratch * sin(time * 17) * 0.22;
    rig.turn('arm_r', -scratch * 1.1, scratch * 0.3, -scratch * 0.7);
    rig.turn('fore_r', -scratch * 1.2 + rub, -scratch * 0.5);
    rig.turn('hand_r', rub);
    rig.turn('tail1', drift(time * 0.5, seed) * 0.10, 0, drift(time * 0.43, seed + 3) * 0.12);
    rig.turn('tail2', drift(time * 0.6, seed + 1) * 0.10, 0, drift(time * 0.52, seed + 4) * 0.12);
    rig.turn('tail3', drift(time * 0.7, seed + 2) * 0.12, 0, drift(time * 0.6, seed + 5) * 0.14);
    return true;
  };
}

/* ------------------------------ Macaws ----------------------------- */

/** How fast they go by: a little under the speed that takes them farthest. */
const PASSING = 11.5;
/** Below this a macaw's wings begin to let go of the air. */
const MACAW_SLOW = slowest(WINGS.macaw);

function flyingMacaw(rig: Rig, def: AnimalDef, index: number): Animal['live'] {
  // They mate for life and fly wing to wing.
  const pair = Math.floor(index / 2);
  const seed = pair * 3.1 + def.z;
  const route = airRoute(def.x, def.z, def.range * (0.62 + 0.2 * (pair % 3)), seed);
  const height = groundHeight(def.x, def.z) + 11 + pair * 4.2;
  const beside = index % 2 ? 0.95 : 0;
  const squawks = onset();
  return ({ time, hour, call }) => {
    if (hour < 5.7 || hour > 18.4) return false; // asleep, high in a crown
    const at = route.at(time * PASSING + pair * 47 - beside * 1.1);
    const beat = time * 2 * PI * beatRate(WINGS.macaw) + index * 2.2;
    const sway = (t: number) => drift(t * 0.35, seed) * 2.6;
    const rise = (sway(time + 0.1) - sway(time - 0.1)) / 0.2;
    rig.root.position.set(at.x + cos(at.heading) * beside, height + sway(time) + beside * 0.4 - sin(beat) * 0.02, at.z - sin(at.heading) * beside);
    rig.root.rotation.set(0, at.heading, 0);
    wingbeat(rig, beat, { air: PASSING, rise, turned: at.turn * PASSING, effort: effortOf(WINGS.macaw, PASSING, rise, 0, at.turn * PASSING) });
    // One calls and its mate answers. Some rounds they pass in silence.
    const round = Math.floor((time + seed * 5) / 12);
    if (squawks(chance(round + seed) > 0.42 && into(time + seed * 5 - (index % 2) * 1.5, 12) < 0.4)) call(index % 2 ? 'macaw_2' : 'macaw_1', rig.root.position);
    return true;
  };
}

/** What a sitting bird has under it: a ridge, or a shoulder. */
interface Seat {
  at: THREE.Vector3;
  heading: number;
}

/** Feet of the perched model, in its own space. They hold the ridge while the body is stood up round them. */
const FEET = { y: -0.09, z: 0.004 };

function roofMacaw(rig: Rig, seat: Seat, seed: number): Animal['live'] {
  const upright = -0.82;
  const feet = tip(FEET, upright);
  const mutters = onset();
  return ({ time, hour, person, call }) => {
    const { at, heading } = seat;
    if (mutters(hour > 5.6 && hour < 18.6 && into(time + seed * 9, 23) < 0.4)) call('macaw_chat', rig.root.position);
    const bob = now_and_then(time + seed * 9, 23, 2.6) * sin(time * 7) * 0.1;
    const look = glance(rig.root, 0.15, person, 14);
    rig.root.position.set(at.x - sin(heading) * feet.z, at.y - feet.y, at.z - cos(heading) * feet.z);
    rig.root.rotation.set(upright + 0.03 * sin(time * 1.1 + seed) + bob, heading, 0);
    const tilt = Math.round(drift(time * 0.5, seed) * 2.4) * 0.22;
    rig.turn('neck', 0.34 - bob, look.yaw * 0.3 + drift(time * 0.7, seed + 2) * 0.3);
    rig.turn('head', 0.36 - bob * 0.6 + look.pitch * 0.5, look.yaw * 0.6 + drift(time * 0.9, seed + 5) * 0.5 * (1 - look.keen), tilt * 0.6);
    rig.turn('tail', 0.06 * sin(time * 0.8 + seed));
    return true;
  };
}

/* ------------------------------- Jaguar ---------------------------- */

/** Four-beat walk: each foot is down for this share of a stride, and they start in this order. */
const GAIT = { down: 0.64, stride: 0.66, lift: 0.075, speed: 0.92, start: { hind_l: 0, fore_l: 0.25, hind_r: 0.5, fore_r: 0.75 } } as const;
/** How far it sinks to lie down. */
const LIE = 0.315;

/** At a gallop the hind feet push off together, then the forefeet land. */
const GALLOP = { down: 0.36, stride: 0.86, lift: 0.2, start: { hind_l: 0, hind_r: 0.09, fore_l: 0.46, fore_r: 0.56 } } as const;

function jaguar(rig: Rig, route: Route): Animal['live'] {
  const side = (name: string): Side => ({ y: rig.rest(name).y, z: rig.rest(name).z });
  const [arm, fore, hand] = ['arm_l', 'fore_l', 'hand_l'].map(side);
  const [thigh, shin, foot, toes] = ['thigh_l', 'shin_l', 'foot_l', 'toes_l'].map(side);
  let walked = 0;
  let last = 0;
  let up = -1;
  const [calls, warns] = [onset(), onset()];
  const was = { x: 0, z: 0 };
  let pace = 0;
  let [low, bowed] = [0, 0];
  return ({ time, hour, person, call, hunted, seconds }) => {
    const active = hour > CLOCK.sunset - 1.2 || hour < CLOCK.sunrise + 0.4;
    const step = min(0.1, max(0, time - last));
    last = time;
    // It stops and looks when somebody is near, then goes on its way.
    const hunting = hunted?.mode === 'stalk';
    const seen = glance(rig.root, 0.8, person, hunting ? 60 : 16);
    // Flat to the ground while it creeps up on someone, and nose down to what was thrown to it.
    low += ((hunting ? 1 : 0) - low) * min(1, step * 4);
    bowed += ((hunted?.mode === 'feed' ? 1 : 0) - bowed) * min(1, step * 4);
    if (up < 0) up = active ? 1 : 0;
    up = hunted ? min(1, up + step * 3) : THREE.MathUtils.clamp(up + (active ? step : -step) * 0.4, 0, 1);
    const stand = smooth(0, 1, up);
    const ran = hunted ? min(0.5, Math.hypot(hunted.x - was.x, hunted.z - was.z)) : 0;
    if (hunted) Object.assign(was, { x: hunted.x, z: hunted.z });
    // Eased, because the screen may draw more often than the animal moves.
    pace += ((step > 0 ? ran / step : 0) - pace) * min(1, step * 9);
    const going = hunted ? smooth(0.2, 1.5, pace) : up >= 1 ? 1 - smooth(0.4, 0.9, seen.keen) * 0.94 : 0;
    walked += hunted ? ran : step * GAIT.speed * going;
    const at = hunted ? { x: hunted.x, z: hunted.z, heading: hunted.yaw, turn: 0 } : route.at(walked);
    const fast = hunted !== null && (pace > 2.6 || (!hunting && hunted.mode !== 'feed'));
    const way: Gait = fast ? GALLOP : GAIT;
    const stridePhase = (walked / way.stride) * way.down;
    const bite = hunted ? since(seconds, hunted.biteAt, 0.5) : 0;
    const [fx, fz] = [sin(at.heading), cos(at.heading)];
    const y = groundHeight(at.x, at.z);
    const pitch = -Math.atan2(groundHeight(at.x + fx * 0.45, at.z + fz * 0.45) - groundHeight(at.x - fx * 0.45, at.z - fz * 0.45), 0.9);
    const down = LIE * (1 - stand) + (low * 0.1 + bowed * 0.07) * stand;
    const gait = smooth(0, 0.2, going);
    rig.root.position.set(at.x, y - down + 0.010 * sin(stridePhase * 4 * PI) * gait + (fast ? 0.05 * gait * (1 + sin(stridePhase * 2 * PI)) : 0) + bite * 0.16, at.z);
    rig.root.rotation.set(pitch - (1 - stand) * 0.05 + (fast ? 0.1 * sin(stridePhase * 2 * PI + 1) * gait : 0) + bowed * 0.1 - bite * 0.42, at.heading, 0);
    if (bite > 0) rig.root.position.add(new THREE.Vector3(fx, 0, fz).multiplyScalar(bite * 0.15));
    for (const tag of ['l', 'r'] as const) {
      const still = tag === 'l' ? 0.05 : -0.04;
      const front = pawAt(stridePhase + way.start[`fore_${tag}`], way);
      const back = pawAt(stridePhase + way.start[`hind_${tag}`], way);
      // Lying down, the forepaws rest in front and the hind feet tuck in beside the belly.
      const goal = { y: hand.y + down + front.y * gait, z: hand.z + bite * 0.35 + (1 - stand) * 0.20 + (front.z * gait + still * (1 - gait)) * stand };
      const bend = reach(arm, fore, hand, goal);
      rig.turn(`arm_${tag}`, bend.upper);
      rig.turn(`fore_${tag}`, bend.lower);
      rig.turn(`hand_${tag}`, -bend.upper - bend.lower + front.swing * 0.75 * gait);
      const heel = (0.55 * Math.pow(back.push, 2.2) - 0.05 + back.swing * 0.25) * gait * stand + (1 - stand) * -1.05;
      const toe = { y: toes.y + down + back.y * gait, z: toes.z + (1 - stand) * 0.17 + (back.z * gait - still * (1 - gait)) * stand };
      const shank = tip({ y: foot.y - toes.y, z: foot.z - toes.z }, heel);
      const leg = reach(thigh, shin, foot, { y: toe.y + shank.y, z: toe.z + shank.z });
      rig.turn(`thigh_${tag}`, leg.upper);
      rig.turn(`shin_${tag}`, leg.lower);
      rig.turn(`foot_${tag}`, heel - leg.upper - leg.lower);
      rig.turn(`toes_${tag}`, -heel + back.swing * 0.5 * gait);
    }
    const sway = sin(stridePhase * 2 * PI) * gait;
    const breath = sin(time * 1.5) * 0.012;
    rig.turn('spine', breath, -sway * 0.05 + at.turn * 0.4);
    rig.turn('chest', -breath, sway * 0.07 + at.turn * 0.4, sway * 0.02);
    // It calls across the forest as it walks. Come too close and it warns you.
    const sawing = up >= 1 && seen.keen < 0.1 ? now_and_then(time, 52, 4.3) : 0;
    if (calls(sawing > 0 && into(time, 52) < 0.5)) call('jaguar_saw', rig.root.position);
    if (warns(seen.keen > 0.7)) call('jaguar_growl', rig.root.position);
    rig.turn('jaw', 0.16 * sawing * (0.6 + 0.4 * sin(time * 12)) + (fast ? 0.22 + bite * 0.45 : bowed > 0.5 ? 0.12 + 0.14 * sin(time * 8) : hunting ? 0.12 + 0.1 * smooth(0.2, 0.9, sin(time * 0.9)) : 0.10 * smooth(0.6, 1, seen.keen)));
    const doze = (1 - stand) * (1 - seen.keen);
    rig.turn('neck', 0.10 * gait + low * 0.16 + bowed * 0.5 + doze * (0.12 + 0.05 * drift(time * 0.2, 1)) + seen.pitch * 0.4, seen.yaw * 0.45 - sway * 0.03 + drift(time * 0.4, 3) * 0.25 * (1 - seen.keen));
    rig.turn('head', -0.06 * gait - low * 0.12 + bowed * 0.3 + 0.02 * sin(stridePhase * 4 * PI) * gait + seen.pitch * 0.5, seen.yaw * 0.5 + drift(time * 0.55, 6) * 0.3 * (1 - seen.keen));
    const flick = now_and_then(time, 9, 1.4);
    rig.turn('tail1', 0.05, sin(time * 1.3) * 0.12 + (1 - stand) * 0.5);
    rig.turn('tail2', (1 - stand) * 0.75, sin(time * 1.3 - 0.6) * 0.16 + (1 - stand) * 0.4);
    rig.turn('tail3', (1 - stand) * 0.25 - 0.1 * stand, sin(time * 1.3 - 1.2) * 0.2);
    rig.turn('tail4', -0.15 * stand - flick * 0.35 * sin(time * 9), sin(time * 1.3 - 1.8) * 0.3 + flick * 0.4);
    return true;
  };
}

/* ----------------------------- Butterflies -------------------------- */

/** Where the morpho is on the animals' sheet, in shares of its width: MORPHO in tools/gen_animals.py. Upper side, then under side. */
const MORPHO = { x: 1536 / 2048, y: 1920 / 2048, w: 128 / 2048, h: 128 / 2048 };

interface Morphos {
  /** `animals`: what the sim says of the ones that someone follows. */
  update(time: number, hour: number, eye: THREE.Vector3, animals: GameState['combat']['animals']): void;
  /** The few that are close enough to be followed. */
  near(x: number, z: number): Sighting[];
}

function createMorphos(scene: THREE.Scene, assets: Assets): Morphos {
  const defs = [...ANIMALS, ...WILD_ANIMALS].filter((def) => def.species === 'morpho');
  const all = defs.flatMap((def) => Array.from({ length: def.count }, (_, i) => ({ def, i, route: airRoute(def.x + (chance(i * 3.7) - 0.5) * def.range, def.z + (chance(i * 5.3) - 0.5) * def.range, def.range * (0.25 + 0.5 * chance(i * 2.9)), i * 1.9 + def.x) })));
  const wing = new THREE.PlaneGeometry(0.075, 0.085, 1, 1).rotateX(-PI / 2).translate(0.0375, 0, 0);
  const uv = wing.attributes.uv as THREE.BufferAttribute;
  // Rows of a plane laid flat run from its far edge to its near one. The head end of the picture goes to +z.
  for (let k = 0; k < uv.count; k += 1) uv.setXY(k, MORPHO.x + uv.getX(k) * MORPHO.w, MORPHO.y + uv.getY(k) * MORPHO.h);
  const material = new THREE.MeshStandardMaterial({ map: assets.animals.map, roughness: 0.42, metalness: 0, alphaTest: 0.5, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = swap(
      shader.fragmentShader,
      ['#include <map_fragment>',
      /* glsl */ `bool above = vMirror > 0.0 ? gl_FrontFacing : !gl_FrontFacing;
      vec4 scales = texture2D(map, vMapUv + vec2(above ? 0.0 : ${MORPHO.w.toFixed(5)}, 0.0));
      // The blue is not a dye. It flares and fades with the angle.
      float flash = above ? 0.75 + 1.5 * pow(abs(dot(normalize(vNormal), normalize(vViewPosition))), 1.5) : 1.0;
      diffuseColor *= vec4(scales.rgb * flash, scales.a);`],
      ['#include <common>', '#include <common>\nvarying float vMirror;'],
    );
    shader.vertexShader = swap(
      shader.vertexShader,
      ['#include <common>', '#include <common>\nvarying float vMirror;'],
      ['#include <begin_vertex>', '#include <begin_vertex>\nvMirror = determinant(mat3(instanceMatrix));'],
    );
  };
  const mesh = new THREE.InstancedMesh(wing, material, all.length * 2);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.name = 'morphos';
  scene.add(mesh);
  const [base, half, hinge, spin] = [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Quaternion()];
  const [place, turned, size] = [new THREE.Vector3(), new THREE.Euler(0, 0, 0, 'YXZ'), new THREE.Vector3(1.5, 1.5, 1.5)];
  const big = new THREE.Vector3(2.3, 2.3, 2.3);
  const flying: Sighting[] = [];
  const near: Morphos['near'] = (x, z) => flying
    .map((one) => ({ one, away: Math.hypot(one.x - x, one.z - z) }))
    .filter(({ away }) => away < FOLLOWED.seen)
    .sort((a, b) => a.away - b.away)
    .slice(0, 3)
    .map(({ one }) => one);
  const update: Morphos['update'] = (time, hour, eye, animals) => {
    let count = 0;
    flying.length = 0;
    const out = hour > 6.2 && hour < 17.8;
    all.forEach(({ i, def, route }, index) => {
      const record = animals[`morpho_${index + 1}`];
      const followed = record && record.mode !== 'calm' ? record : null;
      if (out || followed) {
        // Three or four beats, then a short glide that drops: never a straight line.
        const at = route.at(time * 1.5 + i * 13);
        if (followed) Object.assign(at, { x: followed.x, z: followed.z, heading: followed.yaw });
        if (Math.hypot(at.x - eye.x, at.z - eye.z) > 60) return;
        const beat = time * 13 + i * 1.3;
        const glide = smooth(0.2, 0.7, sin(time * 1.7 + i * 2.1));
        const flap = 0.25 * glide + (1 - glide) * (0.35 + 0.95 * sin(beat));
        place.set(at.x + sin(time * 1.9 + i) * 0.5, groundHeight(at.x, at.z) + 1.5 + chance(i + def.z) * 1.3 + sin(time * 1.3 + i * 2) * 0.45 - (1 - glide) * 0.09 * sin(beat), at.z + cos(time * 1.6 + i * 1.4) * 0.5);
        if (followed) place.set(at.x + sin(time * 1.9 + i) * 0.35, followed.y + sin(time * 2.1 + i) * 0.25 - (1 - glide) * 0.09 * sin(beat), at.z + cos(time * 1.6 + i) * 0.35);
        else flying.push({ id: `morpho_${index + 1}`, species: 'morpho', x: place.x, y: place.y, z: place.z, yaw: at.heading });
        turned.set(-0.25, at.heading + sin(time * 2 + i) * 0.7, 0.25 * sin(time * 2.3 + i));
        // The one that is followed has to be found again among the leaves.
        base.compose(place, spin.setFromEuler(turned), followed ? big : size);
        mesh.setMatrixAt(count, half.copy(base).multiply(hinge.makeRotationZ(flap)));
        mesh.setMatrixAt(count + 1, half.copy(base).multiply(hinge.makeScale(-1, 1, 1)).multiply(new THREE.Matrix4().makeRotationZ(flap)));
        count += 2;
      }
    });
    mesh.count = count;
    mesh.visible = count > 0;
    mesh.instanceMatrix.needsUpdate = true;
  };
  return { update, near };
}

/* ------------------------------ Create ----------------------------- */

export function createFauna(scene: THREE.Scene, assets: Assets, forest: Forest): Fauna {
  const material = animalMaterial(assets.animals);
  const steedMaterial = animalMaterial(assets.steeds);
  const ripples = new Ripples(scene);
  const animals: Animal[] = [];
  const counts = new Map<AnimalModel, number>();
  const add = (model: AnimalModel, bring: (rig: Rig) => Animal['live'] | null, tend?: (rig: Rig) => Animal['tended']): void => {
    const rig = new Rig(assets, model, model === 'tapir' || model === 'eagle' ? steedMaterial : material);
    const live = bring(rig);
    if (!live) return;
    scene.add(rig.root);
    const place = (counts.get(model) ?? 0) + 1;
    counts.set(model, place);
    animals.push({ id: `${model}_${place}`, model, rig, live, ...(model === 'boto' ? { tended: tended(rig, place) } : tend ? { tended: tend(rig) } : {}), carries: model === 'howler' || model === 'jaguar' });
  };
  const dawn = waterLevelAt(CLOCK.sunrise);

  /** Macaws on somebody, this frame, and the second models of those that have flown. */
  const sitting: Array<{ who: string; seat: Seat; sit: Animal['live'] }> = [];
  const flyers: Rig[] = [];

  let pods = -1;
  const settleIn = (def: AnimalDef): void => {
    if (def.species === 'boto') pods += 1;
    const seats = def.species === 'howler' ? forest.boughs(def.x, def.z, def.range, def.count) : [];
    for (let i = 0; i < def.count; i += 1) {
      const seed = i * 1.7 + def.x;
      if (def.species === 'boto') add('boto', (rig) => { const route = waterRoute(def.x, def.z, def.range * (0.6 + 0.3 * i), seed, dawn, 1.6); return route && boto(rig, route, seed, pods * 2 + i); });
      if (def.species === 'otter') add('otter', (rig) => { const route = waterRoute(def.x, def.z, def.range, def.x, dawn, 0.9); return route && otter(rig, route, i); }, (rig) => guiding(rig, i));
      if (def.species === 'caiman') add('caiman', (rig) => caiman(rig, def, i));
      if (def.species === 'howler' && seats[i]) add('howler', (rig) => howler(rig, seats[i], seed));
      if (def.species === 'macaw') add('macaw', (rig) => flyingMacaw(rig, def, i));
      if (def.species === 'tapir' || def.species === 'eagle') {
        const make = def.species === 'tapir' ? tapir : eagle;
        let steed: ReturnType<typeof make> | null = null;
        add(def.species, (rig) => (steed = make(rig, def, seed)).live, () => (record, mount, now) => steed?.tended(record, mount, now) ?? false);
      }
      if (def.species === 'jaguar') add('jaguar', (rig) => jaguar(rig, landRoute(def.x, def.z, def.range * 0.7, seed, 0.75)));
    }
  };
  ANIMALS.forEach(settleIn);
  BASKING.forEach((spot, i) => add('caiman', (rig) => basker(rig, spot, i * 3 + 1, dawn)));
  ROOF_MACAWS.forEach(({ building, along, turn }, i) => {
    const house = findBuilding(building);
    if (!house) return;
    const long = house.kind === 'maloca' ? house.halfLength * MALOCA.ridgeReach : house.halfLength;
    const ridge = house.kind === 'maloca' ? MALOCA.ridge + 0.36 : HOUSE.ridge + 0.3;
    // The ridge runs along the house. The bird sits across it.
    const [lx, c, s] = [along * long, cos(house.theta), sin(house.theta)];
    const at = new THREE.Vector3(house.x + c * lx, house.floorY + ridge, house.z + s * lx);
    const roof: Seat = { at, heading: -house.theta + turn };
    const seat: Seat = { ...roof };
    let sit: Animal['live'] = () => true;
    // The bird that sits and the bird that flies are two models. The second is made the first time it is wanted.
    let wings: Rig | null = null;
    add('macaw_perched', (rig) => {
      const live = roofMacaw(rig, seat, i * 2.3);
      sit = live;
      return (now) => {
        Object.assign(seat, roof);
        return live(now);
      };
    }, () => (animal, _mount, now) => {
      if (animal.mode === 'perch') {
        Object.assign(seat, { at: new THREE.Vector3(animal.x, animal.y, animal.z), heading: animal.yaw });
        sitting.push({ who: animal.with ?? '', seat, sit });
        return sit(now);
      }
      if (!wings) {
        wings = new Rig(assets, 'macaw', material);
        scene.add(wings.root);
        flyers.push(wings);
      }
      wings.root.visible = true;
      onTheWing(wings, animal, now.time);
      return false;
    });
  });
  WILD_ANIMALS.forEach(settleIn);
  const morphos = createMorphos(scene, assets);
  const person = new THREE.Vector3();
  let heading = 0;
  const calls: Call[] = [];
  const ear = new THREE.Vector3();
  const call = (voice: VoiceId, { x, y, z }: THREE.Vector3): void => {
    if (calls.length < 32 && Math.hypot(x - ear.x, z - ear.z) < EARSHOT) calls.push({ voice, x, y, z });
  };

  let latest: Moment | null = null;
  let shaded = QUALITY.low.animalShadows;
  return {
    rigs: animals,
    setQuality(quality) {
      shaded = quality.animalShadows;
    },
    calls,
    ripples,
    steed: (id) => animals.find((animal) => animal.id === id && animal.rig.root.visible)?.rig ?? null,
    sightings(state) {
      const player = playerAgent(state);
      if (!player) return [];
      const near = animals.flatMap(({ id, model, rig: { root } }): Sighting[] => {
        const { x, y, z } = root.position;
        const species: Quarry = model === 'macaw_perched' ? 'macaw' : model;
        return root.visible && Math.hypot(x - player.body.x, z - player.body.z) < HUNTED ? [{ id, species, x, y, z, yaw: root.rotation.y }] : [];
      });
      return [...near, ...morphos.near(player.body.x, player.body.z)];
    },
    settle(shoulderOf) {
      for (const { who, seat, sit } of sitting) {
        const shoulder = latest && shoulderOf(who);
        if (!latest || !shoulder) continue;
        Object.assign(seat, { at: shoulder.at, heading: shoulder.yaw });
        sit(latest);
      }
    },
    update(state, time, hour, eye) {
      ear.copy(eye);
      const player = playerAgent(state);
      if (player) {
        const [dx, dz] = [player.body.x - person.x, player.body.z - person.z];
        if (Math.hypot(dx, dz) > 0.01) heading = Math.atan2(dx, dz);
        person.set(player.body.x, player.body.y + 1.5, player.body.z);
      }
      const called = player !== null && player.body.mode === 'canoe' && (state.flags.boto_until ?? 0) > state.clock.seconds;
      const escort = called && player ? { x: player.body.x, z: player.body.z, heading } : null;
      const now: Moment = { time, hour, level: state.world.waterLevel, person: player ? person : null, escort, ripples, call, hunted: null, seconds: state.clock.seconds, load: 1, strikes: 0 };
      latest = now;
      sitting.length = 0;
      flyers.forEach(({ root }) => (root.visible = false));
      for (const { id, model, rig, live, tended, carries } of animals) {
        const { root } = rig;
        const record = state.combat.animals[id];
        now.hunted = record && record.mode !== 'calm' ? record : null;
        if (model === 'eagle') Object.assign(now, feetOf(state, id));
        if (now.hunted && tended && (TENDED.has(now.hunted.mode) || (STEEDS.has(model) && now.hunted.mode === 'flee'))) {
          const rider = now.hunted.mode === 'carry' ? riderOf(state, id) : null;
          const mount = rider && mountOf(rider.body, now.level);
          root.visible = Math.hypot(now.hunted.x - eye.x, now.hunted.z - eye.z) < SEEN && tended(now.hunted, mount, now);
          rig.shadow = root.visible;
          continue;
        }
        if (now.hunted) {
          root.visible = Math.hypot(now.hunted.x - eye.x, now.hunted.z - eye.z) < SEEN && drawHunted(model, rig, now.hunted, now, live);
          rig.shadow = root.visible;
          continue;
        }
        // Judged by where it was last frame. An animal does not cross the haze in one.
        const away = root.position.distanceTo(eye);
        // Dolphins that have been called come from wherever they are.
        const near = away < SEEN || root.position.lengthSq() === 0 || (escort !== null && model === 'boto');
        root.visible = (near || carries) && live(now) && near;
        rig.shadow = root.visible && away < shaded;
      }
      now.hunted = null;
      morphos.update(time, hour, eye, state.combat.animals);
      ripples.update(time, now.level);
    },
  };
}
