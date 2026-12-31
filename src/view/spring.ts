/* ================================================================== */
/*  A weight on a spring, for bodies and limbs that lag behind what    */
/*  carries them.                                                      */
/* ================================================================== */

/** Something heavy on something springy: it is late to follow, and goes a little too far. */
export class Spring {
  at = 0;
  private speed = 0;
  constructor(private readonly quick: number, private readonly damping: number) {}
  to(goal: number, dt: number): number {
    for (let left = Math.min(dt, 0.2); left > 1e-5; left -= 1 / 90) {
      const step = Math.min(left, 1 / 90);
      this.speed += (this.quick ** 2 * (goal - this.at) - 2 * this.damping * this.quick * this.speed) * step;
      this.at += this.speed * step;
    }
    return this.at;
  }
}
