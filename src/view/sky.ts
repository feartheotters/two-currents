/* ================================================================== */
/*  Sky, sun and haze, driven by the day clock. A dome with real       */
/*  clouds lit for the hour, one shadow-casting sun that follows the   */
/*  player, light from the sky and the ground, and haze in the colour  */
/*  of the horizon.                                                    */
/* ================================================================== */

import * as THREE from 'three';
import { leaveOut } from './leaveOut';
import { CLOCK } from '../data/rules';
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
  { hour: 6, zenith: '#4d6d9c', horizon: '#edb78a', sun: '#ffb886', sunPower: 2.6, fill: 2.0, cloudLit: '#ffd0a4', cloudShade: '#8f7b8c' },
  { hour: 7.5, zenith: '#4a86c6', horizon: '#d3dbd8', sun: '#ffe2b8', sunPower: 3.7, fill: 2.5, cloudLit: '#fff3df', cloudShade: '#98a3b4' },
  { hour: 12, zenith: '#3c7cc4', horizon: '#c6dae2', sun: '#fff8ea', sunPower: 4.3, fill: 2.8, cloudLit: '#ffffff', cloudShade: '#a3b0c0' },
  { hour: 16.5, zenith: '#4682c2', horizon: '#d2d8cf', sun: '#ffe6bd', sunPower: 3.8, fill: 2.5, cloudLit: '#fff3dc', cloudShade: '#97a0ae' },
  { hour: 18, zenith: '#4c5c8e', horizon: '#f0a067', sun: '#ffa868', sunPower: 2.5, fill: 2.0, cloudLit: '#ffb98a', cloudShade: '#84647a' },
  { hour: 19.2, zenith: '#101a35', horizon: '#2b2f4c', sun: '#8fa4da', sunPower: 1.15, fill: 1.35, cloudLit: '#40446a', cloudShade: '#171d33' },
  { hour: 24, zenith: '#070d1f', horizon: '#141f36', sun: '#7f97d6', sunPower: 1.15, fill: 1.3, cloudLit: '#28344f', cloudShade: '#0d1424' },
];

/** Share of a full turn the clouds drift in an hour. */
const DRIFT = 0.011;

/** Colour of the sky in a direction. The water uses it too, for what it mirrors. */
export const SKY_GLSL = /* glsl */ `
  // How many times the clouds are halved before they are read. Anything rougher than the sky itself sets more.
  #ifndef CLOUD_BLUR
    #define CLOUD_BLUR 0.0
  #endif
  uniform sampler2D clouds;
  uniform vec3 zenith; uniform vec3 horizon; uniform vec3 cloudLit; uniform vec3 cloudShade;
  uniform vec3 sunDir; uniform vec3 sunColor; uniform float night; uniform float cloudTurn;
  vec3 skyAt(vec3 dir, float cloudiness) {
    float up = clamp(dir.y, 0.0, 1.0);
    // Haze is thick at the horizon and gone a third of the way up.
    vec3 color = mix(horizon, zenith, 1.0 - pow(1.0 - up, 3.2));
    float toSun = max(dot(dir, sunDir), 0.0);
    color += sunColor * (pow(toSun, 9.0) * 0.16 + pow(toSun, 60.0) * 0.26) * (1.0 - night);
    if (dir.y > 0.0) {
      vec2 at = vec2(atan(dir.z, dir.x) * 0.15915494 + cloudTurn, asin(up) * 0.63661977);
      vec2 cloud = textureLod(clouds, at, CLOUD_BLUR).rg;
      float cover = cloud.g * cloudiness * smoothstep(0.0, 0.05, dir.y);
      vec3 lit = mix(cloudShade, cloudLit, smoothstep(0.22, 0.85, cloud.r));
      // Thin edges glow when the sun is behind them.
      lit += sunColor * pow(toSun, 14.0) * (1.0 - cloud.g * 0.7) * 0.8 * (1.0 - night);
      lit = mix(horizon, lit, smoothstep(0.0, 0.3, dir.y) * 0.75 + 0.25);
      color = mix(color, lit, cover);
    }
    return color;
  }
`;

export interface Sky {
  sun: THREE.DirectionalLight;
  /** The plain light of Low: one colour from above, one from below. */
  fill: THREE.HemisphereLight;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  /** 0 at night, 1 in full day. */
  daylight: number;
  /** Everything SKY_GLSL reads. Shared, not copied, so the water always mirrors the sky overhead. */
  uniforms: Record<'clouds' | 'zenith' | 'horizon' | 'cloudLit' | 'cloudShade' | 'sunDir' | 'sunColor' | 'night' | 'cloudTurn', THREE.IUniform>;
  update(hours: number, focus: THREE.Vector3, exposure: number): void;
  /** Puts a colour through the film curve, for whatever is laid over the finished picture as haze is. */
  film(color: THREE.Color, exposure: number): THREE.Color;
  setQuality(quality: Quality): void;
}

