/* ================================================================== */
/*  The 3D view. Owns the renderer, scene and camera, builds the       */
/*  world's meshes from the sim's layout, and draws the sim's state    */
/*  each frame. It never changes simulation state.                     */
/* ================================================================== */

import * as THREE from 'three';
import { buildingAt } from '../sim/layout';
import { standingHeight } from '../sim/state';
import { groundHeight } from '../sim/terrain';
import type { GameState } from '../sim/types';
import { loadAssets, setAnisotropy, type Assets } from './assets';
import { CameraRig } from './cameraRig';
import { initCharacterFactory } from './character';
import { CharacterLayer } from './characters';
import { Splashes } from './splash';
import { dotsPerPixel, QUALITY, type Quality, type QualityLevel } from './quality';
import { isRaining } from '../sim/surprises';
import { createSky, type Sky } from './sky';
import { setStoneQuality } from './stone';
import { createTerrain, skyTone, type Terrain } from './terrainMesh';
import { ContactShadows } from './contact';
import { createRoomLight } from './roomLight';
import { createCanopy } from './canopy';
import { hazeAt, updateAir } from './air';
import { createSkyLight } from './skyLight';
import { createWater, type Water } from './waterMesh';
import { createSettlements, type Settlements } from './buildings';
import { createFlora, type Flora } from './flora';
import { createFauna, type Fauna } from './fauna';
import { createFinds } from './finds';
import { CacaoPods } from './pods';
import { Drops } from './drops';
import { Shots } from './shots';
import { createFish, type Fish } from './fish';
import { createWonders } from './wonders';
import { adjust, exposureFor } from './eye';
import { MirroredWorld } from './mirror';
import { SeeThrough } from './seeThrough';
import { WaveField } from './waveField';
import { newFrame } from './roll';
import { seenFrom } from './seam';
import { wetLevel } from './wet';
import { gpuName } from './gpu';

export interface View {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  rig: CameraRig;
  sky: Sky;
  water: Water;
  terrain: Terrain;
  characters: CharacterLayer;
  settlements: Settlements;
  flora: Flora;
  fauna: Fauna;
  fish: Fish;
  assets: Assets;
  readonly quality: QualityLevel;
  /** Changes the graphics setting at once, in the running world. */
  setQuality(level: QualityLevel): void;
  /** Draws one frame of the given state. The caller has already placed the camera. */
  render(state: GameState, dt: number, time: number): void;
  /** A camp fire for a staged scene, and its light on the water. Null puts it out. */
  camp(at: { x: number; z: number; power: number } | null): void;
  /** The next frame is a straight cut to somewhere else: eyes do not take time to adjust. */
  cut(): void;
  resize(): void;
  /** Draws this share of the dots along each side that the setting asks for. Above 1 is only for measuring. */
  setSharpness(share: number): void;
}

function createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = exposureFor({ open: 1, daylight: 1, towardSun: 0 });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  return renderer;
}

