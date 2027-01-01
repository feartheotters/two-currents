/* ================================================================== */
/*  Materials for a person's body. Two each: one solid (skin,          */
/*  underlayer, eyes) and one cut out (hair, brows, lashes).           */
/* ================================================================== */

import * as THREE from 'three';
import type { SkinMaps } from './assets';
import type { Gaze } from './gaze';
import { CAPSULES, flowing, GUIDES, LINKS, type Flowing } from './hairFlow';
import { BROWS } from './hairStrands';
import { swap } from './shaderEdit';
import { skinDetail } from './skinDetail';

/** The underlayer's own colour in the texture, as linear light. */
const COTTON = new THREE.Color(0.52, 0.44, 0.31);
/** The hair sheet is grey with this average brightness (sRGB one half, as linear light). */
const HAIR_GREY = 0.2159;

export interface BodyColours {
  skin: string;
  hair: THREE.ColorRepresentation;
  /** The underlayer's brief and band. Null is plain cotton. */
  brief: string | null;
  band: string | null;
}

export interface BodyLook {
  body: THREE.MeshPhysicalMaterial;
  hair: THREE.MeshStandardMaterial;
  setColours(colours: BodyColours): void;
  /** Turns both eyes. */
  setGaze(gaze: Gaze): void;
  /** Where long hair hangs. view/hairFlow.ts writes to it. */
  flowing: Flowing;
  dispose(): void;
}

interface Tints {
  skinTint: { value: THREE.Color };
  briefTint: { value: THREE.Color };
  bandTint: { value: THREE.Color };
  gaze: { value: THREE.Vector2 };
}

/**
 * Where the eyes are in the texture, in dots from its top left. scripts/packBodies.mjs puts them there. Each eye is a disc
 * seen from the front, so sliding the picture turns the eye. The right one is a mirror image of the left.
 */
const SHEET = { width: 1024, height: 1280 };
const EYES = { left: 14, right: 246, top: 1038, radius: 60, leftMiddle: [173.5, 1106.2], rightMiddle: [82.1, 1196.6] } as const;

/** Where a face of one's own lies in the sheet, in dots: left, top, width, height. tools/fit_face.py has the same numbers. */
const FACE = [752, 400, 232, 256] as const;

