/* ================================================================== */
/*  Fauna. Small procedural models, moved by simple rules: botos       */
/*  surface in the rivers, macaws wheel round the Great Samaúma,       */
/*  morphos flutter on the ridge, caimans drift, otters bob, howlers   */
/*  sit in the canopy, and a jaguar walks the ridge from dusk.         */
/* ================================================================== */

import * as THREE from 'three';
import { ANIMALS, type AnimalDef } from '../data/species';
import { groundHeight } from '../sim/terrain';
import type { GameState } from '../sim/types';
import { merge, tint } from './geo';

export interface Fauna {
  update(state: GameState, time: number, dt: number, hour: number): void;
}

interface Animal {
  def: AnimalDef;
  index: number;
  object: THREE.Object3D;
  parts: THREE.Object3D[];
}

const MATERIAL = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, side: THREE.DoubleSide });

function mesh(geometry: THREE.BufferGeometry, shadows = true): THREE.Mesh {
  const made = new THREE.Mesh(geometry, MATERIAL);
  made.castShadow = shadows;
  return made;
}

/* ------------------------------ Models ----------------------------- */

function botoModel(): THREE.Object3D {
  const body = tint(new THREE.CapsuleGeometry(0.28, 1.5, 5, 10).rotateX(Math.PI / 2), '#d79a9c', 0.8);
  const snout = tint(new THREE.ConeGeometry(0.09, 0.5, 6).rotateX(Math.PI / 2).translate(0, -0.03, 1.2), '#e2abab');
  const ridge = tint(new THREE.ConeGeometry(0.12, 0.2, 4).scale(0.4, 1, 2.2).translate(0, 0.3, -0.1), '#c98b8f');
  const fluke = tint(new THREE.BoxGeometry(0.7, 0.04, 0.26).translate(0, 0, -1.15), '#c98b8f');
  return mesh(merge([body, snout, ridge, fluke]), false);
}

function macawModel(): { object: THREE.Object3D; parts: THREE.Object3D[] } {
  const group = new THREE.Group();
  const body = tint(new THREE.SphereGeometry(0.13, 7, 6).scale(1, 1, 2.3), '#c0271d');
  const tail = tint(new THREE.ConeGeometry(0.05, 0.6, 4).rotateX(-Math.PI / 2).translate(0, 0, -0.55), '#1f5fa8');
  const head = tint(new THREE.SphereGeometry(0.085, 6, 5).translate(0, 0.05, 0.3), '#d93a2b');
  group.add(mesh(merge([body, tail, head]), false));
  const wings = [-1, 1].map((side) => {
    const shape = new THREE.BufferGeometry();
    shape.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.16, side * 0.62, 0, 0.02, 0, 0, -0.2, side * 0.62, 0, 0.02, side * 0.5, 0, -0.24, 0, 0, -0.2], 3));
    shape.computeVertexNormals();
    const wing = mesh(tint(shape, side > 0 ? '#e0b22c' : '#e0b22c'), false);
    group.add(wing);
    return wing;
  });
  return { object: group, parts: wings };
}

function caimanModel(): THREE.Object3D {
  const body = tint(new THREE.BoxGeometry(0.55, 0.2, 2.2, 1, 1, 4), '#2b3327', 0.7);
  const head = tint(new THREE.BoxGeometry(0.34, 0.14, 0.75).translate(0, 0.01, 1.4), '#323a2c');
  const tail = tint(new THREE.ConeGeometry(0.2, 1.7, 5).rotateX(-Math.PI / 2).translate(0, 0, -1.9), '#263024');
  const eyes = [-0.11, 0.11].map((x) => tint(new THREE.SphereGeometry(0.045, 5, 4).translate(x, 0.11, 1.25), '#b8a13a'));
  return mesh(merge([body, head, tail, ...eyes]), false);
}

function otterModel(): THREE.Object3D {
  const body = tint(new THREE.CapsuleGeometry(0.14, 0.85, 4, 8).rotateX(Math.PI / 2), '#4a3323', 0.8);
  const head = tint(new THREE.SphereGeometry(0.13, 7, 6).translate(0, 0.09, 0.6), '#5b4030');
  const bib = tint(new THREE.SphereGeometry(0.07, 5, 4).translate(0, 0.02, 0.66), '#d8c9a8');
  return mesh(merge([body, head, bib]), false);
}

