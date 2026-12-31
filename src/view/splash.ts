/* ================================================================== */
/*  Water thrown up by someone going in. A ring of drops leans out     */
/*  from the hole they made, and a moment later the hole closes and    */
/*  sends a narrow jet straight up. The drops fly by themselves in the */
/*  shader, so a splash costs one draw call and only while it lasts.   */
/* ================================================================== */

import * as THREE from 'three';
import { BEND } from './curve';
import { leaveOut } from './leaveOut';

/** About someone going in: how far ahead of the hips the hands are, when the feet follow, and how fast a fall has to be to splash. */
export const DIVE_SPLASH = { hands: 0.75, feetAfter: 0.3, plunge: 3 } as const;

const EACH = 110;
const AT_ONCE = 4;
const LASTS = 1.5;
/** The jet comes this long after the ring. */
const JET = 0.16;

export class Splashes {
  private readonly mesh: THREE.InstancedMesh;
  private readonly origin = attribute(3);
  private readonly speed = attribute(3);
  /** When it leaves the water, and how big it is. */
  private readonly birth = attribute(2);
  private readonly uniforms = { now: { value: 0 }, tone: { value: new THREE.Color() } };
  private readonly ends: number[] = [];
  private next = 0;

  constructor(private readonly scene: THREE.Scene) {
    const drop = new THREE.PlaneGeometry(2, 2);
    for (const [name, values] of Object.entries({ origin: this.origin, speed: this.speed, birth: this.birth })) drop.setAttribute(name, values);
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `attribute vec3 origin; attribute vec3 speed; attribute vec2 birth; uniform float now; varying vec2 vAt; varying float vFade;
        void main() {
          float age = now - birth.x;
          vec3 at = origin + speed * age - vec3(0.0, 4.9 * age * age, 0.0);
          vec4 mvPosition = viewMatrix * vec4(at, 1.0);
          vec2 way = (viewMatrix * vec4(speed - vec3(0.0, 9.8 * age, 0.0), 0.0)).xy;
          float fast = length(way);
          way = fast > 0.01 ? way / fast : vec2(0.0, 1.0);
          float alive = step(0.0, age) * step(origin.y - 0.02, at.y);
          vAt = position.xy;
          // Drops break up and thin out as they fly.
          vFade = (1.0 - smoothstep(0.35, 1.1, age));
          float size = birth.y * alive;
          mvPosition.xy += position.x * size * vec2(way.y, -way.x) + position.y * size * (1.0 + 0.35 * fast) * way;
          ${BEND}
          gl_Position = projectionMatrix * mvPosition;
        }`,
      fragmentShader: /* glsl */ `uniform vec3 tone; varying vec2 vAt; varying float vFade;
        void main() {
          float r = length(vAt);
          float alpha = smoothstep(1.0, 0.25, r) * 0.62 * vFade;
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(tone * (1.0 + 0.25 * smoothstep(0.6, 0.0, length(vAt - vec2(-0.2, 0.3)))), alpha);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.InstancedMesh(drop, material, EACH * AT_ONCE);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
    this.mesh.name = 'splashes';
    scene.add(leaveOut(this.mesh));
  }

  /** `size` 1 is someone dropping in feet first. A clean dive makes less of it. */
  add(x: number, y: number, z: number, now: number, size: number): void {
    const first = this.next * EACH;
    this.ends[this.next] = now + LASTS;
    this.next = (this.next + 1) % AT_ONCE;
    for (let i = 0; i < EACH; i += 1) {
      const at = first + i;
      const turn = Math.random() * Math.PI * 2;
      const jet = i > EACH * 0.62;
      const from = (jet ? 0.09 : 0.2) * Math.sqrt(size) * (0.6 + 0.6 * Math.random());
      const up = (jet ? 1.6 + 2.6 * Math.random() : 1 + 2 * Math.random()) * Math.sqrt(size);
      const out = (jet ? 0.3 * Math.random() : 0.5 + 1.1 * Math.random()) * Math.sqrt(size);
      this.origin.setXYZ(at, x + Math.cos(turn) * from, y, z + Math.sin(turn) * from);
      this.speed.setXYZ(at, Math.cos(turn) * out, up, Math.sin(turn) * out);
      // A few big drops, and many that are hardly more than spray.
      this.birth.setXY(at, now + (jet ? JET : 0) + Math.random() * 0.09, 0.008 + 0.024 * Math.random() ** 3);
    }
    for (const values of [this.origin, this.speed, this.birth]) values.needsUpdate = true;
  }

  update(now: number): void {
    this.uniforms.now.value = now;
    this.mesh.visible = this.ends.some((end) => now < end && now > end - LASTS - 0.1);
    // Lit by the sky all round, as the haze is.
    if (this.mesh.visible && this.scene.fog) this.uniforms.tone.value.copy(this.scene.fog.color).multiplyScalar(1.15);
  }
}

function attribute(size: number): THREE.InstancedBufferAttribute {
  const values = new THREE.InstancedBufferAttribute(new Float32Array(EACH * AT_ONCE * size), size);
  values.setUsage(THREE.DynamicDrawUsage);
  return values;
}
