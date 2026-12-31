/* ================================================================== */
/*  Swinging on vines: where lianas are strung between trees, and how  */
/*  a body on one of them moves. Metres, seconds and radians.          */
/* ================================================================== */

/** A liana goes from tree to tree, high up, and another hangs from the middle of it. */
export const VINES = {
  /** How far apart the two trees may stand. */
  span: [7, 13.5],
  /** Where on the trunk it holds, as a share of the height, and how far it sags for each metre across. */
  attach: 0.7,
  sag: 0.07,
  /** From the ground to where the hanging one is tied. Higher than the most, and the trees hold it lower down. */
  height: [6.6, 12],
  /** It ends this far above the ground. */
  ends: 0.55,
  /** No two hang nearer to each other than this. */
  spacing: 7,
  /** Clear room round it, and the most the ground may rise within `swing` metres. */
  room: 2.2,
  swing: 4,
  rise: 1.2,
} as const;

export const SWING = {
  /** On a vine and in the leap from one to the next, a body falls more slowly than off its feet, so that there is time to look. */
  gravity: 13,
  /** From the soles to the upper hand, with the arms stretched up. */
  reach: 1.92,
  /** The feet clear the ground or the river by this much at the lowest, and the hands stay this far below the knot. */
  clear: 0.42,
  below: 2.4,
  /** How hard the legs and the back pump, how wide it will swing for that, and how wide with a leap in mind. */
  pump: 3.4,
  widest: 0.9,
  widestLeap: 1.02,
  /** Shares of the speed lost in a second: always, across the way they steer, and with the legs in the water. */
  drag: 0.03,
  across: 1.3,
  water: 1.6,
  /** How quickly the body comes back in line with the vine, a second. */
  trails: 7,
  /** Sliding down, and pulling the feet up out of the river. */
  slide: 2.4,
  haul: 1.3,
  /** A leap to the next vine: how far off it may be, and how much speed the arms can add along the ground, up and down. */
  far: 11.5,
  near: 3,
  push: 3.4,
  up: 3.4,
  down: 2.4,
  /** Trees this near can be leapt to when no vine is. */
  tree: 7,
  /** Seconds in the air. */
  flight: [0.3, 1.2],
  /** Letting go with nothing to leap to: speed upward. */
  hop: 1.6,
  /** A second press of Jump this soon after the first, in seconds, is a double tap and not a change of mind. */
  twice: 0.6,
  /** A jump from the ground catches a vine this near, and a leap out of a tree one this near. The Act key is offered from `offer`. */
  jump: 3.3,
  fromTree: 7.5,
  offer: 2.2,
  /** Speed across the ground of someone jumping for a vine. */
  dash: 5.6,
} as const;
