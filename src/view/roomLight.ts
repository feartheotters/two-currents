/* ================================================================== */
/*  Light indoors and round houses, on Low and High. The light of the  */
/*  sky and the earth reaches a spot only as far as it can see them    */
/*  (roomField.ts), and the sun on the floor by a door lights the room */
/*  round it. Only the house nearest the camera has this, which is one */
/*  look into a small 3D picture for each dot in or near it.           */
/* ================================================================== */

import * as THREE from 'three';
import { PORT } from '../data/places';
import { buildingAt, getLayout, type BuildingDef } from '../sim/layout';
import { CELLS, roomField } from './roomField';
import { HOUSE, MALOCA, toLocal, underRoof } from './roofShape';
import { swap } from './shaderEdit';
import type { Sky } from './sky';

/** Metres from its walls at which a house starts to take the light over, and where it has all of it. */
const NEAR = { starts: 34, full: 24 };
/** What wood, thatch and earth do to the light they pass on. */
const WARM = [1.06, 0.98, 0.87] as const;
/** How strongly a patch of sun on the floor lights the room. */
const PATCH = 0.3;
/** The share of a fire's strength that comes back from the walls and the roof of its room. */
const GLOW = 0.031;

const { ShaderChunk, ShaderLib } = THREE;

/** Every kind of house, one behind the other in one picture. */
const KINDS = ['maloca', 'stilt_house'] as const;
const texels = new Uint8Array(CELLS.x * CELLS.y * CELLS.z * KINDS.length * 4);
const picture = new THREE.Data3DTexture(texels, CELLS.x, CELLS.y, CELLS.z * KINDS.length);
picture.format = THREE.RGBAFormat;
picture.minFilter = picture.magFilter = THREE.LinearFilter;

/**
 * Place and turn (x, z, cos, sin); half length, half width, floor, height; kind, share, which side the door is on, 0; the patch
 * of sun (x, y, z, size); its colour; what the walls give back of the firelight. A plain list, so all materials share it.
 */
const room = { value: new Float32Array(24) };
for (const kind of ['standard', 'physical', 'lambert'] as const) Object.assign(ShaderLib[kind].uniforms, { roomLight: { value: picture }, room });

ShaderChunk.lights_pars_begin = `${ShaderChunk.lights_pars_begin}
#ifndef ROOM_LIGHT
#define ROOM_LIGHT
uniform mediump sampler3D roomLight;
uniform vec4 room[6];
/** Where a spot is in the room, in metres from its middle. Read a little way off the surface, toward the eye: that is always the side of the wall that is seen. */
vec3 roomSpot(const in vec3 at, const in vec3 facing) {
  vec3 off = at + facing * 0.35 + normalize(cameraPosition - at) * 0.5 - vec3(room[0].x, room[1].z, room[0].y);
  return vec3(dot(off.xz, room[0].zw), off.y, dot(off.xz, vec2(-room[0].w, room[0].z)));
}
vec3 roomCell(const in vec3 p) {
  return vec3(p.x / room[1].x, p.y / room[1].w * 2.0 - 1.0, p.z / room[1].y);
}
vec4 roomSeen(const in vec3 cell) {
  vec3 uvw = vec3(cell.x, cell.y, cell.z * room[2].z) * 0.5 + 0.5;
  uvw.z = (clamp(uvw.z, 0.5 / ${CELLS.z}.0, 1.0 - 0.5 / ${CELLS.z}.0) + room[2].x) / ${KINDS.length}.0;
  return texture(roomLight, uvw);
}
/** No sun gets in above the doors. The shadow of the roof starts too far under it to say so for the poles that touch it. */
float roomSun(const in vec3 at, const in vec3 facing) {
  if (room[2].y <= 0.0 || at.y - room[1].z < 2.2) return 1.0;
  vec3 cell = roomCell(roomSpot(at, facing));
  if (max(max(abs(cell.x), abs(cell.z)), cell.y) >= 1.0) return 1.0;
  return mix(1.0, smoothstep(0.3, 0.5, roomSeen(cell).x), room[2].y);
}
vec3 roomShade(const in vec3 irradiance, const in vec3 at, const in vec3 facing) {
  if (room[2].y <= 0.0) return irradiance;
  vec3 p = roomSpot(at, facing);
  vec3 cell = roomCell(p);
  float edge = max(max(abs(cell.x), abs(cell.z)), cell.y);
  if (edge >= 1.0 || cell.y < -1.6) return irradiance;
  vec3 n = vec3(dot(facing.xz, room[0].zw), facing.y, dot(facing.xz, vec2(-room[0].w, room[0].z)));
  vec4 seen = roomSeen(cell);
  float share = max(0.0, seen.x + dot(seen.yzw - 0.5019608, vec3(n.xy, n.z * room[2].z)) * 2.0);
  // Eyes get used to the dark. Lifting the darkest parts stands for that, and keeps faces readable.
  share = mix(pow(share, 0.52), 1.0, smoothstep(0.7, 1.0, edge));
  vec3 light = irradiance * share * mix(vec3(${WARM.join(', ')}), vec3(1.0), min(1.0, share * 1.4));
  vec3 toPatch = room[3].xyz - p;
  float away = dot(toPatch, toPatch);
  float indoors = 1.0 - smoothstep(0.35, 0.75, seen.x);
  light += room[5].rgb * indoors + room[4].rgb * room[3].w * (0.3 + 0.7 * max(0.0, dot(n, toPatch) / sqrt(away + 0.01))) / (away + 1.2) * indoors;
  return mix(irradiance, light, room[2].y);
}
#endif
`;

