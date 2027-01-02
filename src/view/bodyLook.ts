/* ================================================================== */
/*  Materials for a person's body. Two each: one solid (skin,          */
/*  underlayer, eyes) and one cut out (hair, brows, lashes).           */
/* ================================================================== */

import * as THREE from 'three';
import type { SkinMaps } from './assets';
import { EYE_SHEET as EYES, type LidLines } from './eyelids';
import type { Gaze } from './gaze';
import { CAPSULES, flowing, GUIDES, LINKS, type Flowing } from './hairFlow';
import { BROWS } from './hairStrands';
import { irisPicture, PUPIL_IN_PICTURE } from './iris';
import { swap } from './shaderEdit';
import { skinDetail } from './skinDetail';

/** The underlayer's own colour in the texture, as linear light. */
const COTTON = new THREE.Color(0.52, 0.44, 0.31);
/** The hair sheet is grey with this average brightness (sRGB one half, as linear light). */
const HAIR_GREY = 0.2159;

export interface BodyColours {
  skin: string;
  hair: THREE.ColorRepresentation;
  /** How far the hair has gone grey, 0 to 1. `hair` has it already, but brows go grey in their own way. */
  grey: number;
  /** The underlayer's brief and band. Null is plain cotton. */
  brief: string | null;
  band: string | null;
}

export interface BodyLook {
  body: THREE.MeshPhysicalMaterial;
  hair: THREE.MeshStandardMaterial;
  setColours(colours: BodyColours): void;
  /** Turns both eyes, and sets how much of the iris is pupil. */
  setGaze(gaze: Gaze, pupil?: number): void;
  /** How far the lids are shut, for their skin and for the shade they throw on the eye. */
  setLids(shut: number): void;
  /** Ties the eyes to the face they are in: the face anchor's place in the world, and where the lids lie over the ball. */
  setFace(anchor: THREE.Matrix4, lids: LidLines): void;
  /** Where long hair hangs. view/hairFlow.ts writes to it. */
  flowing: Flowing;
  dispose(): void;
}

interface Tints {
  skinTint: { value: THREE.Color };
  briefTint: { value: THREE.Color };
  bandTint: { value: THREE.Color };
  /** To the left, up, inward (each eye toward the nose), and the share of the iris that is pupil. */
  gaze: { value: THREE.Vector4 };
  irisTint: { value: THREE.Vector3 };
  lidShut: { value: number };
  faceTurn: { value: THREE.Matrix4 };
  upperLid: { value: THREE.Vector3 };
  lowerLid: { value: THREE.Vector3 };
}

/** The brown of an iris, as linear light. Everyone here has brown eyes. */
const BROWN = [0.105, 0.044, 0.019] as const;
/** How far the iris reaches from the middle of the eye, in eyeball radii. The model's eyeballs are a third too large. */
const IRIS = 0.335;
const SHEET = { width: EYES.width, height: EYES.height };

/** Where a face of one's own lies in the sheet, in dots: left, top, width, height. tools/fit_face.py has the same numbers. */
const FACE = [752, 400, 232, 256] as const;

let detail: { value: THREE.Texture } | null = null;
let irises: { value: THREE.Texture } | null = null;

/**
 * Light goes a little way into skin and comes out again, red furthest. So the light fades out past where a hard surface
 * would go dark, and the fading edge is red. `skinAmount` is set where the colour is read.
 */
const SOFT_LIGHT = swap(
  THREE.ShaderChunk.lights_physical_pars_fragment,
  ['float dotNL = saturate( dot( geometryNormal, directLight.direction ) );', 'float facing = dot( geometryNormal, directLight.direction );\n\tfloat dotNL = saturate( facing );'],
  [
    'reflectedLight.directSpecular += irradiance * specularBRDF * material.multiScatteringCompensation;',
    `reflectedLight.directSpecular += irradiance * specularBRDF * material.multiScatteringCompensation;
	vec3 past = vec3( 0.15, 0.08, 0.055 ) * skinAmount;
	vec3 soaked = saturate( ( vec3( facing ) + past ) / ( 1.0 + past ) );
	reflectedLight.directDiffuse += max( soaked * soaked * ( 3.0 - 2.0 * soaked ) * 0.35 + soaked * 0.65 - dotNL, vec3( 0.0 ) ) * directLight.color * BRDF_Lambert( material.diffuseColor );`,
  ],
);

