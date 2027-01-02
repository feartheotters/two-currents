/* ================================================================== */
/*  Asset loading. Every model and texture is imported by the bundler. */
/*  The web build serves them as separate files from the same host.    */
/*  The single-file build has them inside the page as data: URLs.      */
/* ================================================================== */

import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import animalsUrl from '../assets/models/animals.glb?url';
import scansUrl from '../assets/models/scans.glb?url';
import steedsUrl from '../assets/models/steeds.glb?url';
import femUrl from '../assets/models/fem.glb?url';
import mascUrl from '../assets/models/masc.glb?url';
import type { Variant } from '../sim/types';
import { BREASTSTROKE, makeBreaststroke } from './breaststroke';
import { bytesOf, withRetry } from './bytes';
import type { PackedPictures } from './packed';
import { fitClips, type ClipFit } from './sharedClips';

const TEXTURE_FILES = import.meta.glob<string>(['../assets/tex/*.webp', '../assets/bodies/*.webp'], { eager: true, import: 'default' });

export type SurfaceName = 'earth' | 'forest' | 'mud' | 'thatch' | 'bark' | 'cane' | 'mat' | 'timber';

/** One PBR texture set: colour, normal, and a packed AO / roughness / metalness map. */
export interface Surface {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  /** R = ambient occlusion, G = roughness, B = metalness. */
  arm: THREE.Texture;
}

/** Smaller things: colour and normal only. `fringe` also has a cut-out, as the net does. */
export type PlainName = 'weave' | 'cloth' | 'clay' | 'floor' | 'ash' | 'rock' | 'rope' | 'fringe' | 'trunk' | 'palm';

export interface PlainSurface {
  map: THREE.Texture;
  normalMap: THREE.Texture;
}

/** One skin for a body. */
export interface SkinMaps {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  /** R = cavity, G = roughness, B = how much of this point is skin. */
  arm: THREE.Texture;
  /** The skin's average colour, linear. A person's own tone is reached by dividing by it. */
  tone: THREE.Color;
}

export interface BodyAsset {
  scene: THREE.Object3D;
  clips: Map<string, THREE.AnimationClip>;
  young: SkinMaps;
  old: SkinMaps;
}

/** Skinned models that share one pair of pictures. */
export interface AnimalPack {
  models: THREE.Object3D;
  map: THREE.Texture;
  data: THREE.Texture;
}

export interface Assets {
  bodies: Record<Variant, BodyAsset>;
  /** Every hairstyle, brow and lash, for both bodies. Grey, so a person's colour can tint it. */
  hair: THREE.Texture;
  /** A face of one's own, for those who have one: the front of the head, laid over the body's skin (tools/fit_face.py). */
  faces: Record<string, THREE.Texture>;
  surfaces: Record<SurfaceName, Surface>;
  plain: Record<PlainName, PlainSurface>;
  /** Cut-outs: white is solid. */
  fringeAlpha: THREE.Texture;
  netAlpha: THREE.Texture;
  /** Painted skins for pots, one per row, rim at the top. */
  pottery: THREE.Texture;
  /** Leaves, fronds and plants in 4 x 4 cells. `data` is R = normal x, G = cut-out, B = normal y. */
  foliage: { map: THREE.Texture; data: THREE.Texture };
  /** Scanned plants and dead wood for the forest floor, by name, and their sheet. `data` is as for `foliage`. */
  scans: { shapes: Map<string, THREE.BufferGeometry>; map: THREE.Texture; data: THREE.Texture };
  /** One skinned model for each kind of animal, by name, and the two pictures they share. */
  animals: AnimalPack;
  /** The tapir and the giant eagle, on a sheet of their own. */
  steeds: AnimalPack;
  /** The upper half of a sky. R = brightness, G = cover. */
  clouds: THREE.Texture;
  /** The film of a burning fire, laid out frame by frame: how bright it is, and nothing else. */
  flames: THREE.Texture;
}

/* ------------------------------ Models ----------------------------- */

async function loadGlb(loader: GLTFLoader, url: string): Promise<GLTF> {
  return loader.parseAsync(await bytesOf(url), '');
}

/* ----------------------------- Textures ---------------------------- */

function textureUrl(name: string): string {
  const entry = Object.entries(TEXTURE_FILES).find(([path]) => path.endsWith(`/${name}.webp`));
  if (!entry) throw new Error(`Missing texture: ${name}`);
  return entry[1];
}

/** Loads one picture. `colour` is false for directions and amounts. */
type LoadPicture = (name: string, colour: boolean) => Promise<THREE.Texture>;

function pictureLoader(anisotropy: number, packed: PackedPictures | null): LoadPicture {
  const loader = new THREE.TextureLoader();
  const plain = (name: string): Promise<THREE.Texture> => {
    const url = textureUrl(name);
    return withRetry(() =>
      loader.loadAsync(url).catch(() => {
        throw new Error(`Could not load the picture ${name}`);
      }),
    );
  };
  return async (name, colour) => {
    const texture = (await packed?.load(name)) ?? (await plain(name));
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = anisotropy;
    texture.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return texture;
  };
}

