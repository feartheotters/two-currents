/* ================================================================== */
/*  What fighting looks like on a body: standing ready, the wind-up,   */
/*  the blow and the follow-through for each weapon, flinching,        */
/*  falling and getting up. Worked out on top of the animation, so     */
/*  legs go on walking underneath. The blow lands on the same moment   */
/*  the sim says it does (`windup` in data/weapons.ts).                */
/* ================================================================== */

import * as THREE from 'three';
import { isWeapon, WEAPONS, type WeaponId } from '../data/weapons';
import { inFight } from '../sim/fighters';
import { angleDelta, clamp } from '../sim/math';
import { isPerched } from '../sim/perching';
import { standingHeight } from '../sim/state';
import type { AgentState, FightMove, GameState } from '../sim/types';
import type { Holder } from './hold';
import type { Materials } from './materials';
import { BOW, HAND, shaft, shaftLength, THROWER, weaponModel } from './weaponModels';

/** Left, up and front, as the body sees it. Hands are measured in metres from between the shoulders. */
type V = readonly [number, number, number];

interface Grip {
  at: V;
  /** Where the thumb side of the stick points. */
  stick: V;
  /** Where the knuckles point. Left out: straight on from the forearm. */
  fingers?: V;
}

interface Pose {
  lean: number;
  /** Turn of the trunk to the left. The head stays on the target. */
  turn: number;
  /** How far the left foot is ahead, with the knees bent to suit. */
  stance: number;
  /** The hand the weapon is in, or the right fist. */
  main: Grip;
  /** The other hand: this far along the same stick, or somewhere of its own. */
  other: number | Grip;
}

interface Action {
  guard: Pose;
  back: Pose;
  hit: Pose;
  after: Pose;
}

const pose = (lean: number, turn: number, stance: number, main: Grip, other: number | Grip): Pose => ({ lean, turn, stance, main, other });
const at = (where: V, stick: V, fingers?: V): Grip => ({ at: where, stick, fingers });

