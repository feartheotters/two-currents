/* ================================================================== */
/*  Long hair hangs back from someone who moves, swings out when they  */
/*  turn, and settles. One weight on a spring per person; the hair's   */
/*  own shader bends the hair to it.                                   */
/* ================================================================== */

import { angleDelta, clamp } from '../sim/math';

const PULL = { ahead: 0.022, turn: 0.02, most: 0.13 };
const SPRING = { stiff: 46, damp: 6.5 };
const BREEZE = 0.006;

export class HairSway {
  /** How far the tips of long hair are from hanging straight, in metres: to the body's own left, and forward. */
  left = 0;
  front = 0;
  private speedLeft = 0;
  private speedFront = 0;
  private yaw: number | null = null;
  private seconds = 0;

  /** `vx` and `vz` are how the body moves over the ground, and `yaw` the way it faces. */
  update(vx: number, vz: number, yaw: number, dt: number): void {
    const step = Math.min(dt, 0.05);
    this.seconds += dt;
    const turning = this.yaw === null || dt === 0 ? 0 : clamp(angleDelta(this.yaw, yaw) / dt, -6, 6);
    this.yaw = yaw;
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    const most = (value: number) => clamp(value, -PULL.most, PULL.most);
    const toLeft = most(-(vx * cos - vz * sin) * PULL.ahead + turning * PULL.turn) + BREEZE * Math.sin(this.seconds * 1.3);
    const toFront = most(-(vx * sin + vz * cos) * PULL.ahead) + BREEZE * Math.sin(this.seconds * 0.9 + 1);
    this.speedLeft += ((toLeft - this.left) * SPRING.stiff - this.speedLeft * SPRING.damp) * step;
    this.speedFront += ((toFront - this.front) * SPRING.stiff - this.speedFront * SPRING.damp) * step;
    this.left += this.speedLeft * step;
    // Hair never swings forward into the back it lies on.
    this.front = Math.min(this.front + this.speedFront * step, 0.01);
  }
}
