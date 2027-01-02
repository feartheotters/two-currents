/* ================================================================== */
/*  Held poses for staged scenes: leaning, turning the face to         */
/*  someone, and putting a hand where it belongs. Worked out each      */
/*  frame on top of the animation, so people go on breathing, and from */
/*  where the other person really is, so hands meet on any two bodies. */
/* ================================================================== */

import * as THREE from 'three';
import { smoothstep } from '../sim/math';
import type { BodyPart, HandRest, Hold } from '../sim/scenes';

type Side = 'l' | 'r';
const SIDES: readonly Side[] = ['l', 'r'];
const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;
const UP = new THREE.Vector3(0, 1, 0);
const ARM = /^(clavicle|upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)_/;
/** From the wrist to the middle of the palm, as a share of the way to the knuckles. */
const PALM = 0.8;
/** From the palm to the middle of a stick held in it. */
const GRIP = 0.026;
/** A knee less than about this far off the line from hip to ankle, in metres, belongs to a leg that is nearly straight. */
const NEARLY_STRAIGHT = 0.02;

interface HandShape {
  /** Along the fingers and out of the palm, in the hand bone's own space. */
  fingers: THREE.Vector3;
  palm: THREE.Vector3;
  /** Square to both, toward the thumb: the way a stick held in the fist points. */
  thumb: THREE.Vector3;
  /** Wrist to middle knuckle, in metres at scale 1. */
  length: number;
}

interface FootShape {
  /** Toward the toes and down out of the sole, in the foot bone's own space. */
  toes: THREE.Vector3;
  sole: THREE.Vector3;
  /** From the sole to the ankle, and to the ball of the foot, in metres at scale 1. */
  ankle: number;
  ball: number;
}

/** Where an ankle is and how its foot lies, in the world. */
export interface Footing {
  at: THREE.Vector3;
  turn: THREE.Quaternion;
}

/** One leg as it is now. `length` is from the hip to the ankle with the knee straight. */
export interface Leg {
  hip: THREE.Vector3;
  ankle: THREE.Vector3;
  ball: THREE.Vector3;
  turn: THREE.Quaternion;
  length: number;
}

/** Where a palm goes, and which way it lies, in the world. */
interface Rest {
  at: THREE.Vector3;
  fingers: THREE.Vector3;
  palm: THREE.Vector3;
  /** How far the fingers close, 0 to 1. */
  grip: number;
}

const place = (bone: THREE.Object3D) => new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld);
const turnOf = (bone: THREE.Object3D) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(bone.matrixWorld));

/** The rotation that lies along `x` and faces `z`. `z` is squared up to `x` first. */
function basis(x: THREE.Vector3, z: THREE.Vector3): THREE.Quaternion {
  const along = x.clone().normalize();
  const face = z.clone().addScaledVector(along, -z.dot(along)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(along, face.clone().cross(along), face));
}

/** A whole pose, to run on from: every joint, and where the hips were against the place the sim gives. */
export interface Held {
  turns: Map<THREE.Object3D, THREE.Quaternion>;
  root: THREE.Quaternion;
  hips: THREE.Vector3;
}

export class Holder {
  hold: Hold | null = null;
  private partner: Holder | null = null;
  private seconds = 0;
  private readonly bones = new Map<string, THREE.Object3D>();
  /** Bones a pose has turned this frame, as the animation had them. */
  private readonly animated = new Map<THREE.Object3D, THREE.Quaternion>();
  /** Open hands: every finger joint as it is in the bind pose. */
  private readonly open = new Map<string, THREE.Quaternion>();
  private readonly shapes: Record<Side, HandShape>;
  private readonly feet: Record<Side, FootShape>;
  /** From left, up and front to the head bone's own space. */
  private readonly headSpace: THREE.Quaternion;
  /** The way the face points, in the head bone's own space. */
  private readonly forward: THREE.Vector3;