/**
 * The curve the renderer puts on every picture (ACES). three.js adds haze after that curve, so haze has to go
 * through it here, or the far land and water end in a band of a different colour from the sky.
 */
function asOnFilm(color: THREE.Color, exposure: number): THREE.Color {
  const [r, g, b] = [color.r, color.g, color.b].map((c) => (c * exposure) / 0.6);
  const fit = (v: number) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
  const x = fit(0.59719 * r + 0.35458 * g + 0.04823 * b);
  const y = fit(0.076 * r + 0.90834 * g + 0.01566 * b);
  const z = fit(0.0284 * r + 0.13383 * g + 0.83777 * b);
  const clamp = (v: number) => THREE.MathUtils.clamp(v, 0, 1);
  return color.setRGB(clamp(1.60475 * x - 0.53108 * y - 0.07367 * z), clamp(-0.10208 * x + 1.10813 * y - 0.00605 * z), clamp(-0.00327 * x - 0.07276 * y + 1.07602 * z));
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
  const sunColor = new THREE.Color('#fffaf0');
  const uniforms: Sky['uniforms'] = {
    clouds: { value: clouds },
    zenith: { value: new THREE.Color() },
    horizon: { value: new THREE.Color() },
    cloudLit: { value: new THREE.Color() },
    cloudShade: { value: new THREE.Color() },
    sunDir: { value: sunDir },
    sunColor: { value: sunColor },
    night: { value: 0 },
    cloudTurn: { value: 0 },
  };
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(700, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms,
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        ${SKY_GLSL}
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main() {
          vec3 dir = normalize(vDir);
          vec3 color = skyAt(dir, 0.96);
          float cover = dir.y > 0.0 ? textureLod(clouds, vec2(atan(dir.z, dir.x) * 0.15915494 + cloudTurn, asin(dir.y) * 0.63661977), 0.0).g : 0.0;
          float toSun = max(dot(dir, sunDir), 0.0);
          color += sunColor * smoothstep(0.99955, 0.9998, toSun) * 7.0 * (1.0 - night) * (1.0 - cover * 0.8);
          // One star to a block of sky, round from every side and in a close shot.
          vec3 block = floor(dir * 150.0);
          float pick = hash(block.xy + block.z * 17.31);
          float star = step(0.984, pick) * (1.0 - smoothstep(0.1, 0.34, length(fract(dir * 150.0) - 0.5))) * night * smoothstep(0.03, 0.35, dir.y) * (1.0 - cover);
          color += vec3(star) * (0.45 + 0.75 * hash(block.yz + 7.0));
          gl_FragColor = vec4(color, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  scene.add(leaveOut(dome));

  const other = new THREE.Color();
  const blend = (into: THREE.Color, from: string, to: string, t: number) => into.set(from).lerp(other.set(to), t);
  const ground = new THREE.Color('#8a6f55');
  const sky: Sky = {
    sun,
    fill: hemisphere,
    sunDir,
    sunColor,
    daylight: 1,
    uniforms,
    film: asOnFilm,
    update(hours, focus, exposure) {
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
      asOnFilm(fog.color.copy(horizon), exposure);
      (scene.background as THREE.Color).copy(horizon);
      sun.color.copy(sunColor);
      sun.intensity = k0.sunPower + (k1.sunPower - k0.sunPower) * t;
      hemisphere.intensity = k0.fill + (k1.fill - k0.fill) * t;
      // Shade is lit by blue sky and white cloud from above, and by warm earth from below.
      hemisphere.color.copy(zenith).lerp(horizon, 0.5).lerp(other.set('#ffffff'), 0.3);
      hemisphere.groundColor.copy(ground).lerp(horizon, 0.25);
      sky.daylight = THREE.MathUtils.clamp((hemisphere.intensity - 1.35) / 0.65, 0, 1);

      // The sun rises in the east (+x), crosses toward the north, sets in the west. At night the light is a dim sky glow.
      const day = THREE.MathUtils.clamp((hourOfDay - CLOCK.sunrise) / (CLOCK.sunset - CLOCK.sunrise), 0, 1);
      const isDay = hourOfDay > CLOCK.sunrise && hourOfDay < CLOCK.sunset;
      const arc = isDay ? day * Math.PI : Math.PI * 0.35;
      sunDir.set(Math.cos(arc), Math.max(0.16, Math.sin(arc)) * 0.95, -0.38).normalize();
      uniforms.night.value = 1 - sky.daylight;
      uniforms.cloudTurn.value = (hours * DRIFT) % 1;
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
