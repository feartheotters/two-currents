/* ================================================================== */
/*  Sky, sun and fog, driven by the day clock. One shadow-casting sun  */
/*  that follows the player, a hemisphere fill, and exponential fog    */
/*  tinted to the hour.                                                */
/* ================================================================== */

import * as THREE from 'three';
import { CLOCK } from '../data/rules';

interface SkyKey {
  hour: number;
  sky: string;
  fog: string;
  sun: string;
  sunPower: number;
  fill: number;
}

/** Colour keys through the day. Values between keys are blended. */
const KEYS: SkyKey[] = [
  { hour: 0, sky: '#0b1226', fog: '#101a2e', sun: '#6f86c4', sunPower: 0.55, fill: 0.62 },
  { hour: 5, sky: '#101a30', fog: '#172238', sun: '#7890cc', sunPower: 0.6, fill: 0.66 },
  { hour: 6, sky: '#e8a676', fog: '#cfa285', sun: '#ffb884', sunPower: 2.1, fill: 1.5 },
  { hour: 8, sky: '#9cc6e6', fog: '#b9cfd6', sun: '#fff0d2', sunPower: 2.5, fill: 1.55 },
  { hour: 12, sky: '#8fc0ea', fog: '#b4cdd8', sun: '#fffaf0', sunPower: 2.8, fill: 1.75 },
  { hour: 16.5, sky: '#9cc2e0', fog: '#bccfd2', sun: '#ffe9c4', sunPower: 2.5, fill: 1.55 },
  { hour: 18, sky: '#e58a57', fog: '#c48a6a', sun: '#ff9a5c', sunPower: 1.8, fill: 1.35 },
  { hour: 19.2, sky: '#18223c', fog: '#1a2438', sun: '#7890cc', sunPower: 0.6, fill: 0.66 },
  { hour: 24, sky: '#0b1226', fog: '#101a2e', sun: '#6f86c4', sunPower: 0.55, fill: 0.62 },
];

const SHADOW_RANGE = 46;

export interface Sky {
  sun: THREE.DirectionalLight;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  skyColor: THREE.Color;
  /** 0 at night, 1 in full day. */
  daylight: number;
  update(hourOfDay: number, focus: THREE.Vector3): void;
}

export function createSky(scene: THREE.Scene, shadowSize: number): Sky {
  const fog = new THREE.FogExp2('#b4cdd8', 0.0058);
  scene.fog = fog;
  scene.background = new THREE.Color('#8fc0ea');

  const hemisphere = new THREE.HemisphereLight('#cfe3f2', '#7a6650', 1);
  scene.add(hemisphere);

  const sun = new THREE.DirectionalLight('#fffaf0', 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.camera.left = -SHADOW_RANGE;
  sun.shadow.camera.right = SHADOW_RANGE;
  sun.shadow.camera.top = SHADOW_RANGE;
  sun.shadow.camera.bottom = -SHADOW_RANGE;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 260;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.05;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);

  // Sky dome: a gradient from horizon haze to zenith, with a soft glow toward the sun.
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(700, 24, 12),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { zenith: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3() }, sunColor: { value: new THREE.Color() }, night: { value: 0 } },
      vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 zenith; uniform vec3 horizon; uniform vec3 sunDir; uniform vec3 sunColor; uniform float night; varying vec3 vDir;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main() {
          vec3 dir = normalize(vDir);
          float up = clamp(dir.y, 0.0, 1.0);
          vec3 color = mix(horizon, zenith, pow(up, 0.55));
          float glow = pow(max(dot(dir, sunDir), 0.0), 24.0) * 0.55 + pow(max(dot(dir, sunDir), 0.0), 900.0) * 3.0;
          color += sunColor * glow * (1.0 - night);
          vec2 cell = floor(dir.xz / max(dir.y, 0.05) * 60.0);
          float star = step(0.9965, hash(cell)) * night * smoothstep(0.05, 0.4, dir.y);
          color += vec3(star) * (0.5 + 0.5 * hash(cell + 7.0));
          gl_FragColor = vec4(color, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  scene.add(dome);
  const domeUniforms = (dome.material as THREE.ShaderMaterial).uniforms;

  const a = new THREE.Color();
  const b = new THREE.Color();
  const sky: Sky = {
    sun,
    sunDir: new THREE.Vector3(0.3, 0.8, 0.5),
    sunColor: new THREE.Color('#fffaf0'),
    skyColor: new THREE.Color('#8fc0ea'),
    daylight: 1,
    update(hourOfDay, focus) {
      const next = KEYS.findIndex((key) => key.hour > hourOfDay);
      const k1 = KEYS[Math.max(1, next)];
      const k0 = KEYS[Math.max(1, next) - 1];
      const t = (hourOfDay - k0.hour) / Math.max(0.001, k1.hour - k0.hour);
      sky.skyColor.copy(a.set(k0.sky)).lerp(b.set(k1.sky), t);
      (scene.background as THREE.Color).copy(sky.skyColor);
      fog.color.copy(a.set(k0.fog)).lerp(b.set(k1.fog), t);
      sky.sunColor.copy(a.set(k0.sun)).lerp(b.set(k1.sun), t);
      sun.color.copy(sky.sunColor);
      sun.intensity = k0.sunPower + (k1.sunPower - k0.sunPower) * t;
      hemisphere.intensity = k0.fill + (k1.fill - k0.fill) * t;
      hemisphere.color.copy(sky.skyColor).lerp(a.set('#ffffff'), 0.35);
      sky.daylight = THREE.MathUtils.clamp((hemisphere.intensity - 0.66) / 0.8, 0, 1);

      // The sun rises in the east (+x), crosses toward the north, sets in the west. At night the light is a dim sky glow.
      const day = THREE.MathUtils.clamp((hourOfDay - CLOCK.sunrise) / (CLOCK.sunset - CLOCK.sunrise), 0, 1);
      const isDay = hourOfDay > CLOCK.sunrise && hourOfDay < CLOCK.sunset;
      const arc = isDay ? day * Math.PI : Math.PI * 0.35;
      sky.sunDir.set(Math.cos(arc), Math.max(0.16, Math.sin(arc)) * 0.95, -0.38).normalize();
      dome.position.copy(focus);
      domeUniforms.horizon.value.copy(fog.color);
      domeUniforms.zenith.value.copy(sky.skyColor).multiplyScalar(isDay ? 0.72 : 0.55);
      domeUniforms.sunDir.value.copy(sky.sunDir);
      domeUniforms.sunColor.value.copy(sky.sunColor);
      domeUniforms.night.value = 1 - sky.daylight;
      sun.target.position.copy(focus);
      sun.position.copy(focus).addScaledVector(sky.sunDir, 120);
    },
  };
  return sky;
}
