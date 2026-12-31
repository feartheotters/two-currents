/* ================================================================== */
/*  Shade under the trees. A map of the crowns from above, painted as  */
/*  the camera moves, tells every lit thing how much forest stands over it: less light   */
/*  from the sky, and greener. Past the reach of the sun's shadows it  */
/*  stands in for them too, so the far forest floor is not sunlit. One */
/*  texture read for each dot, on Low and High alike.                  */
/* ================================================================== */

import * as THREE from 'three';
import { nearTo } from '../data/planet';
import { getLayout } from '../sim/layout';
import { groundHeight } from '../sim/terrain';
import { PATCH, treesNear } from '../sim/woods';
import { dropOf } from './curve';
import { LandWindow } from './landWindow';
import { WINDOW, WINDOW_TRUE } from './roll';
import { swap } from './shaderEdit';
import { CROWNS } from './waterMesh';

/** Metres a side of one dot of the map. */
const CELL = 2.5;
/** Heights are kept as shares of this, from `LOW` metres up. */
const [LOW, SPAN] = [-4, 60];
/** Metres that shade spreads out on its way down from the leaves. */
const SPREAD = 9;
/** The share of the sky's light that is left under thick forest, by colour: leaves let some green through. */
const LEFT = [0.9, 0.98, 0.78] as const;
/** The share of the sun that thick forest keeps out, where no shadows are drawn. */
const KEPT_OUT = 0.88;

const { ShaderChunk, ShaderLib } = THREE;

/** How strong the shade is, and how far from the camera the sun's shadows start and stop fading out. A plain list, so all materials share it. */
const shade = { value: new Float32Array([1, 34, 44, 0]) };
export const CANOPY_UNIFORMS = { canopyMap: { value: null as THREE.Texture | null }, canopyShade: shade };
for (const kind of ['standard', 'physical', 'lambert'] as const) Object.assign(ShaderLib[kind].uniforms, CANOPY_UNIFORMS);

/** `canopyOver`: r = leaves right above, g = forest all round, b = 1 well under the tree tops and 0 over them. */
export const CANOPY_GLSL = /* glsl */ `
#ifndef CANOPY
#define CANOPY
uniform sampler2D canopyMap;
uniform vec4 canopyShade;
vec3 canopyOver(const in vec3 at) {
  vec3 seen = texture2D(canopyMap, at.xz / ${WINDOW.toFixed(1)}).rgb;
  // The map ends before the land does. Out there it is all haze.
  seen.rg *= step(distance(at.xz, cameraPosition.xz), ${WINDOW_TRUE.toFixed(1)});
  float top = seen.b * ${SPAN.toFixed(1)} + ${LOW.toFixed(1)};
  return vec3(seen.rg, 1.0 - smoothstep(top - 8.0, top - 0.5, at.y));
}
#endif
`;

ShaderChunk.lights_pars_begin = `${ShaderChunk.lights_pars_begin}\n${CANOPY_GLSL}`;
ShaderChunk.lights_fragment_begin = swap(
  ShaderChunk.lights_fragment_begin,
  ['IncidentLight directLight;', /* glsl */ `IncidentLight directLight;
  #define CANOPY_READ
  vec3 canopyAt = ( ( vec4( geometryPosition, 1.0 ) - viewMatrix[ 3 ] ) * viewMatrix ).xyz;
  canopyAt.y += ${dropOf('( canopyAt.xz - cameraPosition.xz )')};
  vec3 canopyHere = canopyOver( canopyAt );`],
  ['vDirectionalShadowCoord[ i ] ) : 1.0;', /* glsl */ `vDirectionalShadowCoord[ i ] ) : 1.0;
    directLight.color *= 1.0 - ${KEPT_OUT} * smoothstep( 0.15, 0.75, canopyHere.r ) * canopyHere.b * smoothstep( canopyShade.y, canopyShade.z, distance( canopyAt.xz, cameraPosition.xz ) );`],
  ['#if NUM_LIGHT_PROBE_GRIDS > 0', /* glsl */ `irradiance *= mix( vec3( 1.0 ), vec3( ${LEFT.join(', ')} ), canopyHere.g * canopyHere.b * canopyShade.x );
  #if NUM_LIGHT_PROBE_GRIDS > 0`],
);