  /** Call while the body stands in its bind pose at the origin, facing +z. */
  constructor(private readonly root: THREE.Object3D, bones: readonly THREE.Bone[], private readonly visage: THREE.Object3D) {
    bones.forEach((bone) => this.bones.set(bone.name, bone));
    this.headSpace = turnOf(this.bone('Head')).invert();
    this.forward = new THREE.Vector3(0, 0, 1).applyQuaternion(this.headSpace);
    const shape = (side: Side): HandShape => {
      const hand = this.bone(`hand_${side}`);
      const wrist = place(hand);
      const fingers = place(this.bone(`middle_01_${side}`)).sub(wrist);
      const across = place(this.bone(`index_01_${side}`)).sub(place(this.bone(`pinky_01_${side}`)));
      const palm = fingers.clone().cross(across).normalize();
      // Arms hang out and down in the bind pose, so palms face in and down.
      if (palm.dot(new THREE.Vector3(-Math.sign(wrist.x), -1, 0)) < 0) palm.negate();
      const own = turnOf(hand).invert();
      const length = fingers.length();
      fingers.normalize();
      const thumb = across.addScaledVector(fingers, -across.dot(fingers)).normalize();
      return { length, fingers: fingers.applyQuaternion(own), palm: palm.applyQuaternion(own), thumb: thumb.applyQuaternion(own) };
    };
    this.shapes = { l: shape('l'), r: shape('r') };
    const footShape = (side: Side): FootShape => {
      const foot = this.bone(`foot_${side}`);
      const own = turnOf(foot).invert();
      return { toes: place(this.bone(`ball_${side}`)).sub(place(foot)).setY(0).normalize().applyQuaternion(own), sole: new THREE.Vector3(0, -1, 0).applyQuaternion(own), ankle: place(foot).y, ball: place(this.bone(`ball_${side}`)).y };
    };
    this.feet = { l: footShape('l'), r: footShape('r') };
    for (const side of SIDES) for (const finger of FINGERS) for (const joint of [1, 2, 3]) this.open.set(`${finger}_0${joint}_${side}`, this.bone(`${finger}_0${joint}_${side}`).quaternion.clone());
  }

  private bone(name: string): THREE.Object3D {
    const bone = this.bones.get(name);
    if (!bone) throw new Error(`No bone called ${name}`);
    return bone;
  }

  /**
   * Puts every bone back as the animation left it. Call before the animation moves on: it only writes the bones
   * that changed, so without this a pose would add to itself frame after frame.
   */
  release(): void {
    this.animated.forEach((turn, bone) => bone.quaternion.copy(turn));
    this.animated.clear();
  }

  /** The pose the body is in right now. `at` is where the sim has it. */
  remember(at: { x: number; y: number; z: number }): Held {
    this.root.updateMatrixWorld(true);
    return { turns: new Map([...this.bones.values()].map((bone) => [bone, bone.quaternion.clone()])), root: this.root.quaternion.clone(), hips: place(this.bone('pelvis')).sub(at as THREE.Vector3) };
  }

  /** Puts a share of an earlier pose back over the one the body has now. Call with everything up to date. `arms` false leaves those to the caller. */
  recall({ turns, root, hips }: Held, at: { x: number; y: number; z: number }, share: number, arms = true): void {
    if (share <= 0) return;
    const pelvis = this.bone('pelvis');
    const wanted = place(pelvis).lerp(hips.clone().add(at as THREE.Vector3), share);
    turns.forEach((turn, bone) => {
      if (!arms && ARM.test(bone.name)) return;
      if (!this.animated.has(bone)) this.animated.set(bone, bone.quaternion.clone());
      bone.quaternion.slerp(turn, share);
    });
    this.root.quaternion.slerp(root, share);
    this.root.updateMatrixWorld(true);
    this.root.position.add(wanted.sub(place(pelvis)));
    this.root.updateMatrixWorld(true);
  }

  /**
   * Lets the arms turn no further than this from how they were a frame ago. True once they have caught up.
   * From hanging down to stretched up is half a turn, and a mix of the two would jump from one way round to the other.
   */
  chase({ turns }: Held, radians: number): boolean {
    let there = true;
    turns.forEach((turn, bone) => {
      if (!ARM.test(bone.name) || turn.angleTo(bone.quaternion) <= radians) return;
      there = false;
      if (!this.animated.has(bone)) this.animated.set(bone, bone.quaternion.clone());
      bone.quaternion.copy(turn.clone().rotateTowards(bone.quaternion, radians));
    });
    this.root.updateMatrixWorld(true);
    return there;
  }

