/* ================================================================== */
/*  Flames, smoke and sparks for every fire there is, in three draw    */
/*  calls. The flames are film: a real fire was worked out as a fluid  */
/*  (tools/bake_fire.py) and its light written down frame by frame, so */
/*  tongues rise, pinch off and go out as they do. Smoke and sparks    */
/*  are moved by the graphics card alone. Each frame the fires in      */
/*  sight say how strongly they burn, and nothing else is worked out.  */
/* ================================================================== */

import * as THREE from 'three';
import { BEND } from './curve';

/** The sheet: 64 frames from the front and then 64 from the side, 16 to a row. */
const SHEET = { across: 16, down: 8, frames: 64, second: 30 } as const;
/** The most there can be at once. Anything past that is left out. */
const MOST = { flames: 420, smoke: 220, sparks: 320 } as const;
/** The height of the filmed fire in metres. A smaller fire flickers faster, as one over the root of its size. */
const FILMED = 1.15;

const NOISE = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
`;

/** Turns a flat card to face the camera. Seen from above it leans back a little, so that it does not shrink to a line. */
const FACING = /* glsl */ `
  vec3 toEye = normalize(cameraPosition - foot + vec3(1e-4, 0.0, 0.0));
  vec3 side = normalize(vec3(toEye.z, 0.0, -toEye.x));
  vec3 rise = normalize(vec3(0.0, 1.0, 0.0) - toEye * toEye.y * 0.6);
