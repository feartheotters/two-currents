/* ================================================================== */
/*  Sky, sun and haze, driven by the day clock. A dome with real       */
/*  clouds lit for the hour, one shadow-casting sun that follows the   */
/*  player, light from the sky and the ground, and haze in the colour  */
/*  of the horizon.                                                    */
/* ================================================================== */

import * as THREE from 'three';
import { leaveOut } from './leaveOut';
import { CLOCK } from '../data/rules';
import { asOnFilm } from './film';
import { QUALITY, type Quality } from './quality';

interface SkyKey {
  hour: number;
  /** Straight up, and at the horizon. The haze takes the horizon's colour. */
  zenith: string;
  horizon: string;
  sun: string;
  sunPower: number;
  /** Light from the whole sky, and from the ground under it. */
  fill: number;
  cloudLit: string;
  cloudShade: string;
}

/** Colour keys through the day. Values between keys are blended. */
const KEYS: SkyKey[] = [
  { hour: 0, zenith: '#070d1f', horizon: '#141f36', sun: '#7f97d6', sunPower: 1.15, fill: 1.3, cloudLit: '#28344f', cloudShade: '#0d1424' },
  { hour: 5, zenith: '#0e1a34', horizon: '#2a3350', sun: '#8fa4da', sunPower: 1.15, fill: 1.35, cloudLit: '#3c4767', cloudShade: '#161f33' },
  { hour: 6, zenith: '#4d6d9c', horizon: '#b8968a', sun: '#ffb886', sunPower: 2.6, fill: 2.0, cloudLit: '#ffc592', cloudShade: '#7c6c84' },
  { hour: 7.5, zenith: '#4a86c6', horizon: '#d3dbd8', sun: '#ffe2b8', sunPower: 3.7, fill: 2.5, cloudLit: '#fff3df', cloudShade: '#8a95aa' },
  { hour: 12, zenith: '#3c7cc4', horizon: '#c6dae2', sun: '#fff8ea', sunPower: 4.3, fill: 2.8, cloudLit: '#ffffff', cloudShade: '#8f9db2' },
  { hour: 16.5, zenith: '#4682c2', horizon: '#d2d8cf', sun: '#ffe6bd', sunPower: 3.8, fill: 2.5, cloudLit: '#fff3dc', cloudShade: '#8890a2' },
  { hour: 18, zenith: '#46598c', horizon: '#a87c76', sun: '#ffa868', sunPower: 2.5, fill: 2.0, cloudLit: '#ffa873', cloudShade: '#6a5470' },
  { hour: 19.2, zenith: '#101a35', horizon: '#2b2f4c', sun: '#8fa4da', sunPower: 1.15, fill: 1.35, cloudLit: '#40446a', cloudShade: '#171d33' },
  { hour: 24, zenith: '#070d1f', horizon: '#141f36', sun: '#7f97d6', sunPower: 1.15, fill: 1.3, cloudLit: '#28344f', cloudShade: '#0d1424' },
];

/** Share of a full turn the clouds drift in an hour. */
const DRIFT = 0.011;
/** Hours round sunrise and sunset in which neither the sun nor the moon throws a shadow. The light changes sides then, unseen. */
const HANDOVER = 0.45;
/** How much of the sun is left when a cloud is in front of it, and when it rains. */
const VEILED = { cloud: 0.4, rain: 0.1 };

/**
 * Colour of the sky in a direction. The water uses it too, for what it mirrors. With SKY_FULL it has everything the dome
 * shows: thin high cloud, fine edges, and the ceiling of rain.
 */