const ACTIONS: Record<Exclude<WeaponId, 'fists'>, Action> = {
  // Two hands, from behind the right shoulder down across the front.
  club: {
    guard: pose(0.08, -0.25, 0.5, at([-0.06, -0.26, 0.32], [-0.28, 0.93, 0.05]), -0.14),
    back: pose(-0.06, -0.75, 0.6, at([-0.24, 0.1, 0.12], [-0.45, 0.6, -0.65], [-0.1, 0.8, 0.5]), -0.13),
    hit: pose(0.2, 0.25, 0.9, at([0.0, -0.12, 0.46], [0.3, 0.32, 0.9]), -0.13),
    after: pose(0.32, 0.75, 0.9, at([0.24, -0.34, 0.32], [0.82, -0.42, 0.3]), -0.13),
  },
  // One hand, up over the head and straight down.
  stone_axe: {
    guard: pose(0.08, -0.2, 0.5, at([-0.2, -0.24, 0.3], [0.05, 0.85, 0.45]), at([0.14, -0.14, 0.32], [-0.2, 1, 0.1])),
    back: pose(-0.16, -0.5, 0.6, at([-0.17, 0.36, 0.02], [0.05, 0.35, -0.95], [0, 0.95, 0.35]), at([0.16, 0.0, 0.42], [-0.3, 0.9, 0.2])),
    hit: pose(0.3, 0.2, 1, at([-0.05, -0.08, 0.5], [0, 0.4, 0.92], [0, -0.8, 0.5]), at([0.2, -0.32, 0.1], [0, 0.4, 0.9])),
    after: pose(0.46, 0.35, 1, at([0.06, -0.42, 0.38], [0.1, -0.35, 0.93], [0, -0.9, -0.3]), at([0.22, -0.36, 0.0], [0, 0.3, 0.95])),
  },
  // Low at the hip, then driven forward with the back hand.
  spear: {
    guard: pose(0.1, -0.5, 0.6, at([-0.16, -0.36, 0.06], [0.1, 0.12, 1], [0.15, -1, 0.1]), 0.44),
    back: pose(0.02, -0.85, 0.7, at([-0.2, -0.27, -0.16], [0.1, 0.07, 1], [0.1, -1, 0.1]), 0.5),
    hit: pose(0.3, 0.2, 1.1, at([-0.04, -0.2, 0.42], [0.0, 0.02, 1], [0.1, -1, 0.2]), 0.16),
    after: pose(0.22, 0.0, 1, at([-0.08, -0.26, 0.3], [0.04, 0.05, 1], [0.1, -1, 0.2]), 0.24),
  },
  // Side on, bow arm straight, string to the jaw.
  bow: {
    guard: pose(0.05, -0.6, 0.4, at([0.12, -0.3, 0.4], [-0.35, 0.92, 0.1], [-0.1, 0, 1]), at([0.03, -0.3, 0.2], [-0.3, 0.92, 0], [0.4, 0, 0.9])),
    back: pose(-0.03, -1.1, 0.5, at([0.0, 0.1, 0.86], [-0.08, 1, 0.02], [0, 0, 1]), at([-0.045, 0.1, 0.02], [0, 1, 0.05], [0.35, 0, 0.93])),
    hit: pose(-0.03, -1.1, 0.5, at([0.0, 0.1, 0.86], [-0.08, 1, 0.02], [0, 0, 1]), at([-0.05, 0.1, 0.0], [0, 1, 0.05], [0.35, 0, 0.93])),
    after: pose(-0.02, -1.15, 0.5, at([0.02, 0.06, 0.85], [-0.1, 0.9, 0.42], [0, -0.3, 1]), at([-0.2, 0.08, -0.12], [0.1, 1, 0], [0.8, 0.3, 0.4])),
  },
  // From behind the ear, the whole arm over, and the stick flicks last.
  spear_thrower: {
    guard: pose(0.0, -0.45, 0.5, at([-0.24, 0.05, 0.12], [0.03, 0.1, -1], [-0.1, 1, 0.1]), at([0.2, -0.22, 0.3], [-0.2, 1, 0.1])),
    back: pose(-0.2, -0.95, 0.9, at([-0.24, 0.16, -0.16], [0.02, 0.06, -1], [-0.1, 1, 0.05]), at([0.12, 0.08, 0.52], [-0.3, 0.95, 0])),
    hit: pose(0.26, 0.3, 1.1, at([-0.1, 0.22, 0.46], [0, 0.92, 0.35], [0, -0.35, 0.93]), at([0.24, -0.26, 0.1], [0, 0.5, 0.85])),
    after: pose(0.46, 0.7, 1.1, at([0.14, -0.34, 0.36], [0.2, -0.35, 0.9], [0.1, -0.9, -0.3]), at([0.24, -0.34, -0.06], [0, 0.3, 0.95])),
  },
  // Both hands close to the mouth. `at` is worked out from the face.
  blowgun: {
    guard: pose(0.05, -0.1, 0.3, at([-0.05, -0.18, 0.34], [0.05, -0.45, -0.9], [-0.2, 0.9, -0.3]), -0.14),
    back: pose(-0.05, -0.12, 0.4, at([0, 0, 0], [0, -0.02, -1], [-0.25, 1, 0]), -0.13),
    hit: pose(0.06, -0.12, 0.4, at([0, 0, 0], [0, -0.02, -1], [-0.25, 1, 0]), -0.13),
    after: pose(0.03, -0.12, 0.4, at([0, 0, 0], [0, -0.05, -1], [-0.25, 1, 0]), -0.13),
  },
};

