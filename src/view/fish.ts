/* ================================================================== */
/*  The river's animals, drawn. Each kind is one instanced mesh, so    */
/*  three hundred fish cost five draw calls. The swimming is done on   */
/*  the graphics card: a wave runs down a fish from nose to tail, a    */
/*  ray's wings roll, a turtle's flippers row. Fish are drawn after    */
/*  the water and fade with their own depth, so they can be seen from  */
/*  above in any water, and not at all from the side.                  */
/* ================================================================== */

import * as THREE from 'three';
import { BEND } from './curve';
import { leaveOut } from './leaveOut';
import { findObject } from '../sim/layout';
import { playerAgent } from '../sim/state';
import { waterOf } from '../sim/useObjects';
import type { GameState } from '../sim/types';
import { River, type Pond, type Swimmer, type SwimmerKind } from './fishSim';
import type { Ripples } from './ripples';
import type { Sky } from './sky';

export interface Fish {
  /** How many animals are in the water. */
  readonly count: number;
  /** The animals themselves, for the dev tools. */
  readonly river: River;
  update(state: GameState, time: number, dt: number, eye: THREE.Vector3): void;
}

type Rgb = readonly [number, number, number];
const hex = (color: string): Rgb => {
  const c = new THREE.Color(color);
  return [c.r, c.g, c.b];
};
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Collects triangles with a colour and a "how far along the body" number for each corner. */
class Shape {
  private readonly positions: number[] = [];
  private readonly colors: number[] = [];
  private readonly along: number[] = [];
  private readonly index: number[] = [];

  point(x: number, y: number, z: number, color: Rgb, along: number): number {
    this.positions.push(x, y, z);
    this.colors.push(...color);
    this.along.push(along);
    return this.positions.length / 3 - 1;
  }

  face(a: number, b: number, c: number): void {
    this.index.push(a, b, c);
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.setAttribute('along', new THREE.Float32BufferAttribute(this.along, 1));
    geometry.setIndex(this.index);
    geometry.computeVertexNormals();
    return geometry;
  }
}

interface FishLook {
  /** Half height and half width at points from nose to tail, as shares of the length. */
  profile: ReadonlyArray<readonly [number, number, number]>;
  back: string;
  flank: string;
  belly: string;
  /** Dark bars down the side, as places along the body. */
  bars?: readonly number[];
  /** The tail and the last of the body take this colour. */
  tail?: string;
  tailSpread: number;
  dorsal: readonly [number, number, number];
}

/** A fish one metre long, nose at +z. Scaled to size by its instance. */
function fishShape(look: FishLook): THREE.BufferGeometry {
  const shape = new Shape();
  const SIDES = 8;
  const [back, flank, belly] = [hex(look.back), hex(look.flank), hex(look.belly)];
  const tail = look.tail ? hex(look.tail) : flank;
  const rings: number[][] = [];
  for (const [t, h, w] of look.profile) {
    const ring: number[] = [];
    for (let i = 0; i < SIDES; i += 1) {
      const a = (i / SIDES) * Math.PI * 2;
      const up = Math.cos(a);
      let color = up > 0.35 ? mix(flank, back, (up - 0.35) / 0.65) : mix(belly, flank, (up + 1) / 1.35);
      if (look.bars?.some((bar) => Math.abs(bar - t) < 0.04) && up > -0.3) color = mix(color, [0.04, 0.05, 0.04], 0.75);
      if (look.tail && t > 0.62) color = mix(color, tail, Math.min(1, (t - 0.62) / 0.3) * (up < 0.5 ? 1 : 0.4));
      ring.push(shape.point(Math.sin(a) * w, up * h, 0.5 - t, color, t));
    }
    rings.push(ring);
  }
  for (let r = 0; r < rings.length - 1; r += 1) {
    for (let i = 0; i < SIDES; i += 1) {
      const [a, b, c, d] = [rings[r][i], rings[r][(i + 1) % SIDES], rings[r + 1][(i + 1) % SIDES], rings[r + 1][i]];
      shape.face(a, d, b);
      shape.face(b, d, c);
    }
  }
  // The tail: a forked fan, seen from the side.
  const root = look.profile[look.profile.length - 1];
  const [zt, spread] = [0.5 - root[0], look.tailSpread];
  const fin = mix(tail, [0.05, 0.05, 0.05], 0.25);
  const hub = shape.point(0, 0, zt + 0.02, fin, 1);
  const tips = [shape.point(0, spread, zt - 0.2, fin, 1.2), shape.point(0, spread * 0.25, zt - 0.11, fin, 1.12), shape.point(0, -spread * 0.25, zt - 0.11, fin, 1.12), shape.point(0, -spread, zt - 0.2, fin, 1.2)];
  for (let i = 0; i < 3; i += 1) shape.face(hub, tips[i], tips[i + 1]);
  // The fin on the back.
  const [from, to, tall] = look.dorsal;
  const at = (t: number): number => look.profile.reduce((best, p) => (Math.abs(p[0] - t) < Math.abs(best[0] - t) ? p : best))[1];
  const spine = mix(back, [0.05, 0.05, 0.05], 0.3);
  const d0 = shape.point(0, at(from) * 0.95, 0.5 - from, spine, from);
  const d1 = shape.point(0, at((from + to) / 2) + tall, 0.5 - (from * 0.35 + to * 0.65), spine, (from + to) / 2);
  const d2 = shape.point(0, at(to) * 0.9, 0.5 - to, spine, to);
  shape.face(d0, d1, d2);
  return shape.build();
}

