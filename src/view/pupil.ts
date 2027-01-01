/* ================================================================== */
/*  How wide a pupil is. It answers to the light after a fifth of a    */
/*  second, closes fast, and takes three times as long to open again.  */
/*  Resting size and delay follow Pamplona, Oliveira and Baranoski,     */
/*  2009, and the dip after a blink Yoo and others, 2021, as gathered   */
/*  in github.com/dark13b/eye-blink.                                    */
/* ================================================================== */

import { MathUtils } from 'three';

/** An iris is this wide, in millimetres. */
const IRIS = 11.8;
/** Light that reaches an eye, as powers of ten of a blondel: under the open sky at noon, and by a fire at night. */
const LIGHT = { day: 3.4, night: 0.3 };
const DELAY = 0.22;
/** How fast it closes, for each second, and how much slower it opens. */
const CLOSES = 4.2;
const SLOWER = 3;

/** How wide a pupil comes to rest, in millimetres. `light` is 0 for a dark room at night and 1 for the open sky at noon. */
export function restingWidth(light: number): number {
  return 4.9 - 3 * Math.tanh(0.4 * (MathUtils.lerp(LIGHT.night, LIGHT.day, MathUtils.clamp(light, 0, 1)) - 0.5));
}

/** What a blink takes off, in millimetres, by seconds since it. */
export function afterBlink(since: number): number {
  const u = MathUtils.clamp((since - 0.3) / 2.7, 0, 1);
  const peak = 0.6 / 2.7;
  return 0.2 * (u / peak) ** 2 * ((1 - u) / (1 - peak)) ** ((2 * (1 - peak)) / peak);
}

/** One person's pupils. Ask once a frame. */
export class Pupils {
  private seconds = 0;
  private width: number | null = null;
  private speed = 0;
  private blinked = -9;
  /** Changes in the light that the eye has yet to answer. */
  private coming: Array<{ at: number; width: number }> = [];
  private target = 0;

  /** The share of the iris that the pupil takes up, across. */
  update(light: number, shut: number, dt: number): number {
    this.seconds += dt;
    if (shut > 0.8) this.blinked = this.seconds;
    const wanted = restingWidth(light);
    if (this.width === null) this.width = this.target = wanted;
    const last = this.coming[this.coming.length - 1]?.width ?? this.target;
    if (Math.abs(wanted - last) > 0.02) this.coming.push({ at: this.seconds + DELAY, width: wanted });
    while (this.coming.length > 0 && this.coming[0].at <= this.seconds) this.target = (this.coming.shift() as { width: number }).width;
    const gap = this.target - this.width;
    const wish = gap * (gap < 0 ? CLOSES : CLOSES / SLOWER);
    // Muscle does not start at full speed.
    this.speed += (wish - this.speed) * (1 - Math.exp(-dt / 0.06));
    this.width += this.speed * dt;
    // It is never quite still, even in steady light.
    const t = this.seconds;
    const unrest = 0.05 * Math.sin(t * 0.69) + 0.045 * Math.sin(t * 1.19 + 2) + 0.035 * Math.sin(t * 1.76 + 4);
    return MathUtils.clamp((this.width + unrest - afterBlink(this.seconds - this.blinked)) / IRIS, 0.14, 0.68);
  }
}