const FIST_GUARD = pose(0.1, -0.2, 0.5, at([-0.1, -0.02, 0.27], [0.5, 0.6, -0.5], [0.15, 0.95, 0.35]), at([0.1, 0.0, 0.34], [-0.5, 0.6, -0.5], [-0.15, 0.95, 0.35]));
/** One with each hand, turn about. */
const JABS: readonly [Action, Action] = [
  { guard: FIST_GUARD, back: pose(0.06, -0.5, 0.6, at([-0.15, -0.08, 0.14], [0.4, 0.9, 0], [0.1, 0.8, 0.55]), at([0.09, -0.03, 0.34], [-0.3, 0.95, -0.1])), hit: pose(0.18, 0.55, 0.9, at([-0.03, 0.08, 0.82], [0.9, 0.4, 0], [0, 0, 1]), at([0.13, -0.05, 0.22], [-0.3, 0.95, 0])), after: pose(0.14, 0.35, 0.8, at([-0.06, 0.04, 0.58], [0.7, 0.7, 0], [0, 0.35, 0.9]), at([0.12, -0.05, 0.27], [-0.3, 0.95, 0])) },
  { guard: FIST_GUARD, back: pose(0.06, 0.1, 0.6, at([-0.1, -0.05, 0.28], [0.3, 0.95, 0]), at([0.13, -0.06, 0.2], [-0.4, 0.9, 0], [-0.1, 0.8, 0.55])), hit: pose(0.16, -0.5, 0.9, at([-0.12, -0.05, 0.22], [0.3, 0.95, 0]), at([0.03, 0.08, 0.8], [-0.9, 0.4, 0], [0, 0, 1])), after: pose(0.12, -0.35, 0.8, at([-0.11, -0.05, 0.25], [0.3, 0.95, 0]), at([0.06, 0.04, 0.58], [-0.7, 0.7, 0], [0, 0.35, 0.9])) },
];

/** How a weapon sits in the hand when nobody is fighting: tipped down, and gripped nearer its middle. */
const CARRY: Record<Exclude<WeaponId, 'fists'>, { tip: number; slide: number }> = {
  club: { tip: 0.75, slide: 0 },
  stone_axe: { tip: 0.6, slide: -0.15 },
  spear: { tip: 0.12, slide: -0.3 },
  bow: { tip: 0, slide: 0 },
  spear_thrower: { tip: 0.5, slide: 0 },
  blowgun: { tip: -0.1, slide: -0.85 },
};

const mix = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const ease = (t: number): number => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
/** Slow to start and fast at the end, as a swing is. */
const whip = (t: number): number => Math.pow(clamp(t, 0, 1), 2.2);

/* ----------------------------- One fighter ------------------------- */

/** The moving parts of a bow, and whatever is about to be shot. */
interface Armed {
  id: Exclude<WeaponId, 'fists'>;
  /** Fixed in the fist. The model shifts inside it. */
  grip: THREE.Group;
  model: THREE.Group;
  string: THREE.Mesh[];
  shot: THREE.Mesh | null;
}

const CORD = new THREE.CylinderGeometry(0.0022, 0.0022, 1, 4).translate(0, 0.5, 0);
const CORD_MATERIAL = new THREE.MeshStandardMaterial({ color: '#d9c9a4', roughness: 0.9 });
export const SHAFT_MATERIAL = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide });
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const AHEAD: V = [0, 0, 1];

function stretch(cord: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3): void {
  const along = to.clone().sub(from);
  cord.position.copy(from);
  cord.scale.set(1, along.length(), 1);
  cord.quaternion.setFromUnitVectors(Y, along.normalize());
}

function arm(id: Exclude<WeaponId, 'fists'>, materials: Materials): Armed {
  const grip = new THREE.Group();
  const model = weaponModel(id, materials);
  grip.add(model);
  const string = id === 'bow' ? [new THREE.Mesh(CORD, CORD_MATERIAL), new THREE.Mesh(CORD, CORD_MATERIAL)] : [];
  const kind = WEAPONS[id].shot?.kind;
  const shot = kind && id !== 'blowgun' ? new THREE.Mesh(shaft(kind), SHAFT_MATERIAL) : null;
  if (shot) shot.castShadow = true;
  [...string, shot].forEach((part) => part && model.add(part));
  return { id, grip, model, string, shot };
}

