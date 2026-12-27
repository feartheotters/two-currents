/* ================================================================== */
/*  Asset loading. Every model and texture is imported by the bundler  */
/*  and inlined into the build, so nothing is fetched at runtime.      */
/* ================================================================== */

import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import realMascUrl from '../assets/models/real_masc.glb?url';
import clipsAUrl from '../assets/models/clips_a.glb?url';
import clipsBUrl from '../assets/models/clips_b.glb?url';
import femUrl from '../assets/models/fem.glb?url';
import mascUrl from '../assets/models/masc.glb?url';
import type { BodyId } from '../data/bodies';

const TEXTURE_FILES = import.meta.glob<string>(['../assets/tex/*.webp', '../assets/bodies/*.webp'], { eager: true, import: 'default' });

export type SurfaceName = 'earth' | 'forest' | 'mud' | 'thatch' | 'bark' | 'planks';

/** One PBR texture set: colour, normal, and a packed AO / roughness / metalness map. */
export interface Surface {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  /** R = ambient occlusion, G = roughness, B = metalness. */
  arm: THREE.Texture;
}

/** What a realistic body has beyond a rig: photographic textures, and a lighter version for the distance. */
export interface RealisticParts {
  skin: { map: THREE.Texture; normalMap: THREE.Texture; arm: THREE.Texture };
  hair: THREE.Texture;
  /** The skin texture's average colour, linear. A person's own tone is reached by dividing by it. */
  skinTone: THREE.Color;
}

export interface BodyAsset {
  scene: THREE.Object3D;
  /** Clips made for this body's own skeleton. The two mannequins share one set. */
  clips: Map<string, THREE.AnimationClip>;
  realistic: RealisticParts | null;
}

export interface Assets {
  bodies: Record<BodyId, BodyAsset>;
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

/* ------------------------------- Bodies ---------------------------- */

function clipMap(...files: GLTF[]): Map<string, THREE.AnimationClip> {
  return new Map(files.flatMap((file) => file.animations).map((clip) => [clip.name, clip]));
}

/** Puts a packed body's 16-bit positions back into metres. Everything that reads a body expects metres. */
export function unpackBody(gltf: GLTF): { scene: THREE.Object3D; skinTone: THREE.Color } {
  let range = 1;
  const skinTone = new THREE.Color(1, 1, 1);
  gltf.scene.traverse((node) => {
    const extras = node.userData as { positionRange?: number; skinTone?: [number, number, number] };
    if (extras.positionRange) range = extras.positionRange;
    if (extras.skinTone) skinTone.setRGB(...extras.skinTone);
  });
  gltf.scene.traverse((node) => {
    const mesh = node as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const packed = mesh.geometry.attributes.position as THREE.BufferAttribute;
    const metres = new Float32Array(packed.count * 3);
    for (let i = 0; i < packed.count; i += 1) {
      metres[i * 3] = packed.getX(i) * range;
      metres[i * 3 + 1] = packed.getY(i) * range;
      metres[i * 3 + 2] = packed.getZ(i) * range;
    }
    mesh.geometry.setAttribute('position', new THREE.BufferAttribute(metres, 3));
  });
  return { scene: gltf.scene, skinTone };
}

async function loadRealistic(gltf: GLTFLoader, textures: THREE.TextureLoader, name: string, url: string, anisotropy: number): Promise<BodyAsset> {
  const flat = async (part: string, colour: boolean): Promise<THREE.Texture> => {
    const texture = await loadTexture(textures, `${name}_${part}`, colour, anisotropy);
    texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.flipY = false; // glTF texture coordinates start at the top
    return texture;
  };
  const [file, map, normalMap, arm, hair] = await Promise.all([loadGlb(gltf, url), flat('albedo', true), flat('normal', false), flat('arm', false), flat('hair', true)]);
  const { scene, skinTone } = unpackBody(file);
  return { scene, clips: clipMap(file), realistic: { skin: { map, normalMap, arm }, hair, skinTone } };
}

/* ------------------------------- Load ------------------------------ */

export async function loadAssets(anisotropy: number): Promise<Assets> {
  const gltf = new GLTFLoader();
  const textures = new THREE.TextureLoader();
  const names: SurfaceName[] = ['earth', 'forest', 'mud', 'thatch', 'bark', 'planks'];
  const [realMasc, masc, fem, clipsA, clipsB, ...surfaces] = await Promise.all([
    loadRealistic(gltf, textures, 'real_masc', realMascUrl, anisotropy),
    loadGlb(gltf, mascUrl),
    loadGlb(gltf, femUrl),
    loadGlb(gltf, clipsAUrl),
    loadGlb(gltf, clipsBUrl),
    ...names.map((name) => loadSurface(textures, name, anisotropy)),
  ]);
  const clips = clipMap(clipsA, clipsB);
  const bySurface = Object.fromEntries(names.map((name, index) => [name, surfaces[index]])) as Record<SurfaceName, Surface>;
  return {
    bodies: { masc: { scene: masc.scene, clips, realistic: null }, fem: { scene: fem.scene, clips, realistic: null }, real_masc: realMasc },
    surfaces: bySurface,
  };
}
