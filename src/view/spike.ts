/* ================================================================== */
/*  Realism spike: a test stage, not part of the game. Shows one       */
/*  generated body beside the current mannequin, both 1.7 m tall on a  */
/*  grid floor, so the two can be judged side by side.                 */
/*                                                                     */
/*  The body files are not in the shipped build. They are fetched from */
/*  /models/bodies when running from the dev server, or read from      */
/*  window.__SPIKE_ASSETS__ in the page made by `npm run build:spike`. */
/* ================================================================== */

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ANIMATIONS } from '../data/animations';
import { findGarment } from '../data/garments';
import { LOVERS } from '../data/residents';
import { bytesOf } from './assets';
import { buildTemplate, createCharacter, dressIn, skinnedMeshes, type Character } from './character';
import { countDrawCalls } from './drawCount';

export type SpikeView = 'front' | 'side' | 'back' | 'face';
export type SpikeDetail = 'full' | 'crowd';

export interface FigureFacts {
  triangles: number;
  bones: number;
  calls: number;
}

export interface SpikeStage {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  facts: { mannequin: FigureFacts; full: FigureFacts; crowd: FigureFacts };
  setView(view: SpikeView): void;
  setWalking(walking: boolean): void;
  setDetail(detail: SpikeDetail): void;
  turn(radians: number): void;
  update(dt: number): void;
  resize(aspect: number): void;
  dispose(): void;
}

declare global {
  interface Window {
    /** Body files as data: URLs, by file name. Only in the spike build. */
    __SPIKE_ASSETS__?: Record<string, string>;
  }
}

/** Both figures stand this tall. */
export const STAGE_HEIGHT = 1.7;
/** Where the generated body's eyes sit between head joint and crown. */
const EYE_LINE = 0.36;
/** Brings the source photograph's skin to the game's own skin tones. */
const SKIN_TINT = '#a58a78';
const OUTFIT = ['cotton_kilt', 'palm_fibre_band', 'muiraquita_half'];

export function spikeAvailable(): boolean {
  return import.meta.env.DEV || window.__SPIKE_ASSETS__ !== undefined;
}

/* ------------------------------ Loading ---------------------------- */

async function loadBody(file: string): Promise<GLTF> {
  const loader = new GLTFLoader();
  // Images inside the file go through <img>, which locked-down viewers allow. The default path uses fetch.
  loader.register((parser) => {
    parser.textureLoader = new THREE.TextureLoader(parser.options.manager);
    return { name: 'plain-image-loading' };
  });
  return loader.parseAsync(await bytesOf(window.__SPIKE_ASSETS__?.[file] ?? `models/bodies/${file}`), '');
}

/* ----------------------------- Materials --------------------------- */

/** Skin: soft sheen at grazing angles, pores and creases in the normal map, oilier and drier patches in roughness. */
function skinMaterial(source: THREE.MeshStandardMaterial): THREE.MeshPhysicalMaterial {
  const arm = source.roughnessMap;
  return new THREE.MeshPhysicalMaterial({
    name: 'skin',
    map: source.map,
    color: SKIN_TINT,
    normalMap: source.normalMap,
    normalScale: new THREE.Vector2(0.5, 0.5),
    roughnessMap: arm,
    roughness: 1,
    metalness: 0,
    // The packed map's red channel is cavity: creases catch less light.
    aoMap: arm,
    aoMapIntensity: 0.9,
    ior: 1.4,
    specularIntensity: 0.75,
    sheen: 0.35,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color('#7a4a38'),
  });
}