/** Where a strike has got to. `draw` is how far back a string or a throw is, 0 once it has gone. */
interface Stage {
  pose(get: (pose: Pose) => V): V;
  num(get: (pose: Pose) => number): number;
  draw: number;
}

function stage(action: Action, move: FightMove, t: number): Stage {
  const weapon = WEAPONS[isWeapon(move.weapon) ? move.weapon : 'fists'];
  const since = t - move.at;
  const loaded = weapon.windup * (weapon.shot ? 0.62 : 0.6);
  const settle = weapon.windup + weapon.recover * 0.35;
  // A bow is held drawn a moment. Everything else goes straight from the wind-up into the blow.
  const drawn = weapon.id === 'bow' || weapon.id === 'blowgun';
  const [from, to, k] = since < loaded ? [action.guard, action.back, ease(since / loaded)] as const
    : since < weapon.windup ? [action.back, action.hit, drawn ? 1 : whip((since - loaded) / (weapon.windup - loaded))] as const
    : since < settle ? [action.hit, action.after, Math.sin(clamp((since - weapon.windup) / (settle - weapon.windup), 0, 1) * 1.571)] as const
    : [action.after, action.guard, ease((since - settle) / (weapon.windup + weapon.recover - settle))] as const;
  return { pose: (get) => mix(get(from), get(to), k), num: (get) => get(from) + (get(to) - get(from)) * k, draw: since >= weapon.windup ? 0 : ease(since / loaded) };
}

/** How far each joint is from the skin that touches the ground, in metres. */
const CLEARANCE = { foot_l: 0.07, foot_r: 0.07, pelvis: 0.12, spine_03: 0.12, Head: 0.09 } as const;

export class Fighting {
  private armed: Armed | null = null;
  /** 0 at ease, 1 standing ready. */
  private ready = 0;
  /** How far the trunk is turned from the hips to face what they aim at, in radians. */
  private swivel = 0;

  constructor(private readonly root: THREE.Object3D, private readonly body: Holder, private readonly materials: Materials) {}

  /** Call once the animation has moved on and the root is where the sim says. */
  update(state: GameState, agent: AgentState, dt: number): void {
    const t = state.clock.seconds;
    const { combat } = state;
    this.root.rotation.x = 0;
    const move = combat.moves[agent.id];
    const live = move && (move.until > t || move.kind === 'down') ? move : null;
    const perched = isPerched(agent.body);
    const onFoot = perched || (agent.body.mode === 'foot' && !agent.anim.startsWith('sit') && agent.anim !== 'lie');
    this.takeUp(onFoot ? combat.wielding[agent.id] : undefined);
    if (live?.kind === 'down' || live?.kind === 'rise') {
      this.ready = 0;
      this.rest(0);
      return this.lie(live, t, agent);
    }
    const wary = onFoot && (inFight(state, agent.id) || (agent.kind === 'player' && underThreat(state)) || live?.kind === 'strike');
    this.ready = clamp(this.ready + (wary ? dt / 0.22 : -dt / 0.5), 0, 1);
    if (!onFoot || (this.ready === 0 && !live && !this.armed)) return;

    this.root.updateMatrixWorld(true);
    const striking = live?.kind === 'strike' ? live : null;
    const held = isWeapon(striking?.weapon) ? striking.weapon : this.armed?.id ?? 'fists';
    const action = held === 'fists' ? JABS[striking?.side ?? 0] : ACTIONS[held];
    const now: Stage = striking ? stage(action, striking, t) : { pose: (get: (pose: Pose) => V) => get(action.guard), num: (get: (pose: Pose) => number) => get(action.guard), draw: 0 };
    const share = ease(this.ready);
    const flinch = live?.kind === 'hurt' ? Math.sin(clamp((t - live.at) / (live.until - live.at), 0, 1) * Math.PI) : 0;
    const moving = Math.hypot(agent.body.vx, agent.body.vz);
    const rise = striking?.targetId && WEAPONS[held].shot ? aimAt(state, agent, striking.targetId) : 0;

    // On a bough the legs hang, and the back turns as far as the hips cannot.
    this.swivel = perched && striking ? clamp(angleDelta(agent.body.yaw, striking.yaw), -1.75, 1.75) * ease(Math.min((t - striking.at) / 0.25 + 1, (striking.until - t) / 0.35)) : 0;
    if (!perched) this.stand(now.num((p) => p.stance) * share * clamp(1 - moving / 1.2, 0, 1));
    this.trunk((now.num((p) => p.lean) - rise * 0.4) * share - flinch * 0.32, now.num((p) => p.turn) * share + this.swivel + flinch * (live?.side ? 0.35 : -0.35), flinch, rise);
    if (share > 0) this.arms(held, action, now, share, rise);
    this.rest(1 - share);
    this.load(striking ? now.draw : 0, share, striking !== null && t >= striking.at + WEAPONS[held].windup, rise);
  }

