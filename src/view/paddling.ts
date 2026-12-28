/* ================================================================== */
/*  Someone in a canoe. They sit on the seat with their feet braced,   */
/*  and both hands keep hold of the paddle through every stroke: the   */
/*  blade goes in ahead, comes back along the side, lifts out and goes */
/*  forward over the water, and crosses the bow to change sides. They  */
/*  get in and out a foot at a time, low and holding on, over the side */
/*  or down a ladder. The sim says when: see sim/boating.ts.           */
/* ================================================================== */

import * as THREE from 'three';
import { BOAT } from '../data/rules';
import { beamAt, facingAt, HULL, LADDER, outside, progress, riderAt } from '../sim/boating';
import { clamp, lerp, smoothstep } from '../sim/math';
import type { AgentState, Boating, BoatStep, GameState } from '../sim/types';
import type { Boat } from './canoe';
import { limbAt } from './climbPose';
import type { Holder } from './hold';

type Side = 'l' | 'r';
type V = readonly [number, number, number];
const SIDES = [['l', 1], ['r', -1]] as const;
const Y = new THREE.Vector3(0, 1, 0);
const flat = (yaw: number) => new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
const leftOf = (yaw: number) => new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
const turned = (from: number, to: number, share: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * share;
const arc = (share: number) => Math.sin(clamp(share, 0, 1) * Math.PI);

/* ----------------------------- The stroke -------------------------- */

/** Where the paddle and the trunk are. Metres toward the paddle's side, above the water, and ahead of the seat. */
interface Moment {
  grip: V;
  /** A point the blade is on the line to. */
  tip: V;
  lean: number;
  /** Turn of the trunk toward the paddle's side. */
  turn: number;
  /** How far the blade is turned flat to the wind, in radians. */
  feather: number;
}

/** From one catch to the next. The blade is in the water from 0 to 0.5. */
const STROKE: ReadonlyArray<readonly [number, Moment]> = [
  [0, { grip: [0.2, 0.98, 0.5], tip: [0.6, -0.34, 1.06], lean: 0.36, turn: -0.42, feather: 0 }],
  [0.12, { grip: [0.24, 0.96, 0.5], tip: [0.6, -0.56, 0.84], lean: 0.33, turn: -0.3, feather: 0 }],
  [0.3, { grip: [0.26, 0.93, 0.44], tip: [0.6, -0.6, 0.42], lean: 0.22, turn: 0.02, feather: 0 }],
  [0.46, { grip: [0.24, 0.86, 0.42], tip: [0.62, -0.46, 0.0], lean: 0.12, turn: 0.26, feather: 0.1 }],
  [0.58, { grip: [0.16, 0.74, 0.44], tip: [0.86, 0.02, -0.02], lean: 0.1, turn: 0.28, feather: 1.0 }],
  [0.76, { grip: [0.1, 0.74, 0.44], tip: [0.98, 0.12, 0.62], lean: 0.18, turn: -0.08, feather: 1.25 }],
  [0.92, { grip: [0.16, 0.92, 0.48], tip: [0.72, 0.06, 1.1], lean: 0.34, turn: -0.4, feather: 0.35 }],
];
/** Across the knees, blade out over the side, ready to dip. */
const EASE: Moment = { grip: [-0.22, 0.5, 0.36], tip: [1.0, 0.36, 0.62], lean: 0.14, turn: 0, feather: 1.3 };
/** Half way over to the other side: blade high ahead of the bow. */
const OVER: Moment = { grip: [0, 0.66, 0.36], tip: [0, 0.98, 1.5], lean: 0.16, turn: 0, feather: 1.2 };
/** From the grip to the lower hand, and to the middle of the blade, in metres. */
const LOWER_HAND = 0.56;
const BLADE = 1.32;

const mix3 = (a: V, b: V, t: number): V => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const mixed = (a: Moment, b: Moment, t: number): Moment => ({ grip: mix3(a.grip, b.grip, t), tip: mix3(a.tip, b.tip, t), lean: lerp(a.lean, b.lean, t), turn: lerp(a.turn, b.turn, t), feather: lerp(a.feather, b.feather, t) });
/** The same thing done on the other side. */
const mirrored = (a: Moment): Moment => ({ ...a, grip: [-a.grip[0], a.grip[1], a.grip[2]], tip: [-a.tip[0], a.tip[1], a.tip[2]], turn: -a.turn });

/** A smooth line through the numbers of four moments. */
function through(a: number, b: number, c: number, d: number, t: number): number {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

function momentAt(phase: number): Moment {
  const p = ((phase % 1) + 1) % 1;
  const count = STROKE.length;
  let i = count - 1;
  while (STROKE[i][0] > p) i -= 1;
  const [from, to] = [STROKE[i][0], i === count - 1 ? 1 : STROKE[i + 1][0]];
  const t = (p - from) / (to - from);
  const [a, b, c, d] = [-1, 0, 1, 2].map((k) => STROKE[(i + k + count) % count][1]);
  const axis = (get: (m: Moment) => number) => through(get(a), get(b), get(c), get(d), t);
  const triple = (get: (m: Moment) => V): V => [axis((m) => get(m)[0]), axis((m) => get(m)[1]), axis((m) => get(m)[2])];
  return { grip: triple((m) => m.grip), tip: triple((m) => m.tip), lean: axis((m) => m.lean), turn: axis((m) => m.turn), feather: axis((m) => m.feather) };
}

/** The paddle as the body sees it, left positive, and how far each hand is down the shaft. */
export function strokeAt(boat: Pick<Boating, 'stroke' | 'side' | 'phase' | 'sweep'>): { moment: Moment; low: Record<Side, number> } {
  const { side, phase, sweep, stroke } = boat;
  const sided = (moment: Moment): Moment => (side === 1 ? moment : mirrored(moment));
  const hands = (left: number): Record<Side, number> => ({ l: left, r: 1 - left });
  if (stroke === 'rest') return { moment: sided(EASE), low: hands(side === 1 ? 1 : 0) };
  if (phase < 0) {
    const t = clamp(1 + phase / BOAT.cross, 0, 1);
    const across = smoothstep(0, 1, t);
    const [from, to] = [mirrored(STROKE[6][1]), STROKE[0][1]];
    const half = t < 0.5 ? mixed(from, OVER, smoothstep(0, 1, t * 2)) : mixed(OVER, to, smoothstep(0, 1, t * 2 - 1));
    return { moment: sided(half), low: hands(side === 1 ? across : 1 - across) };
  }
  // Backing water is the same stroke the other way round.
  const moment = momentAt(stroke === 'back' ? 0.5 - phase : phase);
  // To turn, the blade goes out wide and further round.
  const wide = sweep * 0.3 * arc(phase * 2) * (phase < 0.5 ? 1 : 0);
  return { moment: sided({ ...moment, grip: [moment.grip[0] - wide * 0.3, moment.grip[1] - wide * 0.4, moment.grip[2]], tip: [moment.tip[0] + wide, moment.tip[1] + wide * 0.2, moment.tip[2]] }), low: hands(side === 1 ? 1 : 0) };
}

/* ----------------------------- One person -------------------------- */

/** Seconds to take up the paddle, and to go from resting to a stroke. */
const TAKE_UP = 0.7;
const START = 0.32;
/** From the seat to the middle of the hips, at size 1. */
const HIPS = 0.1;

export class BoatPose {
  /** How far they have the paddle in hand, and how far into a stroke rather than resting. */
  private held = 0;
  private work = 0;
  private last: Moment = EASE;
  private aboard = false;

  constructor(private readonly root: THREE.Object3D, private readonly poser: Holder) {}

  leave(): void {
    this.aboard = false;
    this.held = 0;
    this.work = 0;
  }

  /** Call once the animation has moved on. `busy` hands are doing something else, so the paddle is put down. */
  update(state: GameState, agent: AgentState, boat: Boat, busy: boolean, dt: number): void {
    const { body } = agent;
    const riding = body.boat;
    if (!riding) return;
    const { step } = riding;
    const paddler = riding.seat === 'stern';
    const wants = paddler && !step && !busy;
    // Whoever is already sitting when they first appear has the paddle in hand.
    this.held = !this.aboard && wants ? 1 : clamp(this.held + (wants ? dt / TAKE_UP : -dt / 0.45), 0, 1);
    this.aboard = true;
    const size = agent.appearance.scale;
    const { moment, low } = strokeAt(riding);
    this.work = clamp(this.work + (riding.stroke === 'rest' ? -dt / 0.5 : dt / START), 0, 1);
    if (riding.stroke !== 'rest') this.last = moment;
    const rest = strokeAt({ ...riding, stroke: 'rest' }).moment;
    const now = mixed(rest, riding.stroke === 'rest' ? this.last : moment, smoothstep(0, 1, this.work));

    this.root.updateMatrixWorld(true);
    const height = this.poser.joint('pelvis').y - this.root.position.y;
    if (step) this.cross(state, agent, boat, step, height, size);
    else this.sit(boat, body.yaw, riding.seat, now, smoothstep(0, 1, this.held), size, busy);
    if (paddler && this.held > 0) this.paddle(boat, now, low, smoothstep(0, 1, this.held), size);
  }

  /** Moves the whole body so that the hips are at a point. */
  private hipsTo(at: THREE.Vector3, yaw: number): void {
    this.root.rotation.y = yaw;
    this.root.updateMatrixWorld(true);
    this.root.position.add(at.clone().sub(this.poser.joint('pelvis')));
    this.root.updateMatrixWorld(true);
  }

  private trunk(lean: number, turn: number): void {
    const { poser } = this;
    const across = poser.direction(1, 0, 0);
    for (const name of ['spine_01', 'spine_02', 'spine_03']) {
      poser.bend(name, across, lean / 3);
      poser.bend(name, Y, turn / 3);
    }
    // Eyes stay on the water ahead.
    poser.bend('neck_01', Y, -turn * 0.45);
    poser.bend('Head', Y, -turn * 0.45);
    poser.bend('neck_01', across, -lean * 0.65);
  }

  /** A point in the boat: metres to the left, above the water line, and ahead of the middle. */
  private inBoat(boat: Boat, left: number, up: number, ahead: number): THREE.Vector3 {
    return boat.hull.localToWorld(new THREE.Vector3(left, up + HULL.sunk, ahead));
  }

  private seatedFoot(boat: Boat, seat: number, way: number, size: number): THREE.Vector3 {
    return this.inBoat(boat, way * 0.13, HULL.floor + 0.02, seat + (0.56 + way * 0.04) * size);
  }

  private sit(boat: Boat, yaw: number, seat: Boating['seat'], now: Moment, held: number, size: number, busy: boolean): void {
    const { poser } = this;
    const at = HULL[seat];
    this.hipsTo(this.inBoat(boat, 0, HULL.seat + HIPS * size, at), yaw);
    this.trunk(lerp(0.16, now.lean, held), now.turn * held);
    const front = flat(yaw);
    for (const [side, way] of SIDES) {
      poser.tread(side, this.seatedFoot(boat, at, way, size), front.clone().addScaledVector(Y, 0.35), front.clone().multiplyScalar(0.35).addScaledVector(Y, -1), front.clone().multiplyScalar(0.3).addScaledVector(Y, 1).addScaledVector(leftOf(yaw), way * 0.3), 1);
    }
    if (held < 1 && !busy) this.handsOnKnees(yaw, 1 - held, size);
  }

  private handsOnKnees(yaw: number, share: number, size: number): void {
    const { poser } = this;
    const front = flat(yaw);
    for (const [side, way] of SIDES) {
      const knee = poser.joint(`calf_${side}`).lerp(poser.joint(`thigh_${side}`), 0.16).addScaledVector(Y, 0.07 * size);
      poser.press(side, knee, front.clone().addScaledVector(leftOf(yaw), -way * 0.2).addScaledVector(Y, -0.3), new THREE.Vector3(0, -1, 0).addScaledVector(front, -0.3), 0.4, share);
    }
  }

  /** Puts the paddle where the stroke has it, and a hand at each place on it. */
  private paddle(boat: Boat, now: Moment, low: Record<Side, number>, share: number, size: number): void {
    const { poser } = this;
    // Seen from the seat, and fitted to the size of whoever sits there.
    const spot = ([left, up, ahead]: V) => this.inBoat(boat, left, HULL.seat + (up - HULL.seat) * (up > 0 ? size : 1), HULL.stern + ahead * size);
    const grip = spot(now.grip);
    const along = spot(now.tip).sub(grip).normalize();
    const left = new THREE.Vector3(1, 0, 0).applyQuaternion(boat.hull.quaternion);
    const across = left.clone().addScaledVector(along, -left.dot(along)).normalize();
    across.applyAxisAngle(along, now.feather * Math.sign(now.tip[0] || 1));
    const lie = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, along, across.clone().cross(along)));
    const { paddle } = boat;
    paddle.position.lerp(grip, share);
    paddle.quaternion.slerp(lie, share);
    paddle.updateMatrixWorld(true);
    boat.held = true;

    const shaft = new THREE.Vector3(0, 1, 0).applyQuaternion(paddle.quaternion);
    const bar = new THREE.Vector3(1, 0, 0).applyQuaternion(paddle.quaternion);
    const reach = smoothstep(0, 0.7, share);
    for (const [side, way] of SIDES) {
      const down = low[side];
      const at = paddle.position.clone().addScaledVector(shaft, 0.03 + down * LOWER_HAND * size);
      // The upper palm lies over the end of the grip, thumb toward the blade's side. The lower fist has its thumb up the shaft.
      const thumb = bar.clone().multiplyScalar(-way * (bar.dot(left) < 0 ? -1 : 1)).lerp(shaft.clone().negate(), smoothstep(0.1, 0.6, down));
      const upper = poser.direction(-way * 0.35, -0.35, 1);
      const lower = poser.direction(-way * 0.45, 0.05, 1);
      poser.grasp(side, at, thumb, upper.lerp(lower, down), reach);
    }
  }

  /** Where the blade is, for the rings it leaves on the water. */
  static blade(boat: Boat): THREE.Vector3 {
    return boat.paddle.localToWorld(new THREE.Vector3(0, BLADE, 0));
  }

  /* ------------------------- In and out -------------------------- */

  private cross(state: GameState, agent: AgentState, boat: Boat, step: BoatStep, height: number, size: number): void {
    const { poser } = this;
    const { body } = agent;
    const level = state.world.waterLevel;
    const seat = HULL[body.boat?.seat ?? 'stern'];
    const place = { x: body.x, z: body.z, yaw: body.yaw };
    const { down, over, along, sit } = progress(step, seat, level);
    const under = riderAt(body, level);
    const edge = outside(step, place, level);
    const ladder = step.by === 'ladder';
    const afloat = step.by === 'water';

    // Which way they face, from the bank to the seat.
    const crossing = ladder ? body.yaw + step.side * Math.PI * 0.5 : facingAt(step.way, step.side, body.yaw);
    const settled = step.side === 0 ? crossing : body.yaw;
    let yaw = turned(step.yaw, crossing, smoothstep(0, ladder ? 0.2 : 0.8, down));
    yaw = turned(yaw, settled, smoothstep(0.45, 1, over));
    yaw = turned(yaw, body.yaw, smoothstep(0, 0.75, sit));

    // How high the hips are: low and balanced inside the boat, and clear of the side on the way over it.
    const crouch = over > 0 ? lerp(0.05, 0.3, smoothstep(0, 0.8, over)) : ladder ? 0.05 : 0.05 * down;
    const hips = new THREE.Vector3(under.x, under.y + height * (1 - crouch), under.z);
    if (over > 0 && over < 1) hips.y += Math.max(0.03, level + HULL.gunwale + 0.14 * size - (lerp(edge.y, level + HULL.floor, 0.5) + height * 0.83)) * arc(over);
    hips.lerp(this.inBoat(boat, 0, HULL.seat + HIPS * size, seat), smoothstep(0.1, 1, sit));
    this.hipsTo(hips, yaw);
    const bow = over > 0 ? 0.2 + 0.5 * smoothstep(0, 0.4, over) : ladder ? 0.12 : 0.2 * down;
    this.trunk(lerp(bow, 0.16, smoothstep(0.35, 1, sit)) + arc(sit) * 0.2, 0);

    const face = flat(yaw);
    const out = leftOf(yaw);
    const feet = this.feet(boat, step, { down, over, along, sit }, edge, crossing, seat, size);
    for (const [side, way] of SIDES) {
      const { at, tilt } = feet[side];
      poser.tread(side, at, face.clone().addScaledVector(Y, tilt), face.clone().multiplyScalar(tilt).addScaledVector(Y, -1), face.clone().addScaledVector(Y, 0.7).addScaledVector(out, way * 0.35), 1);
    }
    if (ladder && over < 0.5) this.rails(step, under.y, edge, crossing, smoothstep(0.02, 0.16, down) * (1 - smoothstep(0.3, 0.48, over)), size);
    const holds = (ladder ? smoothstep(0.42, 0.66, over) : afloat ? smoothstep(0.4, 1, down) : smoothstep(0, 0.22, over)) * (1 - smoothstep(0.45, 0.95, sit));
    if (holds > 0) this.gunwales(boat, step, over, clamp(lerp(step.along, seat + 0.38, along) + 0.3, -2.2, 2.2), yaw, holds);
    if (sit > 0.5) this.handsOnKnees(yaw, smoothstep(0.5, 1, sit), size);
  }

  /** Each foot in turn: to the edge, over the side, along the bottom of the boat, and out in front of the seat. */
  private feet(boat: Boat, step: BoatStep, now: { down: number; over: number; along: number; sit: number }, edge: { x: number; y: number; z: number }, crossing: number, seat: number, size: number): Record<Side, { at: THREE.Vector3; tilt: number }> {
    const ladder = step.by === 'ladder';
    const inward: Side = step.side === -1 ? 'l' : 'r';
    const aft = step.side === 0 && step.way === 'in' ? -1 : 1;
    const foot = (side: Side, way: number): { at: THREE.Vector3; tilt: number } => {
      const first = side === inward;
      const apart = leftOf(crossing).multiplyScalar(way * 0.1 * size);
      const beside = new THREE.Vector3(edge.x, edge.y, edge.z).add(apart);
      if (ladder) beside.addScaledVector(flat(crossing), LADDER.hips);
      const start = new THREE.Vector3(step.x, step.y, step.z).add(leftOf(step.yaw).multiplyScalar(way * 0.1 * size));
      const inside = (ahead: number) => this.inBoat(boat, way * aft * 0.12, HULL.floor + 0.02, ahead);
      if (now.over <= 0) {
        if (ladder) return { at: this.rung(step, now.down, start, beside, side), tilt: 0 };
        const share = first ? smoothstep(0, 0.55, now.down) : smoothstep(0.45, 1, now.down);
        return { at: start.lerp(beside, share).addScaledVector(Y, arc(share) * Math.min(0.09, start.distanceTo(beside) * 0.3)), tilt: 0 };
      }
      const from = ladder ? this.rung(step, 1, start, beside, side) : beside;
      const stand = step.along + (first ? 0.1 : -0.1);
      if (now.over < 1) {
        const share = first ? smoothstep(0.06, 0.5, now.over) : smoothstep(0.5, 0.94, now.over);
        const to = inside(stand);
        const rim = boat.hull.position.y + HULL.sunk + HULL.gunwale + 0.13 * size;
        const lift = Math.max(0.12, rim - (from.y + to.y) / 2);
        return { at: from.clone().lerp(to, share).addScaledVector(Y, lift * arc(share)), tilt: -0.5 * arc(share) };
      }
      const before = seat + 0.5 + (first ? 0.06 : -0.06);
      const steps = Math.max(1, Math.ceil(Math.abs(before - stand) / 0.3));
      const beat = (smoothstep(0, 1, now.along) * steps + (first ? 1 : 0)) / 2;
      const swing = smoothstep(0.5, 1, beat - Math.floor(beat));
      const gone = clamp(((Math.floor(beat) + swing) * 2 - (first ? 1 : 0)) / steps, 0, 1);
      const walked = now.along >= 1 ? 1 : gone;
      const at = inside(lerp(stand, before, walked)).addScaledVector(Y, now.along < 1 ? arc(swing) * 0.08 : 0);
      if (now.sit <= 0) return { at, tilt: 0 };
      const share = first ? smoothstep(0.1, 0.6, now.sit) : smoothstep(0.4, 0.95, now.sit);
      return { at: at.lerp(this.seatedFoot(boat, seat, way, size), share).addScaledVector(Y, arc(share) * 0.06), tilt: 0.35 * share };
    };
    return { l: foot('l', 1), r: foot('r', -1) };
  }

  /** A foot on the ladder. It stays on a rung while the body goes past, and moves two rungs at a time. */
  private rung(step: BoatStep, down: number, start: THREE.Vector3, beside: THREE.Vector3, side: Side): THREE.Vector3 {
    const under = lerp(step.y, beside.y, clamp((down - 0.12) / 0.88, 0, 1));
    const { along, off } = limbAt((under - step.y) / RUNGS, side === 'l' ? 0.5 : 0);
    const on = new THREE.Vector3(beside.x, Math.min(step.y - 0.1, under + along), beside.z).addScaledVector(beside.clone().sub(start).setY(0).normalize(), off * 0.08);
    const share = side === 'l' ? smoothstep(0, 0.14, down) : smoothstep(0.1, 0.24, down);
    return start.clone().lerp(on, share).addScaledVector(Y, arc(share) * 0.1);
  }

  private rails(step: BoatStep, under: number, edge: { x: number; z: number }, crossing: number, share: number, size: number): void {
    if (share <= 0) return;
    const toward = flat(crossing);
    for (const [side, way] of SIDES) {
      const { along, off } = limbAt((under - step.y) / RUNGS, side === 'l' ? 0 : 0.5);
      const at = new THREE.Vector3(edge.x, Math.min(step.y + 0.86, under + along + 1.2 * size), edge.z).addScaledVector(toward, LADDER.hips - off * 0.06).addScaledVector(leftOf(crossing), way * LADDER.half);
      this.poser.grasp(side, at, Y.clone(), toward.clone().addScaledVector(leftOf(crossing), -way * 0.2), share);
    }
  }

  /** Both hands on the sides of the boat, to keep her steady underfoot. */
  private gunwales(boat: Boat, step: BoatStep, over: number, ahead: number, yaw: number, share: number): void {
    const flip = Math.cos(yaw - boat.hull.rotation.y) < 0 ? -1 : 1;
    for (const [side, way] of SIDES) {
      const home = way * flip;
      // Coming over the side, both hands begin on the near edge. One of them goes across once there is weight in the boat.
      const near = step.side === 0 ? home : step.side;
      const across = home === near ? 1 : smoothstep(0.35, 0.6, over);
      const to = lerp(near, home, across);
      const z = ahead - (home === near ? 0 : (1 - across) * 0.45);
      const beam = beamAt(z / HULL.half) - 0.02;
      const at = this.inBoat(boat, to * beam, HULL.gunwale + 0.02 + arc(across) * (home === near ? 0 : 0.12), z);
      this.poser.press(side, at, flat(yaw).addScaledVector(leftOf(yaw), way * 0.35), new THREE.Vector3(0, -1, 0), 0.7, share);
    }
  }
}

/** Metres of ladder in one round of both feet: two rungs. */
const RUNGS = 0.64;
