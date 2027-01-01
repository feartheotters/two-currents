/* ================================================================== */
/*  The size of the world, and how it closes on itself. Walk far       */
/*  enough east and you come back from the west; the same goes north   */
/*  and south. A place is always given by x and z inside the square    */
/*  -WORLD_HALF to WORLD_HALF. Anything that measures from one thing   */
/*  to another goes through `gap`, or it takes the long way round.     */
/*  To make the world bigger, change WORLD_SIZE. See HANDOFF.md.       */
/* ================================================================== */

/**
 * Metres round the world. A multiple of STEP, so that ground textures, map squares, route-finding squares and small
 * plants all meet at the seam. Old places keep their x and z when it grows.
 */
export const WORLD_STEP = 1100;
export const WORLD_SIZE = WORLD_STEP * 2;
export const WORLD_HALF = WORLD_SIZE / 2;

/** The first valley: the square of land between the two towns and the island, on every side of the middle. */
export const VALLEY_HALF = 300;

/** Things built by hand keep this far from the seam, because they are drawn in one place only. */
export const SEAM_CLEAR = 330;

/** Radius of the curve that far land falls away with, in metres. The true one for this size would be so tight that nothing could be seen. From an eagle at its highest, the horizon is about 690 m off. */
export const CURVE_RADIUS = 5200;

/** How far the ground has dropped below level at this distance from the eye. */
export function curveDrop(away: number): number {
  return (away * away) / (2 * CURVE_RADIUS);
}

/** Brings a coordinate back into the world. */
export function wrap(v: number): number {
  return v >= -WORLD_HALF && v < WORLD_HALF ? v : v - WORLD_SIZE * Math.floor((v + WORLD_HALF) / WORLD_SIZE);
}

/** The short way between two coordinates, given their plain difference. */
export function gap(d: number): number {
  return d >= -WORLD_HALF && d <= WORLD_HALF ? d : d - WORLD_SIZE * Math.round(d / WORLD_SIZE);
}

/** The same coordinate, once more round the world if that brings it nearer to `ref`. May lie outside the square. */
export function nearTo(v: number, ref: number): number {
  return ref + gap(v - ref);
}

/** Metres between two places, the short way. */
export function apart(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.hypot(gap(a.x - b.x), gap(a.z - b.z));
}