  /** Standing ready, or on the way in or out of it. */
  get braced(): boolean {
    return this.ready > 0;
  }

  /** The hand that has a weapon in it. */
  get hand(): 'l' | 'r' | null {
    return this.armed ? HAND[this.armed.id] : null;
  }

  /** Puts the weapon out of the way while the hands are busy with something else. */
  tuck(away: boolean): void {
    if (this.armed) this.armed.grip.visible = !away;
  }

  private takeUp(id: string | undefined): void {
    const wanted = isWeapon(id) && id !== 'fists' ? id : null;
    if ((this.armed?.id ?? null) === wanted) return;
    this.armed?.grip.removeFromParent();
    this.armed = wanted ? arm(wanted, this.materials) : null;
    if (this.armed) this.body.carry(HAND[this.armed.id], this.armed.grip);
  }

  /** How the weapon lies in the hand: `ease` 1 when simply carried. */
  private rest(at_ease: number): void {
    if (!this.armed) return;
    const { id, model } = this.armed;
    const { tip, slide } = CARRY[id];
    model.rotation.set(tip * at_ease, 0, id === 'blowgun' ? Math.PI : 0);
    // The blowgun's far end is on the little finger's side.
    model.position.set(0, slide * at_ease * (id === 'blowgun' ? -1 : 1), 0);
    if (at_ease > 0.5) this.body.fist(HAND[id]);
  }

  /** Feet apart and knees bent. The body sinks by as much as the legs shorten. */
  private stand(stance: number): void {
    if (stance < 0.02) return;
    const across = this.body.direction(1, 0, 0);
    const lowest = () => Math.min(this.body.joint('foot_l').y, this.body.joint('foot_r').y);
    const before = lowest();
    const [front, back] = [0.52 * stance, 0.3 * stance];
    this.body.bend('thigh_l', across, -front);
    this.body.bend('calf_l', across, front * 1.15);
    this.body.bend('foot_l', across, -front * 0.15);
    this.body.bend('thigh_r', across, back * 0.55);
    this.body.bend('calf_r', across, back * 0.95);
    this.body.bend('foot_r', across, -back * 0.7);
    this.root.position.y -= lowest() - before;
    this.root.updateMatrixWorld(true);
  }

  private trunk(lean: number, turn: number, flinch: number, rise: number): void {
    const [across, up] = [this.body.direction(1, 0, 0), this.body.direction(0, 1, 0)];
    for (const name of ['spine_01', 'spine_02', 'spine_03']) {
      this.body.bend(name, up, turn / 3);
      this.body.bend(name, across, lean / 3);
    }
    // Eyes stay on whoever it is.
    for (const name of ['neck_01', 'Head']) {
      this.body.bend(name, up, -(turn - this.swivel) * 0.46);
      this.body.bend(name, across, -lean * 0.4 - flinch * 0.12 - rise * 0.3);
    }
  }