export async function createView(canvas: HTMLCanvasElement, pick: (gpu: string) => QualityLevel, onProgress?: (share: number) => void): Promise<View> {
  const renderer = createRenderer(canvas);
  let quality: Quality = QUALITY[pick(gpuName(renderer.getContext()))];
  const anisotropy = () => Math.min(quality.anisotropy, renderer.capabilities.getMaxAnisotropy());
  // The single file has no packed pictures: they would only make it bigger. Its mode is known at build time, so they are left out.
  const packed = quality.packed && import.meta.env.MODE !== 'single' ? await import('./packed').then(({ openPacked }) => openPacked(renderer)).catch(() => null) : null;
  const assets = await loadAssets(anisotropy(), packed, onProgress);
  packed?.dispose();
  initCharacterFactory(assets);

  const scene = new THREE.Scene();
  // It never moves. Left on, this makes three.js work out the place of everything in it on every frame, moved or not.
  scene.matrixAutoUpdate = false;
  const rig = new CameraRig(window.innerWidth / window.innerHeight);
  const sky = createSky(scene, assets.clouds);
  const skyLight = createSkyLight(scene, renderer, sky);
  const roomLight = createRoomLight();
  const canopy = createCanopy();
  let contact: ContactShadows | null = null;
  let mirrored: MirroredWorld | null = null;
  let seeThrough: SeeThrough | null = null;
  const water = createWater(sky);
  const waves = new WaveField(renderer, water.land.map, water.land.span);
  water.setWaves(waves.uniforms);
  const terrain = createTerrain(assets);
  scene.add(...terrain.meshes, water.mesh);
  const settlements = createSettlements(scene, assets);
  const flora = createFlora(scene, assets, renderer);
  const fauna = createFauna(scene, assets, flora.forest);
  fauna.ripples.waves = waves;
  const fish = createFish(scene, sky, fauna.ripples, (x, y, z) => {
    if (fauna.calls.length < 32) fauna.calls.push({ voice: 'boto_dive', x, y, z });
  });
  const finds = createFinds(scene, settlements.materials, settlements.pieces);
  const pods = new CacaoPods(scene);
  const drops = new Drops(scene, settlements.materials);
  const wonders = createWonders(scene);
  /** The water and the time as this frame draws them, for the rings a swimmer leaves. */
  let [level, now] = [0, 0];
  const splashes = new Splashes(scene);
  const characters = new CharacterLayer(scene, (moment, x, z) => {
    fauna.ripples.add(x, z, now, { surface: 0.8, kick: 1.3, dip: 0.7, lift: 0.5, plunge: 1.9, dive: 1.6 }[moment], { surface: 2.2, kick: 2.2, dip: 1.7, lift: 1.7, plunge: 3.2, dive: 3 }[moment]);
    if (moment === 'plunge' || moment === 'dive') {
      splashes.add(x, level, z, now, moment === 'dive' ? 0.85 : 1.2);
      // What was thrown up comes down again, each drop with a small ring of its own.
      for (let i = 0; i < 14; i += 1) {
        const [turn, out] = [Math.random() * Math.PI * 2, 0.35 + Math.random() * 1.1];
        waves.drop(x + Math.sin(turn) * out, z + Math.cos(turn) * out, 0.25 + Math.random() * 0.4, 0.35 + Math.random() * 0.6);
      }
    }
    if ((moment === 'kick' || moment === 'dip') && fauna.calls.length < 32) fauna.calls.push({ voice: 'paddle', x, y: level, z });
  }, settlements.materials, settlements.pieces, settlements.boat, fauna.steed);
  const shots = new Shots(scene);

  let jump = false;
  let overcast = 0;
  let sharpness = 1;
  const ahead = new THREE.Vector3();
  let fire: { spot: THREE.Vector3; power: number } | null = null;
  const view: View = {
    renderer,
    scene,
    rig,
    sky,
    water,
    terrain,
    characters,
    settlements,
    flora,
    fauna,
    fish,
    assets,
    get quality() {
      return quality.level;
    },
    setQuality(level) {
      quality = QUALITY[level];
      setAnisotropy(assets, anisotropy());
      setStoneQuality(quality);
      for (const part of [sky, skyLight, canopy, water, waves, settlements, flora, fauna, characters]) part.setQuality(quality);
      contact?.dispose();
      contact = quality.contact && new ContactShadows(renderer, quality.contact, quality.shafts);
      mirrored?.dispose();
      mirrored = quality.mirrored && new MirroredWorld(renderer, quality.mirrored.size);
      if (!mirrored) water.mirrorWorld(null);
      seeThrough?.dispose();
      seeThrough = quality.seeThrough ? new SeeThrough(renderer, water) : null;
      if (!seeThrough) water.seeThrough(null);
      view.resize();
    },
    render(whole, dt, time) {
      const state = seenFrom(whole, rig.focus);
      newFrame();
      terrain.update(rig.camera.position);
      canopy.follow(rig.camera.position);
      const hour = state.clock.hours % 24;
      const raining = isRaining(state) ? 1 : 0;
      // The sky closes in some seconds and takes longer to open.
      overcast = jump ? raining : overcast + (raining - overcast) * (1 - Math.exp(-dt / (raining ? 3 : 9)));
      sky.update(state.clock.hours, rig.focus, renderer.toneMappingExposure, overcast);
      const { x, y, z } = rig.camera.position;
      (scene.fog as THREE.FogExp2).density = hazeAt(y - Math.max(groundHeight(x, z), state.world.waterLevel), quality.farTrees);
      updateAir(sky, state.clock.hours, state.world.waterLevel, renderer.toneMappingExposure);
      canopy.update(sky.daylight);
      water.update(state.world.waterLevel, time, rig.camera.position);
      wetLevel.value = state.world.waterLevel;
      skyTone.value.copy(sky.uniforms.horizon.value as THREE.Color);
      settlements.update(state, rig.camera, time);
      finds.update(state, time);
      pods.update(state, rig.camera.position);
      drops.update(state, rig.camera.position);
      wonders.update(state, time, rig.camera);
      rig.camera.getWorldDirection(ahead);
      const forest = canopy.thickness(rig.focus);
      const open = roomLight.openness(rig.focus, ahead);
      characters.light = open * sky.daylight * (1 - 0.35 * forest);
      const exposure = exposureFor({ open, forest, daylight: sky.daylight, towardSun: ahead.dot(sky.sunAt) * (1 - overcast) });
      const cut = jump;
      renderer.toneMappingExposure = jump ? exposure : adjust(renderer.toneMappingExposure, exposure, dt);
      jump = false;
      flora.update(rig.camera, rig.focus, state.world.waterLevel, time, Object.values(state.agents).map(({ body }) => body));
      fish.update(state, time, dt, rig.camera.position);
      fauna.update(state, time, hour, rig.camera.position);
      [level, now] = [state.world.waterLevel, time];
      characters.update(state, rig.camera, dt);
      // After everyone is in place, for some of them carry a light.
      const own = state.playerChar ? state.agents[state.playerChar].body : null;
      settlements.fires.update(state, rig.camera, sky.daylight, time, own !== null && buildingAt(own.x, own.z, own.y) !== null, characters.torches);
      const { lights } = settlements.fires;
      const [brightest] = [...lights].sort((a, b) => b.intensity - a.intensity);
      water.mirrorFire(fire?.spot ?? brightest.position, fire ? fire.power * (1 - sky.daylight) : Math.min(1, brightest.intensity / 16));
      splashes.update(time);
      fauna.settle((id) => characters.shoulderOf(id));
      settlements.pieces.update(state, rig.camera.position);
      shots.update(state);
      skyLight.update(state.clock.hours, time, dt, settlements.indoors);
      roomLight.update(rig.camera.position, sky, lights);
      waves.update(state, state.world.waterLevel, sky.sunDir, rig.focus, dt);
      // Nothing moves between the river's picture of the world and the view, so places are worked out once for both.
      scene.updateMatrixWorld();
      scene.matrixWorldAutoUpdate = false;
      mirrored?.render(scene, rig.camera, water, state.world.waterLevel, cut ? 1 : dt);
      if (contact) contact.render(scene, rig.camera, state.world.waterLevel, sky, forest);
      else renderer.render(scene, rig.camera);
      scene.matrixWorldAutoUpdate = true;
      renderer.info.render.calls += waves.calls;
      if (mirrored) {
        renderer.info.render.calls += mirrored.drawn.calls;
        renderer.info.render.triangles += mirrored.drawn.triangles;
      }
    },
    camp(at) {
      settlements.camp(at);
      fire = at ? { spot: new THREE.Vector3(at.x, standingHeight(at.x, at.z) + 0.5, at.z), power: at.power } : null;
    },
    cut() {
      jump = true;
    },
    resize() {
      renderer.setPixelRatio(sharpness * dotsPerPixel(quality, { width: window.innerWidth, height: window.innerHeight, ratio: window.devicePixelRatio }));
      renderer.setSize(window.innerWidth, window.innerHeight, false);
      contact?.setSize(renderer.domElement.width, renderer.domElement.height);
      mirrored?.setSize(renderer.domElement.width, renderer.domElement.height);
      seeThrough?.setSize(renderer.domElement.width, renderer.domElement.height);
      rig.resize(window.innerWidth / window.innerHeight);
    },
    setSharpness(share) {
      if (share === sharpness) return;
      sharpness = share;
      view.resize();
    },
  };
  view.setQuality(quality.level);
  return view;
}
