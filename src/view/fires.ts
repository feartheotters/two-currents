/* ================================================================== */
/*  Fires: a ring of stones on ash, charred logs, glowing coals,       */
/*  flames and smoke drawn by small shaders, and one warm light that   */
/*  moves to whichever fire is nearest.                                */
/* ================================================================== */

import * as THREE from 'three';
import { BEND } from './curve';
import { flameOf } from '../sim/fires';
import { deckAt } from '../sim/terrain';
import { peakWaterLevel } from '../sim/water';
import type { GameState } from '../sim/types';
import { buildingAt, getLayout } from '../sim/layout';
import { standingHeight } from '../sim/state';
import { floatTag, type Floats } from './afloat';
import { Batch, Surface3, chance, instanced, log, placement, tint, v3 } from './geo';
import type { Materials, Stuff } from './materials';
import { stone } from './props';
import { zoneOf } from './zones';
import { MALOCA } from './roofShape';

export interface Fires {
  update(state: GameState, camera: THREE.Camera, daylight: number, time: number, playerIndoors: boolean): void;
  /** Lights a camp fire on the ground for a staged scene, and takes the light to it. Null puts it out. */
  camp(at: { x: number; z: number; power: number } | null): void;
  /** The one light all fires share. It is at the nearest. */
  light: THREE.PointLight;
}

/* ------------------------------ Shaders ---------------------------- */

const NOISE = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
`;

/** Turns a flat card to face the camera about the vertical. `offset` in the instance matrix is its foot. */
const CARD = /* glsl */ `
  vec3 foot = instanceMatrix[3].xyz;
  float size = length(instanceMatrix[0].xyz);
  vec3 toEye = cameraPosition - foot;
  vec2 flatEye = normalize(toEye.xz + vec2(1e-4));
  vec3 side = vec3(flatEye.y, 0.0, -flatEye.x);