  /** Turns a bone by a rotation given in the world. Without `pass`, the caller brings the bones below it up to date. */
  private rotate(bone: THREE.Object3D, by: THREE.Quaternion, pass = true): void {
    if (!this.animated.has(bone)) this.animated.set(bone, bone.quaternion.clone());
    const parent = bone.parent ? turnOf(bone.parent) : new THREE.Quaternion();
    bone.quaternion.premultiply(parent.clone().invert().multiply(by).multiply(parent));
    if (pass) bone.updateMatrixWorld(true);
  }

  private aim(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3): void {
    this.rotate(bone, new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize()));
  }

  start(hold: Hold | null, partner: Holder | null): void {
    this.hold = hold;
    this.partner = partner;
    this.seconds = 0;
  }

  /** Where a part of the body is in the world right now. */
  partAt(part: BodyPart): THREE.Vector3 {
    if (part === 'face') return place(this.visage);
    if (part === 'chest') return place(this.bone('spine_03'));
    const side = part === 'hand_l' ? 'l' : 'r';
    return place(this.bone(part)).lerp(place(this.bone(`middle_01_${side}`)), PALM);
  }

  /** The top of the left shoulder, a little in from the arm. */
  shoulder(): THREE.Vector3 {
    return place(this.bone('upperarm_l')).lerp(place(this.bone('neck_01')), 0.22).add(this.own(0, 0.055, -0.01).multiplyScalar(this.size));
  }

  /** A direction given as the body's own left, up and front. */
  private own(left: number, up: number, front: number): THREE.Vector3 {
    return new THREE.Vector3(left, up, front).applyQuaternion(turnOf(this.root));
  }

  /** The same, for the head, which may be turned or bowed. */
  private facing(left: number, up: number, front: number): THREE.Vector3 {
    const head = turnOf(this.bone('Head'));
    return new THREE.Vector3(left, up, front).applyQuaternion(this.headSpace.clone().premultiply(head));
  }

  private get size(): number {
    return this.root.scale.x;
  }

  /* ---------------------------- Steps ----------------------------- */
  /*  Both people take each step before either takes the next, since    */
  /*  one's hand goes to where the other's face has ended up.           */

  lean(dt: number): void {
    this.seconds += dt;
    const lean = this.hold?.lean ?? 0;
    if (lean === 0) return;
    const right = this.own(1, 0, 0);
    for (const name of ['spine_01', 'spine_02', 'spine_03']) this.rotate(this.bone(name), new THREE.Quaternion().setFromAxisAngle(right, lean / 3));
  }

  look(): void {
    const { gaze, bow = 0, tip = 0 } = this.hold ?? {};
    if (!gaze || !this.partner) return;
    const [head, neck] = [this.bone('Head'), this.bone('neck_01')];
    const hands = this.partAt('hand_l').add(this.partAt('hand_r')).multiplyScalar(0.5);
    // From head to head, not face to face: with foreheads touching, the two faces are nearly in the same place.
    const target = gaze === 'partner' ? place(this.partner.bone('Head')) : gaze === 'hands' ? hands : place(head).add(this.own(0, 0, 10));
    const now = () => this.forward.clone().applyQuaternion(turnOf(head));
    const wanted = target.sub(place(head)).normalize();
    // Close to, eyes do most of the looking up or down, and the head only part of it.
    wanted.setY(wanted.y * 0.5).normalize();
    wanted.applyAxisAngle(wanted.clone().cross(UP).normalize(), -bow);
    // The neck does a little under half of the turning.
    this.rotate(neck, new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(now(), wanted), 0.45));
    this.rotate(head, new THREE.Quaternion().setFromUnitVectors(now(), wanted));
    if (tip !== 0) {
      this.rotate(neck, new THREE.Quaternion().setFromAxisAngle(now(), -tip * 0.5));
      this.rotate(head, new THREE.Quaternion().setFromAxisAngle(now(), -tip * 0.5));
    }
  }

  /* ----------------------- Things in the hand ---------------------- */

  /** Where a joint is in the world right now. */
  joint(name: string): THREE.Vector3 {
    return place(this.bone(name));
  }

  /** A direction given as the body's own left, up and front. For poses worked out elsewhere. */
  direction(left: number, up: number, front: number): THREE.Vector3 {
    return this.own(left, up, front);
  }

  /** Turns a bone about one of the body's own axes, on top of the animation. */
  bend(name: string, axis: THREE.Vector3, angle: number): void {
    if (angle !== 0) this.rotate(this.bone(name), new THREE.Quaternion().setFromAxisAngle(axis.clone().normalize(), angle));
  }

  /** Turns the head until the face looks along `front` with its crown toward `crown`, square to it. `share` is how far it goes. */
  face(front: THREE.Vector3, crown: THREE.Vector3, share: number): void {
    const head = this.bone('Head');
    const wanted = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(crown.clone().cross(front), crown, front));
    const by = wanted.multiply(this.headSpace.clone().premultiply(turnOf(head)).invert());
    this.rotate(head, new THREE.Quaternion().slerp(by, share));
  }

  /** Puts a thing in the fist: its +y runs out past the thumb and its +z the way the fingers point. It stays there whatever the arm does. */
  carry(side: Side, thing: THREE.Object3D): void {
    const hand = this.bone(`hand_${side}`);
    const { fingers, palm, thumb, length } = this.shapes[side];
    const scale = this.size / hand.getWorldScale(new THREE.Vector3()).x;
    thing.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(thumb.clone().cross(fingers), thumb, fingers));
    thing.position.copy(fingers).multiplyScalar(length * PALM * scale).addScaledVector(palm, GRIP * scale);
    thing.scale.setScalar(scale);
    hand.add(thing);
  }

  /** Closes one hand on a stick at `at` that runs along `stick` past the thumb. `share` is how far the arm has gone there. */
  grasp(side: Side, at: THREE.Vector3, stick: THREE.Vector3, fingers: THREE.Vector3, share: number): void {
    const shape = this.shapes[side];
    const along = stick.clone().normalize();
    const lie = fingers.clone().addScaledVector(along, -fingers.dot(along)).normalize();
    const turned = Math.sign(shape.palm.dot(shape.fingers.clone().cross(shape.thumb))) || 1;
    const palm = lie.clone().cross(along).multiplyScalar(turned);
    this.put(side, { at: at.clone().addScaledVector(palm, -GRIP * this.size), fingers: lie, palm, grip: 1.25 }, share);
  }

  /** Which way a palm faces in the world right now. */
  palmOf(side: Side): THREE.Vector3 {
    return this.shapes[side].palm.clone().applyQuaternion(turnOf(this.bone(`hand_${side}`)));
  }

  /** Where the feet are, to put them back after the hips have moved. */
  footing(): Record<Side, Footing> {
    const of = (side: Side): Footing => ({ at: place(this.bone(`foot_${side}`)), turn: turnOf(this.bone(`foot_${side}`)) });
    return { l: of('l'), r: of('r') };
  }

  /** The foot that is farther forward. */
  leading(): Side {
    const front = this.own(0, 0, 1);
    return place(this.bone('foot_l')).sub(place(this.bone('foot_r'))).dot(front) > 0 ? 'l' : 'r';
  }

  /** Bends the legs so that both feet are where they were. */
  plant(footing: Record<Side, Footing>): void {
    for (const side of SIDES) {
      this.setFoot(side, footing[side].at, footing[side].turn);
    }
  }

  /** Brings the bones from the root down to each foot up to date, and no others. */
  freshLegs(): void {
    this.bone('ball_l').updateWorldMatrix(true, false);
    this.bone('ball_r').updateWorldMatrix(true, false);
  }

  /** The same for one arm, from the root to the fingertips. */
  freshArm(side: Side): void {
    const shoulder = this.bone(`upperarm_${side}`);
    shoulder.updateWorldMatrix(true, false);
    shoulder.updateMatrixWorld(true);
  }

  leg(side: Side): Leg {
    const [hip, knee, ankle, ball] = [`thigh_${side}`, `calf_${side}`, `foot_${side}`, `ball_${side}`].map((name) => place(this.bone(name)));
    return { hip, ankle, ball, turn: turnOf(this.bone(`foot_${side}`)), length: hip.distanceTo(knee) + knee.distanceTo(ankle) };
  }

  /** Where one arm hangs from, and how far it reaches to the middle of the palm. */
  arm(side: Side): { shoulder: THREE.Vector3; length: number } {
    const [shoulder, elbow, wrist] = [`upperarm_${side}`, `lowerarm_${side}`, `hand_${side}`].map((name) => place(this.bone(name)));
    return { shoulder, length: shoulder.distanceTo(elbow) + elbow.distanceTo(wrist) + this.shapes[side].length * PALM * this.size };
  }

  /** From the ground to the joint at the ball of the foot, standing flat, at scale 1. */
  ballHeight(side: Side): number {
    return this.feet[side].ball;
  }

  /** How a foot lies when its sole is flat on level ground. */
  soleTurn(side: Side, toes: THREE.Vector3): THREE.Quaternion {
    const own = this.feet[side];
    return basis(toes, new THREE.Vector3(0, -1, 0)).multiply(basis(own.toes, own.sole).invert());
  }

  /**
   * Bends one leg so that its ankle is there, with the foot turned so. `loose` legs let the knee fall a little outward, as
   * it does at rest or in a crouch. At 0 the knee keeps to the way the animation bends it, straight ahead in a stride.
   */
  setFoot(side: Side, at: THREE.Vector3, turn: THREE.Quaternion, loose = 1): void {
    const [thigh, calf, foot] = [`thigh_${side}`, `calf_${side}`, `foot_${side}`].map((name) => this.bone(name));
    const knee = this.own(side === 'l' ? 0.3 : -0.3, 0.1, 1);
    if (loose < 1) {
      const hip = place(thigh);
      const along = place(foot).sub(hip).normalize();
      const bent = place(calf).sub(hip);
      bent.addScaledVector(along, -bent.dot(along));
      // A leg that is nearly straight hardly says which way it bends. Then the front decides.
      knee.lerp(bent.addScaledVector(this.own(0, 0, 1), NEARLY_STRAIGHT * this.size).normalize(), 1 - loose);
    }
    this.fold(thigh, calf, foot, at, knee);
    this.rotate(foot, turn.clone().multiply(turnOf(foot).invert()));
  }

  /** Lets the arms hang closer to the sides, by an angle. */
  hang(angle: number): void {
    const front = this.own(0, 0, 1);
    for (const side of SIDES) {
      const arm = this.bone(`upperarm_${side}`);
      arm.parent?.updateWorldMatrix(true, false);
      this.rotate(arm, new THREE.Quaternion().setFromAxisAngle(front, side === 'l' ? -angle : angle), false);
    }
  }

  /**
   * Turns bones about the body's own axes without touching the ones below them, which are brought up to date when they are
   * drawn or next asked for. Each has to be the child of the one before.
   */
  ease(turns: ReadonlyArray<readonly [bone: string, roll: number, yaw: number, pitch: number]>): void {
    const axes = [this.own(0, 0, 1), this.own(0, 1, 0), this.own(1, 0, 0)];
    const [by, one] = [new THREE.Quaternion(), new THREE.Quaternion()];
    turns.forEach(([name, ...angles], n) => {
      const bone = this.bone(name);
      bone.updateWorldMatrix(n === 0, false);
      by.identity();
      angles.forEach((angle, i) => by.premultiply(one.setFromAxisAngle(axes[i], angle)));
      this.rotate(bone, by, false);
      bone.updateWorldMatrix(false, false);
    });
  }

  /** Closes the fingers of one hand where it is. */
  fist(side: Side): void {
    const { fingers, palm } = this.shapes[side];
    const curl = fingers.clone().cross(palm).applyQuaternion(turnOf(this.bone(`hand_${side}`)));
    this.curl(side, curl, 1.25, 1);
  }

  /** `late` hands lie on someone else's hand, so they wait for it. */
  reach(late: boolean): void {
    const { hands, reach = 0 } = this.hold ?? {};
    if (!hands || !this.partner) return;
    const share = reach > 0 ? smoothstep(0, 1, Math.min(1, this.seconds / reach)) : 1;
    for (const side of SIDES) {
      const where = hands[side];
      if (where && (where === 'over_hand') === late) this.put(side, this.restFor(side, where, this.partner), share);
    }
  }

  private restFor(side: Side, where: HandRest, other: Holder): Rest {
    /** +1 on the side of the partner that this hand faces. Their right is on my left. */
    const mirror = side === 'l' ? -1 : 1;
    const size = other.size;
    if (where === 'held') {
      const middle = this.partAt('chest').add(other.partAt('chest')).multiplyScalar(0.5);
      const at = middle.addScaledVector(UP, 0.02).add(this.own(mirror * -0.075, 0, 0));
      // The taller one's hands go underneath, palms up. The other's rest in them.
      const under = this.size > other.size;
      return { at: at.addScaledVector(UP, under ? -0.03 : 0.018), fingers: this.own(mirror * 0.45, under ? -0.1 : 0.12, 0.9), palm: new THREE.Vector3(0, under ? 1 : -1, 0).add(this.own(mirror * 0.3, 0, 0)), grip: under ? 0.08 : 0.3 };
    }
    if (where === 'beside') {
      const at = place(this.bone(`thigh_${side}`)).add(place(other.bone(`thigh_${side === 'l' ? 'r' : 'l'}`))).multiplyScalar(0.5).add(this.own(0, -0.05, 0.05));
      return { at: at.add(this.own(mirror * 0.014, 0, 0)), fingers: this.own(0, -0.95, 0.3), palm: this.own(-mirror, 0, 0), grip: 0.6 };
    }
    if (where === 'cheek') {
      const at = other.partAt('face').add(other.facing(mirror * 0.098 * size, -0.092 * size, -0.05 * size));
      return { at, fingers: other.facing(mirror * 0.22, 0.4, -0.88), palm: other.facing(-mirror, 0.12, -0.12), grip: 0.12 };
    }
    if (where === 'over_hand') {
      // Over the partner's hand on this side of my own face.
      const theirs = side === 'l' ? 'r' : 'l';
      const shape = other.shapes[theirs];
      const turn = turnOf(other.bone(`hand_${theirs}`));
      const palm = shape.palm.clone().applyQuaternion(turn);
      return { at: other.partAt(`hand_${theirs}`).addScaledVector(palm, -0.034), fingers: shape.fingers.clone().applyQuaternion(turn).add(this.own(0, 0.5, 0)), palm, grip: 0.3 };
    }
    const shoulder = place(other.bone(`upperarm_${side === 'l' ? 'r' : 'l'}`));
    if (where === 'shoulder') return { at: shoulder.add(other.own(mirror * -0.035, 0.062, 0.0)), fingers: other.own(mirror * -0.25, -0.12, -0.95), palm: other.own(mirror * -0.12, -1, 0), grip: 0.28 };
    const elbow = place(other.bone(`lowerarm_${side === 'l' ? 'r' : 'l'}`));
    return { at: shoulder.lerp(elbow, 0.55).add(other.own(mirror * 0.055, 0, 0.012)), fingers: other.own(0, 0.35, -0.95), palm: other.own(-mirror, 0, -0.1), grip: 0.42 };
  }

  /** Bends a limb of two bones so that its end comes to `target`, by the law of cosines, with the joint toward `pole`. */
  private fold(upper: THREE.Object3D, lower: THREE.Object3D, end: THREE.Object3D, target: THREE.Vector3, pole: THREE.Vector3): void {
    const root = place(upper);
    const [a, b] = [root.distanceTo(place(lower)), place(lower).distanceTo(place(end))];
    const along = target.clone().sub(root);
    const reach = Math.min(along.length(), a + b - 0.002);
    along.normalize();
    pole.addScaledVector(along, -pole.dot(along)).normalize();
    const cos = THREE.MathUtils.clamp((a * a + reach * reach - b * b) / (2 * a * reach), -1, 1);
    const joint = root.clone().addScaledVector(along, a * cos).addScaledVector(pole, a * Math.sqrt(1 - cos * cos));
    this.aim(upper, place(lower).sub(root), joint.sub(root));
    this.aim(lower, place(end).sub(place(lower)), root.clone().addScaledVector(along, reach).sub(place(lower)));
  }

  /** Lays an open or half-closed hand on a surface. `palm` points into it. The elbow hangs, or goes toward `elbow`. */
  press(side: Side, at: THREE.Vector3, fingers: THREE.Vector3, palm: THREE.Vector3, grip: number, share: number, elbow?: THREE.Vector3): void {
    this.put(side, { at, fingers, palm, grip }, share, elbow);
  }

  /** Where a knee is now. */
  knee(side: Side): THREE.Vector3 {
    return place(this.bone(`calf_${side}`));
  }

  /** Sets a sole against a surface. `at` is under the ankle, `sole` points into the surface, and the knee goes toward `knee`. */
  tread(side: Side, at: THREE.Vector3, toes: THREE.Vector3, sole: THREE.Vector3, knee: THREE.Vector3, share: number): void {
    const foot = this.bone(`foot_${side}`);
    const { toes: ownToes, sole: ownSole, ankle } = this.feet[side];
    const lie = basis(toes, sole).multiply(basis(ownToes, ownSole).invert());
    const turned = turnOf(foot).slerp(lie, share);
    const target = place(foot).lerp(at.clone().addScaledVector(sole.clone().normalize(), -ankle * this.size), share);
    this.fold(this.bone(`thigh_${side}`), this.bone(`calf_${side}`), foot, target, knee.clone());
    this.rotate(foot, turned.multiply(turnOf(foot).invert()));
  }

  /** Bends one arm so the palm comes to rest there, by the law of cosines, with the elbow hanging. */
  private put(side: Side, rest: Rest, share: number, elbow = this.own(side === 'l' ? 0.45 : -0.45, -1, -0.25)): void {
    const [upper, lower, hand] = [this.bone(`upperarm_${side}`), this.bone(`lowerarm_${side}`), this.bone(`hand_${side}`)];
    const shape = this.shapes[side];
    const start = turnOf(hand);
    const lie = basis(rest.fingers, rest.palm).multiply(basis(shape.fingers, shape.palm).invert());
    const turned = start.clone().slerp(lie, share);
    const wrist = rest.at.clone().sub(shape.fingers.clone().applyQuaternion(lie).multiplyScalar(shape.length * PALM * this.size));
    const target = place(hand).lerp(wrist, share);

    this.fold(upper, lower, hand, target, elbow);

    // Half of the wrist's twist goes into the forearm, as it does in a real arm.
    const axis = place(hand).sub(place(lower)).normalize();
    const left = turned.clone().multiply(turnOf(hand).invert());
    const twist = 2 * Math.atan2(axis.dot(new THREE.Vector3(left.x, left.y, left.z)), left.w);
    this.rotate(lower, new THREE.Quaternion().setFromAxisAngle(axis, Math.atan2(Math.sin(twist), Math.cos(twist)) * 0.5));
    this.rotate(hand, turned.clone().multiply(turnOf(hand).invert()));

    // Fingers open out flat, then close as much as the pose asks. The thumb only opens.
    this.curl(side, shape.fingers.clone().cross(shape.palm).applyQuaternion(turned), rest.grip, share);
  }

  private curl(side: Side, curl: THREE.Vector3, grip: number, share: number): void {
    const close = new THREE.Quaternion().setFromAxisAngle(curl, grip * share);
    for (const finger of FINGERS) {
      // A closed fist keeps the thumb where the animation has it, folded in.
      if (finger === 'thumb' && grip > 1) continue;
      for (const joint of [1, 2, 3]) {
        const name = `${finger}_0${joint}_${side}`;
        const bone = this.bone(name);
        if (!this.animated.has(bone)) this.animated.set(bone, bone.quaternion.clone());
        bone.quaternion.slerp(this.open.get(name) ?? bone.quaternion, share);
        if (finger !== 'thumb') this.rotate(bone, close, false);
        // From the knuckle out, so each needs only its own matrix. The last takes the fingertip along.
        if (joint === 3) bone.updateMatrixWorld(true);
        else bone.updateWorldMatrix(false, false);
      }
    }
  }
}