  private arms(held: WeaponId, action: Action, now: Stage, share: number, rise: number): void {
    const main = held === 'fists' ? 'r' : HAND[held];
    const other = main === 'r' ? 'l' : 'r';
    const [left, right] = [this.body.joint('upperarm_l'), this.body.joint('upperarm_r')];
    const middle = left.clone().add(right).multiplyScalar(0.5);
    const size = this.root.scale.x;
    const tilt = new THREE.Quaternion().setFromAxisAngle(this.body.direction(1, 0, 0), -rise);
    const round = new THREE.Quaternion().setFromAxisAngle(this.body.direction(0, 1, 0), this.swivel);
    const way = (v: V) => this.body.direction(...v).applyQuaternion(tilt).applyQuaternion(round);
    const grasp = (side: 'l' | 'r', where: THREE.Vector3, stick: THREE.Vector3, fingers: V | undefined) => {
      // Straight on from the forearm, guessing the elbow a hand's breadth below and outside the shoulder.
      const elbow = (side === 'l' ? left : right).clone().add(this.body.direction(side === 'l' ? 0.1 : -0.1, -0.24, 0).multiplyScalar(size));
      this.body.grasp(side, where, stick, fingers ? way(fingers) : where.clone().sub(elbow), share);
    };
    const gripOf = (get: (pose: Pose) => Grip) => ({
      at: middle.clone().addScaledVector(way(now.pose((p) => get(p).at)), size),
      stick: way(now.pose((p) => get(p).stick)).normalize(),
      fingers: get(action.guard).fingers || get(action.back).fingers ? now.pose((p) => get(p).fingers ?? AHEAD) : undefined,
    });
    const first = gripOf((p) => p.main);
    if (held === 'blowgun') {
      // The mouthpiece goes to the lips, wherever they are.
      const lips = this.body.partAt('face').add(this.body.direction(0, -0.072, 0.03).multiplyScalar(size));
      const raised = now.num((p) => (p === action.guard ? 0 : 1));
      first.at.lerp(lips.addScaledVector(first.stick, -0.165 * size), raised);
    }
    grasp(main, first.at, first.stick, first.fingers);
    if (typeof action.guard.other === 'number') {
      const along = now.num((p) => p.other as number);
      const second = first.at.clone().addScaledVector(first.stick, along * size);
      grasp(other, second, first.stick, held === 'blowgun' ? [0.25, 1, 0] : held === 'spear' ? [-1, 0.25, 0] : undefined);
      return;
    }
    const second = gripOf((p) => p.other as Grip);
    grasp(other, second.at, second.stick, second.fingers);
  }

