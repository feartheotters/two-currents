/* ================================================================== */
/*  How much light the camera lets in. It works like an eye: it opens  */
/*  in a dim room, closes a little toward a bright door or the sun,    */
/*  and takes longer to get used to the dark than to the light.        */
/* ================================================================== */

import { MathUtils } from 'three';

const EXPOSURE = { day: 0.92, night: 1.5, roomByDay: 1.9, roomByNight: 1.65 };
/** The share of open light at which a place counts as a dark room, and as outdoors. */
const OPEN = { dark: 0.16, bright: 0.72 };
/** How far the camera closes when it looks straight into the sun. */
const GLARE = 0.16;
/** How much further it opens in the shade of thick forest. Less by night. Faces are hard to make out there otherwise. */
const SHADE = 0.6;
/** How fast it adjusts, for each second. */
const RATE = { toLight: 2.8, toDark: 1.3 };

export interface Seen {
  /** How much of the light outdoors there is where the player stands and looks, from 0 to 1. */
  open: number;
  /** How thick the forest is where the player stands, from 0 to 1. */
  forest?: number;
  daylight: number;
  /** 1 when the camera looks straight at the sun, 0 or less when it is to the side or behind. */
  towardSun: number;
}

/** The exposure that suits what is in view. */
export function exposureFor({ open, forest = 0, daylight, towardSun }: Seen): number {
  const outdoors = MathUtils.lerp(EXPOSURE.night, EXPOSURE.day, daylight);
  const room = MathUtils.lerp(EXPOSURE.roomByNight, EXPOSURE.roomByDay, daylight);
  const out = MathUtils.smoothstep(open, OPEN.dark, OPEN.bright);
  const glare = GLARE * daylight * out * Math.pow(Math.max(0, towardSun), 6);
  return MathUtils.lerp(room, outdoors, out) * (1 - glare) * (1 + SHADE * forest * (0.4 + 0.6 * daylight) * out);
}

/** One step from the present exposure toward the one that suits. */
export function adjust(now: number, target: number, dt: number): number {
  return now + (target - now) * (1 - Math.exp(-(target < now ? RATE.toLight : RATE.toDark) * dt));
}