let detail: { value: THREE.Texture } | null = null;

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
		float sharp = pow( max( 0.0, 1.0 - first * first ), 110.0 );
		float wide = pow( max( 0.0, 1.0 - second * second ), 16.0 );
		reflectedLight.directSpecular += lit * directLight.color * strandTone * ( vec3( 0.034 ) * sharp + ( material.diffuseColor * 0.6 + 0.0022 ) * wide );
	}`,
], [
  'vec3 diffuse = irradiance * BRDF_Lambert( material.diffuseContribution ) * ( 1.0 - singleScattering - multiScattering );',
  `vec3 diffuse = irradiance * BRDF_Lambert( material.diffuseContribution ) * ( 1.0 - singleScattering - multiScattering );
	if ( dot( strandAlong, strandAlong ) > 0.0 ) {
		// The sky shines along the strands too, or black hair is a hole in the shade.
		float fromSky = dot( strandAlong, normalize( geometryViewDir + viewMatrix[ 1 ].xyz ) );
		reflectedLight.indirectSpecular += irradiance * strandTone * ( 0.003 + 0.008 * pow( max( 0.0, 1.0 - fromSky * fromSky ), 8.0 ) );
	}`,
]);

/** Pores, on top of the shapes in the body's own picture. They fade out by themselves a few steps away. */
const PORES = swap(THREE.ShaderChunk.normal_fragment_maps, [
  'mapN.xy *= normalScale;',
  `mapN.xy *= normalScale;
  mapN.xy += ( texture2D( skinDetail, vNormalMapUv * vec2( 17.0, 21.25 ) ).rg * 2.0 - 1.0 ) * 0.22 * skinAmount;`,
]);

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
    Object.assign(shader.uniforms, tints, { skinDetail: detail }, face ? { ownFace: { value: face } } : {});
    shader.fragmentShader = swap(
      shader.fragmentShader,
      ['#include <common>', `#include <common>\nuniform vec3 skinTint;\nuniform vec3 briefTint;\nuniform vec3 bandTint;\nuniform vec2 gaze;\nuniform sampler2D skinDetail;\n${face ? 'uniform sampler2D ownFace;\n' : ''}float skinAmount = 0.0;`],
      ['#include <lights_physical_pars_fragment>', SOFT_LIGHT],
      ['#include <map_fragment>',
        `vec2 dot2 = vMapUv * vec2( ${SHEET.width}.0, ${SHEET.height}.0 );
  float eye = step( ${EYES.left}.0, dot2.x ) * step( dot2.x, ${EYES.right}.0 ) * step( ${EYES.top}.0, dot2.y );
  float leftEye = step( ${(EYES.leftMiddle[0] + EYES.rightMiddle[0] - EYES.leftMiddle[1] - EYES.rightMiddle[1]) / 2}, dot2.x - dot2.y );
  vec2 onEye = ( dot2 - mix( vec2( ${EYES.rightMiddle.join(', ')} ), vec2( ${EYES.leftMiddle.join(', ')} ), leftEye ) ) / ${EYES.radius}.0;
  vec4 sampledDiffuseColor = texture2D( map, vMapUv + eye * gaze * vec2( mix( 1.0, -1.0, leftEye ), 1.0 ) );
  ${face ? `// Its edges are clear, so outside it nothing changes.
  vec4 own = texture2D( ownFace, ( dot2 - vec2( ${FACE[0]}.0, ${FACE[1]}.0 ) ) / vec2( ${FACE[2]}.0, ${FACE[3]}.0 ) );
  sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, own.rgb, own.a );
  ` : ''}diffuseColor *= sampledDiffuseColor;
  // Whites are never quite white. The picture has a red iris, and everyone here has brown eyes.
  float iris = eye * ( 1.0 - smoothstep( 0.1, 0.3, sampledDiffuseColor.g ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, mix( diffuseColor.rgb * vec3( 1.06, 0.97, 0.86 ), diffuseColor.r * vec3( 1.5, 0.66, 0.27 ), iris ), eye );
  // The upper lid shades the eye, and the corners lie deeper.
  diffuseColor.rgb *= 1.0 - eye * ( 0.6 * smoothstep( 0.02, 0.4, - onEye.y ) + 0.35 * smoothstep( 0.3, 0.85, abs( onEye.x ) ) );
  vec4 bodyKind = texture2D( roughnessMap, vRoughnessMapUv );
  vec3 clothTint = mix( bandTint, briefTint, step( 0.87, bodyKind.g ) );
  diffuseColor.rgb *= mix( mix( vec3( 1.0 ), clothTint, step( 0.6, bodyKind.g ) ), skinTint, bodyKind.b );
  skinAmount = bodyKind.b * ( 1.0 - eye );
  vec4 patchy = texture2D( skinDetail, vMapUv * vec2( 3.0, 3.75 ) );
  diffuseColor.rgb *= 1.0 + skinAmount * ( patchy.b - 0.5 ) * vec3( 0.16, 0.34, 0.38 );`],
      ['#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
  roughnessFactor = mix( roughnessFactor * ( 1.0 + skinAmount * ( patchy.a - 0.55 ) * 0.7 ), 0.07, eye );`],
      ['#include <normal_fragment_maps>', PORES],
      ['#include <opaque_fragment>',
        `// The wet front of the eye mirrors one bright patch of sky, or of light indoors, a little above whoever is looking.
  if ( eye > 0.5 ) {
    vec3 toward = normalize( vViewPosition );
    vec3 bright = normalize( toward + 0.2 * ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz + vec3( 0.16, 0.0, 0.0 ) );
    outgoingLight += irradiance * RECIPROCAL_PI * smoothstep( 0.9945, 0.9985, dot( normalize( vNormal ), normalize( toward + bright ) ) );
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
const HANGING = `#include <common>
attribute vec4 strand;
attribute vec3 hang;
uniform vec3 lag[ ${GUIDES * (LINKS + 1)} ];
uniform vec4 held[ ${CAPSULES * 2} ];
varying vec3 vStrand;
void hangDown( inout vec3 at, inout vec3 along ) {
  int guide = int( hang.x ) * ${LINKS + 1};
  // Hair keeps to the nearer guide, so little of it is left between two that have parted.
  float aside = smoothstep( 0.15, 0.85, fract( hang.x ) );
  int link = min( int( hang.y ), ${LINKS - 1} );
  vec3 above = mix( lag[ guide + link ], lag[ guide + link + ${LINKS + 1} ], aside );
  vec3 below = mix( lag[ guide + link + 1 ], lag[ guide + link + ${LINKS + 2} ], aside );
  float deep = length( strand.xyz );
  at += mix( above, below, min( hang.y - float( link ), 1.0 ) );
  vec3 way = normalize( along ) * hang.z + below - above;
  // The deeper a layer, the closer to the body. The shell under them all touches it.
  float off = ( deep - 0.5 ) * 0.026 + 0.004 * strand.w;
  for ( int i = 0; i < ${CAPSULES * 2}; i += 2 ) {
    vec3 line = held[ i + 1 ].xyz - held[ i ].xyz;
    vec3 beside = at - held[ i ].xyz;
    beside -= line * clamp( dot( beside, line ) / max( dot( line, line ), 1e-6 ), 0.0, 1.0 );
    float gap = length( beside );
    float into = ( held[ i ].w + off - gap ) * step( 1e-5, held[ i ].w );
    if ( into > 0.0 ) at += beside / gap * into;
  }
  along = normalize( way ) * deep;
}`;

export function createBodyLook(skin: SkinMaps, hairMap: THREE.Texture, face: THREE.Texture | null = null): BodyLook {
  const tints: Tints = { skinTint: { value: new THREE.Color(1, 1, 1) }, briefTint: { value: new THREE.Color(1, 1, 1) }, bandTint: { value: new THREE.Color(1, 1, 1) }, gaze: { value: new THREE.Vector2() } };
  const body = bodyMaterial(skin, tints, face);
  const hair = new THREE.MeshStandardMaterial({ name: 'hair', map: hairMap, roughness: 0.6, metalness: 0, alphaTest: 0.35, alphaToCoverage: true, side: THREE.DoubleSide });
  const flow = flowing();
  hair.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, flow);
    shader.vertexShader = swap(
      shader.vertexShader,
      ['#include <common>', HANGING],
      ['#include <skinning_vertex>',
        `#include <skinning_vertex>
  vec3 along = mat3( bindMatrixInverse ) * mat3( skinMatrix ) * mat3( bindMatrix ) * strand.xyz;
  if ( hang.y > 0.0 ) hangDown( transformed, along );
  vStrand = normalMatrix * along;`],
    );
    shader.fragmentShader = swap(
      shader.fragmentShader,
      ['#include <common>', '#include <common>\nvarying vec3 vStrand;\nvec3 strandAlong = vec3( 0.0 );\nfloat strandTone = 1.0;'],
      ['#include <lights_physical_pars_fragment>', STRAND_LIGHT],
      ['#include <map_fragment>',
        `vec4 sampledDiffuseColor = texture2D( map, vMapUv );
  float isHair = step( vMapUv.y, ${BROWS.toFixed(1)} );
  // The picture has the light of its own studio in it. Set against a blurred copy of itself, only the strands are left.
  float studio = texture2D( map, vMapUv, 4.5 ).g;
  strandTone = mix( 1.0, clamp( sampledDiffuseColor.g / max( studio, 0.02 ), 0.35, 1.9 ), isHair );
  sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, vec3( ${HAIR_GREY} * mix( 1.0, strandTone, 0.75 ) ), isHair );
  strandAlong = dot( vStrand, vStrand ) > 1e-4 ? normalize( vStrand ) : vec3( 0.0 );
  // Hair that lies under other hair is in its shade.
  float open = mix( 1.0, clamp( length( vStrand ) * 1.12, 0.0, 1.0 ), isHair );
  strandTone *= open;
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
    },
    setGaze({ side, up }) {
      tints.gaze.value.set((Math.sin(side) * EYES.radius) / SHEET.width, (Math.sin(up) * EYES.radius) / SHEET.height);
    },
    flowing: flow,
    dispose() {
      body.dispose();
      hair.dispose();
    },
  };
}