  /** The string, and the arrow or dart waiting to go. */
  private load(draw: number, share: number, gone: boolean, rise: number): void {
    if (!this.armed) return;
    const { id, model, string, shot } = this.armed;
    if (id === 'bow') {
      model.updateWorldMatrix(true, false);
      const slack = new THREE.Vector3(0, 0, -BOW.string);
      const nock = slack.clone();
      if (draw > 0) nock.lerp(model.worldToLocal(this.body.partAt('hand_r')), ease(draw * 1.6 - 0.3));
      string.forEach((cord, i) => stretch(cord, new THREE.Vector3(0, i ? -BOW.half : BOW.half, -BOW.string), nock));
      if (shot) {
        shot.visible = share > 0.6 && !gone;
        const way = new THREE.Vector3(0.02, 0, 0).sub(nock).normalize();
        shot.quaternion.setFromUnitVectors(Z, way);
        shot.position.copy(nock).addScaledVector(way, shaftLength('arrow'));
      }
    }
    if (id === 'spear_thrower' && shot) {
      model.updateWorldMatrix(true, false);
      shot.visible = share > 0.6 && !gone;
      const level = this.body.direction(0, Math.sin(rise + 0.05), Math.cos(rise)).applyAxisAngle(this.body.direction(0, 1, 0), this.swivel).applyQuaternion(model.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize();
      shot.quaternion.setFromUnitVectors(Z, level);
      shot.position.set(0, THROWER.hook, 0.03).addScaledVector(level, shaftLength('long_dart'));
    }
  }

  /** Over backwards, on the back, and up again. */
  private lie(move: FightMove, t: number, agent: AgentState): void {
    const { x, z, yaw } = agent.body;
    const since = t - move.at;
    const over = move.kind === 'down' ? Math.pow(clamp(since / 0.55, 0, 1), 1.7) : 1 - ease(since / (move.until - move.at));
    const settle = move.kind === 'down' ? clamp(since / 0.55 - 0.4, 0, 1) : over;
    // Lies along the slope, head uphill or down.
    const head = standingHeight(x - Math.sin(yaw) * 1.4, z - Math.cos(yaw) * 1.4);
    const slope = Math.atan2(clamp(head - agent.body.y, -1, 1), 1.4);
    this.root.rotation.order = 'YXZ';
    this.root.rotation.x = -(Math.PI / 2 - slope) * over;
    this.root.updateMatrixWorld(true);
    const across = this.body.direction(1, 0, 0);
    const ahead = this.body.direction(0, 0, 1);
    this.body.bend('thigh_r', across, -0.55 * settle);
    this.body.bend('calf_r', across, 0.95 * settle);
    this.body.bend('foot_r', across, 0.35 * settle);
    this.body.bend('upperarm_l', ahead, 0.75 * settle);
    this.body.bend('upperarm_r', ahead, -0.4 * settle);
    this.body.bend('Head', this.body.direction(0, 1, 0), 0.5 * settle);
    // Getting up starts by curling forward. So does falling.
    const curl = Math.sin(over * Math.PI) * (move.kind === 'down' ? 0.5 : 1.1);
    for (const name of ['spine_01', 'spine_02', 'spine_03']) this.body.bend(name, across, curl / 3);
    for (const side of ['l', 'r']) {
      this.body.bend(`thigh_${side}`, across, -curl * 0.8);
      this.body.bend(`calf_${side}`, across, curl * 1.2);
    }
    // However the body is folded, whatever is lowest rests on the ground.
    const sunk = (names: ReadonlyArray<keyof typeof CLEARANCE>) => Math.max(...names.map((name) => {
      const joint = this.body.joint(name);
      return standingHeight(joint.x, joint.z) + CLEARANCE[name] - joint.y;
    }));
    const back = sunk(['pelvis', 'spine_03', 'Head']);
    const standing = Math.max(back, sunk(['foot_l', 'foot_r']));
    const flat = ease((over - 0.55) / 0.45);
    this.root.position.y += (standing + (back - standing) * flat) * clamp(over * 4, 0, 1);
    this.root.updateMatrixWorld(true);
    // Flat on the back, legs that would go into the ground lie on it instead.
    for (const side of ['l', 'r'] as const) {
      const low = sunk([`foot_${side}`]);
      const leg = this.body.joint(`thigh_${side}`).distanceTo(this.body.joint(`foot_${side}`));
      if (low > 0) this.body.bend(`thigh_${side}`, across, -Math.asin(Math.min(0.9, low / leg)) * flat);
    }
  }
}

/** Someone is fighting the player, or an animal is coming at them. */
function underThreat(state: GameState): boolean {
  const { people, animals } = state.combat;
  return Object.values(people).some(({ foe }) => foe) || Object.values(animals).some(({ mode }) => mode === 'charge');
}

/** How far up or down the target is, as an angle. */
function aimAt(state: GameState, agent: AgentState, id: string): number {
  const target = state.agents[id]?.body ?? state.combat.animals[id];
  if (!target) return 0;
  const lift = id in state.agents ? 0 : -1.1;
  return clamp(Math.atan2(target.y - agent.body.y + lift, Math.max(1, Math.hypot(target.x - agent.body.x, target.z - agent.body.z))), -0.7, 1);
}
