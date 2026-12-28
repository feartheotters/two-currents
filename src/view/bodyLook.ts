/* ================================================================== */
/*  Materials for a person's body. Two each: one solid (skin,          */
/*  underlayer, eyes) and one cut out (hair, brows, lashes).           */
/* ================================================================== */

import * as THREE from 'three';
import type { SkinMaps } from './assets';
import { swap } from './shaderEdit';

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
  dispose(): void;
}

interface Tints {
  skinTint: { value: THREE.Color };
  briefTint: { value: THREE.Color };
  bandTint: { value: THREE.Color };
}

/**
 * Skin that can take any person's tone. The packed map says what each point is. Blue is how much of it is skin, so the
 * tone never stains the eyes or the cloth. Green is roughness: eyes are smooth, and the two pieces of cloth are painted
 * at two different roughnesses to tell them apart.
 */
function bodyMaterial({ map, normalMap, arm }: SkinMaps, tints: Tints): THREE.MeshPhysicalMaterial {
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
    Object.assign(shader.uniforms, tints);
    shader.fragmentShader = swap(
      shader.fragmentShader,
      ['#include <common>', '#include <common>\nuniform vec3 skinTint;\nuniform vec3 briefTint;\nuniform vec3 bandTint;'],
      ['#include <map_fragment>',
        `#include <map_fragment>
  vec4 bodyKind = texture2D( roughnessMap, vRoughnessMapUv );
  vec3 clothTint = mix( bandTint, briefTint, step( 0.87, bodyKind.g ) );
  diffuseColor.rgb *= mix( mix( vec3( 1.0 ), clothTint, step( 0.6, bodyKind.g ) ), skinTint, bodyKind.b );`],
    );
  };
  material.customProgramCacheKey = () => 'body';
  return material;
}

export function createBodyLook(skin: SkinMaps, hairMap: THREE.Texture): BodyLook {
  const tints: Tints = { skinTint: { value: new THREE.Color(1, 1, 1) }, briefTint: { value: new THREE.Color(1, 1, 1) }, bandTint: { value: new THREE.Color(1, 1, 1) } };
  const body = bodyMaterial(skin, tints);
  const hair = new THREE.MeshStandardMaterial({ name: 'hair', map: hairMap, roughness: 0.6, metalness: 0, alphaTest: 0.35, alphaToCoverage: true, side: THREE.DoubleSide });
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
    dispose() {
      body.dispose();
      hair.dispose();
    },
  };
}
