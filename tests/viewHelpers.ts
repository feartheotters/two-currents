/* Loads the real character models in Node, so view code can be tested without a browser. */

import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clipsFor, unpackBody, type Assets, type BodyAsset, type UnpackedBody } from '../src/view/assets';

Object.assign(globalThis, { self: globalThis });

async function readBody(name: string): Promise<UnpackedBody> {
  const file = readFileSync(new URL(`../src/assets/models/${name}.glb`, import.meta.url));
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  return unpackBody(await new GLTFLoader().parseAsync(bytes, ''));
}

/** The bodies and clips. Surfaces are left out: they need an image decoder. */
export async function loadCharacterAssets(): Promise<Assets> {
  const [masc, fem] = await Promise.all(['masc', 'fem'].map(readBody));
  const blank = new THREE.Texture();
  const maps = { map: blank, normalMap: blank, arm: blank };
  const asset = (body: UnpackedBody): BodyAsset => ({ scene: body.scene, clips: clipsFor(body, masc), young: { ...maps, tone: body.tone }, old: { ...maps, tone: body.oldTone } });
  return { bodies: { masc: asset(masc), fem: asset(fem) }, hair: blank, surfaces: {} as Assets['surfaces'] };
}
