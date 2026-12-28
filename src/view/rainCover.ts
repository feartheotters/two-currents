/* ================================================================== */
/*  Where roofs keep the rain off. Each roof becomes a small square    */
/*  of heights, taken from the same shape the thatch is laid on. The   */
/*  rain looks its drops up in them, so the graphics card does the     */
/*  work and it costs nothing when it is dry.                          */
/* ================================================================== */

import * as THREE from 'three';
import { BUILD_STAGES } from '../data/chapters';
import { getLayout, type BuildingDef } from '../sim/layout';
import { standingHeight } from '../sim/state';
import type { GameState, WorldObject } from '../sim/types';
import { HOUSE, LEAN_TO, leanToHeight, MALOCA, roofHeight } from './roofShape';

/** Samples along each side of a roof's square. */
export const COVER_SIDE = 48;
/** Stands for open sky: lower than any drop. */
export const OPEN_SKY = -1000;

export interface Roof {
  x: number;
  z: number;
  /** Direction of its own x axis, radians from +x toward +z. */
  theta: number;
  /** How far it goes from its middle, along its own x and z. */
  reach: { x: number; z: number };
  /** World height of the thatch over a spot in its own space, or open sky. */
  height(x: number, z: number): number;
  /** False until the story has put it up. */
  stands(state: GameState): boolean;
}

function houseRoof(b: BuildingDef): Roof {
  const oval = b.kind === 'maloca';
  const reach = oval ? { x: b.halfLength + MALOCA.overhang, z: b.halfWidth + MALOCA.overhang } : { x: b.halfLength + HOUSE.endOverhang, z: b.halfWidth + HOUSE.sideOverhang };
  return {
    x: b.x,
    z: b.z,
    theta: b.theta,
    reach,
    height: (x, z) => (oval && (x / reach.x) ** 2 + (z / reach.z) ** 2 >= 1 ? OPEN_SKY : b.floorY + roofHeight(b, x, z)),
    stands: () => true,
  };
}

/** The lean-to on the island turns its open side to where you stand to use it, as `createFinds` sets it down. */
function shelterRoof(site: WorldObject): Roof {
  const foot = standingHeight(site.x, site.z);
  return {
    x: site.x,
    z: site.z,
    theta: -Math.atan2(site.standX - site.x, site.standZ - site.z),
    reach: { x: LEAN_TO.halfWidth, z: Math.max(-LEAN_TO.back, LEAN_TO.front) },
    height: (_, z) => (z < LEAN_TO.back || z > LEAN_TO.front ? OPEN_SKY : foot + leanToHeight(z)),
    stands: (state) => (state.flags['story.roof'] ?? 0) >= BUILD_STAGES,
  };
}

/** Everything in the world with a roof on it. */
export function allRoofs(): Roof[] {
  const { buildings, objects } = getLayout();
  return [...buildings.map(houseRoof), ...objects.filter((object) => object.type === 'shelter_site').map(shelterRoof)];
}

/** World heights of the thatch, one square after another in the order of the roofs. */
export function coverHeights(roofs: readonly Roof[]): Float32Array {
  const heights = new Float32Array(COVER_SIDE * COVER_SIDE * roofs.length);
  // From -1 to 1 across the roof, at the middle of each sample.
  const across = (i: number) => ((i + 0.5) / COVER_SIDE) * 2 - 1;
  let i = 0;
  for (const { reach, height } of roofs) {
    for (let row = 0; row < COVER_SIDE; row += 1) for (let column = 0; column < COVER_SIDE; column += 1) heights[i++] = height(across(column) * reach.x, across(row) * reach.z);
  }
  return heights;
}

export interface RainCover {
  uniforms: Record<string, THREE.IUniform>;
  /** Declares `bool sheltered(vec3 world)` for a vertex shader. */
  glsl: string;
  /** Takes in roofs that have gone up. */
  update(state: GameState): void;
}

export function createRainCover(roofs: readonly Roof[]): RainCover {
  const heights = new THREE.DataTexture(coverHeights(roofs), COVER_SIDE, COVER_SIDE * roofs.length, THREE.RedFormat, THREE.FloatType);
  heights.needsUpdate = true;
  // The third number says whether the roof stands.
  const reach = roofs.map((roof) => new THREE.Vector3(roof.reach.x, roof.reach.z, 0));
  return {
    uniforms: {
      roofHeights: { value: heights },
      roofPlace: { value: roofs.map((roof) => new THREE.Vector4(roof.x, roof.z, Math.cos(roof.theta), Math.sin(roof.theta))) },
      roofReach: { value: reach },
    },
    glsl: /* glsl */ `
      #define ROOFS ${roofs.length}
      uniform highp sampler2D roofHeights;
      uniform vec4 roofPlace[ROOFS];
      uniform vec3 roofReach[ROOFS];
      bool sheltered(vec3 world) {
        for (int i = 0; i < ROOFS; i++) {
          vec2 off = world.xz - roofPlace[i].xy;
          vec2 turn = roofPlace[i].zw;
          vec2 uv = vec2(dot(off, turn), dot(off, vec2(-turn.y, turn.x))) / roofReach[i].xy;
          if (roofReach[i].z < 0.5 || max(abs(uv.x), abs(uv.y)) >= 1.0) continue;
          ivec2 cell = ivec2((uv * 0.5 + 0.5) * ${COVER_SIDE}.0) + ivec2(0, i * ${COVER_SIDE});
          if (world.y < texelFetch(roofHeights, cell, 0).r) return true;
        }
        return false;
      }`,
    update(state) {
      roofs.forEach((roof, i) => (reach[i].z = roof.stands(state) ? 1 : 0));
    },
  };
}
