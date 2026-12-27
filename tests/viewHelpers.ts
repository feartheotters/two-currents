/* Loads the real character models in Node, so view code can be tested without a browser. */

import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { unpackBody, type Assets } from '../src/view/assets';

Object.assign(globalThis, { self: globalThis });

async function readGlb(name: string): Promise<GLTF> {
  const file = readFileSync(new URL(`../src/assets/models/${name}.glb`, import.meta.url));
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  return new GLTFLoader().parseAsync(bytes, '');
}

/** The bodies and clips. Surfaces are left out: they need an image decoder. */
export async function loadCharacterAssets(): Promise<Assets> {
  const [masc, fem, clipsA, clipsB, real] = await Promise.all(['masc', 'fem', 'clips_a', 'clips_b', 'real_masc'].map(readGlb));
  const mapOf = (...files: GLTF[]) => new Map(files.flatMap((file) => file.animations).map((clip) => [clip.name, clip]));
  const clips = mapOf(clipsA, clipsB);
  const { scene, skinTone } = unpackBody(real);
  const blank = new THREE.Texture();
  return {
    bodies: {
      masc: { scene: masc.scene, clips, realistic: null },
      fem: { scene: fem.scene, clips, realistic: null },
      real_masc: { scene, clips: mapOf(real), realistic: { skin: { map: blank, normalMap: blank, arm: blank }, hair: blank, skinTone } },
    },
    surfaces: {} as Assets['surfaces'],
  };
}
