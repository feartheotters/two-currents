/* ================================================================== */
/*  Small geometry helpers for the procedural props and plants.        */
/* ================================================================== */

import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Accumulates a custom surface: positions, UVs, vertex colours and triangles. */
export class Surface3 {
  readonly positions: number[] = [];
  readonly uvs: number[] = [];
  readonly colors: number[] = [];
  readonly indices: number[] = [];

  vertex(x: number, y: number, z: number, u: number, v: number, shade = 1): number {
    this.positions.push(x, y, z);
    this.uvs.push(u, v);
    this.colors.push(shade, shade, shade);
    return this.positions.length / 3 - 1;
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.indices.push(a, b, c, a, c, d);
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    return geometry;
  }
}

/** Paints a whole geometry one vertex colour, optionally shaded darker toward its base. */
export function tint(geometry: THREE.BufferGeometry, color: THREE.ColorRepresentation, baseShade = 1): THREE.BufferGeometry {
  const base = new THREE.Color(color);
  const position = geometry.attributes.position as THREE.BufferAttribute;
  geometry.computeBoundingBox();
  const box = geometry.boundingBox as THREE.Box3;
  const height = Math.max(1e-4, box.max.y - box.min.y);
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i += 1) {
    const shade = baseShade + (1 - baseShade) * ((position.getY(i) - box.min.y) / height);
    colors[i * 3] = base.r * shade;
    colors[i * 3 + 1] = base.g * shade;
    colors[i * 3 + 2] = base.b * shade;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/** Merges geometries after making their attribute sets match. */
export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepared = parts.map((part) => {
    const geometry = part.index ? part.toNonIndexed() : part;
    if (!geometry.attributes.color) tint(geometry, '#ffffff');
    if (!geometry.attributes.uv) geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2));
    return geometry;
  });
  // Parts keep their own normals, so rounded shapes stay smooth-shaded.
  return BufferGeometryUtils.mergeGeometries(prepared, false);
}

/** A cylinder between two points. */
export function pole(from: THREE.Vector3, to: THREE.Vector3, radius: number, sides = 6, taper = 1): THREE.BufferGeometry {
  const length = from.distanceTo(to);
  const geometry = new THREE.CylinderGeometry(radius * taper, radius, length, sides, 1);
  geometry.translate(0, length / 2, 0);
  const direction = to.clone().sub(from).normalize();
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction));
  geometry.translate(from.x, from.y, from.z);
  const uv = geometry.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * Math.max(1, length / 1.5));
  return geometry;
}

export function v3(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x, y, z);
}

/** Instance matrix from position, yaw and scale. */
export function placement(x: number, y: number, z: number, yaw = 0, scale = 1, tiltX = 0, tiltZ = 0): THREE.Matrix4 {
  const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(tiltX, yaw, tiltZ, 'YXZ'));
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), rotation, new THREE.Vector3(scale, scale, scale));
}

export function instanced(geometry: THREE.BufferGeometry, material: THREE.Material, matrices: THREE.Matrix4[], shadows = true, vary = 0): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
  const shade = new THREE.Color();
  matrices.forEach((matrix, index) => {
    mesh.setMatrixAt(index, matrix);
    // A little per-instance colour drift keeps a stand of trees from looking stamped.
    if (vary > 0) mesh.setColorAt(index, shade.setHSL(0.27 + Math.sin(index * 12.9898) * 0.03, 0.12, 1 - vary * (0.5 + 0.5 * Math.sin(index * 78.233))));
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = shadows;
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}
