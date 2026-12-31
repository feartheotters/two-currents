/* ================================================================== */
/*  The river. It sits at the sim's water level, so the flood you      */
/*  watch rise is the flood that gates the routes. It mirrors the sky  */
/*  and the forest on its banks, shows its bed in the shallows, laps   */
/*  at the shore, and keeps the two currents, black and clear, side    */
/*  by side without mixing.                                            */
/* ================================================================== */

import * as THREE from 'three';
import { BASIN, ISLAND } from '../data/places';
import { nearTo, WORLD_STEP } from '../data/planet';
import { getLayout } from '../sim/layout';
import { groundHeight, riverSide } from '../sim/terrain';
import { PATCH, treesNear } from '../sim/woods';
import { BEND } from './curve';
import { LandWindow } from './landWindow';
import { leaveOut } from './leaveOut';
import { QUALITY, type Quality } from './quality';
import { WINDOW, WINDOW_TRUE } from './roll';
import { SKY_GLSL, type Sky } from './sky';

const VERTEX = /* glsl */ `
  varying vec3 vWorld;
  #include <fog_pars_vertex>
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    ${BEND}
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

/** A wave that goes this many times into WORLD_STEP metres. */
const around = (times: number): string => ((times * 2 * Math.PI) / WORLD_STEP).toFixed(8);

const FRAGMENT = /* glsl */ `
  uniform sampler2D landMap;
  uniform sampler2D waves;
  uniform float level;
  uniform float time;
  uniform vec3 blackWater;
  uniform vec3 clearWater;
  uniform vec3 silt;
  uniform vec2 confluence;
  uniform vec2 flowDir;
  uniform vec3 fireAt;
  uniform float fireGlow;
  #ifdef MIRRORED
    uniform sampler2D worldMap;
    uniform mat4 worldPlace;
    uniform float worldShare;
    uniform float worldExposure;
    /** Takes the film curve of three.js (ACESFilmicToneMapping) off again, so what is mirrored can be mixed as light. */
    vec3 asLight(vec3 seen) {
      const mat3 fromOutput = mat3(vec3(0.64304, 0.05927, 0.00596), vec3(0.31119, 0.93144, 0.06393), vec3(0.04578, 0.00929, 0.93012));
      const mat3 fromInput = mat3(vec3(1.76474, -0.14703, -0.03634), vec3(-0.67578, 1.16025, -0.16244), vec3(-0.08896, -0.01322, 1.19877));
      vec3 y = min(fromOutput * seen, vec3(0.97));
      vec3 a = 1.0 - 0.983729 * y;
      vec3 b = 0.0245786 - 0.4329510 * y;
      vec3 c = -0.000090537 - 0.238081 * y;
      return max(vec3(0.0), fromInput * ((-b + sqrt(b * b - 4.0 * a * c)) / (2.0 * a))) * 0.6 / worldExposure;
    }
  #endif
  varying vec3 vWorld;
  #include <common>
  #include <fog_pars_fragment>
  #define CLOUD_BLUR 4.5
  ${SKY_GLSL}

  // Every wave goes a whole number of times into the world, so the ripples do not jump at the seam.
  const vec2 RIPPLES = vec2(${(23 / WORLD_STEP).toFixed(8)}, ${(91 / WORLD_STEP).toFixed(8)});

  const vec2 CLOUDS = vec2(${(11 / WORLD_STEP).toFixed(8)}, ${(29 / WORLD_STEP).toFixed(8)});

  const vec3 FIRELIGHT = vec3(1.0, 0.42, 0.13);

  // Past the reach of the map there is only deep water, or land that hides the river anyway.
  vec4 land(vec2 p) { return distance(p, cameraPosition.xz) < ${WINDOW_TRUE.toFixed(1)} ? texture2D(landMap, p / ${WINDOW.toFixed(1)}) : vec4(-6.0, -20.0, 0.0, 0.5); }

  void main() {
    vec4 here = land(vWorld.xz);
    float depth = level - here.r;
    if (depth < -0.02) discard;

    // Two currents: clear water from the north-east, blackwater from the west. In the first valley they run side by side. Out in the wide world the map says which is which.
    vec2 rel = vWorld.xz - confluence;
    float along = dot(rel, flowDir);
    float across = dot(rel, vec2(-flowDir.y, flowDir.x));
    float wobble = sin(along * 0.09 + time * 0.25) * 3.0 + sin(along * 0.31 - time * 0.4) * 1.0;
    float clearSide = smoothstep(-1.5, 1.5, across + wobble);
    float eastRiver = smoothstep(150.0, 205.0, vWorld.x) * (1.0 - smoothstep(120.0, 190.0, vWorld.z));
    float clearness = max(clearSide * smoothstep(60.0, 150.0, vWorld.x + vWorld.z - 250.0), eastRiver);
    clearness = mix(clearness, here.a, smoothstep(265.0, 335.0, max(abs(vWorld.x), abs(vWorld.z))));

    vec3 toEye = cameraPosition - vWorld;
    float away = length(toEye);
    vec3 view = toEye / away;

    // Ripples: three sizes of the same wave picture, drifting at different speeds. Shallow and sheltered water is calmer.
    vec2 p = vWorld.xz;
    vec3 wide = texture2D(waves, p * RIPPLES.x + vec2(0.006, 0.004) * time).rgb;
    vec2 a = wide.rg - 0.5;
    vec2 b = texture2D(waves, p.yx * RIPPLES.y - vec2(0.011, 0.016) * time).rg - 0.5;
    vec2 c = texture2D(waves, p * 0.31 + vec2(-0.03, 0.022) * time).rg - 0.5;
    float open = mix(0.35, 1.0, smoothstep(0.1, 2.0, depth));
    // Wind ruffles some of the river and leaves slicks between.
    float ruffled = 0.45 + 0.9 * smoothstep(0.3, 0.7, wide.b);
    vec2 slope = (a * 0.07 + (b * 0.09 + c * 0.075 * exp(-away * 0.03)) * ruffled) * open;
    // Far ripples are smaller than a pixel. Flatten them, or they sparkle.
    slope *= 1.0 / (1.0 + away * 0.012);
    vec3 normal = normalize(vec3(-slope.x, 1.0, -slope.y));

    // What the surface mirrors: walk the reflected ray across the map of the land until it meets a bank, a crown or a roof.
    vec3 bounce = reflect(-view, normal);
    bounce.y = max(bounce.y, 0.015);
    vec3 mirrored = skyAt(normalize(bounce), 0.9);
    // Each point starts at a slightly different distance, so the steps do not show as rings or blobs.
    float reach = 3.2 * (0.8 + 0.9 * texture2D(waves, p * 0.17 - time * 0.004).b);
    float covered = 0.0;
    for (int i = 0; i < MIRROR_STEPS; i++) {
      vec3 at = vWorld + bounce * reach;
      vec4 met = land(at.xz);
      float top = max(met.g, met.r);
      // A ray that just misses an edge takes some of it all the same. Yes or no would leave torn flecks of sky.
      float graze = 0.5 + reach * 0.05;
      if (at.y < top + graze) {
        // Leaves thin out toward the top of a crown. A bank of earth has a hard edge.
        float bank = clamp((met.r - at.y) / 0.4, 0.0, 1.0);
        float inside = max(smoothstep(-graze, 2.5 + graze, top - at.y), bank);
        vec3 stuff = mix(vec3(0.052, 0.078, 0.026), vec3(0.19, 0.13, 0.075), max(met.b, bank * 0.7)) * (0.35 + 0.65 * clamp((at.y - met.r) / 12.0, 0.0, 1.0));
        vec3 lit = stuff * (horizon * 1.1 + sunColor * 1.5 * (1.0 - night));
        vec3 fromFire = at - fireAt;
        lit += stuff * FIRELIGHT * fireGlow * 16.0 / (1.0 + dot(fromFire, fromFire));
        // What is nearer hides what is behind it.
        float adds = max(0.0, inside - covered);
        mirrored = mix(mirrored, mix(lit, horizon, 1.0 - exp(-reach * reach * 0.00003)), adds / max(0.001, 1.0 - covered));
        covered += adds;
        if (covered > 0.95) break;
      }
      reach *= MIRROR_GROWTH;
    }

    #ifdef MIRRORED
      // Ripples stretch a reflection toward the eye far more than sideways.
      vec4 spot = worldPlace * vec4(vWorld, 1.0);
      vec2 lean = (viewMatrix * vec4(slope.x, 0.0, slope.y, 0.0)).xz;
      vec4 thing = texture2D(worldMap, spot.xy / spot.w + lean * vec2(0.35, 0.8));
      mirrored = mix(mirrored, asLight(thing.rgb / max(0.001, thing.a)), thing.a * worldShare);
    #endif

    float facing = max(dot(view, normal), 0.0);
    float fresnel = 0.025 + 0.975 * pow(1.0 - facing, 5.0);

    // Looking down into it: tea-dark in the black river, green and deeper-seeing in the clear one.
    float light = 0.16 + 0.84 * (1.0 - night);
    // Silt hangs in the water: thick where it stirs along the banks, in slow clouds farther out, and everywhere once the flood
    // has washed over the land. The clear river carries less, so the line between the two still shows.
    float cloud = texture2D(waves, p * CLOUDS.x + vec2(0.0011, 0.0007) * time).b + texture2D(waves, p.yx * CLOUDS.y - vec2(0.0009, 0.0014) * time).b - 0.9;
    float muddy = clamp(0.32 + 0.5 * exp(-max(depth, 0.0) * 0.8) + 0.3 * smoothstep(0.5, 4.0, level) + 0.5 * cloud, 0.0, 1.0) * mix(1.0, 0.5, clearness);
    vec3 body = mix(mix(blackWater, clearWater, clearness), silt, muddy) * (horizon * 0.8 + sunColor * 0.6) * light;
    float lap = 0.5 + 0.5 * sin(time * 1.3 + vWorld.x * ${around(123)} + sin(vWorld.z * ${around(158)}) * 2.0 + a.x * 9.0);
    float murk = mix(1.7, 0.75, clearness) + 1.6 * muddy;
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
export const CROWNS: Record<string, readonly [number, number]> = { canopy: [4.2, 14.5], copaiba: [4.5, 16], igapo_tree: [3.2, 14], samauma: [11, 27], great_samauma: [18, 45], acai: [2.4, 9], peach_palm: [2.6, 9] };

/** Metres a side of one dot of the map. */
const DOT = 2;
const DOTS = PATCH / DOT;
/** The widest thing on the map that may reach into a patch from outside it. */
const LOOK = 34;

/** The land round the camera, from above: R = ground, G = top of whatever stands there, B = 1 for houses and decks, 0 for trees, A = 1 where the water is clear and 0 where it is black. */
export function createLandMap(): LandWindow<readonly [number, number, number, number]> {
  // Half floats: phones cannot smooth full-float textures, and would read this one as empty.
  const data = new Uint16Array((WINDOW / DOT) ** 2 * 4);
  const ground = new Float32Array(DOTS * DOTS);
  const clear = new Float32Array(DOTS * DOTS);
  const index = (v: number) => Math.min(DOTS - 1, Math.max(0, Math.floor(v / DOT)));
  return new LandWindow(DOT, data, (at, value) => value.forEach((v, k) => (data[at + k] = THREE.DataUtils.toHalfFloat(v))), (x0, z0, row, put) => {
    if (row < DOTS) {
      for (let i = 0; i < DOTS; i += 1) {
        const [x, z] = [x0 + (i + 0.5) * DOT, z0 + (row + 0.5) * DOT];
        ground[row * DOTS + i] = groundHeight(x, z);
        clear[row * DOTS + i] = riverSide(x, z).clear ? 1 : 0;
      }
      return false;
    }
    const top = new Float32Array(DOTS * DOTS).fill(-20);
    const built = new Float32Array(DOTS * DOTS);
    /** From the patch's corner. */
    const local = (x: number, z: number) => [nearTo(x, x0 + PATCH / 2) - x0, nearTo(z, z0 + PATCH / 2) - z0] as const;
    const misses = (x: number, z: number, reach: number) => Math.min(x, z) < -reach || Math.max(x, z) > PATCH + reach;
    const raise = (wx: number, wz: number, reach: number, height: () => number, house: boolean) => {
      const [x, z] = local(wx, wz);
      if (misses(x, z, reach)) return;
      const high = height();
      for (let j = index(z - reach); j <= index(z + reach); j += 1) {
        for (let i = index(x - reach); i <= index(x + reach); i += 1) {
          const off = Math.hypot((i + 0.5) * DOT - x, (j + 0.5) * DOT - z) / reach;
          if (off > 1.1) continue;
          const k = j * DOTS + i;
          const y = high * (1 - 0.35 * off * off);
          if (y <= top[k]) continue;
          top[k] = y;
          built[k] = house ? 1 : 0;
        }
      }
    };
    const layout = getLayout();
    for (const n of treesNear(x0 + PATCH / 2, z0 + PATCH / 2, LOOK)) {
      const tree = layout.trees[n];
      const crown = CROWNS[tree.species];
      if (crown) raise(tree.x, tree.z, crown[0] * tree.scale + SPREAD, () => groundHeight(tree.x, tree.z) + crown[1] * tree.scale, false);
    }
    for (const b of layout.buildings) raise(b.x, b.z, b.halfWidth + 0.8, () => b.floorY + (b.kind === 'maloca' ? 6 : 3.4), true);
    for (const deck of layout.decks) {
      const [left, up] = local(deck.x0, deck.z0);
      const [right, down] = [left + deck.x1 - deck.x0, up + deck.z1 - deck.z0];
      if (right < 0 || down < 0 || left > PATCH || up > PATCH) continue;
      for (let j = index(up); j <= index(down); j += 1) {
        for (let i = index(left); i <= index(right); i += 1) {
          const k = j * DOTS + i;
          if (Math.max(deck.y0, deck.y1) <= top[k]) continue;
          top[k] = Math.max(deck.y0, deck.y1);
          built[k] = 1;
        }
      }
    }
    for (let j = 0; j < DOTS; j += 1) for (let i = 0; i < DOTS; i += 1) put(i, j, [ground[j * DOTS + i], top[j * DOTS + i], built[j * DOTS + i], clear[j * DOTS + i]]);
    return true;
  });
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

/** Metres from the camera to the edge of the water, well behind the haze and below the horizon. */
const EDGE = 440;

/** Rings of points round the camera, close together near it, because the water has to bend with the world (curve.ts). */
function sheet(): THREE.BufferGeometry {
  const around = 64;
  const rings = [0];
  while (rings[rings.length - 1] < EDGE) rings.push(Math.min(EDGE, rings[rings.length - 1] + Math.max(4, rings[rings.length - 1] * 0.13)));
  const position: number[] = [];
  const index: number[] = [];
  rings.forEach((r, ring) => {
    for (let k = 0; k < around; k += 1) {
      const turn = (k / around) * Math.PI * 2;
      position.push(Math.sin(turn) * r, 0, Math.cos(turn) * r);
      if (ring === 0) continue;
      const [a, b, next] = [(ring - 1) * around, ring * around, (k + 1) % around];
      if (ring > 1) index.push(a + k, b + k, a + next);
      index.push(a + next, b + k, b + next);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  return geometry;
}

/* -------------------------------- Create --------------------------- */

export interface Water {
  mesh: THREE.Mesh;
  /** The water goes with the camera. The river is wherever the land lies below it. */
  update(level: number, time: number, camera: { x: number; z: number }): void;
  /** A fire on the bank for the river to mirror, or null. Its glow is for after dark. */
  mirrorFire(at: THREE.Vector3 | null, glow: number): void;
  /** The world as mirrored (mirror.ts), how a place in the world finds its dot in it, how much of it to show, and the exposure it was drawn at. */
  mirrorWorld(picture: THREE.Texture | null, place?: THREE.Matrix4, share?: number, exposure?: number): void;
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
      blackWater: { value: new THREE.Color('#1c120a') },
      clearWater: { value: new THREE.Color('#28504a') },
      silt: { value: new THREE.Color('#64502c') },
      confluence: { value: new THREE.Vector2((ISLAND.x + BASIN.x) / 2 - 30, (ISLAND.z + BASIN.z) / 2 - 30) },
      flowDir: { value: new THREE.Vector2(1, 1).normalize() },
      fireAt: { value: new THREE.Vector3() },
      fireGlow: { value: 0 },
      worldMap: { value: null },
      worldPlace: { value: new THREE.Matrix4() },
      worldShare: { value: 0 },
      worldExposure: { value: 1 },
    },
  ]);
  const material = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, fog: true, uniforms: { ...own, ...sky.uniforms } });
  const land = createLandMap();
  material.uniforms.landMap.value = land.texture;
  material.uniforms.waves.value = createWaveMap();
  const mesh = leaveOut(new THREE.Mesh(sheet(), material));
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.name = 'water';
  const water: Water = {
    mesh,
    update(level, time, camera) {
      land.update(camera);
      mesh.position.set(camera.x, level, camera.z);
      material.uniforms.level.value = level;
      material.uniforms.time.value = time;
    },
    mirrorFire(at, glow) {
      if (at) material.uniforms.fireAt.value.copy(at);
      material.uniforms.fireGlow.value = at ? glow : 0;
    },
    mirrorWorld(picture, place, share = 0, exposure = 1) {
      const { worldMap, worldPlace, worldShare, worldExposure } = material.uniforms;
      worldMap.value = picture;
      if (place) worldPlace.value = place;
      worldShare.value = share;
      worldExposure.value = exposure;
    },
    setQuality({ mirror, mirrored }) {
      material.defines = { MIRROR_STEPS: mirror.steps, MIRROR_GROWTH: mirror.growth.toFixed(3), ...(mirrored ? { MIRRORED: '' } : {}) };
      material.needsUpdate = true;
    },
  };
  water.setQuality(QUALITY.low);
  return water;
}