export interface Canopy {
  /** Keeps the map right round the camera. */
  follow(camera: { x: number; z: number }): void;
  /** By night there is little light to lose, so the shade is weaker, or nobody could see their way. */
  update(daylight: number): void;
  /** How thick the forest is round someone standing there, from 0 to 1. */
  thickness(at: THREE.Vector3): number;
  setQuality(quality: { shadow: { range: number } }): void;
}

/** Dots in a patch, and those round it that are worked out with it because shade spreads. */
const ACROSS = PATCH / CELL;
const MARGIN = 5;
const SIDE = ACROSS + MARGIN * 2;

/** Four passes of a plain average, two each way, are close to a round blur. */
function blur(from: Float32Array, metres: number): Float32Array {
  const reach = Math.max(1, Math.round(metres / CELL / 2));
  let now = from;
  for (let pass = 0; pass < 4; pass += 1) {
    const step = pass % 2 ? SIDE : 1;
    const next = new Float32Array(now.length);
    for (let line = 0; line < SIDE; line += 1) {
      const start = pass % 2 ? line : line * SIDE;
      for (let i = 0; i < SIDE; i += 1) {
        let sum = 0;
        for (let k = -reach; k <= reach; k += 1) sum += now[start + Math.min(SIDE - 1, Math.max(0, i + k)) * step];
        next[start + i * step] = sum / (reach * 2 + 1);
      }
    }
    now = next;
  }
  return now;
}

/** The widest crown there is, and the margin. */
const LOOK = 33 + MARGIN * CELL;

function draw(x0: number, z0: number, _row: number, put: (i: number, j: number, value: readonly number[]) => void): boolean {
  const [cover, top, tops] = [0, 1, 2].map(() => new Float32Array(SIDE * SIDE));
  const [left, up] = [x0 - MARGIN * CELL, z0 - MARGIN * CELL];
  const cell = (v: number) => Math.min(SIDE - 1, Math.max(0, Math.floor(v / CELL)));
  const { trees } = getLayout();
  for (const index of treesNear(x0 + PATCH / 2, z0 + PATCH / 2, LOOK)) {
    const tree = trees[index];
    const crown = CROWNS[tree.species];
    if (!crown) continue;
    const reach = crown[0] * tree.scale;
    const [x, z] = [nearTo(tree.x, x0 + PATCH / 2) - left, nearTo(tree.z, z0 + PATCH / 2) - up];
    if (Math.min(x, z) < -reach - CELL || Math.max(x, z) > SIDE * CELL + reach + CELL) continue;
    const height = groundHeight(tree.x, tree.z) + crown[1] * tree.scale;
    for (let j = cell(z - reach - CELL); j <= cell(z + reach + CELL); j += 1) {
      for (let i = cell(x - reach - CELL); i <= cell(x + reach + CELL); i += 1) {
        const off = Math.hypot((i + 0.5) * CELL - x, (j + 0.5) * CELL - z);
        const over = 0.9 * THREE.MathUtils.clamp((reach - off) / CELL + 0.6, 0, 1);
        const k = j * SIDE + i;
        cover[k] = 1 - (1 - cover[k]) * (1 - over);
        top[k] += height * over;
        tops[k] += over;
      }
    }
  }
  const round = blur(cover, SPREAD);
  // Between crowns, the height of those round about.
  const [high, weight] = [blur(top, SPREAD), blur(tops, SPREAD)];
  for (let j = 0; j < ACROSS; j += 1) {
    for (let i = 0; i < ACROSS; i += 1) {
      const k = (j + MARGIN) * SIDE + i + MARGIN;
      const height = weight[k] > 1e-4 ? high[k] / weight[k] : LOW;
      put(i, j, [cover[k] * 255, THREE.MathUtils.clamp(round[k] * 1.35, 0, 1) * 255, THREE.MathUtils.clamp((height - LOW) / SPAN, 0, 1) * 255, 255]);
    }
  }
  return true;
}

export function createCanopy(): Canopy {
  const texels = new Uint8Array((WINDOW / CELL) ** 2 * 4);
  const map = new LandWindow<readonly number[]>(CELL, texels, (at, value) => texels.set(value, at), draw);
  CANOPY_UNIFORMS.canopyMap.value = map.texture;
  return {
    follow(camera) {
      map.update(camera);
    },
    update(daylight) {
      shade.value[0] = 0.35 + 0.65 * daylight;
    },
    thickness({ x, z }) {
      return texels[map.at(x, z) + 1] / 255;
    },
    setQuality({ shadow: { range } }) {
      shade.value.set([range * 0.74, range * 0.96], 1);
    },
  };
}