function howlerModel(): THREE.Object3D {
  const body = tint(new THREE.SphereGeometry(0.28, 7, 6).scale(1, 1.25, 1), '#5a2e1c', 0.7);
  const head = tint(new THREE.SphereGeometry(0.15, 7, 6).translate(0, 0.42, 0.12), '#3a1e14');
  const tail = tint(new THREE.TorusGeometry(0.3, 0.035, 4, 10, Math.PI * 1.2).rotateY(Math.PI / 2).translate(0, -0.2, -0.25), '#4a2618');
  return mesh(merge([body, head, tail]));
}

function jaguarModel(): { object: THREE.Object3D; parts: THREE.Object3D[] } {
  const group = new THREE.Group();
  const body = tint(new THREE.CapsuleGeometry(0.24, 0.95, 4, 8).rotateX(Math.PI / 2).translate(0, 0.72, 0), '#c89545', 0.75);
  const head = tint(new THREE.SphereGeometry(0.2, 7, 6).scale(1, 0.9, 1.15).translate(0, 0.86, 0.72), '#d2a04c');
  const tail = tint(new THREE.CylinderGeometry(0.04, 0.03, 0.8, 5).rotateX(1.1).translate(0, 0.62, -0.95), '#b98839');
  const spots = Array.from({ length: 14 }, (_, i) => tint(new THREE.SphereGeometry(0.045, 4, 3).translate(Math.cos(i * 2.4) * 0.23, 0.74 + Math.sin(i * 1.7) * 0.14, -0.5 + (i / 14) * 1.0), '#2a1d10'));
  group.add(mesh(merge([body, head, tail, ...spots])));
  const legs = [[-0.15, 0.42], [0.15, 0.42], [-0.15, -0.42], [0.15, -0.42]].map(([x, z]) => {
    const leg = mesh(tint(new THREE.CylinderGeometry(0.07, 0.05, 0.62, 5).translate(0, -0.31, 0), '#c08d40'));
    leg.position.set(x, 0.62, z);
    group.add(leg);
    return leg;
  });
  return { object: group, parts: legs };
}

/** Butterflies are two wings each; one instanced mesh draws them all. */
function morphoMesh(count: number): THREE.InstancedMesh {
  const wing = new THREE.BufferGeometry();
  wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.05, 0.12, 0, 0.09, 0.1, 0, -0.07, 0, 0, 0.05, 0.1, 0, -0.07, 0, 0, -0.04], 3));
  wing.computeVertexNormals();
  const made = new THREE.InstancedMesh(wing, new THREE.MeshBasicMaterial({ color: '#2f86ff', side: THREE.DoubleSide }), count * 2);
  made.frustumCulled = false;
  return made;
}

/* ------------------------------ Motion ----------------------------- */

function orbit(def: AnimalDef, index: number, time: number, speed: number, spread = 1): { x: number; z: number; heading: number } {
  const phase = index * 2.4 + time * speed;
  const radius = def.range * spread * (0.45 + 0.5 * Math.sin(index * 1.7 + time * speed * 0.31));
  return { x: def.x + Math.cos(phase) * radius, z: def.z + Math.sin(phase) * radius, heading: Math.atan2(-Math.sin(phase), Math.cos(phase)) + Math.PI };
}