export const SKY_GLSL = /* glsl */ `
  // How many times the clouds are halved before they are read. Anything rougher than the sky itself sets more.
  #ifndef CLOUD_BLUR
    #define CLOUD_BLUR 0.0
  #endif
  uniform sampler2D clouds;
  uniform vec3 zenith; uniform vec3 horizon; uniform vec3 cloudLit; uniform vec3 cloudShade;
  // shine is how much of the sun gets through. sunAt is the sun itself, also when it has set. cloudSun is what lights the clouds, sun or moon, and how strongly.
  uniform vec3 sunAt; uniform vec3 sunDir; uniform vec3 sunColor; uniform float night; uniform float cloudTurn;
  uniform vec4 cloudSun; uniform float cloudy; uniform float overcast; uniform float dusk; uniform float shine;
  #ifdef SKY_FULL
    uniform sampler2D skyNoise; uniform vec2 wind;
  #endif
  /** How much cloud was in the way, for what is behind it. */
  float skyCover = 0.0;
  vec3 skyAt(vec3 dir, float cloudiness) {
    float up = clamp(dir.y, 0.0, 1.0);
    float day = (1.0 - night) * (1.0 - overcast);
    // Haze is thick at the horizon and gone a third of the way up.
    vec3 color = mix(horizon, zenith, 1.0 - pow(1.0 - up, 3.2));
    float toSun = max(dot(dir, sunAt), 0.0);
    color += sunColor * (pow(toSun, 9.0) * 0.16 + pow(toSun, 60.0) * 0.26) * day;
    // A low sun sets its own side of the sky alight, in a band along the horizon.
    vec2 flat_ = normalize(dir.xz + 1e-5);
    float side = 0.5 + 0.5 * dot(flat_, normalize(sunAt.xz));
    color += sunColor * vec3(1.0, 0.56, 0.26) * dusk * side * side * side * exp(-up * 4.5) * 0.95 * (1.0 - overcast);
    skyCover = 0.0;
    if (dir.y > 0.0) {
      vec2 at = vec2(atan(dir.z, dir.x) * 0.15915494 + cloudTurn, asin(up) * 0.63661977);
      float glowing = pow(toSun, 14.0) * day;
      #ifdef SKY_FULL
        // Thin ice cloud far above the rest: long threads, drawn out by the wind. It is the first to catch the sun and the last to lose it.
        vec2 high = dir.xz / (up + 0.16);
        vec3 bend = texture2D(skyNoise, high * 0.05 + wind * 0.3).rgb;
        vec2 along = vec2(high.x * 0.93 + high.y * 0.37, high.y * 0.93 - high.x * 0.37);
        float thread = texture2D(skyNoise, along * vec2(0.06, 0.36) + wind + bend.rg * 0.3).g;
        float thin = smoothstep(0.46, 0.85, bend.b) * smoothstep(0.5, 0.95, thread) * smoothstep(0.02, 0.3, up) * (0.45 + 0.3 * dusk) * (1.0 - 0.6 * night);
        color = mix(color, mix(cloudLit, color, 0.25) + sunColor * (glowing * 1.1 + dusk * side * 0.25), thin);
        // Fine curls along the edges, which the picture is too coarse to hold.
        vec3 fine = texture2D(skyNoise, at * vec2(26.0, 6.5)).rgb - 0.5;
        at += fine.rb * vec2(0.0012, 0.005);
      #endif
      vec2 cloud = textureLod(clouds, at, CLOUD_BLUR).rg;
      // How deep the cloud is here, and how deep a little nearer the sun: what faces the light is bright, what is behind more cloud is not.
      float deep = textureLod(clouds, at, 3.6).g;
      float level_ = max(0.08, sqrt(1.0 - up * up));
      vec2 way = vec2(dot(cloudSun.xz, vec2(-dir.z, dir.x)) / level_, cloudSun.y * level_ - dot(cloudSun.xz, dir.xz) * up / level_);
      way *= 0.05 / max(0.25, length(way));
      float before = textureLod(clouds, at + way * vec2(0.15915494 / level_, 0.63661977), 3.0).g;
      float facing = clamp(0.5 + 1.15 * (deep - before), 0.0, 1.0);
      // On a day with little cloud the small ones go, and the big ones draw in.
      float cover = cloud.g * smoothstep(0.75 - cloudy, 1.3 - cloudy, deep + 0.35 * cloud.g);
      #ifdef SKY_FULL
        cover = clamp(cover + fine.g * 1.8 * cover * (1.0 - cover), 0.0, 1.0);
      #endif
      cover *= cloudiness * smoothstep(0.0, 0.05, dir.y);
      float asTaken = smoothstep(0.22, 0.85, cloud.r);
      float bright = mix(asTaken, clamp(cloud.r * 1.1 + facing * 0.95 - 0.82, 0.0, 1.0), cloudSun.w);
      // What is thin lets the light through from any side.
      bright = mix(max(asTaken, 0.45), bright, smoothstep(0.25, 0.95, cloud.g));
      vec3 lit = mix(cloudShade, cloudLit, bright);
      // Thin edges glow when the sun is behind them, and the thick of the cloud goes dark.
      lit *= 1.0 - 0.35 * glowing * deep;
      lit += sunColor * glowing * (1.0 - deep * 0.55 - cloud.g * 0.4) * 1.3;
      lit = mix(horizon, lit, smoothstep(0.0, 0.3, dir.y) * 0.75 + 0.25);
      color = mix(color, lit, cover);
      skyCover = cover;
      // Rain comes from one low grey ceiling, darker where it is thick.
      float low = 0.5;
      #ifdef SKY_FULL
        vec2 near_ = dir.xz / (up + 0.22);
        low = texture2D(skyNoise, near_ * 0.085 + wind * 2.0).r * 0.65 + texture2D(skyNoise, near_ * 0.23 + wind * 3.0).r * 0.35;
      #endif
      float shut = smoothstep(0.0, 0.25, overcast * 1.3 - low * 0.35);
      color = mix(color, mix(horizon, cloudShade * mix(0.5, 1.05, smoothstep(0.32, 0.68, low)), smoothstep(0.02, 0.35, up)), shut);
      skyCover = max(skyCover, shut);
    }
    return color;
  }
`;

