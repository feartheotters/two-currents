/* ================================================================== */
/*  Materials for realistic bodies. Two per person: one solid (skin,   */
/*  underlayer, eyes) and one cut out (hair, brows, lashes).           */
/* ================================================================== */

import * as THREE from 'three';
import type { RealisticParts } from './assets';

/** The underlayer's own colour in the texture, as linear light. */
const COTTON = new THREE.Color(0.52, 0.44, 0.31);
/** The hair sheet is grey with this average brightness (sRGB one half, as linear light). */
const HAIR_GREY = 0.2159;

export interface RealisticLook {
  body: THREE.MeshPhysicalMaterial;
  hair: THREE.MeshStandardMaterial;
  /** Sets a person's own skin and hair colour, and the underlayer's colour (null for plain cotton). */
  setColours(skin: string, hair: string, underlayer: string | null): void;
  dispose(): void;
}

/**
 * Skin that can take any person's tone. The packed map's blue channel says how much of each
 * point is skin, so the tone never stains the eyes or the cloth. Cloth is what is neither skin nor
 * shiny (green is roughness, and eyes are smooth).
 */
function bodyMaterial(parts: RealisticParts, tint: { value: THREE.Color }, clothTint: { value: THREE.Color }): THREE.MeshPhysicalMaterial {
  const { map, normalMap, arm } = parts.skin;
  const material = new THREE.MeshPhysicalMaterial({
    name: 'realistic-body',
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
    shader.uniforms.skinTint = tint;
    shader.uniforms.clothTint = clothTint;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 skinTint;\nuniform vec3 clothTint;')
      .replace('#include <map_fragment>', '#include <map_fragment>\n  vec4 bodyKind = texture2D( roughnessMap, vRoughnessMapUv );\n  diffuseColor.rgb *= mix( mix( vec3( 1.0 ), clothTint, step( 0.6, bodyKind.g ) ), skinTint, bodyKind.b );');
  };
  material.customProgramCacheKey = () => 'realistic-body';
  return material;
}

export function realisticLook(parts: RealisticParts): RealisticLook {
  const tint = { value: new THREE.Color(1, 1, 1) };
  const clothTint = { value: new THREE.Color(1, 1, 1) };
  const body = bodyMaterial(parts, tint, clothTint);
  const hair = new THREE.MeshStandardMaterial({ name: 'realistic-hair', map: parts.hair, roughness: 0.6, metalness: 0, alphaTest: 0.35, side: THREE.DoubleSide });
  const wanted = new THREE.Color();
  return {
    body,
    hair,
    setColours(skinColour, hairColour, underlayer) {
      if (underlayer) wanted.set(underlayer);
      else wanted.copy(COTTON);
      clothTint.value.setRGB(wanted.r / COTTON.r, wanted.g / COTTON.g, wanted.b / COTTON.b);
      wanted.set(skinColour);
      tint.value.setRGB(wanted.r / parts.skinTone.r, wanted.g / parts.skinTone.g, wanted.b / parts.skinTone.b);
      hair.color.set(hairColour).multiplyScalar(1 / HAIR_GREY);
    },
    dispose() {
      body.dispose();
      hair.dispose();
    },
  };
}