const MOVERS: Record<AnimalDef['species'], (animal: Animal, state: GameState, time: number, hour: number) => void> = {
  boto(animal, state, time) {
    const at = orbit(animal.def, animal.index, time, 0.05);
    const breach = Math.sin(time * 0.55 + animal.index * 2.1);
    animal.object.position.set(at.x, state.world.waterLevel - 0.42 + Math.max(0, breach) * 0.5, at.z);
    animal.object.rotation.set(-Math.cos(time * 0.55 + animal.index * 2.1) * 0.5 * (breach > 0 ? 1 : 0), at.heading, 0, 'YXZ');
  },
  macaw(animal, _state, time, hour) {
    const roosting = hour < 5.6 || hour > 18.6;
    const at = orbit(animal.def, animal.index, time, roosting ? 0 : 0.34, 0.85);
    const height = groundHeight(animal.def.x, animal.def.z) + (roosting ? 41 : 30 + Math.sin(time * 0.4 + animal.index) * 5);
    animal.object.position.set(at.x, height, at.z);
    animal.object.rotation.set(0, at.heading, roosting ? 0 : -0.25, 'YXZ');
    const flap = roosting ? 1.2 : Math.sin(time * 9 + animal.index) * 0.75;
    animal.parts[0].rotation.z = flap;
    animal.parts[1].rotation.z = -flap;
  },
  morpho() {
    return undefined;
  },
  caiman(animal, state, time) {
    const at = orbit(animal.def, animal.index, time, 0.012);
    const depth = state.world.waterLevel - groundHeight(at.x, at.z);
    animal.object.visible = depth > 0.25;
    animal.object.position.set(at.x, state.world.waterLevel - 0.07, at.z);
    animal.object.rotation.y = at.heading + Math.sin(time * 0.3 + animal.index) * 0.3;
  },
  otter(animal, state, time) {
    const at = orbit(animal.def, animal.index, time, 0.09);
    const depth = state.world.waterLevel - groundHeight(at.x, at.z);
    animal.object.visible = depth > 0.3;
    animal.object.position.set(at.x, state.world.waterLevel - 0.1 - Math.max(0, Math.sin(time * 0.7 + animal.index * 3)) * 0.35, at.z);
    animal.object.rotation.y = at.heading;
  },
  howler(animal, _state, time) {
    const angle = animal.index * 1.9;
    const x = animal.def.x + Math.cos(angle) * animal.def.range * (0.3 + 0.14 * animal.index);
    const z = animal.def.z + Math.sin(angle) * animal.def.range * 0.4;
    animal.object.position.set(x, groundHeight(x, z) + 9.2 + Math.sin(time * 0.8 + animal.index) * 0.05, z);
    animal.object.rotation.y = Math.sin(time * 0.2 + animal.index) * 0.8;
  },
  jaguar(animal, _state, time, hour) {
    const prowling = hour > 17 || hour < 6.2;
    const at = orbit(animal.def, 0, prowling ? time : 0, 0.035, 0.7);
    animal.object.position.set(at.x, groundHeight(at.x, at.z) - (prowling ? 0 : 0.38), at.z);
    animal.object.rotation.y = at.heading;
    animal.parts.forEach((leg, i) => {
      leg.rotation.x = prowling ? Math.sin(time * 4.2 + (i % 3 === 0 ? 0 : Math.PI)) * 0.5 : 1.3;
    });
  },
};

/* ------------------------------ Create ----------------------------- */

function buildAnimal(def: AnimalDef, index: number): Animal {
  if (def.species === 'macaw') return { def, index, ...macawModel() };
  if (def.species === 'jaguar') return { def, index, ...jaguarModel() };
  const object = def.species === 'boto' ? botoModel() : def.species === 'caiman' ? caimanModel() : def.species === 'otter' ? otterModel() : howlerModel();
  return { def, index, object, parts: [] };
}

export function createFauna(scene: THREE.Scene): Fauna {
  const animals: Animal[] = [];
  const morphoDefs = ANIMALS.filter((def) => def.species === 'morpho');
  for (const def of ANIMALS) {
    if (def.species === 'morpho') continue;
    for (let i = 0; i < def.count; i += 1) {
      const animal = buildAnimal(def, i);
      scene.add(animal.object);
      animals.push(animal);
    }
  }
  const morphoCount = morphoDefs.reduce((sum, def) => sum + def.count, 0);
  const morphos = morphoMesh(morphoCount);
  scene.add(morphos);
  const matrix = new THREE.Matrix4();
  const flip = new THREE.Matrix4().makeScale(-1, 1, 1);

  const updateMorphos = (time: number, hour: number): void => {
    let slot = 0;
    const awake = hour > 6 && hour < 18;
    for (const def of morphoDefs) {
      for (let i = 0; i < def.count; i += 1) {
        const at = orbit(def, i, time, 0.07);
        const y = groundHeight(at.x, at.z) + 1.3 + Math.sin(time * 1.3 + i * 2) * 0.6;
        const flap = Math.sin(time * 14 + i * 1.3) * 1.1;
        const base = new THREE.Matrix4().compose(new THREE.Vector3(at.x, awake ? y : -50, at.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, at.heading + Math.sin(time * 2 + i) * 0.8, 0)), new THREE.Vector3(1.6, 1.6, 1.6));
        morphos.setMatrixAt(slot, matrix.copy(base).multiply(new THREE.Matrix4().makeRotationZ(flap)));
        morphos.setMatrixAt(slot + 1, matrix.copy(base).multiply(flip).multiply(new THREE.Matrix4().makeRotationZ(flap)));
        slot += 2;
      }
    }
    morphos.instanceMatrix.needsUpdate = true;
  };

  return {
    update(state, time, _dt, hour) {
      for (const animal of animals) MOVERS[animal.def.species](animal, state, time, hour);
      updateMorphos(time, hour);
    },
  };
}
