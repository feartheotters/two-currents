/* Loads the real character models in Node, so view code can be tested without a browser. */

import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Assets } from '../src/view/assets';

Object.assign(globalThis, { self: globalThis });

async function readGlb(name: string): Promise<GLTF> {
  const file = readFileSync(new URL(`../src/assets/models/${name}.glb`, import.meta.url));
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  return new GLTFLoader().parseAsync(bytes, '');
}

/** The bodies and clips. Surfaces are left out: they need an image decoder. */
export async function loadCharacterAssets(): Promise<Assets> {
  const [masc, fem, clipsA, clipsB] = await Promise.all(['masc', 'fem', 'clips_a', 'clips_b'].map(readGlb));
  const clips = new Map<string, THREE.AnimationClip>();
  [...clipsA.animations, ...clipsB.animations].forEach((clip) => clips.set(clip.name, clip));
  return { bodies: { masc, fem }, clips, surfaces: {} as Assets['surfaces'] };
}