async function loadSurface(load: LoadPicture, name: SurfaceName): Promise<Surface> {
  const [map, normalMap, arm] = await Promise.all([load(`${name}_albedo`, true), load(`${name}_normal`, false), load(`${name}_arm`, false)]);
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

/** What scripts/packBodies.mjs writes on a body's rig. */
interface PackedExtras {
  positionRange?: number;
  faceStep?: number;
  skinTone?: [number, number, number];
  oldSkinTone?: [number, number, number];
  clipTurns?: ClipFit['turns'];
  clipTravel?: number;
}

export interface UnpackedBody {
  scene: THREE.Object3D;
  clips: Map<string, THREE.AnimationClip>;
  tone: THREE.Color;
  oldTone: THREE.Color;
  /** Set on a body that plays another body's clips. */
  fit: ClipFit | null;
}

function inMetres(packed: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, range: number): THREE.BufferAttribute {
  const metres = new Float32Array(packed.count * 3);
  for (let i = 0; i < packed.count; i += 1) {
    metres[i * 3] = packed.getX(i) * range;
    metres[i * 3 + 1] = packed.getY(i) * range;
    metres[i * 3 + 2] = packed.getZ(i) * range;
  }
  return new THREE.BufferAttribute(metres, 3);
}

/** Puts a packed body's 16-bit positions and 8-bit face shapes back into metres. Everything that reads a body expects metres. */
export function unpackBody(gltf: GLTF): UnpackedBody {
  const extras: PackedExtras = {};
  gltf.scene.traverse((node) => Object.assign(extras, (node.userData as PackedExtras).positionRange ? node.userData : {}));
  const { positionRange = 1, faceStep = 1, skinTone = [1, 1, 1], oldSkinTone = [1, 1, 1], clipTurns, clipTravel = 1 } = extras;
  gltf.scene.traverse((node) => {
    const mesh = node as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const { geometry } = mesh;
    geometry.setAttribute('position', inMetres(geometry.attributes.position, positionRange));
    const faces = geometry.morphAttributes.position;
    if (!faces) return;
    geometry.morphAttributes.position = faces.map((face, i) => {
      const moved = inMetres(face, faceStep);
      moved.name = Object.entries(mesh.morphTargetDictionary ?? {}).find(([, at]) => at === i)?.[0] ?? '';
      return moved;
    });
  });
  const clips = new Map(gltf.animations.map((clip) => [clip.name, clip]));
  if (clips.size > 0) clips.set(BREASTSTROKE, makeBreaststroke(gltf.scene, clips));
  return {
    scene: gltf.scene,
    clips,
    tone: new THREE.Color().setRGB(...skinTone),
    oldTone: new THREE.Color().setRGB(...oldSkinTone),
    fit: clipTurns ? { turns: clipTurns, travel: clipTravel } : null,
  };
}

/** The clips a body plays: its own, or another body's fitted to its skeleton. */
export function clipsFor(body: UnpackedBody, owner: UnpackedBody): Map<string, THREE.AnimationClip> {
  return body.fit ? fitClips(owner.clips, body.fit, body.scene) : body.clips;
}

/** The scans, in metres, by the names scripts/packScans.mjs gave them. */
export function unpackScans(gltf: GLTF): Map<string, THREE.BufferGeometry> {
  const shapes = new Map<string, THREE.BufferGeometry>();
  gltf.scene.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const { position, normal, uv } = mesh.geometry.attributes;
    const shape = new THREE.BufferGeometry().setIndex(mesh.geometry.index).setAttribute('normal', normal).setAttribute('uv', uv);
    shape.setAttribute('position', inMetres(position as THREE.BufferAttribute, mesh.scale.x));
    // The leaf material multiplies by these.
    shape.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(position.count * 3).fill(255), 3, true));
    shapes.set(mesh.name, shape);
  });
  return shapes;
}

/** A picture at half its size: a quarter of the graphics memory. */
function halved(texture: THREE.Texture): THREE.Texture {
  const image = texture.image as HTMLImageElement;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [image.width / 2, image.height / 2];
  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
  texture.image = canvas;
  texture.needsUpdate = true;
  return texture;
}

/* ------------------------------- Load ------------------------------ */

/** How sharp every picture stays at a slant. A picture already on the graphics card is sent to it again. */
export function setAnisotropy(assets: Assets, value: number): void {
  const walk = (part: unknown): void => {
    if (part instanceof THREE.Texture) {
      if (part.anisotropy === value) return;
      part.anisotropy = value;
      part.needsUpdate = true;
    } else if (typeof part === 'object' && part !== null && !(part instanceof THREE.Object3D) && !(part instanceof Map)) Object.values(part).forEach(walk);
  };
  walk(assets);
}

/**
 * Loads everything. With `packed`, pictures that have a packed copy use it, and take far less graphics memory.
 * `onProgress` hears the share done so far, 0 to 1.
 */
