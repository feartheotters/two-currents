/* ================================================================== */
/*  Rings on the water where an animal breaks the surface. Near the    */
/*  player the water makes its own (waveField.ts), from the same call. */
/*  Farther off, and on chips that cannot do that, a ring is drawn.    */
/* ================================================================== */

import * as THREE from 'three';
import { BEND } from './curve';
import { leaveOut } from './leaveOut';

const MOST = 40;

interface Ring {
  x: number;
  z: number;
  born: number;
  size: number;
  life: number;
}

export class Ripples {
  private readonly rings: Ring[] = [];
  private readonly mesh: THREE.InstancedMesh;
  private readonly age: THREE.InstancedBufferAttribute;
  private readonly tone = { value: new THREE.Color() };
  private readonly matrix = new THREE.Matrix4();

  /** Takes what falls where the waves are real. */
  waves: { covers(x: number, z: number): boolean; drop(x: number, z: number, size: number): void } | null = null;

  constructor(private readonly scene: THREE.Scene) {
    const plane = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.age = new THREE.InstancedBufferAttribute(new Float32Array(MOST), 1);
    this.age.setUsage(THREE.DynamicDrawUsage);
    plane.setAttribute('age', this.age);
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { tone: this.tone },
      vertexShader: /* glsl */ `attribute float age; varying float vAge; varying vec2 vAt;
        void main() { vAge = age; vAt = position.xz; vec4 mvPosition = viewMatrix * instanceMatrix * vec4(position, 1.0); ${BEND} gl_Position = projectionMatrix * mvPosition; }`,
      fragmentShader: /* glsl */ `uniform vec3 tone; varying float vAge; varying vec2 vAt;
        void main() {
          float r = length(vAt);
          float front = 0.15 + 0.8 * vAge;
          float waves = smoothstep(0.35, 1.0, cos((r - front) * 34.0)) * smoothstep(0.34, 0.0, abs(r - front + 0.14));
          float alpha = waves * (1.0 - vAge) * (1.0 - vAge) * 0.55 * smoothstep(1.0, 0.85, r);
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(tone, alpha);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.InstancedMesh(plane, material, MOST);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.count = 0;
    this.mesh.name = 'ripples';
    scene.add(leaveOut(this.mesh));
  }

  add(x: number, z: number, time: number, size: number, life = 2.6): void {
    if (this.waves?.covers(x, z)) {
      this.waves.drop(x, z, size);
      return;
    }
    if (this.rings.length >= MOST) this.rings.shift();
    this.rings.push({ x, z, born: time, size, life });
  }

  update(time: number, level: number): void {
    for (let i = this.rings.length - 1; i >= 0; i -= 1) if (time - this.rings[i].born > this.rings[i].life || time < this.rings[i].born) this.rings.splice(i, 1);
    this.rings.forEach((ring, i) => {
      this.matrix.makeScale(ring.size, 1, ring.size).setPosition(ring.x, level + 0.012, ring.z);
      this.mesh.setMatrixAt(i, this.matrix);
      this.age.setX(i, (time - ring.born) / ring.life);
    });
    this.mesh.count = this.rings.length;
    this.mesh.visible = this.rings.length > 0;
    if (this.rings.length === 0) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.age.needsUpdate = true;
    // The haze already has the colour of the sky at the horizon, which is what small waves mirror.
    if (this.scene.fog) this.tone.value.copy(this.scene.fog.color);
  }
}
