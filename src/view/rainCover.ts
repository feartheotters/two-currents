/* ================================================================== */
/*  Where roofs keep the rain off. Each roof becomes a small square    */
/*  of heights, taken from the same shape the thatch is laid on. The   */
/*  rain looks its drops up in them, so the graphics card does the     */
/*  work and it costs nothing when it is dry.                          */
/* ================================================================== */

import * as THREE from 'three';
import type { BuildingDef } from '../sim/layout';
import { HOUSE, MALOCA, roofHeight } from './roofShape';

/** Samples along each side of a roof's square. */
export const COVER_SIDE = 48;
/** Stands for open sky: lower than any drop. */
export const OPEN_SKY = -1000;

/** How far a roof reaches from the middle of its house, along it and across it. */
export function roofReach(b: BuildingDef): { x: number; z: number } {
  if (b.kind === 'maloca') return { x: b.halfLength + MALOCA.overhang, z: b.halfWidth + MALOCA.overhang };
  return { x: b.halfLength + HOUSE.endOverhang, z: b.halfWidth + HOUSE.sideOverhang };
}

/** World heights of the thatch, one square after another in the order of the buildings. */
export function coverHeights(buildings: readonly BuildingDef[]): Float32Array {
  const heights = new Float32Array(COVER_SIDE * COVER_SIDE * buildings.length);
  let i = 0;
  for (const b of buildings) {
    const reach = roofReach(b);
    for (let row = 0; row < COVER_SIDE; row += 1) {
      for (let column = 0; column < COVER_SIDE; column += 1) {
        // From -1 to 1 across the roof, at the middle of each sample.
        const [u, v] = [((column + 0.5) / COVER_SIDE) * 2 - 1, ((row + 0.5) / COVER_SIDE) * 2 - 1];
        const covered = b.kind === 'stilt_house' || u * u + v * v < 1;
        heights[i] = covered ? b.floorY + roofHeight(b, u * reach.x, v * reach.z) : OPEN_SKY;
        i += 1;
      }
    }
  }
  return heights;
}

export interface RainCover {
  uniforms: Record<string, THREE.IUniform>;
  /** Declares `bool sheltered(vec3 world)` for a vertex shader. */
  glsl: string;
}

export function createRainCover(buildings: readonly BuildingDef[]): RainCover {
  const heights = new THREE.DataTexture(coverHeights(buildings), COVER_SIDE, COVER_SIDE * buildings.length, THREE.RedFormat, THREE.FloatType);
  heights.needsUpdate = true;
  return {
    uniforms: {
      roofHeights: { value: heights },
      roofPlace: { value: buildings.map((b) => new THREE.Vector4(b.x, b.z, Math.cos(b.theta), Math.sin(b.theta))) },
      roofReach: { value: buildings.map((b) => new THREE.Vector2(roofReach(b).x, roofReach(b).z)) },
    },
    glsl: /* glsl */ `
      #define ROOFS ${buildings.length}
      uniform highp sampler2D roofHeights;
      uniform vec4 roofPlace[ROOFS];
      uniform vec2 roofReach[ROOFS];
      bool sheltered(vec3 world) {
        for (int i = 0; i < ROOFS; i++) {
          vec2 off = world.xz - roofPlace[i].xy;
          vec2 turn = roofPlace[i].zw;
          vec2 uv = vec2(dot(off, turn), dot(off, vec2(-turn.y, turn.x))) / roofReach[i];
          if (max(abs(uv.x), abs(uv.y)) >= 1.0) continue;
          ivec2 cell = ivec2((uv * 0.5 + 0.5) * ${COVER_SIDE}.0) + ivec2(0, i * ${COVER_SIDE});
          if (world.y < texelFetch(roofHeights, cell, 0).r) return true;
        }
        return false;
      }`,
  };
}