/** Sun, moon and stars: what stands behind the clouds. Only the dome draws them. */
const LIGHTS_GLSL = /* glsl */ `
  uniform vec3 moonAt; uniform vec3 moonSun; uniform vec2 starTurn; uniform float seconds;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  vec3 heavens(vec3 dir, float cover) {
    vec3 sum = vec3(0.0);
    float through = (1.0 - cover) * (1.0 - cover);
    float toSun = max(dot(dir, sunAt), 0.0);
    // Half a degree across, as in life. What makes it look big is the glare.
    sum += sunColor * (smoothstep(0.99993, 0.99997, toSun) * 24.0 * through + (pow(toSun, 9000.0) * 3.0 + pow(toSun, 900.0) * 0.7) * (0.25 + 0.75 * through)) * (1.0 - night) * (1.0 - overcast);
    if (night > 0.01) {
      float toMoon = dot(dir, moonAt);
      vec3 pale = vec3(0.78, 0.85, 1.0) * night * (1.0 - overcast);
      float dark = 1.0;
      if (toMoon > 0.9) {
        sum += pale * (pow(toMoon, 2500.0) * 0.16 + pow(toMoon, 160.0) * 0.045) * (0.35 + 0.65 * through);
        // Drawn twice its true size: a lens makes it look smaller than the eye remembers it.
        vec3 across = normalize(cross(vec3(0.0, 1.0, 0.0), moonAt));
        vec2 p = vec2(dot(dir, across), dot(dir, cross(moonAt, across))) / 0.0095;
        float r = dot(p, p);
        if (r < 1.0) {
          vec3 n = across * p.x + cross(moonAt, across) * p.y - moonAt * sqrt(1.0 - r);
          float seas = smoothstep(0.42, 0.62, texture2D(skyNoise, p * 0.24 + 0.31).r);
          float lit = smoothstep(-0.04, 0.3, dot(n, moonSun));
          sum += vec3(1.0, 0.96, 0.88) * (0.01 + lit * mix(0.07, 0.27, seas)) * smoothstep(1.0, 0.9, r) * night * through * (1.0 - overcast);
          dark = 0.0;
        }
      }
      // The stars go round the pole, which near the equator lies on the horizon.
      vec3 s = vec3(dir.x * starTurn.x - dir.y * starTurn.y, dir.x * starTurn.y + dir.y * starTurn.x, dir.z);
      float clear = night * night * dark * smoothstep(0.02, 0.35, dir.y) * through * (1.0 - overcast);
      // The Milky Way, with its lanes of dust.
      float off = dot(s, vec3(0.48, 0.36, 0.8));
      float band = exp(-off * off * 30.0);
      float dust = texture2D(skyNoise, s.xy * 0.8 + s.z * 0.3).r * 0.55 + texture2D(skyNoise, s.yx * 2.7 + 0.4).r * 0.45;
      float milk = band * smoothstep(0.34, 0.66, dust) * (1.0 - 0.7 * exp(-off * off * 400.0) * smoothstep(0.6, 0.4, dust));
      sum += mix(vec3(0.06, 0.09, 0.16), vec3(0.11, 0.125, 0.165), band * band) * milk * 0.3 * clear;
      // One star to a block of sky, round from every side and in a close shot. Few are bright, most are faint.
      vec3 block = floor(s * 170.0);
      float pick = hash(block.xy + block.z * 17.31);
      if (pick > 0.955 - 0.05 * milk) {
        float much = hash(block.yz + block.x * 3.7);
        much = much * much; much *= much * much;
        vec3 tint = mix(vec3(1.0, 0.8, 0.62), vec3(0.72, 0.84, 1.0), hash(block.zx + 5.0));
        float point = 1.0 - smoothstep(0.05, 0.2 + 0.24 * much, length(fract(s * 170.0) - 0.5));
        // Low stars twinkle most, through more air.
        float flicker = 1.0 - 0.45 * (1.0 - dir.y) * (0.5 + 0.5 * sin(seconds * (3.0 + 5.0 * much) + pick * 900.0));
        sum += tint * point * (0.1 + 2.6 * much) * flicker * clear;
      }
    }
    return sum;
  }
`;

