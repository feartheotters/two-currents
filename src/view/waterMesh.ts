/* ================================================================== */
/*  The river. It sits at the sim's water level, so the flood you      */
/*  watch rise is the flood that gates the routes. It mirrors the sky  */
/*  and the forest on its banks, shows its bed in the shallows, laps   */
/*  at the shore, and keeps the two currents, black and clear, side    */
/*  by side without mixing.                                            */
/* ================================================================== */

import * as THREE from 'three';
import { BASIN, ISLAND, WORLD_HALF } from '../data/places';
import { getLayout } from '../sim/layout';
import { groundHeight } from '../sim/terrain';
import { QUALITY, type Quality } from './quality';
import { SKY_GLSL, type Sky } from './sky';

const VERTEX = /* glsl */ `
  varying vec3 vWorld;
  #include <fog_pars_vertex>
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const FRAGMENT = /* glsl */ `
  uniform sampler2D landMap;
  uniform sampler2D waves;
  uniform float level;
  uniform float time;
  uniform float half_;
  uniform vec3 blackWater;
  uniform vec3 clearWater;
  uniform vec2 confluence;
  uniform vec2 flowDir;
  uniform vec3 fireAt;
  uniform float fireGlow;
  varying vec3 vWorld;
  #include <common>
  #include <fog_pars_fragment>
  ${SKY_GLSL}

  const vec3 FIRELIGHT = vec3(1.0, 0.42, 0.13);

  vec4 land(vec2 p) { return texture2D(landMap, (p + half_) / (half_ * 2.0)); }

  void main() {
    vec4 here = land(vWorld.xz);
    float depth = level - here.r;
    if (depth < -0.02) discard;

    // Two currents: clear water from the north-east, blackwater from the west. They run side by side.
    vec2 rel = vWorld.xz - confluence;
    float along = dot(rel, flowDir);
    float across = dot(rel, vec2(-flowDir.y, flowDir.x));
    float wobble = sin(along * 0.09 + time * 0.25) * 3.0 + sin(along * 0.31 - time * 0.4) * 1.0;
    float clearSide = smoothstep(-1.5, 1.5, across + wobble);
    float eastRiver = smoothstep(150.0, 205.0, vWorld.x) * (1.0 - smoothstep(120.0, 190.0, vWorld.z));
    float clearness = max(clearSide * smoothstep(60.0, 150.0, vWorld.x + vWorld.z - 250.0), eastRiver);

    vec3 toEye = cameraPosition - vWorld;
    float away = length(toEye);
    vec3 view = toEye / away;

    // Ripples: three sizes of the same wave picture, drifting at different speeds. Shallow and sheltered water is calmer.
    vec2 p = vWorld.xz;
    vec2 a = texture2D(waves, p * 0.021 + vec2(0.006, 0.004) * time).rg - 0.5;
    vec2 b = texture2D(waves, p.yx * 0.083 - vec2(0.011, 0.016) * time).rg - 0.5;
    vec2 c = texture2D(waves, p * 0.31 + vec2(-0.03, 0.022) * time).rg - 0.5;
    float open = mix(0.35, 1.0, smoothstep(0.1, 2.0, depth));
    vec2 slope = (a * 0.10 + b * 0.10 + c * 0.075 * exp(-away * 0.03)) * open;
    // Far ripples are smaller than a pixel. Flatten them, or they sparkle.
    slope *= 1.0 / (1.0 + away * 0.012);
    vec3 normal = normalize(vec3(-slope.x, 1.0, -slope.y));

    // What the surface mirrors: walk the reflected ray across the map of the land until it meets a bank, a crown or a roof.
    vec3 bounce = reflect(-view, normal);
    bounce.y = max(bounce.y, 0.015);
    vec3 mirrored = skyAt(normalize(bounce), 0.9);
    // Each point starts at a slightly different distance, so the steps do not show as rings or blobs.
    float reach = 3.2 * (0.8 + 0.9 * texture2D(waves, p * 0.17 - time * 0.004).b);
    for (int i = 0; i < MIRROR_STEPS; i++) {
      vec3 at = vWorld + bounce * reach;
      vec4 met = land(at.xz);
      float top = max(met.g, met.r);
      if (at.y < top) {
        // Leaves thin out toward the top of a crown. A bank of earth has a hard edge.
        float bank = clamp((met.r - at.y) / 0.4, 0.0, 1.0);
        float inside = max(clamp((top - at.y) / 3.5, 0.0, 1.0), bank);
        vec3 stuff = mix(vec3(0.052, 0.078, 0.026), vec3(0.19, 0.13, 0.075), max(met.b, bank * 0.7)) * (0.35 + 0.65 * clamp((at.y - met.r) / 12.0, 0.0, 1.0));
        vec3 lit = stuff * (horizon * 1.1 + sunColor * 1.5 * (1.0 - night));
        vec3 fromFire = at - fireAt;
        lit += stuff * FIRELIGHT * fireGlow * 16.0 / (1.0 + dot(fromFire, fromFire));
        mirrored = mix(mirrored, mix(lit, horizon, 1.0 - exp(-reach * reach * 0.00003)), inside);
        break;
      }
      reach *= MIRROR_GROWTH;
    }

    float facing = max(dot(view, normal), 0.0);
    float fresnel = 0.025 + 0.975 * pow(1.0 - facing, 5.0);

    // Looking down into it: tea-dark in the black river, green and deeper-seeing in the clear one.
    float light = 0.16 + 0.84 * (1.0 - night);
    vec3 body = mix(blackWater, clearWater, clearness) * (horizon * 0.8 + sunColor * 0.6) * light;
    float lap = 0.5 + 0.5 * sin(time * 1.3 + vWorld.x * 0.7 + sin(vWorld.z * 0.9) * 2.0 + a.x * 9.0);
    float murk = mix(1.7, 0.75, clearness);
    float sight = depth / max(0.25, facing);
    float hides = 1.0 - exp(-sight * murk);

    vec3 glint = normalize(sunDir + view);
    float spark = pow(max(dot(normal, glint), 0.0), 420.0) * 5.0 + pow(max(dot(normal, glint), 0.0), 60.0) * 0.16;
    vec3 color = mix(body, mirrored, fresnel) + sunColor * spark * (1.0 - night) * smoothstep(0.0, 0.3, depth);

    // A camp fire on the bank: a broken streak toward the eye, and a faint warmth around it.
    vec3 toFire = fireAt - vWorld;
    float seen = max(dot(normalize(bounce), normalize(toFire)), 0.0);
    color += FIRELIGHT * fireGlow * (pow(seen, 340.0) * 2.6 + pow(seen, 40.0) * 0.1) * (0.05 + fresnel) * smoothstep(0.0, 0.2, depth);

    // A thin broken line of foam where the water meets the bank.
    float edge = 1.0 - smoothstep(0.0, 0.05 + 0.06 * lap, depth);
    float foam = edge * smoothstep(0.42, 0.62, texture2D(waves, p * 0.42 + time * 0.01).b);
    color = mix(color, (horizon * 0.8 + sunColor * 0.35) * light, foam * 0.55);
    float alpha = clamp(max(hides, fresnel) + foam * 0.5, 0.0, 1.0) * smoothstep(-0.02, 0.05, depth);
    gl_FragColor = vec4(color, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

/* --------------------------------- Maps ---------------------------- */

/** Crowns are spread this many metres wider than they are, so a row of trees mirrors as a row and not as spots. */
const SPREAD = 3.5;

/** How tall things grow, for what the river mirrors: crown radius and height at scale 1. */
const CROWNS: Record<string, readonly [number, number]> = { canopy: [4.2, 14.5], copaiba: [4.5, 16], igapo_tree: [3.2, 14], samauma: [11, 27], great_samauma: [18, 45], acai: [2.4, 9], peach_palm: [2.6, 9] };

/** The land from above: R = ground, G = top of whatever stands there, B = 1 for houses and decks, 0 for trees. */
export function createLandMap(resolution = 300): THREE.DataTexture {
  const size = WORLD_HALF * 2;
  const cell = size / resolution;
  const ground = new Float32Array(resolution * resolution);
  const top = new Float32Array(resolution * resolution).fill(-20);
  const built = new Float32Array(resolution * resolution);
  const index = (v: number) => Math.min(resolution - 1, Math.max(0, Math.floor((v + WORLD_HALF) / cell)));
  for (let j = 0; j < resolution; j += 1) for (let i = 0; i < resolution; i += 1) ground[j * resolution + i] = groundHeight((i + 0.5) * cell - WORLD_HALF, (j + 0.5) * cell - WORLD_HALF);
  const raise = (x: number, z: number, reach: number, height: number, house: boolean) => {
    for (let j = index(z - reach); j <= index(z + reach); j += 1) {
      for (let i = index(x - reach); i <= index(x + reach); i += 1) {
        const off = Math.hypot((i + 0.5) * cell - WORLD_HALF - x, (j + 0.5) * cell - WORLD_HALF - z) / reach;
        if (off > 1.1) continue;
        const k = j * resolution + i;
        const y = height * (1 - 0.35 * off * off);
        if (y <= top[k]) continue;
        top[k] = y;
        built[k] = house ? 1 : 0;
      }
    }
  };
  const layout = getLayout();
  for (const tree of layout.trees) {
    const crown = CROWNS[tree.species];
    if (crown) raise(tree.x, tree.z, crown[0] * tree.scale + SPREAD, groundHeight(tree.x, tree.z) + crown[1] * tree.scale, false);
  }
  for (const b of layout.buildings) raise(b.x, b.z, b.halfWidth + 0.8, b.floorY + (b.kind === 'maloca' ? 6 : 3.4), true);
  for (const deck of layout.decks) {
    for (let j = index(deck.z0); j <= index(deck.z1); j += 1) {
      for (let i = index(deck.x0); i <= index(deck.x1); i += 1) {
        const k = j * resolution + i;
        if (Math.max(deck.y0, deck.y1) > top[k]) {
          top[k] = Math.max(deck.y0, deck.y1);
          built[k] = 1;
        }
      }
    }
  }
  // Half floats: phones cannot smooth full-float textures, and would read this one as empty.
  const data = new Uint16Array(resolution * resolution * 4);
  for (let k = 0; k < ground.length; k += 1) data.set([THREE.DataUtils.toHalfFloat(ground[k]), THREE.DataUtils.toHalfFloat(top[k]), THREE.DataUtils.toHalfFloat(built[k]), 0], k * 4);
  const texture = new THREE.DataTexture(data, resolution, resolution, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** A tile of small waves. R and G lean, B is height. Made of ripples that all fit the tile a whole number of times. */
export function createWaveMap(resolution = 256): THREE.DataTexture {
  const height = new Float32Array(resolution * resolution);
  const ripples = Array.from({ length: 34 }, (_, i) => {
    const turn = i * 2.39;
    const size = 2 + Math.floor(i * 0.55);
    return { x: Math.round(Math.cos(turn) * size), y: Math.round(Math.sin(turn) * size), phase: i * 1.7, power: 1 / Math.pow(size, 0.95) };
  });
  for (let j = 0; j < resolution; j += 1) {
    for (let i = 0; i < resolution; i += 1) {
      let sum = 0;
      for (const w of ripples) {
        const s = Math.sin(((i * w.x + j * w.y) / resolution) * Math.PI * 2 + w.phase);
        // Peaked crests and round troughs.
        sum += w.power * (1 - Math.abs(s)) * 1.3 + w.power * s * 0.5;
      }
      height[j * resolution + i] = sum;
    }
  }
  let low = Infinity;
  let high = -Infinity;
  for (const h of height) {
    low = Math.min(low, h);
    high = Math.max(high, h);
  }
  const at = (i: number, j: number) => (height[((j + resolution) % resolution) * resolution + ((i + resolution) % resolution)] - low) / (high - low);
  const data = new Uint8Array(resolution * resolution * 4);
  const steep = resolution * 0.045;
  for (let j = 0; j < resolution; j += 1) {
    for (let i = 0; i < resolution; i += 1) {
      const lean = (d: number) => Math.min(255, Math.max(0, Math.round((d * steep * 0.5 + 0.5) * 255)));
      data.set([lean(at(i + 1, j) - at(i - 1, j)), lean(at(i, j + 1) - at(i, j - 1)), Math.round(at(i, j) * 255), 255], (j * resolution + i) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, resolution, resolution, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/* -------------------------------- Create --------------------------- */

export interface Water {
  mesh: THREE.Mesh;
  update(level: number, time: number): void;
  /** A fire on the bank for the river to mirror, or null. Its glow is for after dark. */
  mirrorFire(at: THREE.Vector3 | null, glow: number): void;
  setQuality(quality: Quality): void;
}

export function createWater(sky: Sky): Water {
  const own = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      landMap: { value: null },
      waves: { value: null },
      level: { value: 0 },
      time: { value: 0 },
      half_: { value: WORLD_HALF },
      blackWater: { value: new THREE.Color('#1c120a') },
      clearWater: { value: new THREE.Color('#28504a') },
      confluence: { value: new THREE.Vector2((ISLAND.x + BASIN.x) / 2 - 30, (ISLAND.z + BASIN.z) / 2 - 30) },
      flowDir: { value: new THREE.Vector2(1, 1).normalize() },
      fireAt: { value: new THREE.Vector3() },
      fireGlow: { value: 0 },
    },
  ]);
  const material = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, fog: true, uniforms: { ...own, ...sky.uniforms } });
  material.uniforms.landMap.value = createLandMap();
  material.uniforms.waves.value = createWaveMap();
  // Runs on past the edge of the world into the haze, so the horizon is level.
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_HALF * 6, WORLD_HALF * 6, 1, 1).rotateX(-Math.PI / 2), material);
  mesh.renderOrder = 2;
  mesh.name = 'water';
  const water: Water = {
    mesh,
    update(level, time) {
      mesh.position.y = level;
      material.uniforms.level.value = level;
      material.uniforms.time.value = time;
    },
    mirrorFire(at, glow) {
      if (at) material.uniforms.fireAt.value.copy(at);
      material.uniforms.fireGlow.value = at ? glow : 0;
    },
    setQuality({ mirror }) {
      material.defines = { MIRROR_STEPS: mirror.steps, MIRROR_GROWTH: mirror.growth.toFixed(3) };
      material.needsUpdate = true;
    },
  };
  water.setQuality(QUALITY.low);
  return water;
}
