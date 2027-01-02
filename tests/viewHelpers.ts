/* Loads the real character models in Node, so view code can be tested without a browser. */

import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Flora } from '../src/view/flora';
import { newFrame } from '../src/view/roll';
import { clipsFor, unpackBody, unpackScans, type Assets, type BodyAsset, type UnpackedBody } from '../src/view/assets';

Object.assign(globalThis, { self: globalThis });

async function readBody(name: string): Promise<UnpackedBody> {
  const file = readFileSync(new URL(`../src/assets/models/${name}.glb`, import.meta.url));
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  return unpackBody(await new GLTFLoader().parseAsync(bytes, ''));
}

const scansFile = readFileSync(new URL('../src/assets/models/scans.glb', import.meta.url));
const scans = unpackScans(await new GLTFLoader().parseAsync(scansFile.buffer.slice(scansFile.byteOffset, scansFile.byteOffset + scansFile.byteLength) as ArrayBuffer, ''));

/** Every building and object material, with no picture on it. */
export function blankSurfaces(): Omit<Assets, 'bodies' | 'hair'> {
  const blank = new THREE.Texture();
  const set = { map: blank, normalMap: blank, arm: blank };
  return {
    faces: {},
    surfaces: { earth: set, forest: set, mud: set, thatch: set, bark: set, cane: set, mat: set, timber: set },
    plain: { weave: set, cloth: set, clay: set, floor: set, ash: set, rock: set, rope: set, fringe: set, trunk: set, palm: set },
    fringeAlpha: blank,
    netAlpha: blank,
    pottery: blank,
    foliage: { map: blank, data: blank },
    scans: { shapes: scans, map: blank, data: blank },
    animals: { models: new THREE.Group(), map: blank, data: blank },
    steeds: { models: new THREE.Group(), map: blank, data: blank },
    clouds: blank,
    flames: blank,
  };
}

/** The real animal models, with no pictures on them. */
export async function loadAnimals(): Promise<THREE.Object3D> {
  const file = readFileSync(new URL('../src/assets/models/animals.glb', import.meta.url));
  return (await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, '')).scene;
}

/** The tapir and the eagle, in the same way. */
export async function loadSteeds(): Promise<THREE.Object3D> {
  const file = readFileSync(new URL('../src/assets/models/steeds.glb', import.meta.url));
  return (await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, '')).scene;
}

/** The bodies and clips. Pictures are blank: real ones need an image decoder. */
export async function loadCharacterAssets(): Promise<Assets> {
  const [masc, fem] = await Promise.all(['masc', 'fem'].map(readBody));
  const blank = new THREE.Texture();
  const maps = { map: blank, normalMap: blank, arm: blank };
  const asset = (body: UnpackedBody): BodyAsset => ({ scene: body.scene, clips: clipsFor(body, masc), young: { ...maps, tone: body.tone }, old: { ...maps, tone: body.oldTone } });
  return { bodies: { masc: asset(masc), fem: asset(fem) }, hair: blank, ...blankSurfaces() };
}

/** Looks at the forest from here until all of it has been planted. */
export function lookAtForest(flora: Flora, camera: THREE.PerspectiveCamera): void {
  do {
    newFrame();
    flora.update(camera, camera.position, 0, 0);
  } while (!flora.forest.ready);
}
