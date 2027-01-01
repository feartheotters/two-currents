/* ================================================================== */
/*  The film the world is shot on: the curve of three.js (ACES), then  */
/*  a grade that takes it from a bright game toward a photograph.      */
/*  Greens turn to olive and every colour gives up a little strength.  */
/*  Greys stay grey. The grade is a plain matrix, so the river can     */
/*  take it off again, and it costs a phone next to nothing.           */
/* ================================================================== */

import * as THREE from 'three';
import { swap } from './shaderEdit';

/** What each colour of the finished picture is made of. Each row adds up to 1, which is what keeps greys grey. */
const GRADE = new THREE.Matrix3(
  0.95, 0.09, -0.04,
  0.04, 0.89, 0.07,
  0.02, 0.1, 0.88,
);
/** The last step of the curve, back to the colours of a screen (ODT_SAT in three.js). */
const TO_SCREEN = new THREE.Matrix3(
  1.60475, -0.53108, -0.07367,
  -0.10208, 1.10813, -0.00605,
  -0.00327, -0.07276, 1.07602,
);
const FINISH = GRADE.clone().multiply(TO_SCREEN);

const glsl = (matrix: THREE.Matrix3): string => `mat3( ${matrix.elements.map((v) => v.toFixed(6)).join(', ')} )`;

THREE.ShaderChunk.tonemapping_pars_fragment = swap(THREE.ShaderChunk.tonemapping_pars_fragment, ['color = ACESOutputMat * color;', `color = ${glsl(GRADE)} * ( ACESOutputMat * color );`]);

/** Takes the finished picture back to the end of the curve. */
export const OFF_FILM_GLSL = glsl(FINISH.clone().invert());

/**
 * What the film makes of a colour. three.js adds haze after the curve, so haze has to go through it here, or the
 * far land and water end in a band of a different colour from the sky.
 */
export function asOnFilm(color: THREE.Color, exposure: number): THREE.Color {
  const [r, g, b] = [color.r, color.g, color.b].map((c) => (c * exposure) / 0.6);
  const fit = (v: number) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
  const seen = new THREE.Vector3(
    fit(0.59719 * r + 0.35458 * g + 0.04823 * b),
    fit(0.076 * r + 0.90834 * g + 0.01566 * b),
    fit(0.0284 * r + 0.13383 * g + 0.83777 * b),
  ).applyMatrix3(FINISH).clampScalar(0, 1);
  return color.setRGB(seen.x, seen.y, seen.z);
}
