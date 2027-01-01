/* ================================================================== */
/*  What surprises look like: light on the forest floor, eyes beyond   */
/*  the fire, and rain. The simulation says when and where, in flags;  */
/*  this draws it. Three draw calls, and only while they last.         */
/* ================================================================== */

import * as THREE from 'three';
import { isRaining } from '../sim/surprises';
import { fallingRain, rainOn } from './wet';
import { standingHeight } from '../sim/state';
import type { GameState } from '../sim/types';
import { allRoofs, createRainCover } from './rainCover';

export interface Wonders {
  update(state: GameState, time: number, camera: THREE.Camera): void;
}

const hash = (n: number): number => {
  const s = Math.sin(n * 91.7 + 13.1) * 43758.5453;
  return s - Math.floor(s);
};

const GLOW = 520;
const DROPS = 1500;

export function createWonders(scene: THREE.Scene): Wonders {
  // Fungus light: small flat flecks lying on the ground round where the walker stood.
  const fleck = new THREE.CircleGeometry(0.5, 7).rotateX(-Math.PI / 2);
  const glowMaterial = new THREE.MeshBasicMaterial({ color: '#1c8f4e', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const glow = new THREE.InstancedMesh(fleck, glowMaterial, GLOW);
  glow.frustumCulled = false;
  glow.visible = false;
  let glowAt = '';
  const matrix = new THREE.Matrix4();
  const lay = (cx: number, cz: number): void => {
    for (let i = 0; i < GLOW; i += 1) {
      // In drifts, as it grows along fallen wood.
      const drift = Math.floor(i / 13);
      const [turn, far] = [hash(drift) * 6.283, 2.5 + hash(drift * 3.3) * 17];
      const lie = hash(drift * 7.7) * 3;
      const along = (hash(i * 1.7) - 0.5) * 2.4;
      const x = cx + Math.sin(turn) * far + Math.cos(lie) * along + (hash(i * 6.1) - 0.5) * 0.25;
      const z = cz + Math.cos(turn) * far + Math.sin(lie) * along + (hash(i * 2.9) - 0.5) * 0.25;
      const size = 0.03 + hash(i * 5.1) * 0.06;
      matrix.makeRotationY(hash(i) * 3).scale(new THREE.Vector3(size * 2.2, 1, size)).setPosition(x, standingHeight(x, z) + 0.04, z);
      glow.setMatrixAt(i, matrix);
    }
    glow.instanceMatrix.needsUpdate = true;
  };

  // Eyes: two points of green at the height of a jaguar's head.
  const eyeShape = new THREE.SphereGeometry(0.036, 8, 6);
  const eyeMaterial = new THREE.MeshBasicMaterial({ color: '#d8ff8a', fog: false, toneMapped: false });
  const eyes = new THREE.Group();
  for (const side of [-1, 1]) eyes.add(new THREE.Mesh(eyeShape, eyeMaterial).translateX(side * 0.06));
  eyes.visible = false;

  // Rain: streaks that fall round the camera and wrap, so there is always the same amount of it. None is drawn under a roof.
  const streak = new THREE.PlaneGeometry(0.012, 0.6);
  const seeds = new Float32Array(DROPS * 3);
  for (let i = 0; i < DROPS; i += 1) seeds.set([hash(i * 1.3), hash(i * 2.7), hash(i * 4.1)], i * 3);
  streak.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 3));
  const cover = createRainCover(allRoofs());
  const rainMaterial = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { time: { value: 0 }, strength: { value: 0 }, ...cover.uniforms },
    vertexShader: /* glsl */ `
      attribute vec3 seed; uniform float time; varying float vFade;
      ${cover.glsl}
      void main() {
        // A box 20 m across and 12 high, centred on the eye. Each streak keeps its place in it as the eye moves.
        vec3 cell = vec3(20.0, 12.0, 20.0);
        vec3 at = seed * cell;
        at.y -= time * (9.0 + seed.x * 4.0);
        at.x += time * 1.4;
        at = mod(at - cameraPosition, cell) - cell * 0.5 + cameraPosition;
        vec3 slant = vec3(0.12, 1.0, 0.0);
        // Neither end of a streak may poke through the thatch. A hidden one goes outside the picture.
        if (sheltered(at - slant * 0.3) || sheltered(at + slant * 0.3)) {
          vFade = 0.0;
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        vec3 toEye = normalize(cameraPosition - at);
        vec3 side = normalize(cross(slant, toEye));
        vec3 world = at + side * position.x + slant * position.y;
        vFade = 1.0 - smoothstep(6.0, 10.0, distance(world, cameraPosition));
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float strength; varying float vFade;
      void main() { gl_FragColor = vec4(0.8, 0.84, 0.88, 0.42 * vFade * strength); }`,
  });
  const rain = new THREE.InstancedMesh(streak, rainMaterial, DROPS);
  rain.frustumCulled = false;
  rain.renderOrder = 4;
  rain.visible = false;
  scene.add(glow, eyes, rain);

  let wet = 0;
  let last = 0;
  return {
    update(state, time, camera) {
      const { flags, clock } = state;
      const dt = Math.min(0.1, Math.max(0, time - last));
      last = time;

      const left = (flags.glow_until ?? 0) - clock.hours;
      glow.visible = left > 0;
      if (glow.visible) {
        const key = `${flags.glow_x},${flags.glow_z}`;
        if (key !== glowAt) {
          glowAt = key;
          lay(flags.glow_x ?? 0, flags.glow_z ?? 0);
        }
        // It comes up slowly, breathes, and fades as the night goes on.
        glowMaterial.opacity = Math.min(1, left * 2, (2.5 - left) * 6) * (0.55 + 0.2 * Math.sin(time * 0.9));
      }

      eyes.visible = (flags.eyes_until ?? 0) > clock.seconds;
      if (eyes.visible) {
        const [x, z] = [flags.eyes_x ?? 0, flags.eyes_z ?? 0];
        eyes.position.set(x, standingHeight(x, z) + 0.72, z);
        eyes.lookAt(camera.position.x, eyes.position.y, camera.position.z);
        // A slow blink now and then.
        eyes.scale.y = Math.sin(time * 0.8) > 0.97 ? 0.1 : 1;
      }

      wet += ((isRaining(state) ? 1 : 0) - wet) * Math.min(1, dt * 0.8);
      rainOn(isRaining(state), dt);
      fallingRain.value = wet;
      rain.visible = wet > 0.02;
      if (rain.visible) cover.update(state);
      rainMaterial.uniforms.time.value = time;
      rainMaterial.uniforms.strength.value = wet;
    },
  };
}