const LOOKS: Record<'small' | 'tucunare' | 'pirarucu', FishLook> = {
  /** Piaba: a silver sliver with a dark back. */
  small: { profile: [[0, 0.01, 0.008], [0.12, 0.085, 0.045], [0.35, 0.125, 0.06], [0.6, 0.1, 0.045], [0.85, 0.045, 0.018], [0.94, 0.03, 0.008]], back: '#39453a', flank: '#b9c2b4', belly: '#e9ece0', tailSpread: 0.13, dorsal: [0.32, 0.55, 0.07] },
  /** Tucunaré: olive and gold, three dark bars, a heavy head. */
  tucunare: { profile: [[0, 0.02, 0.015], [0.1, 0.11, 0.06], [0.3, 0.15, 0.075], [0.5, 0.145, 0.07], [0.7, 0.1, 0.045], [0.8, 0.07, 0.03], [0.93, 0.05, 0.012]], back: '#2f3a18', flank: '#a8861f', belly: '#d9bf62', bars: [0.3, 0.5, 0.7], tailSpread: 0.15, dorsal: [0.25, 0.7, 0.09] },
  /** Pirarucu: long and round, grey-green in front, the scales edged with red toward a broad tail. */
  pirarucu: { profile: [[0, 0.02, 0.03], [0.08, 0.065, 0.06], [0.3, 0.085, 0.075], [0.6, 0.09, 0.07], [0.82, 0.07, 0.04], [0.95, 0.045, 0.012]], back: '#2c3a30', flank: '#66745f', belly: '#b3ad90', tail: '#9a2a1e', tailSpread: 0.1, dorsal: [0.68, 0.93, 0.05] },
};

/** A ray one metre across: a round, flat body, darker spots, and a whip of a tail. */
function rayShape(): THREE.BufferGeometry {
  const shape = new Shape();
  const [sand, dark, pale] = [hex('#6a5638'), hex('#2e261a'), hex('#c9a95e')];
  const centre = shape.point(0, 0.035, 0.05, sand, 0);
  const RIM = 18;
  const inner: number[] = [];
  const outer: number[] = [];
  for (let i = 0; i < RIM; i += 1) {
    const a = (i / RIM) * Math.PI * 2;
    // Rounder in front, drawn in toward the tail.
    const reach = 0.5 * (1 - 0.14 * Math.max(0, -Math.cos(a)));
    const spot = i % 3 === 1 ? pale : i % 3 === 2 ? dark : sand;
    inner.push(shape.point(Math.sin(a) * reach * 0.55, 0.04, Math.cos(a) * reach * 0.55, spot, 0.5 * Math.abs(Math.sin(a))));
    outer.push(shape.point(Math.sin(a) * reach, 0.005, Math.cos(a) * reach, mix(sand, dark, 0.35), Math.abs(Math.sin(a))));
  }
  for (let i = 0; i < RIM; i += 1) {
    const j = (i + 1) % RIM;
    shape.face(centre, inner[i], inner[j]);
    shape.face(inner[i], outer[i], outer[j]);
    shape.face(inner[i], outer[j], inner[j]);
  }
  const t0 = shape.point(-0.03, 0.02, -0.4, dark, 0);
  const t1 = shape.point(0.03, 0.02, -0.4, dark, 0);
  const t2 = shape.point(0, 0.012, -1.05, dark, 0.2);
  shape.face(t0, t2, t1);
  return shape.build();
}