/**
 * A strand is a thin cylinder, so it shines in a line across the hair and not in a spot. One sharp line the colour of the
 * light, and a wider one lower down that has been through the hair and taken its colour. Brows and lashes have no strands
 * and no shine: they are flat cards, and would mirror the sun as a white strip on a closed lid.
 */
const STRAND_LIGHT = swap(THREE.ShaderChunk.lights_physical_pars_fragment, [
  'reflectedLight.directSpecular += irradiance * specularBRDF * material.multiScatteringCompensation;',
  `if ( dot( strandAlong, strandAlong ) > 0.0 ) {
		vec3 between = normalize( directLight.direction + geometryViewDir );
		float jitter = ( strandTone - 1.0 ) * 0.11;
		float first = dot( normalize( strandAlong + geometryNormal * ( 0.07 + jitter ) ), between );
		float second = dot( normalize( strandAlong - geometryNormal * ( 0.13 - jitter ) ), between );
		float lit = saturate( dot( geometryNormal, directLight.direction ) * 0.8 + 0.2 );
		float sharp = pow( max( 0.0, 1.0 - first * first ), 110.0 ) * ( 1.0 + 0.8 * nature.y );
		float wide = pow( max( 0.0, 1.0 - second * second ), 16.0 );
		reflectedLight.directSpecular += lit * directLight.color * strandTone * ( vec3( 0.034 ) * sharp + ( material.diffuseColor * 0.6 + 0.0022 ) * wide );
		// Against the sun, light comes through the outer hair, and comes out the brown that is in all dark hair.
		float through = pow( saturate( - dot( directLight.direction, geometryViewDir ) ), 6.0 ) * smoothstep( 0.6, 1.0, length( vStrand ) ) * pow( 1.0 - abs( dot( geometryNormal, geometryViewDir ) ), 2.0 );
		reflectedLight.directDiffuse += through * directLight.color * ( material.diffuseColor + vec3( 0.03, 0.012, 0.004 ) ) * strandTone;
	}`,
], [
  'vec3 diffuse = irradiance * BRDF_Lambert( material.diffuseContribution ) * ( 1.0 - singleScattering - multiScattering );',
  `vec3 diffuse = irradiance * BRDF_Lambert( material.diffuseContribution ) * ( 1.0 - singleScattering - multiScattering );
	if ( dot( strandAlong, strandAlong ) > 0.0 ) {
		// The sky shines along the strands too, or black hair is a hole in the shade.
		float fromSky = dot( strandAlong, normalize( geometryViewDir + viewMatrix[ 1 ].xyz ) );
		reflectedLight.indirectSpecular += irradiance * strandTone * ( 0.003 + 0.008 * ( 1.0 + 0.5 * nature.y ) * pow( max( 0.0, 1.0 - fromSky * fromSky ), 8.0 ) );
	}`,
]);

/** Pores, on top of the shapes in the body's own picture. They fade out by themselves a few steps away. */
const PORES = swap(THREE.ShaderChunk.normal_fragment_maps, [
  'mapN.xy *= normalScale;',
  `mapN.xy *= normalScale * ( 1.0 - lidSkin );
  mapN.xy += ( texture2D( skinDetail, mix( vNormalMapUv, vLidPatch.xy, lidSkin ) * vec2( 17.0, 21.25 ) ).rg * 2.0 - 1.0 ) * 0.22 * skinAmount;`,
]);

/**
 * An eye, worked out for each dot: a white ball with veins, and in front of it a clear bulge, the cornea. What is seen
 * through the bulge is bent by it, so the iris lies a little way in and shifts against its rim as one walks round it.
 * Lengths are in eyeball radii, and directions in the face's own: +X to its left, +Y up, +Z out.
 */
