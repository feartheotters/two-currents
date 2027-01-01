/* ================================================================== */
/*  How people stand when they have nothing to do. Nobody stands on    */
/*  both legs alike: one bears the weight, that hip comes up, the      */
/*  other knee goes slack, and the shoulders tip the other way. Now    */
/*  and then they change legs, look about, or rest their hands.        */
/*  view/footing.ts puts the feet where this says.                     */
/* ================================================================== */

import { hash } from './faceMotion';
import type { Holder } from './hold';
import { Spring } from './spring';

type Side = 'l' | 'r';
/** Hands that hang, one on the hip, or both held in front. */
export type Hands = 'hang' | 'hip' | 'front';

/** Angles in radians. */
const TILT = { hips: 0.085, shoulders: 0.055, turn: 0.06 };
/** Seconds on one leg: at least, and how much longer at most. */
const LEG = { least: 7, more: 13 };
const LOOK = { least: 2.5, more: 6, yaw: 0.34, pitch: 0.09 };
/** Seconds of standing about before the hands find a place. */
const SETTLED = 5;

export class Standing {
  private seconds = 0;
  private nextLeg: number;
  private nextLook = 0;
  private turn = 0;
  private looks = 0;
  private side: number;
  private readonly weight = new Spring(2.7, 0.95);
  private readonly yaw = new Spring(3.4, 1);
  private readonly pitch = new Spring(3.4, 1);
  private look = { yaw: 0, pitch: 0 };
  private hands: Hands = 'hang';
  private share = 0;
  private readonly belly: number;
  /** How far the free foot is put forward and out, in metres at scale 1. */
  private readonly foot = { front: 0.06, out: 0.02 };

  /** `build` is theirs, lean to heavy: hands rest in front of a belly, not in it. */
  constructor(private readonly seed: number, build = 0) {
    this.belly = 0.012 + 0.07 * Math.max(0, build);
    this.side = hash(seed, 11) < 0.5 ? 1 : -1;
    this.side *= 0.65 + 0.35 * hash(seed, 12);
    this.weight.at = this.side;
    this.nextLeg = LEG.least * hash(seed, 13) + 2;
  }

  /** -1 with all the weight on the right leg, 1 on the left. */
  get on(): number {
    return this.weight.at;
  }

  /** Where the foot goes that bears no weight, or nothing for the one that does. */
  foots(side: Side): { front: number; out: number } | null {
    return (side === 'l' ? 1 : -1) * this.side < 0 ? this.foot : null;
  }

  /** The hands are somewhere, or on their way. */
  get resting(): boolean {
    return this.share >= 0.01;
  }

  /** Time goes on. `still`: standing about with nothing in hand. `talking` people keep their head to whoever is there. */
  update(dt: number, still: boolean, talking: boolean): void {
    this.seconds = still ? this.seconds + dt : 0;
    this.nextLeg -= dt;
    this.nextLook -= dt;
    const chance = (i: number) => hash(this.seed + this.turn * 1.37, i);
    if (this.nextLeg <= 0) {
      this.turn += 1;
      this.side = -Math.sign(this.side) * (0.6 + 0.4 * chance(1));
      this.nextLeg = LEG.least + LEG.more * chance(2);
      this.foot.front = -0.02 + 0.11 * chance(3);
      this.foot.out = 0.035 * chance(4);
      const roll = chance(5);
      this.hands = roll < 0.55 ? 'hang' : roll < 0.78 ? 'hip' : 'front';
    }
    if (this.nextLook <= 0) {
      this.looks += 1;
      const at = (i: number) => hash(this.seed + this.looks * 0.73, i);
      // Most looks are short of the far side, and every third comes back to the front.
      const far = this.looks % 3 === 0 ? 0 : 2 * at(6) - 1;
      this.look = { yaw: far * LOOK.yaw, pitch: (2 * at(7) - 1) * LOOK.pitch };
      this.nextLook = LOOK.least + LOOK.more * at(8);
    }
    this.weight.to(this.side, dt);
    const keen = talking ? 0.15 : 1;
    this.yaw.to(still || talking ? this.look.yaw * keen : 0, dt);
    this.pitch.to(still || talking ? this.look.pitch * keen : 0, dt);
    const rests = still && this.hands !== 'hang' && this.seconds > SETTLED;
    this.share += ((rests ? 1 : 0) - this.share) * (1 - Math.exp(-(still ? 2.6 : 9) * dt));
  }

  /** Tips the hips, before the legs are set. `ease` is how far they stand at ease. */
  hips(poser: Holder, ease: number): void {
    poser.ease([['pelvis', this.on * TILT.hips * ease, -this.on * TILT.turn * ease, 0]]);
  }

  /** The trunk and the head, over those hips. */
  trunk(poser: Holder, ease: number): void {
    const back = (-this.on * (TILT.hips + TILT.shoulders) * ease) / 3;
    const turn = (this.on * TILT.turn * 1.4 * ease) / 3;
    const [yaw, pitch] = [this.yaw.at * ease, this.pitch.at * ease];
    const level = this.on * TILT.shoulders * ease * 0.8;
    poser.ease([['spine_01', back, turn, 0], ['spine_02', back, turn, 0], ['spine_03', back, turn + yaw * 0.12, 0], ['neck_01', level * 0.5, yaw * 0.35, pitch * 0.4], ['Head', level * 0.5, yaw * 0.53, pitch * 0.6]]);
  }

  /** The hands, where they rest. */
  rest(poser: Holder, size: number, ease: number): void {
    const share = this.share * ease;
    if (share < 0.01) return;
    const hips = poser.joint('pelvis');
    const from = (left: number, up: number, front: number) => poser.direction(left, up, front).multiplyScalar(size).add(hips);
    if (this.hands === 'hip') {
      const way = this.side > 0 ? 1 : -1;
      poser.freshArm(way > 0 ? 'l' : 'r');
      poser.press(way > 0 ? 'l' : 'r', from(way * 0.165, 0.075, 0.015), poser.direction(-way * 0.35, -0.25, 0.9), poser.direction(-way, -0.1, -0.3), 0.35, share, poser.direction(way, -0.15, -0.55));
      return;
    }
    // One hand holds the other.
    const over = this.side > 0 ? 'l' : 'r';
    for (const side of ['l', 'r'] as const) {
      const way = side === 'l' ? 1 : -1;
      const top = side === over;
      poser.freshArm(side);
      poser.press(side, from(way * (top ? 0.004 : 0.03), top ? 0.062 : 0.05, (top ? 0.196 : 0.168) + this.belly), poser.direction(-way * 0.9, -0.42, 0.05), poser.direction(0, 0, -1), top ? 0.5 : 0.25, share);
    }
  }
}