`;

function flameMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { time: { value: 0 }, power: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying float vSeed;
      void main() {
        ${CARD}
        vUv = uv; vSeed = foot.x * 1.7 + foot.z * 2.3;
        vec3 world = foot + side * position.x * size + vec3(0.0, position.y * size, 0.0);
        vec4 mvPosition = viewMatrix * vec4(world, 1.0);
        ${BEND}
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */ `
      uniform float time; uniform float power; varying vec2 vUv; varying float vSeed;
      ${NOISE}
      void main() {
        float y = vUv.y;
        float t = time * 1.5 + vSeed;
        float sway = (noise(vec2(y * 2.2 - t * 1.6, vSeed)) - 0.5) * 0.5 * y;
        float x = (vUv.x - 0.5) * 2.0 + sway;
        float rough = noise(vec2(x * 3.0 + vSeed, y * 2.6 - t * 2.3)) * 0.62 + noise(vec2(x * 7.0 - vSeed, y * 5.5 - t * 3.9)) * 0.38;
        // Three tongues of different height, joined at the foot.
        float tongues = 0.62 + 0.2 * sin(x * 5.0 + vSeed + sin(t * 0.7) * 1.4) + 0.12 * sin(x * 9.0 - t);
        float shape = (1.0 - abs(x) * (0.95 + y * 1.5)) * smoothstep(0.0, 0.07, y);
        float body = shape - y / tongues * 0.8 + (rough - 0.42) * 0.95;
        float flame = smoothstep(0.02, 0.42, body);
        float core = smoothstep(0.3, 0.85, body);
        vec3 color = mix(vec3(0.75, 0.1, 0.01), vec3(0.95, 0.36, 0.05), flame);
        color = mix(color, vec3(1.0, 0.7, 0.26), core);
        gl_FragColor = vec4(color * power, 1.0) * flame;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

const PUFFS = 7;

function smokeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { time: { value: 0 }, tone: { value: new THREE.Color('#b9b4ab') } },
    vertexShader: /* glsl */ `
      attribute float phase;
      uniform float time; varying vec2 vUv; varying float vLife; varying float vSeed; varying float vDense;
      void main() {
        ${CARD}
        float life = fract(phase + time * 0.075);
        float grow = size * (0.5 + life * 2.4);
        vec3 drift = vec3(0.55, 0.0, 0.3) * life * life * 2.2 * size + vec3(sin(time * 0.6 + phase * 20.0), 0.0, cos(time * 0.5 + phase * 17.0)) * 0.12 * life * size;
        vec3 world = foot + drift + vec3(0.0, life * 5.2 * size, 0.0) + side * position.x * grow + vec3(0.0, position.y * grow, 0.0);
        vUv = uv; vLife = life; vSeed = phase * 31.0; vDense = length(instanceMatrix[1].xyz) / size;
        // Fades when the camera is right in it, so it never fills the screen.
        vDense *= smoothstep(0.6, 2.6, distance(cameraPosition, world));
        vec4 mvPosition = viewMatrix * vec4(world, 1.0);
        ${BEND}
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */ `
      uniform float time; uniform vec3 tone; varying vec2 vUv; varying float vLife; varying float vSeed; varying float vDense;
      ${NOISE}
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float puff = 1.0 - smoothstep(0.15, 1.0, length(p));
        float wisps = noise(p * 1.9 + vSeed + vec2(0.0, -time * 0.25)) * 0.65 + noise(p * 4.3 - vSeed) * 0.35;
        float alpha = puff * smoothstep(0.25, 0.75, wisps) * smoothstep(0.0, 0.14, vLife) * (1.0 - vLife) * 0.6 * vDense;
        gl_FragColor = vec4(tone, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/* ------------------------------- Pieces ---------------------------- */

/** A round patch that fades to nothing at its edge. `height` lets it follow uneven ground. */
export function patch(rx: number, rz: number, tile: number, fade: number, color: readonly [number, number, number], strength = 1, height: (x: number, z: number) => number = () => 0): THREE.BufferGeometry {
  const surface = new Surface3();
  const alphas: number[] = [];
  const rings = [0, fade * 0.3, fade * 0.6, fade * 0.8, fade, 1];
  const sides = 28;
  for (const [r, ring] of rings.entries()) {
    for (let i = 0; i <= sides; i += 1) {
      const a = (i / sides) * Math.PI * 2;
      const ragged = 1 + (1 - ring) * (0.2 * Math.sin(a * 3 + rx) + 0.14 * Math.sin(a * 7));
      const x = Math.cos(a) * rx * ring * ragged;
      const z = Math.sin(a) * rz * ring * ragged;
      surface.vertex(x, height(x, z), z, x / tile, z / tile, color, v3(0, 1, 0));
      alphas.push(r === rings.length - 1 ? 0 : strength);
    }
  }
  for (let r = 0; r < rings.length - 1; r += 1) for (let i = 0; i < sides; i += 1) surface.quad(r * (sides + 1) + i, r * (sides + 1) + i + 1, (r + 1) * (sides + 1) + i + 1, (r + 1) * (sides + 1) + i);
  const geometry = surface.build();
  const rgba = new Float32Array(alphas.length * 4);
  alphas.forEach((alpha, i) => rgba.set([surface.colors[i * 3], surface.colors[i * 3 + 1], surface.colors[i * 3 + 2], alpha], i * 4));
  geometry.setAttribute('color', new THREE.BufferAttribute(rgba, 4));
  return geometry;
}

function card(width: number, height: number): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(width, height).translate(0, height / 2, 0);
}

/* ------------------------------- Build ----------------------------- */

interface Spot {
  id: string;
  x: number;
  z: number;
  settlement?: string | null;
}

/** One fire, and which of the shared flames, coals and puffs are its own. */
interface Burning {
  hearth: Spot;
  at: THREE.Vector3;
  /** How strongly it is seen to burn, 0 to 1. It follows the state a little behind. */
  shown: number;
  own: ReadonlyArray<{ mesh: THREE.InstancedMesh; from: number; built: THREE.Matrix4[]; smoke: boolean }>;
}

interface Laid {
  group: THREE.Group;
  fires: Burning[];
}

/** Shares of a fire that a second can take away or bring back. */
const DIES = 0.14;
const CATCHES = 0.35;
const fullSize = new THREE.Vector3();

/** Draws a fire at a share of its strength. One that the river is putting out steams as it shrinks. */
function burn({ own }: Burning, share: number): void {
  for (const { mesh, from, built, smoke } of own) {
    built.forEach((matrix, i) => {
      if (smoke) fullSize.set(1, Math.max(1e-3, (1 + 2.2 * (1 - share)) * Math.min(1, share * 4)), 1);
      else fullSize.setScalar(share > 0 ? 0.25 + 0.75 * share : 0);
      mesh.setMatrixAt(from + i, matrix.clone().scale(fullSize));
    });
    mesh.instanceMatrix.needsUpdate = true;
  }
}

export function buildFires(scene: THREE.Scene, materials: Materials, floats: Floats): Fires {
  const glow = new THREE.MeshStandardMaterial({ color: '#1b0f0a', emissive: '#ff4a12', emissiveIntensity: 1.6, roughness: 1 });
  const flameMat = flameMaterial();
  const smokeMat = smokeMaterial();

  const lay = (hearths: readonly Spot[]): Laid => {
    const group = new THREE.Group();
    /** By settlement or zone, so the port's stones are not drawn from the bluff. */
    const stones = new Map<string, THREE.Matrix4[]>();
    const flames: THREE.Matrix4[] = [];
    const coals: THREE.Matrix4[] = [];
    const smoke: Array<{ matrix: THREE.Matrix4; phase: number }> = [];
    const fires: Array<Omit<Burning, 'own'> & { from: [number, number, number] }> = [];
    const ground = new Batch<Stuff>();
    const beds = new Batch<Stuff>();
    const puff = (x: number, y: number, z: number, size: number, dense: number, seed: number) => {
      for (let i = 0; i < PUFFS; i += 1) smoke.push({ matrix: new THREE.Matrix4().compose(v3(x, y, z), new THREE.Quaternion(), v3(size, size * dense, size)), phase: (i + chance(seed)) / PUFFS });
    };
    hearths.forEach((hearth, index) => {
      const y = standingHeight(hearth.x, hearth.z);
      const seed = index * 7 + 2;
      const house = buildingAt(hearth.x, hearth.z);
      const big = hearth.id === 'plaza_fire' ? 1.35 : house ? 0.85 : 1;
      const set = (geometry: THREE.BufferGeometry, lift = 0) => geometry.translate(hearth.x, y + lift, hearth.z);
      fires.push({ hearth, at: new THREE.Vector3(hearth.x, y + 0.2, hearth.z), shown: 1, from: [flames.length, coals.length, smoke.length] });
      // On boards, the fire sits on a bed of clay.
      const boards = deckAt(hearth.x, hearth.z) !== null;
      const base = boards ? 0.07 : 0;
      if (boards) beds.add('clay', set(tint(new THREE.CylinderGeometry(0.82, 0.9, 0.08, 22), '#a8795a', 0.7), 0.04));
      ground.add('ash', set(patch(0.95 * big, 0.95 * big, 1.1, 0.72, [0.62, 0.58, 0.55]), base + 0.03));
      const ring = Math.round(9 * big);
      const near = stones.get(hearth.settlement ?? zoneOf(hearth)) ?? [];
      stones.set(hearth.settlement ?? zoneOf(hearth), near);
      for (let i = 0; i < ring; i += 1) {
        const a = (i / ring) * Math.PI * 2 + chance(seed + i) * 0.2;
        const r = (0.5 + (chance(seed + i * 2) - 0.5) * 0.06) * big;
        const size = (0.85 + chance(seed + i * 5) * 0.4) * (0.7 + big * 0.3);
        near.push(placement(hearth.x + Math.cos(a) * r, y + base + 0.07, hearth.z + Math.sin(a) * r, chance(seed + i * 3) * 6, size, (chance(seed + i * 9) - 0.5) * 0.7, (chance(seed + i * 11) - 0.5) * 0.7));
      }
      for (let i = 0; i < 5; i += 1) {
        const a = (i / 5) * Math.PI * 2 + 0.3 + chance(seed + i) * 0.4;
        const far = (0.42 + chance(seed + i * 4) * 0.22) * big;
        const stick = log(v3(hearth.x + Math.cos(a) * 0.05, y + base + 0.13 * big, hearth.z + Math.sin(a) * 0.05), v3(hearth.x + Math.cos(a) * far, y + base + 0.05, hearth.z + Math.sin(a) * far), 0.042 * big, { sides: 7, bend: 0.015, seed: seed + i, color: '#2c241f', ends: i % 2 ? '#a88a66' : '#1a1411' });
        // Charred sticks are light. They leave when the water comes.
        if (hearth.id !== 'camp' && peakWaterLevel() > y + 0.2) stick.userData.float = floatTag(y, 0.12 + i * 0.01, 0.05, Math.cos(a) * (0.5 + chance(seed + i * 8) * 0.6), Math.sin(a) * (0.5 + chance(seed + i * 9) * 0.6), chance(seed + i) - 0.5);
        beds.add('bark', stick);
      }
      for (let i = 0; i < 9; i += 1) coals.push(placement(hearth.x + (chance(seed + i * 6) - 0.5) * 0.42 * big, y + base + 0.045, hearth.z + (chance(seed + i * 7) - 0.5) * 0.42 * big, i, (0.7 + chance(seed + i) * 0.7) * big));
      for (const [dx, dz, size] of [[0, 0, 1], [0.13, 0.07, 0.72], [-0.11, 0.09, 0.66], [0.02, -0.13, 0.6]] as const) flames.push(placement(hearth.x + dx * big, y + base + 0.05, hearth.z + dz * big, 0, size * big * (house ? 0.5 : 1))); // low under a cooking pot
      if (house) puff(house.x, house.floorY + MALOCA.ridge + 0.1, house.z, 1.1, 0.75, seed);
      else puff(hearth.x, y + base + 0.55 * big, hearth.z, 0.55 * big, 1, seed);
    });
    stones.forEach((matrices) => group.add(instanced(stone(6, 0.15), materials.rock, matrices, false)));
    const sticks = beds.build(materials, () => false);
    group.add(ground.build(materials, () => false), sticks);
    floats.register(sticks);

    const coalMesh = instanced(new THREE.IcosahedronGeometry(0.05, 0), glow, coals, false);
    group.add(coalMesh);

    const flameMesh = instanced(card(0.62, 0.95), flameMat, flames, false);
    const smokeCard = new THREE.PlaneGeometry(1, 1);
    smokeCard.setAttribute('phase', new THREE.InstancedBufferAttribute(new Float32Array(smoke.map((entry) => entry.phase)), 1));
    const smokeMesh = instanced(smokeCard, smokeMat, smoke.map((entry) => entry.matrix), false);
    for (const mesh of [flameMesh, smokeMesh]) {
      mesh.frustumCulled = false;
      mesh.receiveShadow = false;
      mesh.renderOrder = 3; // over the water
    }
    group.add(flameMesh, smokeMesh);
    scene.add(group);
    const shares = [[flameMesh, flames], [coalMesh, coals], [smokeMesh, smoke.map(({ matrix }) => matrix)]] as const;
    return {
      group,
      fires: fires.map(({ from, ...fire }, index) => ({
        ...fire,
        own: shares.map(([mesh, built], k) => ({ mesh, from: from[k], built: built.slice(from[k], fires[index + 1]?.from[k] ?? built.length), smoke: mesh === smokeMesh })),
      })),
    };
  };

  const { fires } = lay(getLayout().objects.filter((object) => object.type === 'hearth'));
  let camp: (Laid & { power: number }) | null = null;

  const light = new THREE.PointLight('#ff9a4a', 0, 16, 1.6);
  scene.add(light);
  let last = -Infinity;
  const day = new THREE.Color('#c4c0b8');
  const night = new THREE.Color('#2b2a30');
  return {
    light,
    camp(at) {
      if (camp) {
        camp.group.removeFromParent();
        camp.group.traverse((part) => {
          if (part instanceof THREE.Mesh) part.geometry.dispose();
          if (part instanceof THREE.InstancedMesh) part.dispose();
        });
        camp = null;
      }
      if (at) camp = { ...lay([{ id: 'camp', x: at.x, z: at.z }]), power: at.power };
    },
    update(state, camera, daylight, time, playerIndoors) {
      const dt = Math.max(0, time - last);
      last = time;
      for (const fire of fires) {
        const wanted = flameOf(state, fire.hearth);
        if (wanted === fire.shown) continue;
        // After a pause, or a jump of the clock, it is as it should be at once.
        fire.shown = dt > 1 ? wanted : THREE.MathUtils.clamp(wanted, fire.shown - DIES * dt, fire.shown + CATCHES * dt);
        burn(fire, fire.shown);
      }
      let lighting = camp?.fires[0] ?? fires[0];
      if (!camp) for (const fire of fires) if (fire.shown > 0 && (lighting.shown === 0 || fire.at.distanceToSquared(camera.position) < lighting.at.distanceToSquared(camera.position))) lighting = fire;
      const nearest = lighting.at;
      const flicker = 0.88 + 0.08 * Math.sin(time * 11) + 0.06 * Math.sin(time * 23 + 1.3);
      light.position.set(nearest.x + Math.sin(time * 7) * 0.03, nearest.y + 0.55, nearest.z + Math.cos(time * 9) * 0.03);
      // A scene looks at skin close to, where the ordinary firelight is too red.
      light.color.set(camp ? '#ffb880' : '#ff9a4a');
      light.intensity = Math.max((1 - daylight) * 26, playerIndoors ? 4 : 0) * flicker * (camp?.power ?? 1) * lighting.shown;
      flameMat.uniforms.time.value = time;
      // Firelight looks pale at noon and strong after dark.
      flameMat.uniforms.power.value = 0.9 + (1 - daylight) * 0.25;
      glow.emissiveIntensity = (1.3 + (1 - daylight) * 1.1) * flicker;
      smokeMat.uniforms.time.value = time;
      smokeMat.uniforms.tone.value.copy(night).lerp(day, daylight);
    },
  };
}