function materialFor(source: THREE.MeshStandardMaterial): THREE.Material {
  const name = source.name.split('.')[0];
  if (name === 'skin') return skinMaterial(source);
  if (name === 'eyes') return new THREE.MeshPhysicalMaterial({ name, map: source.map, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 });
  if (name === 'underlayer') return new THREE.MeshPhysicalMaterial({ name, color: source.color, roughness: 0.95, sheen: 0.4, sheenRoughness: 0.8, sheenColor: new THREE.Color('#e8dcc0') });
  // Hair, brows and lashes are cards with cut-out strands.
  const color = name === 'hair' ? '#4a4038' : '#2a211b';
  return new THREE.MeshStandardMaterial({ name, map: source.map, color, roughness: 0.6, alphaTest: name === 'hair' ? 0.4 : 0.25, side: THREE.DoubleSide });
}

/* ------------------------------- Figures --------------------------- */

interface Figure {
  root: THREE.Group;
  facts: FigureFacts;
  update(dt: number): void;
  setWalking(walking: boolean): void;
}

function factsOf(root: THREE.Object3D, bones: number): FigureFacts {
  let triangles = 0;
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh) triangles += (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3;
  });
  return { triangles, bones, calls: countDrawCalls(root).main };
}

/** Dresses a loaded body with the game's own wardrobe and sets it up to walk. */
function bodyFigure(body: GLTF, walk: THREE.AnimationClip): Figure {
  const root = new THREE.Group();
  root.add(body.scene);
  const meshes = skinnedMeshes(body.scene);
  const { skeleton } = meshes[0];
  const nameOf = (mesh: THREE.SkinnedMesh) => (mesh.material as THREE.Material).name.split('.')[0];
  const template = buildTemplate(body.scene, null, EYE_LINE, (mesh) => ['skin', 'underlayer'].includes(nameOf(mesh)));
  meshes.forEach((mesh) => {
    mesh.material = materialFor(mesh.material as THREE.MeshStandardMaterial);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
  });
  const addSkinned = (geometry: THREE.BufferGeometry, material: THREE.Material, castShadow: boolean): THREE.SkinnedMesh => {
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.bind(skeleton, meshes[0].bindMatrix.clone());
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    (meshes[0].parent ?? body.scene).add(mesh);
    return mesh;
  };
  const find = (name: string) => skeleton.bones.find((bone) => bone.name === name);
  for (const id of OUTFIT) {
    const garment = findGarment(id);
    if (garment) dressIn(garment, { template, find, addSkinned });
  }
  root.scale.setScalar(STAGE_HEIGHT / template.metrics.height);
  const mixer = new THREE.AnimationMixer(body.scene);
  const action = mixer.clipAction(walk);
  action.play();
  return {
    root,
    facts: factsOf(root, skeleton.bones.length),
    update: (dt) => mixer.update(dt),
    setWalking: (walking) => {
      action.paused = !walking;
      // Frame 0 is mid-stride. A quarter through, one leg passes the other: the closest this clip has to standing.
      // Walking starts from the top, in step with the mannequin.
      action.time = walking ? 0 : walk.duration * 0.25;
    },
  };
}

function mannequinFigure(): Figure {
  const { look, variant } = LOVERS.kaue;
  const layers = { ...look.layers, torso: null, head: 'palm_fibre_band' };
  const character: Character = createCharacter(variant, { id: 'kaue', appearance: { ...look, layers, scale: 1 } });
  character.root.scale.setScalar(STAGE_HEIGHT / character.metrics.height);
  let bones = 0;
  character.root.traverse((node) => {
    if ((node as THREE.Bone).isBone) bones += 1;
  });
  return {
    root: character.root,
    facts: factsOf(character.root, bones),
    update: (dt) => character.update(dt),
    // At the clip's own pace, so both figures are in step.
    setWalking: (walking) => character.setAnim(walking ? 'walk' : 'idle', ANIMATIONS.walk.pace),
  };
}

/* -------------------------------- Stage ---------------------------- */

