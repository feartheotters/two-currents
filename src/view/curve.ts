/* ================================================================== */
/*  The curve of the world. Everything is drawn a little lower the     */
/*  farther off it is, so far banks sink behind the river and a hill   */
/*  comes up over the horizon top first. It is done as each point is   */
/*  drawn: the simulation, and every place in it, stays flat.          */
/* ================================================================== */

import * as THREE from 'three';
import { CURVE_RADIUS } from '../data/planet';
import { swap } from './shaderEdit';

/** Metres of drop for each square metre of distance. */
export const DROP = 1 / (2 * CURVE_RADIUS);
const RATE = DROP.toExponential(6);

/**
 * Lowers `mvPosition`. The world as the river mirrors it (mirror.ts, a camera that is upside down) stays flat: the river finds what it mirrors by flat places.
 * The sun looks along straight lines, and its shadows are cast in the flat world.
 */
export const BEND = /* glsl */ `
  if ( projectionMatrix[ 2 ][ 3 ] != 0.0 ) {
    vec3 skyward = viewMatrix[ 1 ].xyz;
    float overEye = dot( mvPosition.xyz, skyward );
    mvPosition.xyz -= skyward * step( 0.0, skyward.y ) * ( dot( mvPosition.xyz, mvPosition.xyz ) - overEye * overEye ) * ${RATE};
  }
`;

/** How much lower than it is a point is drawn, given the metres across to it. Add it to get back to the flat world. */
export const dropOf = (across: string): string => `( dot( ${across}, ${across} ) * step( 0.0, viewMatrix[ 1 ].y ) * ${RATE} )`;

THREE.ShaderChunk.project_vertex = swap(THREE.ShaderChunk.project_vertex, ['gl_Position = projectionMatrix * mvPosition;', `${BEND}\ngl_Position = projectionMatrix * mvPosition;`]);
