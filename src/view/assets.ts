/* ================================================================== */
/*  Asset loading. Every model and texture is imported by the bundler  */
/*  and inlined into the build, so nothing is fetched at runtime.      */
/* ================================================================== */

import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import clipsAUrl from '../assets/models/clips_a.glb?url';
import clipsBUrl from '../assets/models/clips_b.glb?url';
import femUrl from '../assets/models/fem.glb?url';
import mascUrl from '../assets/models/masc.glb?url';
import type { Variant } from '../sim/types';

const TEXTURE_FILES = import.meta.glob<string>('../assets/tex/*.webp', { eager: true, import: 'default' });

export type SurfaceName = 'earth' | 'forest' | 'mud' | 'thatch' | 'bark' | 'planks';

/** One PBR texture set: colour, normal, and a packed AO / roughness / metalness map. */
export interface Surface {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  /** R = ambient occlusion, G = roughness, B = metalness. */
  arm: THREE.Texture;
}

export interface Assets {
  bodies: Record<Variant, GLTF>;
  clips: Map<string, THREE.AnimationClip>;
  surfaces: Record<SurfaceName, Surface>;
}

/* ------------------------------ Models ----------------------------- */

/**
 * The bytes behind an asset URL. In the shipped build every asset is a data: URL, and it is
 * decoded here rather than fetched: sandboxed previews block fetch(), even for data: URLs.
 */
export async function bytesOf(url: string): Promise<ArrayBuffer> {
  const marker = ';base64,';
  const at = url.indexOf(marker);
  if (!url.startsWith('data:') || at < 0) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not load ${url} (${response.status})`);
    return response.arrayBuffer();
  }
  const text = atob(url.slice(at + marker.length));
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i);
  return bytes.buffer;
}

async function loadGlb(loader: GLTFLoader, url: string): Promise<GLTF> {
  return loader.parseAsync(await bytesOf(url), '');
}

/* ----------------------------- Textures ---------------------------- */

function textureUrl(name: string): string {
  const entry = Object.entries(TEXTURE_FILES).find(([path]) => path.endsWith(`/${name}.webp`));
  if (!entry) throw new Error(`Missing texture: ${name}`);
  return entry[1];
}

async function loadTexture(loader: THREE.TextureLoader, name: string, colour: boolean, anisotropy: number): Promise<THREE.Texture> {
  const texture = await loader.loadAsync(textureUrl(name));
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = anisotropy;
  texture.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return texture;
}

async function loadSurface(loader: THREE.TextureLoader, name: SurfaceName, anisotropy: number): Promise<Surface> {
  const [map, normalMap, arm] = await Promise.all([
    loadTexture(loader, `${name}_albedo`, true, anisotropy),
    loadTexture(loader, `${name}_normal`, false, anisotropy),
    loadTexture(loader, `${name}_arm`, false, anisotropy),
  ]);
  return { map, normalMap, arm };
}

/** A standard material from a surface set, with its AO, roughness and metalness maps wired. */
export function surfaceMaterial(surface: Surface, options: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: surface.map,
    normalMap: surface.normalMap,
    aoMap: surface.arm,
    roughnessMap: surface.arm,
    metalnessMap: surface.arm,
    roughness: 1,
    metalness: 1,
    ...options,
  });
}

/* ------------------------------- Load ------------------------------ */

export async function loadAssets(anisotropy: number): Promise<Assets> {
  const gltf = new GLTFLoader();
  const textures = new THREE.TextureLoader();
  const names: SurfaceName[] = ['earth', 'forest', 'mud', 'thatch', 'bark', 'planks'];
  const [masc, fem, clipsA, clipsB, ...surfaces] = await Promise.all([
    loadGlb(gltf, mascUrl),
    loadGlb(gltf, femUrl),
    loadGlb(gltf, clipsAUrl),
    loadGlb(gltf, clipsBUrl),
    ...names.map((name) => loadSurface(textures, name, anisotropy)),
  ]);
  const clips = new Map<string, THREE.AnimationClip>();
  [...clipsA.animations, ...clipsB.animations].forEach((clip) => clips.set(clip.name, clip));
  const bySurface = Object.fromEntries(names.map((name, index) => [name, surfaces[index]])) as Record<SurfaceName, Surface>;
  return { bodies: { masc, fem }, clips, surfaces: bySurface };
}
