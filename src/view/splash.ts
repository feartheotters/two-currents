/* ================================================================== */
/*  Water thrown up by someone going in. A ring of drops leans out     */
/*  from the hole they made, and a moment later the hole closes and    */
/*  sends a narrow jet straight up. Before the ring breaks into drops  */
/*  it is a thin crown of water that rises, opens and tears. All of it */
/*  flies by itself in the shader, so a splash costs two draw calls    */
/*  and only while it lasts.                                           */
/* ================================================================== */

import * as THREE from 'three';
import { BEND } from './curve';
import { leaveOut } from './leaveOut';

/** About someone going in: how far ahead of the hips the hands are, when the feet follow, and how fast a fall has to be to splash. */
export const DIVE_SPLASH = { hands: 0.75, feetAfter: 0.3, plunge: 3 } as const;

const EACH = 170;
const AT_ONCE = 4;
const LASTS = 1.5;
/** The jet comes this long after the ring. */
const JET = 0.16;
/** Seconds until the crown has torn apart. */
const CROWN = 0.46;

export class Splashes {
  private readonly mesh: THREE.InstancedMesh;
  private readonly origin = attribute(3);
  private readonly speed = attribute(3);
  /** When it leaves the water, and how big it is. */
  private readonly birth = attribute(2);
  private readonly uniforms = { now: { value: 0 }, tone: { value: new THREE.Color() } };
  private readonly crown: THREE.InstancedMesh;
  /** Where a crown stands, when it began, and how big it is. */
  private readonly stands = attribute(4, AT_ONCE);
  private readonly grown = attribute(1, AT_ONCE);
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
    const wall = new THREE.CylinderGeometry(1, 1, 1, 72, 9, true).translate(0, 0.5, 0);
    wall.setAttribute('stands', this.stands);
    wall.setAttribute('grown', this.grown);
    this.stands.array.fill(-1e6);
    this.crown = new THREE.InstancedMesh(wall, new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `attribute vec4 stands; attribute float grown; uniform float now; varying vec2 vAt; varying float vAge; varying vec3 vOut; varying vec3 vSeen;
        void main() {
          float age = (now - stands.w) / ${CROWN.toFixed(2)};
          float turn = atan(position.z, position.x); float up = position.y; float own = stands.w * 7.0;
          // It rises in tongues, each from a thicker place in the rim.
          float tongues = 0.72 + 0.16 * sin(turn * 7.0 + own) + 0.13 * sin(turn * 12.0 - own * 1.7) + 0.09 * sin(turn * 23.0 + own);
          float high = 0.5 * grown * 4.0 * age * (1.0 - age * 0.86) * mix(1.0, tongues, up);
          float wide = (0.17 + 0.5 * age * (1.0 - 0.4 * age) + 0.16 * up * up * (0.3 + age)) * sqrt(grown);
          vec3 at = stands.xyz + vec3(cos(turn) * wide, high * up - 0.01, sin(turn) * wide);
          float alive = step(0.0, age) * step(age, 1.0);
          vAt = vec2(turn, up); vAge = age; vOut = normalize(vec3(cos(turn), -0.5, sin(turn))); vSeen = cameraPosition - at;
          vec4 mvPosition = viewMatrix * vec4(at, 1.0);
          ${BEND}
          gl_Position = alive > 0.5 ? projectionMatrix * mvPosition : vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `uniform vec3 tone; varying vec2 vAt; varying float vAge; varying vec3 vOut; varying vec3 vSeen;
        float streaks(vec2 p) { return 0.5 + 0.25 * sin(p.x * 31.0 + sin(p.y * 9.0) * 2.0) + 0.25 * sin(p.x * 47.0 - p.y * 7.0 + sin(p.x * 5.0) * 5.0); }
        void main() {
          float film = streaks(vAt);
          // Holes open at the top first and run down.
          float torn = smoothstep(0.0, 0.2, film - (vAge * 1.25 - 0.45 + 0.5 * vAt.y * vAge));
          float edgeOn = 1.0 - abs(dot(normalize(vSeen), vOut));
          float rim = smoothstep(0.75, 1.0, vAt.y);
          float alpha = torn * (0.1 + 0.42 * edgeOn * edgeOn + 0.3 * rim + 0.22 * film) * (0.25 + 0.75 * smoothstep(0.0, 0.4, vAt.y)) * (1.0 - smoothstep(0.7, 1.0, vAge));
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(tone * (0.72 + 0.4 * film + 0.25 * rim), alpha);
          #include <colorspace_fragment>
        }`,
    }), AT_ONCE);
    this.crown.frustumCulled = false;
    this.crown.renderOrder = 4;
    this.crown.visible = false;
    this.crown.name = 'crowns';
    scene.add(leaveOut(this.mesh), leaveOut(this.crown));
  }

  /** `size` 1 is someone dropping in feet first. A clean dive makes less of it. */
  add(x: number, y: number, z: number, now: number, size: number): void {
    const first = this.next * EACH;
    this.ends[this.next] = now + LASTS;
    this.stands.setXYZW(this.next, x, y, z, now);
    this.grown.setX(this.next, size);
    this.stands.needsUpdate = this.grown.needsUpdate = true;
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
    this.crown.visible = this.ends.some((end) => now < end - LASTS + CROWN && now > end - LASTS - 0.1);
    // Lit by the sky all round, as the haze is.
    if (this.mesh.visible && this.scene.fog) this.uniforms.tone.value.copy(this.scene.fog.color).multiplyScalar(1.15);
  }
}

function attribute(size: number, count = EACH * AT_ONCE): THREE.InstancedBufferAttribute {
  const values = new THREE.InstancedBufferAttribute(new Float32Array(count * size), size);
  values.setUsage(THREE.DynamicDrawUsage);
  return values;
}
