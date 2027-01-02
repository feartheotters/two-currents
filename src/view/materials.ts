/* ================================================================== */
/*  Shared materials for buildings and objects. Every settlement mesh  */
/*  uses one of these, so parts of the same stuff merge into one draw. */
/* ================================================================== */

import * as THREE from 'three';
import { surfaceMaterial, type Assets, type PlainName } from './assets';
import { boulderMaterial } from './stone';
import { soakWood } from './wet';

export type Stuff =
  | 'thatch'
  | 'fringe'
  | 'cane'
  | 'mat'
  | 'timber'
  | 'bark'
  | 'weave'
  /** Baskets and the stone axe, from scans. See gear.ts. */
  | 'gear'
  | 'cloth'
  | 'pottery'
  | 'clay'
  /** Worked stone, and stones small enough to carry. */
  | 'rock'
  | 'rope'
  | 'net'
  /** Leaves, fruit, fish and feathers: vertex colours only. */
  | 'leaf'
  /** Soft-edged patches laid on the ground. Their vertex colours carry the fade in a fourth channel. */
  | 'floor'
  | 'ash';

export type Materials = Record<Stuff, THREE.MeshStandardMaterial> & {
  /** The roof over the player's head, when the camera is outside looking in. */
  thatchGhost: THREE.MeshStandardMaterial;
  boulder: THREE.MeshStandardMaterial;
};

const TWO_SIDED = { vertexColors: true, side: THREE.DoubleSide } as const;

export function createMaterials(assets: Assets): Materials {
  const { surfaces, plain } = assets;
  const simple = (name: PlainName, options: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ map: plain[name].map, normalMap: plain[name].normalMap, vertexColors: true, roughness: 0.95, metalness: 0, ...options });
  const patch = (name: PlainName) => simple(name, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
  const potteryGrain = plain.clay.normalMap.clone();
  potteryGrain.repeat.set(3, 9);
  return {
    thatch: surfaceMaterial(surfaces.thatch, TWO_SIDED),
    thatchGhost: surfaceMaterial(surfaces.thatch, { ...TWO_SIDED, transparent: true, opacity: 0.22, depthWrite: false }),
    // Cut-out edges are softened by the screen's own smoothing where there is any.
    fringe: simple('fringe', { alphaMap: assets.fringeAlpha, alphaTest: 0.42, alphaToCoverage: true, side: THREE.DoubleSide, color: new THREE.Color(1.3, 1.22, 1.1) }),
    cane: surfaceMaterial(surfaces.cane, { ...TWO_SIDED, color: new THREE.Color(1.6, 1.4, 1.18) }),
    mat: surfaceMaterial(surfaces.mat, { ...TWO_SIDED, color: new THREE.Color(1.35, 1.25, 1.12) }),
    timber: soakWood(surfaceMaterial(surfaces.timber, { vertexColors: true, color: new THREE.Color(2.5, 2.25, 2.0) })),
    // The bark scan is very dark; lift it so logs read in shade.
    bark: surfaceMaterial(surfaces.bark, { vertexColors: true, color: new THREE.Color(3.6, 3.3, 3.0) }),
    weave: simple('weave', { side: THREE.DoubleSide, color: new THREE.Color(1.6, 1.5, 1.32) }),
    gear: new THREE.MeshStandardMaterial({ map: assets.gear.map, normalMap: assets.gear.normalMap, vertexColors: true, roughness: 0.82, metalness: 0 }),
    cloth: simple('cloth', { side: THREE.DoubleSide }),
    pottery: new THREE.MeshStandardMaterial({ map: assets.pottery, normalMap: potteryGrain, normalScale: new THREE.Vector2(0.5, 0.5), vertexColors: true, roughness: 0.62, metalness: 0, side: THREE.DoubleSide }),
    clay: simple('clay', { roughness: 1, side: THREE.DoubleSide }),
    rock: simple('rock'),
    boulder: boulderMaterial(plain.rock),
    rope: simple('rope', { color: '#b89a6c' }),
    // Blended rather than cut out: thread this thin would vanish a few steps away.
    // In one go: three.js would otherwise draw its back, then its front, and look the shader up again for each.
    net: new THREE.MeshStandardMaterial({ forceSinglePass: true, alphaMap: assets.netAlpha, transparent: true, depthWrite: false, vertexColors: true, roughness: 1, side: THREE.DoubleSide }),
    leaf: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0, side: THREE.DoubleSide }),
    floor: patch('floor'),
    ash: patch('ash'),
  };
}