function lightStage(scene: THREE.Scene, renderer: THREE.WebGLRenderer): THREE.Texture {
  const generator = new THREE.PMREMGenerator(renderer);
  const environment = generator.fromScene(new RoomEnvironment(), 0.04).texture;
  generator.dispose();
  scene.environment = environment;
  scene.environmentIntensity = 0.42;
  scene.background = new THREE.Color('#3b3a38');
  const key = new THREE.DirectionalLight('#fff0dc', 2.6);
  key.position.set(2.2, 3.4, 3);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -2, right: 2, top: 2.2, bottom: -1, near: 0.5, far: 9 });
  key.shadow.normalBias = 0.012;
  key.shadow.bias = -0.0003;
  const rim = new THREE.DirectionalLight('#bcd4ff', 1.6);
  rim.position.set(-2.6, 2.6, -2.8);
  scene.add(key, rim);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 12).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#57534e', roughness: 0.95 }));
  floor.receiveShadow = true;
  const grid = new THREE.GridHelper(12, 24, '#a8a29e', '#78716c');
  grid.position.y = 0.002;
  scene.add(floor, grid);
  return environment;
}

/** turn: facing. aim: height looked at. gap: each figure's distance from the middle. tall: metres of height in view. */
const VIEWS: Record<SpikeView, { turn: number; aim: number; gap: number; tall: number }> = {
  front: { turn: 0.35, aim: 0.88, gap: 0.6, tall: 2.05 },
  side: { turn: Math.PI / 2, aim: 0.88, gap: 0.6, tall: 2.05 },
  back: { turn: Math.PI, aim: 0.88, gap: 0.6, tall: 2.05 },
  face: { turn: 0.25, aim: 1.49, gap: 0.27, tall: 0.62 },
};

export async function createSpikeStage(renderer: THREE.WebGLRenderer): Promise<SpikeStage> {
  const [body, lod, clip] = await Promise.all(['spike_male.glb', 'spike_male_lod1.glb', 'spike_male_walk.glb'].map(loadBody));
  const walk = clip.animations[0];
  const scene = new THREE.Scene();
  const environment = lightStage(scene, renderer);
  const mannequin = mannequinFigure();
  const figures: Record<SpikeDetail, Figure> = { full: bodyFigure(body, walk), crowd: bodyFigure(lod, walk) };
  figures.crowd.root.visible = false;
  scene.add(mannequin.root, figures.full.root, figures.crowd.root);
  const everyone = [mannequin, figures.full, figures.crowd];

  const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 40);
  let view: SpikeView = 'front';
  let aspect = 1;
  const frame = (): void => {
    const { aim, tall } = VIEWS[view];
    // Stand closer together on a phone held upright, so both figures are bigger.
    const gap = VIEWS[view].gap * (aspect < 0.8 && view !== 'face' ? 0.7 : 1);
    mannequin.root.position.x = -gap;
    figures.full.root.position.x = gap;
    figures.crowd.root.position.x = gap;
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    camera.aspect = aspect;
    camera.position.set(0, aim + (view === 'face' ? 0.02 : 0.25), Math.max(tall / 2 / half, (gap * 1.75) / (half * aspect)));
    camera.lookAt(0, aim, 0);
    camera.updateProjectionMatrix();
  };
  const stage: SpikeStage = {
    scene,
    camera,
    facts: { mannequin: mannequin.facts, full: figures.full.facts, crowd: figures.crowd.facts },
    setView(next) {
      view = next;
      everyone.forEach((figure) => (figure.root.rotation.y = VIEWS[next].turn));
      frame();
    },
    setWalking: (walking) => everyone.forEach((figure) => figure.setWalking(walking)),
    setDetail(detail) {
      figures.full.root.visible = detail === 'full';
      figures.crowd.root.visible = detail === 'crowd';
    },
    turn: (radians) => everyone.forEach((figure) => (figure.root.rotation.y += radians)),
    update: (dt) => everyone.forEach((figure) => figure.update(dt)),
    resize(next) {
      aspect = next;
      frame();
    },
    dispose() {
      environment.dispose();
      scene.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (mesh.isMesh && node.parent !== mannequin.root) (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((material) => material.dispose());
      });
    },
  };
  stage.setView('front');
  stage.setWalking(true);
  return stage;
}