export async function loadAssets(anisotropy: number, packed: PackedPictures | null, onProgress: (share: number) => void = () => undefined): Promise<Assets> {
  let done = 0;
  let asked = 0;
  const counted = async <T>(load: Promise<T>): Promise<T> => {
    asked += 1;
    const loaded = await load;
    done += 1;
    onProgress(done / asked);
    return loaded;
  };
  const gltf = new GLTFLoader();
  const load = pictureLoader(anisotropy, packed);
  const names: SurfaceName[] = ['earth', 'forest', 'mud', 'thatch', 'bark', 'cane', 'mat', 'timber'];
  const plainNames: PlainName[] = ['weave', 'cloth', 'clay', 'floor', 'ash', 'rock', 'rope', 'fringe', 'trunk', 'palm'];
  const picture = (name: string, colour: boolean) => counted(load(name, colour));
  const flat = async (name: string, colour: boolean): Promise<THREE.Texture> => {
    const texture = await counted(load(name, colour));
    texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.flipY = false; // glTF texture coordinates start at the top. A packed copy is stored that way.
    return texture;
  };
  const skins = async (variant: Variant) => {
    const [map, normalMap, arm, oldMap, oldNormal] = await Promise.all([flat(`${variant}_albedo`, true), flat(`${variant}_normal`, false), flat(`${variant}_arm`, false), flat(`${variant}_old_albedo`, true), flat(`${variant}_old_normal`, false)]);
    return { young: { map, normalMap, arm }, old: { map: oldMap, normalMap: oldNormal, arm } };
  };
  const small = Promise.all([
    Promise.all(
      plainNames.map(async (name) => {
        const [map, normalMap] = await Promise.all([picture(`${name}_albedo`, true), picture(`${name}_normal`, false)]);
        return [name, { map, normalMap }] as const;
      }),
    ),
    picture('fringe_alpha', false),
    picture('net_alpha', false),
    picture('pottery_albedo', true),
    picture('foliage_albedo', true),
    picture('foliage_data', false),
    picture('clouds', false),
    picture('flames', false),
  ]);
  const [scans, animals, steeds, masc, fem, mascSkins, femSkins, hair, yara, kaue, yacy, ...surfaces] = await Promise.all([
    Promise.all([counted(loadGlb(gltf, scansUrl)), flat('scans_albedo', true), flat('scans_data', false)]),
    Promise.all([counted(loadGlb(gltf, animalsUrl)), flat('animals_albedo', true), flat('animals_data', false)]),
    Promise.all([counted(loadGlb(gltf, steedsUrl)), flat('steeds_albedo', true), flat('steeds_data', false)]),
    counted(loadGlb(gltf, mascUrl)).then(unpackBody),
    counted(loadGlb(gltf, femUrl)).then(unpackBody),
    skins('masc'),
    skins('fem'),
    flat('hair', true),
    flat('yara_face', true),
    flat('kaue_face', true),
    flat('yacy_face', true),
    ...names.map((name) => counted(loadSurface(load, name))),
  ]);
  const asset = (body: UnpackedBody, { young, old }: Awaited<ReturnType<typeof skins>>): BodyAsset => ({
    scene: body.scene,
    clips: clipsFor(body, masc),
    young: { ...young, tone: body.tone },
    old: { ...old, tone: body.oldTone },
  });
  const bySurface = Object.fromEntries(names.map((name, index) => [name, surfaces[index]])) as Record<SurfaceName, Surface>;
  const [plain, fringeAlpha, netAlpha, pottery, leaves, leafData, clouds, flames] = await small;
  // Smaller copies would run one frame into the next.
  flames.generateMipmaps = false;
  flames.minFilter = THREE.LinearFilter;
  flames.format = THREE.RedFormat;
  flames.needsUpdate = true;
  // It wraps round the horizon, where shrunken copies would leave a seam.
  // The sky always reads the sharpest version, and the river a soft one (CLOUD_BLUR in sky.ts).
  clouds.generateMipmaps = true;
  clouds.minFilter = THREE.LinearMipmapLinearFilter;
  clouds.wrapT = THREE.ClampToEdgeWrapping;
  clouds.needsUpdate = true;
  return {
    bodies: { masc: asset(masc, mascSkins), fem: asset(fem, femSkins) },
    hair,
    faces: { yara, kaue, yacy },
    surfaces: bySurface,
    plain: Object.fromEntries(plain) as Record<PlainName, PlainSurface>,
    fringeAlpha,
    netAlpha,
    pottery,
    foliage: { map: leaves, data: leafData },
    scans: { shapes: unpackScans(scans[0]), map: packed ? halved(scans[1]) : scans[1], data: scans[2] },
    animals: { models: animals[0].scene, map: animals[1], data: animals[2] },
    steeds: { models: steeds[0].scene, map: steeds[1], data: steeds[2] },
    clouds,
    flames,
  };
}
