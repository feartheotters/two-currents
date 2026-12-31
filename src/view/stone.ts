/* ================================================================== */
/*  Bare stone: boulders and cliffs. The picture is not wrapped round  */
/*  a stone, it is thrown at it from the side, the end and above, so   */
/*  no face is ever streaked. A dot reads only the two sides it faces  */
/*  most (biplanar mapping), at two sizes: grains up close, and broad  */
/*  hollows and stains that hide the repeats.                          */
/* ================================================================== */

import * as THREE from 'three';
import type { PlainSurface } from './assets';
import type { Quality } from './quality';
import { swap } from './shaderEdit';

/** Metres to one width of the picture. Both go evenly into the world, so stone meets at the seam. */
const FINE = 1.375;
const BROAD = 5.5;

/** 1 where the graphics chip has time to read the picture at a slant. */
const stoneSharp = { value: 0 };

export function setStoneQuality({ level }: Quality): void {
  stoneSharp.value = level === 'high' ? 1 : 0;
}

export const stoneUniforms = ({ map, normalMap }: PlainSurface) => ({ stoneSharp, stoneMap: { value: map }, stoneNormal: { value: normalMap } });

/** `stoneAt` gives the colour of stone at a place, and which way its bumps lean, both as the world has them. */
export const STONE_GLSL = /* glsl */ `
  uniform sampler2D stoneMap;
  uniform sampler2D stoneNormal;
  uniform float stoneSharp;
  /** Slant and all on High. On Low as blurred as the distance asks for, which phones read faster. */
  #define READ_STONE(picture, at, across, down, blur) (stoneSharp > 0.5 ? textureGrad(picture, at, across, down) : textureLod(picture, at, blur))
  struct Stone { vec3 color; vec3 lean; };
  /** The picture thrown at a stone from one side, sides.x, across the other two. Added on by its share. */
  void throwStone(inout Stone stone, float share, ivec3 sides, vec3 at, vec3 across, vec3 down) {
    // Most of a stone faces one way so plainly that the second side adds nothing.
    if (share <= 0.0) return;
    vec2 p = vec2(at[sides.y], at[sides.z]), px = vec2(across[sides.y], across[sides.z]), py = vec2(down[sides.y], down[sides.z]);
    const float F = ${(1 / FINE).toFixed(8)};
    const float B = ${(1 / BROAD).toFixed(8)};
    float blurB = 0.5 * log2(max(dot(across, across), dot(down, down))) + ${Math.log2(512 / BROAD).toFixed(4)};
    float blurF = blurB + ${Math.log2(BROAD / FINE).toFixed(4)};
    vec3 fine = READ_STONE(stoneMap, p * F, px * F, py * F, blurF).rgb;
    float broad = READ_STONE(stoneMap, p.yx * B, px.yx * B, py.yx * B, blurB).g;
    vec2 bumps = (READ_STONE(stoneNormal, p * F, px * F, py * F, blurF).xy - 0.5) + (READ_STONE(stoneNormal, p.yx * B, px.yx * B, py.yx * B, blurB).yx - 0.5) * 1.8;
    stone.color += fine * (0.35 + 1.9 * broad) * share;
    stone.lean[sides.y] += bumps.x * 2.4 * share;
    stone.lean[sides.z] += bumps.y * 2.4 * share;
  }
  /** across and down are how much the place changes from one dot to the next. */
  Stone stoneAt(vec3 at, vec3 facing, vec3 across, vec3 down) {
    vec3 n = abs(facing);
    // The side faced most, the one faced least, and the one between.
    ivec3 most = n.x > n.y && n.x > n.z ? ivec3(0, 1, 2) : n.y > n.z ? ivec3(1, 2, 0) : ivec3(2, 0, 1);
    ivec3 least = n.x < n.y && n.x < n.z ? ivec3(0, 1, 2) : n.y < n.z ? ivec3(1, 2, 0) : ivec3(2, 0, 1);
    ivec3 next = ivec3(3) - most - least;
    vec2 share = clamp((vec2(n[most.x], n[next.x]) - 0.5773) / 0.4227, 0.0, 1.0);
    share = pow(share, vec2(0.6));
    share /= max(0.0001, share.x + share.y);
    Stone stone = Stone(vec3(0.0), vec3(0.0));
    throwStone(stone, share.x, most, at, across, down);
    throwStone(stone, share.y, next, at, across, down);
    return stone;
  }
`;

/** For stones that stand where their own points say, with no turn on the mesh. */
export function boulderMaterial(picture: PlainSurface): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, stoneUniforms(picture));
    shader.vertexShader = swap(
      shader.vertexShader,
      ['#include <common>', '#include <common>\nvarying vec3 vStoneAt;\nvarying vec3 vStoneFacing;'],
      ['#include <begin_vertex>', '#include <begin_vertex>\nvStoneAt = position;\nvStoneFacing = normal;'],
    );
    shader.fragmentShader = swap(
      shader.fragmentShader,
      ['#include <common>', `#include <common>\nvarying vec3 vStoneAt;\nvarying vec3 vStoneFacing;\n${STONE_GLSL}`],
      ['#include <map_fragment>', 'Stone stone = stoneAt(vStoneAt, normalize(vStoneFacing), dFdx(vStoneAt), dFdy(vStoneAt));\ndiffuseColor.rgb *= stone.color;'],
      ['#include <normal_fragment_maps>', 'normal = normalize(normal + (viewMatrix * vec4(stone.lean, 0.0)).xyz);'],
    );
  };
  return material;
}