/** A river turtle one metre long: a low dome, a head held up, four flippers. */
function turtleShape(): THREE.BufferGeometry {
  const shape = new Shape();
  const [shell, rim, skin, yellow] = [hex('#2c2d20'), hex('#4a4630'), hex('#3d3d2e'), hex('#b8982e')];
  const top = shape.point(0, 0.16, 0, shell, 0);
  const SIDES = 10;
  const mid: number[] = [];
  const edge: number[] = [];
  for (let i = 0; i < SIDES; i += 1) {
    const a = (i / SIDES) * Math.PI * 2;
    mid.push(shape.point(Math.sin(a) * 0.24, 0.12, Math.cos(a) * 0.32, mix(shell, rim, 0.3), 0));
    edge.push(shape.point(Math.sin(a) * 0.36, 0.02, Math.cos(a) * 0.48, rim, 0));
  }
  for (let i = 0; i < SIDES; i += 1) {
    const j = (i + 1) % SIDES;
    shape.face(top, mid[i], mid[j]);
    shape.face(mid[i], edge[i], edge[j]);
    shape.face(mid[i], edge[j], mid[j]);
  }
  // Neck and head, lifted: a small wedge with yellow spots, as the tracajá has.
  const n = [shape.point(-0.05, 0.03, 0.45, skin, 0), shape.point(0.05, 0.03, 0.45, skin, 0), shape.point(0, 0.1, 0.46, skin, 0)];
  const h = [shape.point(-0.055, 0.12, 0.66, yellow, 0), shape.point(0.055, 0.12, 0.66, yellow, 0), shape.point(0, 0.19, 0.64, skin, 0), shape.point(0, 0.13, 0.76, skin, 0)];
  shape.face(n[0], h[0], n[2]);
  shape.face(n[2], h[0], h[2]);
  shape.face(n[1], n[2], h[1]);
  shape.face(n[2], h[2], h[1]);
  shape.face(h[0], h[3], h[2]);
  shape.face(h[2], h[3], h[1]);
  shape.face(n[0], n[1], h[1]);
  shape.face(n[0], h[1], h[0]);
  // Flippers. `along` is 1 at the tips, so they row.
  for (const [sx, sz, len] of [[1, 0.3, 0.3], [-1, 0.3, 0.3], [1, -0.34, 0.22], [-1, -0.34, 0.22]] as const) {
    const a = shape.point(sx * 0.3, 0.03, sz + 0.07, skin, 0);
    const b = shape.point(sx * 0.3, 0.03, sz - 0.07, skin, 0);
    const c = shape.point(sx * (0.3 + len), 0.0, sz - 0.1, skin, 1);
    shape.face(a, sx > 0 ? c : b, sx > 0 ? b : c);
  }
  return shape.build();
}

const MOVES: Record<SwimmerKind, string> = {
  // A wave down the body, growing toward the tail, and the whole fish bent into its turn.
  small: 'p.x += sin(along * 6.0 - time * swim.y - swim.x) * (0.012 + 0.11 * along * along) + swim.z * 0.22 * along * along;',
  tucunare: 'p.x += sin(along * 5.5 - time * swim.y - swim.x) * (0.01 + 0.09 * along * along) + swim.z * 0.2 * along * along;',
  pirarucu: 'p.x += sin(along * 5.0 - time * swim.y - swim.x) * (0.01 + 0.085 * along * along) + swim.z * 0.26 * along * along;',
  // The wings roll from front to back.
  ray: 'p.y += sin(position.z * 7.0 + time * swim.y + swim.x) * 0.075 * along * along;',
  // Flippers row.
  turtle: 'p.y += sin(time * swim.y + swim.x + position.x * 3.0) * 0.09 * along; p.z += cos(time * swim.y + swim.x) * 0.07 * along;',
};

/** How fast each kind fades with depth. Rays lie on the bed, so they must show through more water. */
const FADE: Record<SwimmerKind, number> = { small: 1.0, tucunare: 0.9, pirarucu: 0.8, ray: 0.5, turtle: 0.9 };