const NOISE = 256;
/** Soft noise that tiles: R billows, G threads, B large soft patches. Made here, so it is nothing to download. */
function drawNoise(): THREE.DataTexture {
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const layers = [4, 8, 16, 32, 64].map((cells) => ({ cells, at: Float32Array.from({ length: cells * cells * 2 }, random) }));
  const ease = (t: number) => t * t * (3 - 2 * t);
  const read = ({ cells, at }: (typeof layers)[number], x: number, y: number, which: number): number => {
    const [u, v] = [(x / NOISE) * cells, (y / NOISE) * cells];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [s, t] = [ease(u - i), ease(v - j)];
    const value = (a: number, b: number) => at[(((b % cells) * cells) + (a % cells)) * 2 + which];
    return (value(i, j) * (1 - s) + value(i + 1, j) * s) * (1 - t) + (value(i, j + 1) * (1 - s) + value(i + 1, j + 1) * s) * t;
  };
  const data = new Uint8Array(NOISE * NOISE * 4);
  for (let y = 0; y < NOISE; y += 1) {
    for (let x = 0; x < NOISE; x += 1) {
      let [billow, thread, total] = [0, 0, 0];
      layers.forEach((layer, k) => {
        const weight = 0.5 ** k;
        billow += read(layer, x, y, 0) * weight;
        thread += (1 - Math.abs(read(layer, x, y, 1) * 2 - 1)) * weight;
        total += weight;
      });
      const patch = read(layers[0], x, y, 1) * 0.7 + read(layers[1], x, y, 0) * 0.3;
      data.set([billow / total, thread / total, patch, 1].map((v) => Math.round(v * 255)), (y * NOISE + x) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, NOISE, NOISE);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** How full of cloud the sky is at an hour, from 0 to 1. Mornings start clear, clouds pile up after noon, and no two days are the same. */
export function cloudyAt(hours: number): number {
  const hour = hours % 24;
  const swing = Math.sin(hours * 0.39 + 1.1) * 0.5 + Math.sin(hours * 0.173 + 4) * 0.5;
  const pile = THREE.MathUtils.smoothstep(hour, 8, 15) * (1 - THREE.MathUtils.smoothstep(hour, 18, 22));
  return THREE.MathUtils.clamp(0.72 + 0.22 * pile + 0.14 * swing, 0, 1);
}

export interface Sky {
  sun: THREE.DirectionalLight;
  /** The plain light of Low: one colour from above, one from below. */
  fill: THREE.HemisphereLight;
  /** Where the light comes from: the sun by day, the moon by night. */
  sunDir: THREE.Vector3;
  /** The sun itself, which goes on under the horizon. */
  sunAt: THREE.Vector3;
  /** How much of the sun gets through, 0 to 1: less behind a cloud or in rain, none as it sets. */
  clear: number;
  sunColor: THREE.Color;
  /** 0 at night, 1 in full day. */
  daylight: number;
  /** Everything SKY_GLSL reads. Shared, not copied, so the water always mirrors the sky overhead. */
  uniforms: Record<'clouds' | 'zenith' | 'horizon' | 'cloudLit' | 'cloudShade' | 'sunDir' | 'sunColor' | 'night' | 'cloudTurn' | 'sunAt' | 'cloudSun' | 'cloudy' | 'overcast' | 'dusk' | 'shine', THREE.IUniform>;
  update(hours: number, focus: THREE.Vector3, exposure: number, overcast?: number): void;
  /** Puts a colour through the film curve, for whatever is laid over the finished picture as haze is. */
  film(color: THREE.Color, exposure: number): THREE.Color;
  setQuality(quality: Quality): void;
}

/** The same clouds, small enough to look up here: how much of the sun or moon is behind one. */
function coverTable(clouds: THREE.Texture): (toward: THREE.Vector3, turn: number, cloudy: number) => number {
  const [wide, high] = [128, 32];
  let cover: Uint8ClampedArray | null = null;
  const image = clouds.image as CanvasImageSource | undefined;
  if (image && typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [wide, high];
    const pen = canvas.getContext('2d', { willReadFrequently: true });
    pen?.drawImage(image, 0, 0, wide, high);
    cover = pen?.getImageData(0, 0, wide, high).data ?? null;
  }
  return (toward, turn, cloudy) => {
    if (!cover || toward.y <= 0) return 0;
    const table = cover;
    const x = ((((Math.atan2(toward.z, toward.x) / (2 * Math.PI) + turn) % 1) + 1) % 1) * wide - 0.5;
    const up = (Math.asin(toward.y) * 2) / Math.PI;
    const y = THREE.MathUtils.clamp((clouds.flipY ? 1 - up : up) * high - 0.5, 0, high - 1.001);
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const at = (a: number, b: number) => table[(b * wide + ((a + wide) % wide)) * 4 + 1] / 255;
    const near = THREE.MathUtils.lerp(THREE.MathUtils.lerp(at(i, j), at(i + 1, j), x - i), THREE.MathUtils.lerp(at(i, j + 1), at(i + 1, j + 1), x - i), y - j);
    return near * THREE.MathUtils.smoothstep(near * 1.35, 0.75 - cloudy, 1.3 - cloudy);
  };
}

export function createSky(scene: THREE.Scene, clouds: THREE.Texture): Sky {
  const fog = new THREE.FogExp2('#c6dae2', 0.0056);
  scene.fog = fog;
  scene.background = new THREE.Color('#c6dae2');

  const hemisphere = new THREE.HemisphereLight('#cfe3f2', '#7a6650', 1);
  scene.add(hemisphere);

  const sun = new THREE.DirectionalLight('#fffaf0', 3);
  sun.castShadow = true;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 260;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.05;
  // In dots of the shadow picture. three.js scatters five samples over this, so a wide edge turns to grain on Low.
  sun.shadow.radius = 1.25;
  scene.add(sun, sun.target);

  const sunDir = new THREE.Vector3(0.3, 0.8, 0.5);
  const sunAt = sunDir.clone();
  const sunColor = new THREE.Color('#fffaf0');
  const uniforms: Sky['uniforms'] = {
    clouds: { value: clouds },
    zenith: { value: new THREE.Color() },
    horizon: { value: new THREE.Color() },
    cloudLit: { value: new THREE.Color() },
    cloudShade: { value: new THREE.Color() },
    sunDir: { value: sunDir.clone() },
    sunColor: { value: sunColor },
    night: { value: 0 },
    cloudTurn: { value: 0 },
    sunAt: { value: sunAt },
    cloudSun: { value: new THREE.Vector4(0, 1, 0, 1) },
    cloudy: { value: 0.9 },
    overcast: { value: 0 },
    dusk: { value: 0 },
    shine: { value: 1 },
  };
  const own = {
    skyNoise: { value: drawNoise() },
    wind: { value: new THREE.Vector2() },
    moonAt: { value: new THREE.Vector3(0, 1, 0) },
    moonSun: { value: new THREE.Vector3(0, 0, 1) },
    starTurn: { value: new THREE.Vector2(1, 0) },
    seconds: { value: 0 },
  };
  const veil = coverTable(clouds);
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(700, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { ...uniforms, ...own },
      defines: { SKY_FULL: '' },
      // As far off as can be, so that all that stands before it hides it.
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.999999; }',
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        ${SKY_GLSL}
        ${LIGHTS_GLSL}
        void main() {
          vec3 dir = normalize(vDir);
          vec3 color = skyAt(dir, 0.96);
          color += heavens(dir, skyCover);
          gl_FragColor = vec4(color, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  // After everything solid, so the sky is only worked out where it shows.
  dome.renderOrder = 1000;
  dome.frustumCulled = false;
  scene.add(leaveOut(dome));

  const other = new THREE.Color();
  const other3 = new THREE.Vector3();
  const blend = (into: THREE.Color, from: string, to: string, t: number) => into.set(from).lerp(other.set(to), t);
  const ground = new THREE.Color('#8a6f55');
  const sky: Sky = {
    sun,
    fill: hemisphere,
    sunDir,
    sunAt,
    clear: 1,
    sunColor,
    daylight: 1,
    uniforms,
    film: asOnFilm,
    update(hours, focus, exposure, overcast = 0) {
      const hourOfDay = hours % 24;
      const next = Math.max(1, KEYS.findIndex((key) => key.hour > hourOfDay));
      const [k0, k1] = [KEYS[next - 1], KEYS[next]];
      const t = (hourOfDay - k0.hour) / Math.max(0.001, k1.hour - k0.hour);
      const [zenith, horizon] = [uniforms.zenith.value as THREE.Color, uniforms.horizon.value as THREE.Color];
      blend(zenith, k0.zenith, k1.zenith, t);
      blend(horizon, k0.horizon, k1.horizon, t);
      blend(uniforms.cloudLit.value, k0.cloudLit, k1.cloudLit, t);
      blend(uniforms.cloudShade.value, k0.cloudShade, k1.cloudShade, t);
      blend(sunColor, k0.sun, k1.sun, t);
      // Rain takes the colour out of the day.
      const grey = (color: THREE.Color, light: number) => {
        const { r, g, b } = color;
        const level = (0.2126 * r + 0.7152 * g + 0.0722 * b) * light;
        return color.lerp(other.setRGB(level * 0.96, level, level * 1.06), overcast * 0.85);
      };
      grey(zenith, 1.5);
      grey(horizon, 0.62);
      grey(uniforms.cloudShade.value, 0.95);
      asOnFilm(fog.color.copy(horizon), exposure);
      (scene.background as THREE.Color).copy(horizon);
      sun.color.copy(sunColor);
      sun.intensity = k0.sunPower + (k1.sunPower - k0.sunPower) * t;
      hemisphere.intensity = k0.fill + (k1.fill - k0.fill) * t;
      // Shade is lit by blue sky and white cloud from above, and by warm earth from below.
      hemisphere.color.copy(zenith).lerp(horizon, 0.5).lerp(other.set('#ffffff'), 0.3);
      hemisphere.groundColor.copy(ground).lerp(horizon, 0.25);
      sky.daylight = THREE.MathUtils.clamp((hemisphere.intensity - 1.35) / 0.65, 0, 1);

      // The sun rises in the east (+x), crosses toward the north, sets in the west.
      const length = CLOCK.sunset - CLOCK.sunrise;
      const day = (hourOfDay - CLOCK.sunrise) / length;
      const isDay = day > 0 && day < 1;
      const arc = day * Math.PI;
      sunAt.set(Math.cos(arc), Math.sin(arc) * 0.95, -0.38).normalize();
      // The moon is near full and keeps the hours the sun does not. It leans to the south.
      const dark = ((hourOfDay - CLOCK.sunset + 24) % 24) / (24 - length);
      const moonArc = Math.PI * (0.1 + 0.8 * Math.min(1, dark));
      const moonAt = own.moonAt.value.set(Math.cos(moonArc), Math.sin(moonArc), 0.42).normalize();
      // It wanes and waxes a little from night to night.
      const phase = Math.sin(Math.floor((hours + 12) / 24) * 0.9) * 0.9;
      own.moonSun.value.copy(moonAt).multiplyScalar(-Math.cos(phase)).addScaledVector(other3.set(-moonAt.z, 0, moonAt.x).normalize(), Math.sin(phase)).normalize();
      // Light never comes in flatter than this, or shadows run on without end.
      if (isDay) sunDir.set(Math.cos(arc), Math.max(0.16, Math.sin(arc)) * 0.95, -0.38).normalize();
      else sunDir.copy(moonAt).setY(Math.max(moonAt.y, 0.3)).normalize();

      // What glitters goes by the sun alone, and fades with the day. The moon must not glitter in its colours.
      (uniforms.sunDir.value as THREE.Vector3).copy(isDay ? sunDir : sunAt);

      const turn = (hours * DRIFT) % 1;
      const cloudy = cloudyAt(hours);
      const handover = Math.min(Math.abs(hourOfDay - CLOCK.sunrise), Math.abs(hourOfDay - CLOCK.sunset)) / HANDOVER;
      const shows = THREE.MathUtils.smoothstep(handover, 0, 1);
      const veiled = veil(sunDir, turn, cloudy);
      sky.clear = shows * (1 - veiled * (1 - VEILED.cloud)) * (1 - overcast * (1 - VEILED.rain));
      sun.intensity *= sky.clear;
      uniforms.shine.value = sky.clear;

      uniforms.night.value = 1 - sky.daylight;
      uniforms.cloudTurn.value = turn;
      uniforms.cloudy.value = cloudy;
      uniforms.overcast.value = overcast;
      uniforms.dusk.value = Math.exp(-(((sunAt.y - 0.02) / 0.2) ** 2));
      // The sun goes on lighting the clouds for a while from below. Then the moon takes over.
      const moonlit = !isDay && sunAt.y < -0.12;
      const lighter = moonlit ? moonAt : sunAt;
      // The photograph was taken with the sun high, so at noon it is right as it is. The lower the sun, the more is worked out anew.
      const anew = 1 - 0.72 * THREE.MathUtils.smoothstep(lighter.y, 0.3, 0.8);
      (uniforms.cloudSun.value as THREE.Vector4).set(lighter.x, lighter.y, lighter.z, anew * THREE.MathUtils.clamp(Math.abs(sunAt.y + 0.12) * 12, 0, 1));
      own.wind.value.set((hours * 0.004) % 1, (hours * 0.0017) % 1);
      const round = ((hours % 24) / 24) * Math.PI * 2;
      own.starTurn.value.set(Math.cos(round), Math.sin(round));
      own.seconds.value = (hours * (CLOCK.dayLengthSec / 24)) % 600;
      dome.position.copy(focus);
      sun.target.position.copy(focus);
      sun.position.copy(focus).addScaledVector(sunDir, 120);
    },
    setQuality({ shadow: { size, range } }) {
      const { camera, mapSize } = sun.shadow;
      mapSize.set(size, size);
      camera.left = camera.bottom = -range;
      camera.right = camera.top = range;
      camera.updateProjectionMatrix();
      // The next frame makes a new one of the right size.
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    },
  };
  sky.setQuality(QUALITY.low);
  return sky;
}
