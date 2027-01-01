/* ================================================================== */
/*  The air. Haze that glows toward the sun, is dark and green among   */
/*  trees, and mist that lies low over wet ground and the river at     */
/*  daybreak. It takes the place of the plain fog of three.js, in      */
/*  every material at once, and is arithmetic alone but for one read   */
/*  of the map of the trees.                                           */
/* ================================================================== */

import * as THREE from 'three';
import { CANOPY_GLSL, CANOPY_UNIFORMS } from './canopy';
import { dropOf } from './curve';
import type { Sky } from './sky';
import { swap } from './shaderEdit';

/** Mist: how thick it lies for each metre at its base, how fast it thins with height, and how far over the river its base is. */
const MIST = { dawn: 0.011, day: 0.0006, night: 0.0028, thins: 0.34, over: 0.4 };
/** The hours at which morning mist starts to rise, is thickest, and is gone. */
const MORNING = { from: 4.2, thickest: 6.3, gone: 8.6 };

/** Thickness of the haze for someone on the ground, and the metres above it over which it thins. */
const HAZE = { low: 0.0046, from: 5, to: 38 };
/** How deep in haze the farthest trees are, seen from up high: this much leaves a twentieth of them. */
const LAST = 1.73;

const { ShaderChunk, ShaderLib, UniformsLib } = THREE;

/** Toward the sun (x, y, z), strength of the glow; colour of the glow, thickness of the mist; colour of air among trees, height of the mist. */
const air = { value: new Float32Array(12) };
const uniforms = { air, ...CANOPY_UNIFORMS };
for (const kind of ['standard', 'physical', 'lambert', 'basic'] as const) Object.assign(ShaderLib[kind].uniforms, uniforms);
// For materials of our own that take three.js's fog, such as the river.
Object.assign(UniformsLib.fog, uniforms);

ShaderChunk.fog_pars_vertex = swap(ShaderChunk.fog_pars_vertex, ['varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying vec3 vFogRay;']);
ShaderChunk.fog_vertex = swap(ShaderChunk.fog_vertex, ['vFogDepth = - mvPosition.z;', `vFogDepth = - mvPosition.z;\n\tvFogRay = ( vec4( mvPosition.xyz, 0.0 ) * viewMatrix ).xyz;\n\tvFogRay.y += ${dropOf('vFogRay.xz')};`]);
ShaderChunk.fog_pars_fragment = swap(ShaderChunk.fog_pars_fragment, ['varying float vFogDepth;', `varying float vFogDepth;\n\tvarying vec3 vFogRay;\n\tuniform vec4 air[ 3 ];\n${CANOPY_GLSL}`]);
ShaderChunk.fog_fragment = swap(
  ShaderChunk.fog_fragment,
  ['float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );', /* glsl */ `
    float fogFar = length( vFogRay );
    float fogRise = clamp( vFogRay.y * ${MIST.thins}, -6.0, 20.0 );
    float fogMist = air[ 1 ].w * fogFar * exp( - max( 0.0, cameraPosition.y - air[ 2 ].w ) * ${MIST.thins} ) * ( abs( fogRise ) < 0.01 ? 1.0 : ( 1.0 - exp( - fogRise ) ) / fogRise );
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * fogFar * fogFar - fogMist );
    #ifndef CANOPY_READ
      vec3 canopyHere = canopyOver( cameraPosition + vFogRay );
    #endif
    float fogToSun = max( 0.0, dot( vFogRay / fogFar, air[ 0 ].xyz ) );
    fogToSun *= fogToSun;
    vec3 fogTone = mix( fogColor, air[ 2 ].rgb, canopyHere.g * canopyHere.b * 0.8 );
    fogTone = mix( fogTone, air[ 1 ].rgb, air[ 0 ].w * ( 0.5 * fogToSun * fogToSun + 0.4 * pow( fogToSun, 16.0 ) ) );`],
  ['mix( gl_FragColor.rgb, fogColor, fogFactor )', 'mix( gl_FragColor.rgb, fogTone, fogFactor )'],
);

/** Thickness of the mist at an hour of the day. */
export function mistAt(hour: number, daylight: number): number {
  const { smoothstep, lerp } = THREE.MathUtils;
  const morning = smoothstep(hour, MORNING.from, MORNING.thickest) * (1 - smoothstep(hour, MORNING.thickest, MORNING.gone));
  return lerp(lerp(MIST.night, MIST.day, daylight), MIST.dawn, morning);
}

/** Haze lies low. From a hill, a tall tree or a bird one sees farther, as far as there are trees to see. */
export function hazeAt(above: number, farTrees: number): number {
  return THREE.MathUtils.lerp(HAZE.low, LAST / farTrees, THREE.MathUtils.smoothstep(above, HAZE.from, HAZE.to));
}

const glow = new THREE.Color();
const among = new THREE.Color();

/** Once a frame, after the sky. */
export function updateAir(sky: Sky, hours: number, level: number, exposure: number): void {
  const { sunAt, sunColor, daylight } = sky;
  const overcast = sky.uniforms.overcast.value as number;
  const dusk = sky.uniforms.dusk.value as number;
  const horizon = sky.uniforms.horizon.value as THREE.Color;
  sky.film(glow.copy(horizon).lerp(sunColor, 0.45 + 0.25 * dusk).multiplyScalar(1.25), exposure);
  sky.film(among.setRGB(horizon.r * 0.3, horizon.g * 0.37, horizon.b * 0.29), exposure);
  air.value.set([sunAt.x, sunAt.y, sunAt.z, daylight * (1 - overcast), glow.r, glow.g, glow.b, mistAt(hours % 24, daylight), among.r, among.g, among.b, level + MIST.over]);
}