const SPOT = '( ( vec4( geometryPosition, 1.0 ) - viewMatrix[ 3 ] ) * viewMatrix ).xyz, transformNormalByInverseViewMatrix( geometryNormal, viewMatrix )';
ShaderChunk.lights_fragment_begin = swap(
  ShaderChunk.lights_fragment_begin,
  ['vDirectionalShadowCoord[ i ] ) : 1.0;', `vDirectionalShadowCoord[ i ] ) : 1.0;\n\t\tdirectLight.color *= roomSun( ${SPOT} );`],
  ['#if NUM_LIGHT_PROBE_GRIDS > 0', `irradiance = roomShade( irradiance, ${SPOT} );\n\t#if NUM_LIGHT_PROBE_GRIDS > 0`],
);

export interface RoomLight {
  update(eye: THREE.Vector3, sky: Sky, fires: readonly THREE.PointLight[]): void;
  /** The share of the light outdoors, from 0 to 1, that someone at `at` has before them when they look `ahead`. */
  openness(at: THREE.Vector3, ahead: THREE.Vector3): number;
}

const doorSideOf = (b: BuildingDef): 1 | -1 => (b.kind === 'maloca' || b.x <= PORT.pierX ? -1 : 1);

export function createRoomLight(): RoomLight {
  const { buildings } = getLayout();
  const sizes = KINDS.map((kind, k) => {
    const b = buildings.find((one) => one.kind === kind) as BuildingDef;
    const field = roomField(b, 1);
    const from = k * CELLS.x * CELLS.y * CELLS.z * 4;
    field.values.forEach((value, i) => (texels[from + i] = Math.round(255 * THREE.MathUtils.clamp(i % 4 === 0 ? value : value * 0.5 + 0.5019608, 0, 1))));
    return field;
  });
  picture.needsUpdate = true;
  const sun = new THREE.Vector3();

  return {
    openness(at, ahead) {
      const b = buildingAt(at.x, at.z);
      if (!b || !underRoof(b, at.x, at.y, at.z)) return 1;
      const { half, high, values } = sizes[KINDS.indexOf(b.kind)];
      const side = doorSideOf(b);
      const spot = toLocal(b, at.x, at.z);
      const cell = (place: number, reach: number, count: number): number => THREE.MathUtils.clamp(Math.floor((place / reach) * 0.5 * count + count * 0.5), 0, count - 1);
      const k = 4 * (cell(spot.x, half.x, CELLS.x) + CELLS.x * (THREE.MathUtils.clamp(Math.floor(((at.y - b.floorY) / high) * CELLS.y), 0, CELLS.y - 1) + CELLS.y * cell(spot.z * side, half.z, CELLS.z)));
      const look = toLocal(b, b.x + ahead.x, b.z + ahead.z);
      return THREE.MathUtils.clamp(values[k] + values[k + 1] * look.x + values[k + 2] * ahead.y + values[k + 3] * look.z * side, 0, 1);
    },
    update(eye, { sunDir, sun: { color, intensity } }, fires) {
      let [nearest, gap] = [buildings[0], Infinity];
      for (const b of buildings) {
        const away = Math.hypot(b.x - eye.x, b.z - eye.z) - b.halfLength;
        if (away < gap) [nearest, gap] = [b, away];
      }
      const share = 1 - THREE.MathUtils.smoothstep(gap, NEAR.full, NEAR.starts);
      const kind = KINDS.indexOf(nearest.kind);
      const { half, high } = sizes[kind];
      const [cos, sin] = [Math.cos(nearest.theta), Math.sin(nearest.theta)];
      const side = doorSideOf(nearest);
      room.value.set([nearest.x, nearest.z, cos, sin, half.x, half.z, nearest.floorY, high, kind, share, side, 0]);

      // The sun comes in by one door and lies on the floor. The lower it is, the further in, and the dimmer on the ground.
      sun.set(sunDir.x * cos + sunDir.z * sin, sunDir.y, -sunDir.x * sin + sunDir.z * cos);
      const door = nearest.kind === 'maloca' ? Math.sign(sun.z) : side;
      const [width, height] = nearest.kind === 'maloca' ? [MALOCA.doorHalf * 2, MALOCA.doorHeight] : [HOUSE.doorHalf * 2, HOUSE.doorHeight];
      const inward = Math.max(0, sun.z * door);
      const reach = Math.min(nearest.halfWidth * 1.6, (height * inward) / Math.max(0.12, sun.y));
      const lit = sun.y > 0.02 ? width * height * inward * intensity * PATCH : 0;
      room.value.set([(-sun.x / Math.max(0.2, inward)) * reach * 0.5, 0.05, door * nearest.halfWidth - door * reach * 0.5, 1, color.r * lit, color.g * lit, color.b * lit, 0], 12);
      const glow = fires.reduce((sum, { position, intensity: candela }) => sum + (buildingAt(position.x, position.z) === nearest ? candela * GLOW : 0), 0);
      const [{ color: warm }] = fires;
      room.value.set([warm.r * glow, warm.g * glow, warm.b * glow], 20);
    },
  };
}