function fishMaterial(kind: SwimmerKind, sky: Sky, level: THREE.IUniform, time: THREE.IUniform): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    uniforms: { level, time, fade: { value: FADE[kind] }, flash: { value: kind === 'ray' || kind === 'turtle' ? 0 : 1 }, sunDir: sky.uniforms.sunDir, sunColor: sky.uniforms.sunColor, horizon: sky.uniforms.horizon, night: sky.uniforms.night },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      attribute float along;
      attribute vec3 swim;
      uniform float time;
      varying vec3 vWorld; varying vec3 vNormal; varying vec3 vColor;
      void main() {
        vec3 p = position;
        ${MOVES[kind]}
        vec4 world = modelMatrix * instanceMatrix * vec4(p, 1.0);
        vWorld = world.xyz;
        vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vColor = color;
        vec4 mvPosition = viewMatrix * world;
        ${BEND}
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */ `
      uniform float level; uniform float fade; uniform float flash; uniform vec3 sunDir; uniform vec3 sunColor; uniform vec3 horizon; uniform float night;
      varying vec3 vWorld; varying vec3 vNormal; varying vec3 vColor;
      void main() {
        vec3 toEye = cameraPosition - vWorld;
        float away = length(toEye);
        vec3 view = toEye / away;
        vec3 n = normalize(vNormal);
        if (dot(n, view) < 0.0) n = -n;
        float day = 1.0 - night;
        vec3 light = horizon * (0.34 + 0.2 * n.y) + sunColor * max(dot(n, sunDir), 0.0) * 0.5 * day + vec3(0.03, 0.04, 0.07) * night;
        vec3 color = vColor * light;
        // Scales catch the sun as the fish rolls.
        color += sunColor * pow(max(dot(n, normalize(sunDir + view)), 0.0), 18.0) * 0.55 * day * flash;
        float under = level - vWorld.y;
        float seen = 1.0;
        if (under > 0.0) {
          // Water takes the colour out with depth, and from the side it is a mirror.
          vec3 murk = vec3(0.07, 0.11, 0.1) * (horizon * 0.9 + sunColor * 0.3 * day);
          color = mix(color, murk, clamp(under * 0.7 * fade, 0.0, 0.8));
          seen = exp(-under * 1.15 * fade) * smoothstep(0.05, 0.42, view.y);
        }
        seen *= 1.0 - smoothstep(55.0, 85.0, away);
        if (seen < 0.02) discard;
        gl_FragColor = vec4(color, seen);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

interface Drawn {
  kind: SwimmerKind;
  mesh: THREE.InstancedMesh;
  swim: THREE.InstancedBufferAttribute;
  all: Swimmer[];
}

/** Farther off than this, in metres, a fish under water is too small to see. */
const SEEN = 90;

export function createFish(scene: THREE.Scene, sky: Sky, ripples: Ripples, splash: (x: number, y: number, z: number) => void): Fish {
  const river = new River();
  const level = { value: 0 };
  const clock = { value: 0 };
  const shapes: Record<SwimmerKind, THREE.BufferGeometry> = { small: fishShape(LOOKS.small), tucunare: fishShape(LOOKS.tucunare), pirarucu: fishShape(LOOKS.pirarucu), ray: rayShape(), turtle: turtleShape() };
  const drawn: Drawn[] = (Object.keys(shapes) as SwimmerKind[]).map((kind) => {
    const all = river.of(kind);
    const geometry = shapes[kind];
    const swim = new THREE.InstancedBufferAttribute(new Float32Array(all.length * 3), 3);
    swim.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('swim', swim);
    const mesh = new THREE.InstancedMesh(geometry, fishMaterial(kind, sky, level, clock), all.length);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.renderOrder = 3; // after the water, so they show through it
    mesh.name = `fish_${kind}`;
    scene.add(leaveOut(mesh));
    return { kind, mesh, swim, all };
  });

  const matrix = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const at = new THREE.Vector3();
  const size = new THREE.Vector3();
  let now = 0;
  const pond: Pond = {
    time: 0,
    dt: 0,
    level: 0,
    threat: null,
    lure: null,
    ring: (x, z, scale) => ripples.add(x, z, now, scale, 1.6 + scale * 0.5),
    splash: (x, z) => splash(x, pond.level, z),
  };
  return {
    count: river.count,
    river,
    update(state, time, dt, eye) {
      now = time;
      const player = playerAgent(state);
      const inWater = player !== null && (player.body.mode !== 'foot' || state.world.waterLevel - player.body.y > 0.25);
      const line = state.fishing ? findObject(state.fishing.spotId) : undefined;
      Object.assign(pond, { time, dt: Math.min(dt, 0.1), level: state.world.waterLevel, threat: inWater && player ? { x: player.body.x, z: player.body.z } : null, lure: line ? waterOf(line) : null });
      river.update(pond, eye);
      level.value = pond.level;
      clock.value = time;
      for (const { mesh, swim, all } of drawn) {
        let i = 0;
        for (const fish of all) {
          if (Math.hypot(fish.x - eye.x, fish.z - eye.z) > SEEN) continue;
          euler.set(-fish.pitch, fish.heading, 0);
          matrix.compose(at.set(fish.x, fish.y, fish.z), turn.setFromEuler(euler), size.setScalar(fish.size));
          mesh.setMatrixAt(i, matrix);
          swim.setXYZ(i, fish.phase, fish.beat, fish.bend);
          i += 1;
        }
        mesh.count = i;
        mesh.visible = i > 0;
        mesh.instanceMatrix.needsUpdate = true;
        swim.needsUpdate = true;
      }
    },
  };
}