`;

function flameMaterial(sheet: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    // Glowing soot gives light and hides a little of what is behind it. Light alone would vanish against a bright day.
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    uniforms: { sheet: { value: sheet }, time: { value: 0 }, power: { value: 1 }, solid: { value: 0.5 } },
    vertexShader: /* glsl */ `
      attribute vec4 place;
      attribute vec4 look;
      attribute vec2 lean;
      uniform float time;
      varying vec2 vUv; varying float vStrength; varying float vMix; varying vec4 vCells;
      vec2 cell(float n) { return vec2(mod(n, ${SHEET.across}.0), ${SHEET.down - 1}.0 - floor(n / ${SHEET.across}.0)); }
      void main() {
        vec3 foot = place.xyz;
        ${FACING}
        float seed = look.x;
        float turned = fract(seed * 7.31) < 0.5 ? -1.0 : 1.0;
        float film = time * look.w + seed * ${SHEET.frames}.0;
        float now = mod(floor(film), ${SHEET.frames}.0);
        float from = fract(seed * 3.17) < 0.5 ? 0.0 : ${SHEET.frames}.0;
        vMix = fract(film);
        vCells = vec4(cell(now + from), cell(mod(now + 1.0, ${SHEET.frames}.0) + from));
        vUv = vec2(0.5 + position.x * turned, position.y);
        vStrength = look.z;
        vec3 world = foot + side * position.x * place.w * look.y + rise * position.y * place.w;
        world.xz += lean * position.y * position.y * place.w;
        world += toEye * 0.06 * place.w;
        vec4 mvPosition = viewMatrix * vec4(world, 1.0);
        ${BEND}
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D sheet; uniform float power; uniform float solid;
      varying vec2 vUv; varying float vStrength; varying float vMix; varying vec4 vCells;
      void main() {
        vec2 within = clamp(vUv, 0.012, 0.988);
        const vec2 CELLS = vec2(${SHEET.across}.0, ${SHEET.down}.0);
        float seen = mix(texture2D(sheet, (vCells.xy + within) / CELLS).r, texture2D(sheet, (vCells.zw + within) / CELLS).r, vMix);
        // Round at the foot, where the film was cut off. A weak fire keeps its foot and loses its tips.
        float off = vUv.x - 0.5;
        float heat = seen * seen * smoothstep(0.0, 0.12, vUv.y - 0.9 * off * off) * (1.0 - smoothstep(vStrength * 1.1 - 0.25, vStrength * 1.1 + 0.05, vUv.y));
        if (heat < 0.004) discard;
        // The colours of soot as it cools: pale yellow near 1500 degrees, orange, and a dull red as it goes out.
        vec3 glow = mix(vec3(0.66, 0.085, 0.006), vec3(1.5, 0.4, 0.04), smoothstep(0.02, 0.4, heat));
        glow = mix(glow, vec3(2.5, 1.22, 0.34), smoothstep(0.35, 0.95, heat));
        gl_FragColor = vec4(glow * heat * power, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.a = min(0.9, heat * solid * 1.6);
      }`,
  });
}

function smokeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { time: { value: 0 }, tone: { value: new THREE.Color('#b9b4ab') }, lit: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec4 place;
      attribute vec4 look;
      uniform float time; varying vec2 vUv; varying float vLife; varying float vSeed; varying float vDense; varying float vWarm;
      void main() {
        vec3 foot = place.xyz;
        ${FACING}
        float size = place.w; float phase = look.x;
        float life = fract(phase + time * 0.085 / sqrt(max(0.3, size)));
        float grow = size * (0.42 + life * 2.6);
        // It goes up fast while it is hot, then slows, and the air takes it along.
        float up = 5.4 * size * (1.0 - pow(1.0 - life, 1.6));
        vec3 drift = vec3(0.55, 0.0, 0.3) * life * life * 2.6 * size + vec3(sin(time * 0.7 + phase * 20.0 + up * 0.9), 0.0, cos(time * 0.6 + phase * 17.0 + up * 0.8)) * 0.2 * life * size;
        drift.xz += look.zw * life * size * 2.0;
        vec3 world = foot + drift + vec3(0.0, up, 0.0) + side * position.x * grow + rise * (position.y - 0.5) * grow * 1.15;
        vUv = vec2(position.x + 0.5, position.y); vLife = life; vSeed = phase * 31.0;
        vDense = look.y * smoothstep(0.6, 2.6, distance(cameraPosition, world));
        vWarm = exp(-up / (0.9 * size));
        vec4 mvPosition = viewMatrix * vec4(world, 1.0);
        ${BEND}
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */ `
      uniform float time; uniform vec3 tone; uniform float lit;
      varying vec2 vUv; varying float vLife; varying float vSeed; varying float vDense; varying float vWarm;
      ${NOISE}
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        // Each puff rolls over as it climbs, and comes apart into threads.
        float turn = vSeed + vLife * 1.6;
        vec2 q = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * p;
        vec2 warp = vec2(noise(q * 1.6 + vSeed - time * 0.12), noise(q * 1.6 - vSeed + time * 0.1)) - 0.5;
        float wisps = noise(q * 2.0 + warp * 1.7 + vSeed) * 0.62 + noise(q * 4.7 + warp * 2.6 - vSeed) * 0.38;
        float puff = 1.0 - smoothstep(0.05, 1.0, length(p + warp * 0.35));
        float alpha = puff * smoothstep(0.24 + vLife * 0.12, 0.8, wisps) * smoothstep(0.0, 0.12, vLife) * pow(1.0 - vLife, 1.4) * 1.05 * vDense;
        if (alpha < 0.003) discard;
        gl_FragColor = vec4(tone * (0.82 + 0.3 * wisps) + vec3(1.0, 0.34, 0.08) * vWarm * lit, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

function sparkMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { time: { value: 0 }, power: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec4 place;
      attribute vec4 look;
      uniform float time; varying vec2 vUv; varying float vHeat;
      float hash1(float n) { return fract(sin(n * 91.345) * 47453.5453); }
      void main() {
        float seed = look.x;
        float lasts = 1.1 + 1.3 * hash1(seed);
        float turn = time / lasts + seed * 13.0;
        float born = floor(turn); float life = fract(turn);
        float r = hash1(born + seed * 57.0);
        float a = hash1(born * 1.7 + seed * 31.0) * 6.2831853;
        float size = place.w;
        // Carried by the hot air at first, then thrown about by it.
        float up = (0.25 + 2.3 * r) * size * (1.0 - pow(1.0 - life, 1.8));
        vec3 at = place.xyz + vec3(cos(a), 0.0, sin(a)) * size * (0.16 * hash1(born + 3.0) + 0.3 * life * r) + vec3(0.0, up, 0.0);
        float wild = life * size * 0.24;
        at.x += sin(up * 5.0 + a + time * 2.3) * wild + sin(up * 13.0 - a) * wild * 0.4;
        at.z += cos(up * 4.3 - a + time * 1.9) * wild + cos(up * 11.0 + a) * wild * 0.4;
        at.xz += look.zw * life * size;
        // Most of the time there is none: a fire spits now and then.
        float there = step(hash1(born * 3.1 + seed * 11.0), look.y);
        vHeat = there * (1.0 - life) * (0.65 + 0.35 * sin(time * 31.0 + seed * 90.0));
        vec3 toEye = normalize(cameraPosition - at);
        vec3 side = normalize(vec3(toEye.z, 0.0, -toEye.x));
        vec3 rise = cross(toEye, side);
        // Never thinner than about a dot, or it would blink as it goes.
        float wide = there * max(0.006 + 0.005 * r, distance(cameraPosition, at) * 0.0011);
        vUv = position.xy + vec2(0.0, -0.5);
        vec4 mvPosition = viewMatrix * vec4(at + (side * vUv.x - rise * vUv.y * 1.7) * wide * 2.0, 1.0);
        ${BEND}
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */ `
      uniform float power; varying vec2 vUv; varying float vHeat;
      void main() {
        float dot_ = 1.0 - smoothstep(0.1, 0.5, length(vUv));
        vec3 glow = mix(vec3(0.9, 0.12, 0.01), vec3(2.4, 1.1, 0.3), vHeat);
        gl_FragColor = vec4(glow * dot_ * vHeat * power, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Many cards of one kind, filled anew each frame. */
class Cards {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly lists: THREE.InstancedBufferAttribute[];
  private count = 0;

  constructor(material: THREE.ShaderMaterial, private readonly most: number, sizes: Record<string, number>) {
    const geometry = new THREE.InstancedBufferGeometry();
    const card = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    geometry.setIndex(card.index);
    geometry.setAttribute('position', card.attributes.position);
    this.lists = Object.entries(sizes).map(([name, size]) => {
      const list = new THREE.InstancedBufferAttribute(new Float32Array(most * size), size);
      list.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, list);
      return list;
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 3; // over the water
  }

  clear(): void {
    this.count = 0;
  }

  add(...values: ReadonlyArray<readonly number[]>): void {
    if (this.count >= this.most) return;
    values.forEach((value, i) => this.lists[i].set(value, this.count * this.lists[i].itemSize));
    this.count += 1;
  }

  send(): void {
    this.mesh.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    for (const list of this.lists) {
      list.clearUpdateRanges();
      list.addUpdateRange(0, this.count * list.itemSize);
      if (this.count > 0) list.needsUpdate = true;
    }
  }
}

type Lean = readonly [number, number];
const STILL: Lean = [0, 0];

export class Flames {
  private readonly flames: Cards;
  private readonly puffs: Cards;
  private readonly sparks: Cards;

  constructor(scene: THREE.Object3D, sheet: THREE.Texture) {
    this.flames = new Cards(flameMaterial(sheet), MOST.flames, { place: 4, look: 4, lean: 2 });
    this.puffs = new Cards(smokeMaterial(), MOST.smoke, { place: 4, look: 4 });
    this.sparks = new Cards(sparkMaterial(), MOST.sparks, { place: 4, look: 4 });
    // Smoke first: it hangs behind and over, and flames shine through it.
    this.puffs.mesh.renderOrder = 2.9;
    scene.add(this.puffs.mesh, this.flames.mesh, this.sparks.mesh);
  }

  /** Call before the fires of this frame are named. `daylight` is 0 at night and 1 at noon. */
  begin(time: number, daylight: number): void {
    for (const cards of [this.flames, this.puffs, this.sparks]) {
      cards.clear();
      cards.mesh.material.uniforms.time.value = time;
    }
    const night = 1 - daylight;
    Object.assign(this.flames.mesh.material.uniforms.power, { value: 1.45 - night * 0.5 });
    Object.assign(this.flames.mesh.material.uniforms.solid, { value: 0.25 + daylight * 0.35 });
    this.sparks.mesh.material.uniforms.power.value = 1.2 + night * 0.6;
    const { tone, lit } = this.puffs.mesh.material.uniforms;
    (tone.value as THREE.Color).copy(NIGHT_SMOKE).lerp(DAY_SMOKE, daylight);
    lit.value = night * 0.5;
  }

  /** One card of flame, `height` metres tall at its full strength. `seed` is 0 to 1. */
  flame(x: number, y: number, z: number, height: number, width: number, strength: number, seed: number, lean: Lean = STILL): void {
    if (strength <= 0.02) return;
    this.flames.add([x, y, z, height], [seed, width, strength, SHEET.second * Math.min(2.2, Math.sqrt(FILMED / height)) * (0.86 + 0.28 * ((seed * 5.3) % 1))], lean);
  }

  smoke(x: number, y: number, z: number, size: number, dense: number, count: number, seed: number, lean: Lean = STILL): void {
    if (dense <= 0.01) return;
    for (let i = 0; i < count; i += 1) this.puffs.add([x, y, z, size], [(i + seed) / count, dense, ...lean]);
  }

  /** `often` is the share of them that is in the air at a time. */
  spit(x: number, y: number, z: number, size: number, often: number, count: number, seed: number, lean: Lean = STILL): void {
    if (often <= 0.01) return;
    for (let i = 0; i < count; i += 1) this.sparks.add([x, y, z, size], [seed + i * 0.137, often, ...lean]);
  }

  end(): void {
    for (const cards of [this.flames, this.puffs, this.sparks]) cards.send();
  }
}

const DAY_SMOKE = new THREE.Color('#c4c0b8');
const NIGHT_SMOKE = new THREE.Color('#1d1c21');

const wobble = (t: number, seed: number): number => {
  const i = Math.floor(t);
  const f = t - i;
  const at = (n: number): number => {
    const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const k = f * f * (3 - 2 * f);
  return at(i) * (1 - k) + at(i + 1) * k;
};

/** How bright a fire is just now against its usual light. It puffs about 1.5 times a second over the root of its width in metres. */
export function flicker(time: number, seed: number, width = 0.5): number {
  const puffs = 1.5 / Math.sqrt(width);
  return 0.78 + 0.28 * wobble(time * puffs * 1.4, seed) + 0.13 * wobble(time * puffs * 3.7, seed + 9) + 0.06 * wobble(time * 0.6, seed + 4);
}