const EYE = `
struct Eye { vec3 colour; vec3 normal; float iris; float wet; };
Eye eyeAt( vec3 at, float inward, mat3 turn, vec3 toViewer ) {
  Eye eye;
  vec3 P = normalize( at );
  float side = gaze.x - inward * gaze.z;
  vec3 ahead = vec3( sin( side ) * cos( gaze.y ), sin( gaze.y ), cos( side ) * cos( gaze.y ) );
  vec3 V = normalize( toViewer * turn );
  float away = length( P - ahead * dot( P, ahead ) );
  float front = step( 0.0, dot( P, ahead ) );
  float bulge = front * ( 1.0 - smoothstep( ${(IRIS * 0.9).toFixed(3)}, ${(IRIS * 1.22).toFixed(3)}, away ) );
  vec3 N = normalize( P - ahead * 0.5 * bulge );

  // The white. Warmer and redder toward the corners, never pure white.
  float corner = smoothstep( 0.25, 0.75, abs( P.x ) );
  float veins = texture2D( irisMap, P.xy * vec2( inward, 1.0 ) * 0.5 + 0.5 ).a;
  vec3 white = mix( vec3( 0.47, 0.41, 0.36 ), vec3( 0.39, 0.275, 0.23 ), corner );
  white *= mix( vec3( 1.0 ), vec3( 0.86, 0.5, 0.45 ), veins * ( 0.5 + 0.5 * corner ) );
  // The fold of pink flesh by the nose.
  white = mix( white, vec3( 0.43, 0.17, 0.13 ), smoothstep( 0.5, 0.66, - P.x * inward ) );

  // The iris, through the cornea.
  vec3 ray = refract( - V, N, 0.746 );
  float mound = max( 0.0, 1.0 - away * away / ${(IRIS * IRIS).toFixed(4)} ) * 0.1;
  float depth = dot( P, ahead ) + mound - ${(Math.sqrt(1 - IRIS * IRIS) - 0.035).toFixed(4)};
  vec3 seen = P + ahead * mound + ray * depth / max( 0.2, - dot( ray, ahead ) );
  vec3 across = normalize( vec3( ahead.z, 0.0, - ahead.x ) );
  vec2 on = vec2( dot( seen, across ), dot( seen, cross( ahead, across ) ) ) / ${IRIS};
  float far = length( on );
  float open = gaze.w;
  float ring = clamp( ( far - open ) / ( 1.0 - open ), 0.0, 1.0 );
  vec3 fibres = texture2D( irisMap, 0.5 + 0.5 * on / max( far, 1e-3 ) * mix( far / open * ${PUPIL_IN_PICTURE}, mix( ${PUPIL_IN_PICTURE}, 0.97, ring ), step( open, far ) ) ).rgb;
  vec3 colour = irisTint * ( 0.35 + 1.5 * fibres.r * fibres.r ) * ( 1.0 - 0.55 * fibres.b );
  colour = mix( colour, irisTint * vec3( 2.1, 2.5, 2.9 ) * ( 0.5 + fibres.r * 0.7 ), fibres.g * 0.4 );
  // The rim is dark, and so is the edge of the pupil.
  colour *= 1.0 - 0.72 * smoothstep( 0.72, 1.0, far );
  #if NUM_DIR_LIGHTS > 0
    // The cornea gathers the sun on the far side of the iris.
    vec3 sun = directionalLights[ 0 ].direction * turn;
    vec2 from = vec2( dot( sun, across ), dot( sun, cross( ahead, across ) ) );
    colour *= 1.0 + 1.1 * smoothstep( 0.1, 0.9, - dot( on, from ) ) * max( 0.0, dot( sun, ahead ) );
  #endif
  colour *= smoothstep( open - 0.035, open + 0.045, far );
  colour = max( colour, vec3( 0.0015 ) );
  eye.iris = front * ( 1.0 - smoothstep( ${(IRIS * 0.9).toFixed(3)}, ${(IRIS * 1.07).toFixed(3)}, away ) );
  eye.colour = mix( white, colour, eye.iris );

  // The upper lid and its lashes shade the eye wherever the lid has come to, and the corners lie deep.
  vec3 curve = vec3( 1.0, P.x * inward, P.x * P.x );
  float low = dot( lowerLid, curve );
  float high = mix( dot( upperLid, curve ), low, clamp( lidShut, -0.2, 1.0 ) );
  float shade = mix( 0.3, 1.0, smoothstep( -0.02, 0.24, high - P.y ) ) * mix( 0.62, 1.0, smoothstep( -0.03, 0.09, P.y - low ) );
  eye.colour *= shade * ( 1.0 - 0.45 * smoothstep( 0.42, 0.78, abs( P.x ) ) );
  // Tears stand along the lower lid in a thin line that leans up and catches the sky.
  float tears = ( 1.0 - smoothstep( 0.012, 0.045, P.y - low ) ) * smoothstep( -0.05, -0.01, P.y - low );
  N = normalize( N + vec3( 0.0, 0.9, 0.0 ) * tears );
  eye.wet = mix( 0.35, 1.0, shade );
  eye.normal = normalize( turn * N );
  return eye;
}`;

