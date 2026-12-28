/* ================================================================== */
/*  Light from the whole sky and the ground, for High. Low has one     */
/*  colour from above and one from below. Here every side of a thing   */
/*  gets the light of the part of the sky it faces: warm toward the    */
/*  sun, blue away from it, red-brown off the earth. Skin, wood and    */
/*  pots also mirror the sky a little, as much as they are smooth.     */
/* ================================================================== */

import * as THREE from 'three';
import type { Quality } from './quality';
import { SKY_GLSL, type Sky } from './sky';

/** The mirrored sky, outdoors and under a roof, where little of it is in view. */
const MIRRORED = { outdoors: 0.35, indoors: 0.08, rate: 3 };
/** New pictures of the sky are taken when the clock has moved this many hours, and not more often than this many seconds. */
const REFRESH = { hours: 0.12, seconds: 0.5 };
const DIRECTIONS = 96;

/** three.js would light everything a second time from the mirrored sky. `probe` already does that, for leaves and bark too. */
THREE.ShaderChunk.lights_fragment_maps = THREE.ShaderChunk.lights_fragment_maps.replace('iblIrradiance += getIBLIrradiance( geometryNormal );', '');

/**
 * Rough things mirror nothing here. In life they mirror a blur of everything round them, most of it as dark as they are;
 * here they would get the bare sky, which lies over earth and thatch like a white film.
 */
THREE.ShaderChunk.envmap_physical_pars_fragment = THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
  'envMapRotation * reflectVec, roughness );',
  'envMapRotation * reflectVec, roughness ) * ( 1.0 - smoothstep( 0.45, 0.85, roughness ) );',
);

const luminance = ({ r, g, b }: THREE.Color): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Evenly spread directions, each with what it adds to the nine numbers that hold light from all round. */
const RAYS = Array.from({ length: DIRECTIONS }, (_, i) => {
  const y = 1 - ((i + 0.5) / DIRECTIONS) * 2;
  const around = i * 2.399963;
  const flat = Math.sqrt(1 - y * y);
  const dir = new THREE.Vector3(Math.cos(around) * flat, y, Math.sin(around) * flat);
  const basis = new Array<number>(9).fill(0);
  THREE.SphericalHarmonics3.getBasisAt(dir, basis);
  return { dir, basis };
});

/**
 * Works out the light from all round. The upward side comes out exactly as bright as the plain light of Low (`plain`),
 * so the hours keep the brightness they were tuned to. What changes is colour and side.
 */
export function gatherSky(into: THREE.SphericalHarmonics3, { uniforms, sunDir, sunColor }: Pick<Sky, 'uniforms' | 'sunDir' | 'sunColor'>, plain: THREE.HemisphereLight): void {
  const night = uniforms.night.value as number;
  const day = 1 - night;
  // Some of the plain light's own colour stays, more by night, when a sky that is all blue turns red earth purple.
  const own = 0.3 + 0.4 * night;
  const cloud = (uniforms.cloudLit.value as THREE.Color).clone().lerp(uniforms.cloudShade.value as THREE.Color, 0.45);
  const colour = new THREE.Color();
  const seen = RAYS.map(({ dir }) => {
    if (dir.y <= 0) return null;
    colour.copy(uniforms.horizon.value as THREE.Color).lerp(uniforms.zenith.value as THREE.Color, 1 - Math.pow(1 - dir.y, 3.2)).lerp(cloud, 0.4);
    const glow = Math.pow(Math.max(0, dir.dot(sunDir)), 3) * 0.5 * day;
    return [colour.r + sunColor.r * glow, colour.g + sunColor.g * glow, colour.b + sunColor.b * glow] as const;
  });
  const each = (4 * Math.PI) / DIRECTIONS;
  let up = 0;
  seen.forEach((light, i) => {
    if (light) up += (0.2126 * light[0] + 0.7152 * light[1] + 0.0722 * light[2]) * RAYS[i].dir.y * each;
  });
  const sky = (luminance(plain.color) * plain.intensity) / Math.max(1e-6, up);
  const plainSky = [plain.color.r, plain.color.g, plain.color.b].map((c) => (c * plain.intensity * own) / Math.PI);
  const earth = plain.intensity / Math.PI;
  const ground = [plain.groundColor.r * earth, plain.groundColor.g * earth, plain.groundColor.b * earth] as const;
  into.zero();
  RAYS.forEach(({ basis }, i) => {
    const light = seen[i];
    const [r, g, b] = light ? light.map((c, k) => c * sky * (1 - own) + plainSky[k]) : ground;
    into.coefficients.forEach((sum, k) => {
      sum.x += r * basis[k] * each;
      sum.y += g * basis[k] * each;
      sum.z += b * basis[k] * each;
    });
  });
}

export interface SkyLight {
  update(hours: number, time: number, dt: number, indoors: boolean): void;
  setQuality(quality: Quality): void;
}

export function createSkyLight(scene: THREE.Scene, renderer: THREE.WebGLRenderer, sky: Sky): SkyLight {
  const probe = new THREE.LightProbe();
  probe.visible = false;
  scene.add(probe);

  // What gets mirrored: the sky overhead, and plain earth below.
  const surroundings = new THREE.Scene();
  const earth = { value: new THREE.Color() };
  surroundings.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(10, 24, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        toneMapped: false,
        uniforms: { ...sky.uniforms, earth },
        vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: /* glsl */ `
          varying vec3 vDir; uniform vec3 earth;
          ${SKY_GLSL}
          void main() {
            vec3 dir = normalize(vDir);
            gl_FragColor = vec4(mix(earth, skyAt(dir, 0.9), smoothstep(-0.06, 0.06, dir.y)), 1.0);
          }`,
      }),
    ),
  );
  const camera = new THREE.PMREMGenerator(renderer);
  let picture: THREE.WebGLRenderTarget | null = null;
  let taken = { hours: Infinity, time: -Infinity };
  let on = false;

  const photograph = (): void => {
    const next = camera.fromScene(surroundings, 0, 0.1, 50);
    picture?.dispose();
    picture = next;
    scene.environment = next.texture;
  };

  return {
    update(hours, time, dt, indoors) {
      if (!on) return;
      const target = indoors ? MIRRORED.indoors : MIRRORED.outdoors;
      scene.environmentIntensity += (target - scene.environmentIntensity) * (1 - Math.exp(-MIRRORED.rate * dt));
      gatherSky(probe.sh, sky, sky.fill);
      const moved = Math.abs(hours - taken.hours);
      // A jump of the clock is a cut to another hour, and cannot wait.
      if (moved < REFRESH.hours || (moved < 1 && time - taken.time < REFRESH.seconds)) return;
      taken = { hours, time };
      earth.value.copy(sky.fill.groundColor).multiplyScalar(0.3 * sky.fill.intensity * 0.32);
      photograph();
    },
    setQuality({ skyLight }) {
      on = skyLight;
      probe.visible = on;
      sky.fill.visible = !on;
      taken = { hours: Infinity, time: -Infinity };
      scene.environmentIntensity = MIRRORED.indoors;
      if (on) return;
      scene.environment = null;
      picture?.dispose();
      picture = null;
    },
  };
}