/**
 * Skin that can take any person's tone. The packed map says what each point is. Blue is how much of it is skin, so the
 * tone never stains the eyes or the cloth. Green is roughness: eyes are smooth, and the two pieces of cloth are painted
 * at two different roughnesses to tell them apart.
 */
function bodyMaterial({ map, normalMap, arm }: SkinMaps, tints: Tints, face: THREE.Texture | null): THREE.MeshPhysicalMaterial {
  const material = new THREE.MeshPhysicalMaterial({
    name: 'body',
    map,
    normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: arm,
    roughness: 1,
    metalness: 0,
    aoMap: arm,
    aoMapIntensity: 0.9,
    ior: 1.4,
    specularIntensity: 0.75,
    sheen: 0.35,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color('#7a4a38'),
  });
  material.onBeforeCompile = (shader) => {
    detail ??= { value: skinDetail() };
    irises ??= { value: irisPicture() };
    Object.assign(shader.uniforms, tints, { skinDetail: detail, irisMap: irises }, face ? { ownFace: { value: face } } : {});
    shader.vertexShader = swap(
      shader.vertexShader,
      ['#include <common>', '#include <common>\nattribute vec3 onBall;\nattribute vec3 lidPatch;\nuniform float lidShut;\nvarying vec3 vOnBall;\nvarying vec3 vLidPatch;'],
      ['#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
  vOnBall = onBall;
  vLidPatch = lidPatch;
  // A lid rolls as it closes, and the light on it rolls with it.
  if ( lidPatch.z > -0.5 && dot( onBall, onBall ) > 0.5 ) objectNormal = normalize( mix( objectNormal, onBall, clamp( lidShut, 0.0, 1.0 ) ) );`],
    );
    shader.fragmentShader = swap(
      shader.fragmentShader,
      ['#include <common>', `#include <common>\nvarying vec3 vOnBall;\nvarying vec3 vLidPatch;\nuniform float lidShut;\nuniform mat4 faceTurn;\nuniform vec3 irisTint;\nuniform vec3 upperLid;\nuniform vec3 lowerLid;\nuniform sampler2D irisMap;\nfloat lidSkin = 0.0;\nvec3 eyeNormal = vec3( 0.0, 0.0, 1.0 );\nfloat eyeWet = 0.0;\nfloat cornea = 0.0;\nuniform vec3 skinTint;\nuniform vec3 briefTint;\nuniform vec3 bandTint;\nuniform vec4 gaze;\nuniform sampler2D skinDetail;\n${face ? 'uniform sampler2D ownFace;\n' : ''}float skinAmount = 0.0;`],
      ['#include <lights_physical_pars_fragment>', `${SOFT_LIGHT}\n${EYE}`],
      ['#include <map_fragment>',
        `vec2 dot2 = vMapUv * vec2( ${SHEET.width}.0, ${SHEET.height}.0 );
  float eye = step( ${EYES.left}.0, dot2.x ) * step( dot2.x, ${EYES.right}.0 ) * step( ${EYES.top}.0, dot2.y );
  vec4 sampledDiffuseColor = texture2D( map, vMapUv );
  ${face ? `// Its edges are clear, so outside it nothing changes.
  vec4 own = texture2D( ownFace, ( dot2 - vec2( ${FACE[0]}.0, ${FACE[1]}.0 ) ) / vec2( ${FACE[2]}.0, ${FACE[3]}.0 ) );
  sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, own.rgb, own.a );
  ` : ''}lidSkin = max( 0.0, vLidPatch.z ) * smoothstep( 0.1, 0.7, lidShut ) * ( 1.0 - eye );
  if ( lidSkin > 0.0 ) {
    // Shut, the lid wears skin from under the eye, a little darker and redder. Its own is a strip with the fold in it.
    vec3 clean = texture2D( map, vLidPatch.xy ).rgb;
    ${face ? `vec4 ownClean = texture2D( ownFace, ( vLidPatch.xy * vec2( ${SHEET.width}.0, ${SHEET.height}.0 ) - vec2( ${FACE[0]}.0, ${FACE[1]}.0 ) ) / vec2( ${FACE[2]}.0, ${FACE[3]}.0 ) );
    clean = mix( clean, ownClean.rgb, ownClean.a );` : ''}
    sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, clean * vec3( 0.93, 0.87, 0.85 ), lidSkin * 0.9 );
  }
  diffuseColor *= sampledDiffuseColor;
  cornea = 0.0;
  if ( eye > 0.5 ) {
    mat3 turn = mat3( viewMatrix ) * mat3( faceTurn );
    turn = mat3( normalize( turn[ 0 ] ), normalize( turn[ 1 ] ), normalize( turn[ 2 ] ) );
    Eye here = eyeAt( vOnBall, mix( -1.0, 1.0, step( -1023.7, dot2.x - dot2.y ) ), turn, normalize( vViewPosition ) );
    diffuseColor.rgb = here.colour;
    eyeNormal = here.normal;
    eyeWet = here.wet;
    cornea = here.iris;
  }
  vec4 bodyKind = texture2D( roughnessMap, vRoughnessMapUv );
  vec3 clothTint = mix( bandTint, briefTint, step( 0.87, bodyKind.g ) );
  diffuseColor.rgb *= mix( mix( vec3( 1.0 ), clothTint, step( 0.6, bodyKind.g ) ), skinTint, bodyKind.b );
  skinAmount = bodyKind.b * ( 1.0 - eye );
  vec4 patchy = texture2D( skinDetail, vMapUv * vec2( 3.0, 3.75 ) );
  diffuseColor.rgb *= 1.0 + skinAmount * ( patchy.b - 0.5 ) * vec3( 0.16, 0.34, 0.38 );
  // Light goes into the white of an eye too, though not as far.
  skinAmount += eye * ( 1.0 - cornea ) * 0.5;`],
      ['#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
  roughnessFactor = mix( roughnessFactor * ( 1.0 + skinAmount * ( patchy.a - 0.55 ) * 0.7 ), 0.05, eye );`],
      ['#include <normal_fragment_maps>', `${PORES}\n  if ( eye > 0.5 ) normal = eyeNormal;`],
      ['#include <opaque_fragment>',
        `// The wet front of the eye mirrors one bright patch of sky, or of light indoors, a little above whoever is looking.
  if ( eye > 0.5 ) {
    vec3 toward = normalize( vViewPosition );
    vec3 back = reflect( - toward, eyeNormal );
    vec3 sky = back * mat3( viewMatrix );
    // Open sky above the trees, brightest in one wide gap. The tops of the trees cut into it.
    float trees = 0.2 + 0.05 * sin( sky.x * 9.0 + sky.z * 5.0 ) + 0.025 * sin( sky.x * 23.0 - sky.z * 17.0 );
    float above = smoothstep( trees, trees + 0.16, sky.y );
    vec3 gap = normalize( toward + 0.55 * viewMatrix[ 1 ].xyz + vec3( 0.42, 0.0, 0.0 ) );
    float lit = smoothstep( 0.9, 0.985, dot( back, gap ) );
    float mirror = 0.03 + 0.97 * pow( 1.0 - saturate( dot( eyeNormal, toward ) ), 5.0 );
    outgoingLight += irradiance * RECIPROCAL_PI * above * eyeWet * ( mirror * 0.7 + lit * mix( 0.12, 0.85, cornea ) );
  }
  #include <opaque_fragment>`],
    );
  };
  material.customProgramCacheKey = () => (face ? 'body with a face' : 'body');
  return material;
}

/**
 * Long hair goes with the two guides it hangs between, and lies on the body where they would take it through. The light on
 * it turns with it.
 */
/** How far long hair swings out in its own wave at most and how soon it gets there, in metres, and how fast it turns on the way down, in radians a metre. */
const WAVE = { high: '0.013', full: '0.25', turns: '31.0' };
/** How near the body hair starts to bend away from it, in metres. */
const SOFT = '0.012';
const HANGING = `#include <common>
attribute vec4 strand;
attribute vec3 hang;
uniform vec3 lag[ ${GUIDES * (LINKS + 1)} ];
uniform vec3 spot[ ${GUIDES * (LINKS + 1)} ];
uniform vec4 held[ ${CAPSULES * 2} ];
uniform vec2 nature;
varying vec3 vStrand;
vec3 lagAt( int node, float aside ) {
  return mix( lag[ node ], lag[ node + ${LINKS + 1} ], aside );
}
void hangDown( inout vec3 at, inout vec3 along, vec3 facing ) {
  int guide = int( hang.x ) * ${LINKS + 1};
  // Hair keeps to the nearer guide, so little of it is left between two that have parted.
  float aside = smoothstep( 0.15, 0.85, fract( hang.x ) );
  // A curve through the links, not a chain of straight pieces. Past either end it goes on as it was.
  int link = min( int( hang.y + 0.5 ), ${LINKS} );
  float part = min( hang.y - float( link ), 0.5 );
  vec3 here = lagAt( guide + link, aside );
  vec3 above = link > 0 ? lagAt( guide + link - 1, aside ) : vec3( 0.0 );
  vec3 below = link < ${LINKS} ? lagAt( guide + link + 1, aside ) : 2.0 * here - above;
  if ( link == 0 ) above = 2.0 * here - below;
  vec3 slope = ( below - above ) * 0.5;
  vec3 bend = above + below - 2.0 * here;
  at += here + bend * 0.125 + part * ( slope + bend * part * 0.5 );
  float deep = length( strand.xyz );
  vec3 way = normalize( normalize( along ) * hang.z + slope + bend * part );
  // Every lock has a wave of its own. It opens up under its own weight, so there is more of it toward the tips, and water pulls it straight.
  float down = hang.y * hang.z;
  float swell = nature.x * ( 1.0 - 0.75 * nature.y ) * ${WAVE.high} * smoothstep( 0.0, ${WAVE.full}, down ) * ( deep - 0.35 );
  float turn = ${WAVE.turns} * down * ( 0.85 + 0.3 * strand.w ) + 1.3 * hang.x + 2.4 * strand.w;
  vec3 side = normalize( cross( way, facing ) );
  at += swell * ( side * sin( turn ) + facing * ( 0.3 + 0.25 * cos( turn ) ) );
  way += swell * ${WAVE.turns} * ( side * cos( turn ) - facing * 0.25 * sin( turn ) );
  // The deeper a layer, the closer to the body. The shell under them all touches it. Wet hair clings.
  float off = ( deep - 0.5 ) * 0.026 * ( 1.0 - 0.5 * nature.y ) + 0.004 * strand.w;
  int next = min( link + 1, ${LINKS} );
  float on = clamp( hang.y - float( link ), 0.0, 1.0 );
  vec3 mine = mix( mix( spot[ guide + link ], spot[ guide + next ], on ), mix( spot[ guide + link + ${LINKS + 1} ], spot[ guide + next + ${LINKS + 1} ], on ), aside );
  for ( int i = 0; i < ${CAPSULES * 2}; i += 2 ) {
    vec3 line = held[ i + 1 ].xyz - held[ i ].xyz;
    vec3 beside = at - held[ i ].xyz;
    vec3 nearest = line * clamp( dot( beside, line ) / max( dot( line, line ), 1e-6 ), 0.0, 1.0 );
    beside -= nearest;
    float gap = length( beside );
    // It bends before it touches, and so runs over a shoulder in a curve.
    float into = clamp( held[ i ].w + off - gap + ${SOFT}, 0.0, ${SOFT} * 2.0 );
    into = max( into * into / ( ${SOFT} * 4.0 ), held[ i ].w + off - gap );
    if ( into <= 0.0 || held[ i ].w < 1e-5 ) continue;
    // Out on the side its guide is on. By itself, one end of a strip would go in front of a shoulder and the other behind it.
    vec3 hub = mine - held[ i ].xyz;
    hub -= line * ( dot( hub, line ) / max( dot( line, line ), 1e-6 ) );
    vec3 outward = normalize( beside / gap + 4.0 * normalize( hub + 1e-5 ) );
    float toward = dot( beside, outward );
    float clear = gap + into;
    float push = sqrt( max( toward * toward - gap * gap + clear * clear, 0.0 ) ) - toward;
    at += mix( beside / gap * into, outward * push, clamp( into * 60.0, 0.0, 1.0 ) );
  }
  along = normalize( way ) * deep;
}`;

export function createBodyLook(skin: SkinMaps, hairMap: THREE.Texture, face: THREE.Texture | null = null): BodyLook {
  const tints: Tints = { skinTint: { value: new THREE.Color(1, 1, 1) }, briefTint: { value: new THREE.Color(1, 1, 1) }, bandTint: { value: new THREE.Color(1, 1, 1) }, gaze: { value: new THREE.Vector4(0, 0, 0, 0.3) }, irisTint: { value: new THREE.Vector3(...BROWN) }, lidShut: { value: 0 }, faceTurn: { value: new THREE.Matrix4() }, upperLid: { value: new THREE.Vector3(0.2, 0, -0.6) }, lowerLid: { value: new THREE.Vector3(-0.3, 0, 0.3) } };
  const body = bodyMaterial(skin, tints, face);
  const hair = new THREE.MeshStandardMaterial({ name: 'hair', map: hairMap, roughness: 0.6, metalness: 0, alphaTest: 0.35, alphaToCoverage: true, side: THREE.DoubleSide });
  const flow = flowing();
  const grey = { value: 0 };
  hair.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, flow, { grey });
    shader.vertexShader = swap(
      shader.vertexShader,
      ['#include <common>', HANGING],
      ['#include <skinning_vertex>',
        `#include <skinning_vertex>
  vec3 along = mat3( bindMatrixInverse ) * mat3( skinMatrix ) * mat3( bindMatrix ) * strand.xyz;
  if ( hang.y > 0.0 ) hangDown( transformed, along, normalize( objectNormal ) );
  vStrand = normalMatrix * along;`],
    );
    shader.fragmentShader = swap(
      shader.fragmentShader,
      ['#include <common>', '#include <common>\nvarying vec3 vStrand;\nuniform vec2 nature;\nuniform float grey;\nvec3 strandAlong = vec3( 0.0 );\nfloat strandTone = 1.0;'],
      ['#include <lights_physical_pars_fragment>', STRAND_LIGHT],
      ['#include <map_fragment>',
        `vec4 sampledDiffuseColor = texture2D( map, vMapUv );
  // A lash is solid, and dark whatever the hair.
  float isHair = step( vMapUv.y, ${BROWS.toFixed(1)} );
  if ( vMapUv.y > 1.5 ) sampledDiffuseColor = vec4( vec3( 0.03 ), 1.0 );
  // Brows go grey later than the hair, and a grey one is soft: white strands beside black ones look drawn on.
  else if ( isHair < 0.5 ) sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, vec3( ${HAIR_GREY} * 0.27 ), grey * 0.85 );
  // The picture has the light of its own studio in it. Set against a blurred copy of itself, only the strands are left.
  float studio = texture2D( map, vMapUv, 4.5 ).g;
  strandTone = mix( 1.0, clamp( sampledDiffuseColor.g / max( studio, 0.02 ), 0.35, 1.9 ), isHair );
  sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, vec3( ${HAIR_GREY} * mix( 1.0, strandTone, 0.75 ) ), isHair );
  strandAlong = dot( vStrand, vStrand ) > 1e-4 ? normalize( vStrand ) : vec3( 0.0 );
  // Hair that lies under other hair is in its shade.
  float open = mix( 1.0, clamp( length( vStrand ) * 1.12, 0.0, 1.0 ), isHair );
  strandTone *= mix( open, 1.0, 0.45 );
  sampledDiffuseColor.rgb *= open;
  diffuseColor *= sampledDiffuseColor;`],
    );
  };
  hair.customProgramCacheKey = () => 'hair';
  const wanted = new THREE.Color();
  /** Sets the multiplier that turns a texture's average colour into the wanted one. */
  const reach = (tint: { value: THREE.Color }, colour: string | null, from: THREE.Color): void => {
    if (!colour) tint.value.setRGB(1, 1, 1);
    else {
      wanted.set(colour);
      tint.value.setRGB(wanted.r / from.r, wanted.g / from.g, wanted.b / from.b);
    }
  };
  return {
    body,
    hair,
    setColours(colours) {
      reach(tints.skinTint, colours.skin, skin.tone);
      reach(tints.briefTint, colours.brief, COTTON);
      reach(tints.bandTint, colours.band, COTTON);
      hair.color.set(colours.hair).multiplyScalar(1 / HAIR_GREY);
      grey.value = colours.grey;
    },
    setGaze({ side, up, inward = 0 }, pupil = tints.gaze.value.w) {
      tints.gaze.value.set(side, up, inward, pupil);
    },
    setLids(shut) {
      tints.lidShut.value = shut;
    },
    setFace(anchor, { upper, lower }) {
      // The matrix itself, not a copy: it is always where the head is.
      tints.faceTurn.value = anchor;
      tints.upperLid.value.copy(upper);
      tints.lowerLid.value.copy(lower);
    },
    flowing: flow,
    dispose() {
      body.dispose();
      hair.dispose();
    },
  };
}
