import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { ANIMATIONS } from '../src/data/animations';
import { BODIES, METRIC_KEYS } from '../src/data/bodies';
import { featuresOf, OLD_SKIN } from '../src/data/features';
import { GARMENTS } from '../src/data/garments';
import { LOVERS, RESIDENTS } from '../src/data/residents';
import { serialize } from '../src/sim/save';
import { NUDITY_STATES, type AnimKey, type LayerState, type Nudity, type Variant } from '../src/sim/types';
import type { Assets } from '../src/view/assets';
import { measureBody, readJoints } from '../src/view/bodyShape';
import { createCharacter, initCharacterFactory, skinnedMeshes, type Character } from '../src/view/character';
import { CharacterLayer } from '../src/view/characters';
import { countDrawCalls } from '../src/view/drawCount';
import { newWorld } from './helpers';
import { loadCharacterAssets } from './viewHelpers';

const VARIANTS: Variant[] = ['masc', 'fem'];
const LEADS = { masc: LOVERS.kaue, fem: LOVERS.yara };
const PEOPLE = [...Object.values(LOVERS), ...RESIDENTS];
const BARE: LayerState = { head: null, face: null, torso: null, legs: null, feet: null, adornment: null };
/** Clip lengths in the Quaternius libraries, in seconds. Conversion must not change them. */
const LENGTHS: Record<string, number> = {"Fixing_Kneeling":5.2,"Idle_Loop":2.5,"Idle_Talking_Loop":2.933,"Interact":2,"Jog_Fwd_Loop":0.933,"Jump_Land":1.267,"Jump_Loop":2.5,"Jump_Start":1.333,"PickUp_Table":0.833,"Sitting_Enter":1.3,"Sitting_Exit":1.033,"Sitting_Idle_Loop":1.667,"Sitting_Talking_Loop":2.933,"Sprint_Loop":0.667,"Swim_Fwd_Loop":1.333,"Swim_Breaststroke":1.9,"Swim_Idle_Loop":3.333,"Walk_Loop":1.333,"Consume":1.333,"Farm_Harvest":2.5,"Idle_FoldArms_Loop":2.5,"Walk_Carry_Loop":2,"Yes":2.5};
let assets: Assets;

function dressed(variant: Variant, layers: Partial<LayerState>, nudity: Nudity = 'clad'): Character {
  return createCharacter(variant, { id: LEADS[variant].id, appearance: { ...LEADS[variant].look, layers: { ...BARE, ...layers }, nudity } });
}

function ownMeshes(character: Character): THREE.SkinnedMesh[] {
  const worn = new Set([...character.garments.values()].flat());
  return skinnedMeshes(character.root).filter((mesh) => !worn.has(mesh) && mesh.visible);
}

const triangles = (meshes: THREE.Mesh[]) => meshes.reduce((sum, mesh) => sum + (mesh.geometry.index?.count ?? 0) / 3, 0);

/** Points of a body mesh that take their colour from one patch of cloth on the sheet. */
function clothPoints(mesh: THREE.Mesh, patchX: number): number {
  const uv = mesh.geometry.attributes.uv as THREE.BufferAttribute;
  let count = 0;
  for (let i = 0; i < uv.count; i += 1) if (Math.abs(uv.getX(i) - patchX) < 0.01 && Math.abs(uv.getY(i) - 0.9) < 0.01) count += 1;
  return count;
}

beforeAll(async () => {
  assets = await loadCharacterAssets();
  initCharacterFactory(assets);
});

describe('the two bodies', () => {
  it('measure what data/bodies.ts says they do', () => {
    for (const variant of VARIANTS) {
      const { scene } = assets.bodies[variant];
      scene.updateMatrixWorld(true);
      const [body] = skinnedMeshes(scene).filter((mesh) => mesh.name === 'full_body');
      const own = measureBody(body.geometry, readJoints(body.skeleton.bones));
      for (const key of METRIC_KEYS) expect(Math.abs(own[key] - BODIES[variant].metrics[key]), `${variant} ${key}`).toBeLessThan(0.001);
    }
  });

  it('share one skeleton layout', () => {
    const names = VARIANTS.map((variant) => skinnedMeshes(assets.bodies[variant].scene)[0].skeleton.bones.map((bone) => bone.name));
    expect(names[0]).toHaveLength(53);
    expect(names[1]).toEqual(names[0]);
  });

  it('are the same body at `under` as when dressed, with the cotton underlayer, near and far, whatever the save says', () => {
    const clothes = { torso: 'cotton_wrap', legs: 'fibre_skirt', adornment: 'muiraquita_half' };
    for (const variant of VARIANTS) for (const nudity of [...NUDITY_STATES, 'no_such_state' as Nudity]) {
      const character = dressed(variant, nudity === 'clad' ? {} : clothes, nudity);
      const clad = dressed(variant, clothes);
      expect([...character.garments.keys()]).toEqual(nudity === 'clad' ? [] : ['adornment']);
      for (const near of [true, false]) {
        character.setNear(near);
        clad.setNear(near);
        const [body] = ownMeshes(character);
        expect(body.geometry).toBe(ownMeshes(clad)[0].geometry);
        expect(clothPoints(body, 0.375), `${variant} brief`).toBeGreaterThan(near ? 400 : 80);
        if (variant === 'fem') expect(clothPoints(body, 0.625), 'band').toBeGreaterThan(near ? 400 : 80);
      }
    }
  });
});

describe('shared clips', () => {
  it('are all there on both bodies, as long as the originals', () => {
    for (const { clip } of Object.values(ANIMATIONS)) expect(LENGTHS[clip], clip).toBeDefined();
    for (const variant of VARIANTS) {
      const { clips } = assets.bodies[variant];
      expect(clips.size).toBe(Object.keys(LENGTHS).length);
      for (const [name, seconds] of Object.entries(LENGTHS)) expect(Math.abs((clips.get(name)?.duration ?? 0) - seconds), `${variant} ${name}`).toBeLessThan(0.01);
    }
  });

  it('plant the feet on the ground on both bodies', () => {
    const lowestToe = (variant: Variant, key: AnimKey): number => {
      const character = dressed(variant, {});
      character.root.scale.setScalar(1);
      character.setAnim(key, ANIMATIONS[key].pace ?? 0);
      for (let i = 0; i < 20; i += 1) character.update(1 / 30);
      let lowest = Infinity;
      for (let i = 0; i < 60; i += 1) {
        character.update(1 / 30);
        character.root.updateMatrixWorld(true);
        for (const bone of ['ball_l', 'ball_r']) lowest = Math.min(lowest, character.root.getObjectByName(bone)?.getWorldPosition(new THREE.Vector3()).y ?? Infinity);
      }
      return lowest;
    };
    for (const variant of VARIANTS) {
      for (const key of ['idle', 'walk', 'run', 'talk', 'gesture', 'work', 'sit'] as const) {
        const lowest = lowestToe(variant, key);
        expect(lowest, `${variant} ${key}`).toBeLessThan(0.08);
        expect(lowest, `${variant} ${key}`).toBeGreaterThan(-0.05);
      }
    }
  });

  it('keep the greeting hand open', () => {
    for (const variant of VARIANTS) {
      const clip = assets.bodies[variant].clips.get(ANIMATIONS.gesture.clip);
      expect(clip?.tracks.some((track) => /^(thumb|index|middle|ring|pinky)_/.test(track.name))).toBe(false);
    }
  });
});

describe('people', () => {
  it('each have a face of their own, which the save knows nothing about', () => {
    const faces = PEOPLE.map((person) => `${person.variant} ${JSON.stringify(featuresOf(person.id))}`);
    expect(new Set(faces).size).toBe(PEOPLE.length);
    expect(featuresOf('someone_new')).toEqual(featuresOf('someone_new'));
    expect(serialize(newWorld('kaue').state)).not.toMatch(/broad|grey/);
  });

  it('have faces that really differ: every shape moves the surface, by millimetres and not more', () => {
    for (const variant of VARIANTS) {
      const [body] = ownMeshes(dressed(variant, {}));
      for (const face of body.geometry.morphAttributes.position!) {
        // Only bends the way the lids go.
        if (face.name === 'blinkHalf') continue;
        let most = 0;
        for (let i = 0; i < face.count; i += 1) most = Math.max(most, Math.hypot(face.getX(i), face.getY(i), face.getZ(i)));
        expect(most, `${variant} ${face.name}`).toBeGreaterThan(0.004);
        expect(most, `${variant} ${face.name}`).toBeLessThan(0.025);
      }
    }
  });

  it('wear their face on the body, and on the brows and lashes', () => {
    const { broad, narrow, old } = featuresOf('jurema');
    const jurema = RESIDENTS.find((person) => person.id === 'jurema');
    if (!jurema) throw new Error('setup');
    const meshes = ownMeshes(createCharacter('fem', { id: 'jurema', appearance: jurema.look }));
    expect(meshes).toHaveLength(2);
    for (const mesh of meshes) {
      expect(mesh.geometry.morphAttributes.position!.map((face) => face.name)).toEqual(['broad', 'narrow', 'old', 'blink', 'open', 'round', 'smile', 'blinkHalf']);
      expect(mesh.morphTargetInfluences).toEqual([broad, narrow, old, 0, 0, 0, 0, 0]);
    }
  });

  it('look old if they are elders', () => {
    const old = PEOPLE.filter((person) => featuresOf(person.id).old >= OLD_SKIN);
    expect(old.map((person) => person.role)).toEqual(['Council elder', 'Council elder', 'Port elder']);
  });

  it('have the hairstyle their record asks for, or the closest cut', () => {
    const count = (variant: Variant, hairStyle: 'short' | 'bun' | 'long' | 'cropped') => {
      const character = createCharacter(variant, { id: 'test', appearance: { ...LEADS[variant].look, hairStyle } });
      return triangles(ownMeshes(character).slice(1));
    };
    for (const variant of VARIANTS) expect(new Set([count(variant, 'bun'), count(variant, 'long'), count(variant, 'cropped')]).size).toBe(3);
    expect(count('fem', 'short')).toBe(count('fem', 'cropped'));
  });

  it('can wear the whole wardrobe', () => {
    for (const variant of VARIANTS) {
      for (const garment of GARMENTS) {
        const pieces = dressed(variant, { [garment.layer]: garment.id }).garments.get(garment.layer) ?? [];
        expect(pieces.length, `${variant} ${garment.id}`).toBeGreaterThan(0);
        for (const piece of pieces) {
          const { position } = (piece as THREE.Mesh).geometry.attributes;
          expect(position.count).toBeGreaterThan(0);
          expect(Array.from(position.array).every(Number.isFinite)).toBe(true);
        }
      }
    }
  });
});

describe('detail', () => {
  it('drops to a quarter from afar without costing more draws', () => {
    for (const variant of VARIANTS) {
      const character = dressed(variant, { legs: 'cotton_kilt' });
      const [close, draws] = [triangles(ownMeshes(character)), countDrawCalls(character.root).total];
      // Long hair up close is 10k of these.
      expect(close).toBeLessThan(41000);
      expect(draws).toBeLessThanOrEqual(5);
      character.setNear(false);
      expect(triangles(ownMeshes(character))).toBeLessThan(close * 0.35);
      expect(countDrawCalls(character.root).total).toBe(draws);
    }
  });

  it('goes to the nearest five people only, and to nobody when switched off', () => {
    const { state } = newWorld('kaue');
    const agents = Object.values(state.agents);
    agents.forEach((agent, i) => Object.assign(agent.body, { x: i * 0.8, y: 0, z: 0 }));
    const camera = new THREE.PerspectiveCamera(50, 1.5, 0.1, 500);
    camera.position.set(0, 1.5, 6);
    camera.lookAt(4, 1, 0);
    camera.updateMatrixWorld(true);
    const layer = new CharacterLayer(new THREE.Scene());
    const detailed = () => agents.filter(({ id }) => layer.get(id)?.root.children[0] && ownMeshes(layer.get(id) as Character).some((mesh) => mesh.geometry.attributes.position.count > 9000)).map(({ id }) => id);
    layer.update(state, camera, 0.016);
    expect(detailed()).toEqual(agents.slice(0, 5).map(({ id }) => id));
    layer.setFullDetail(false);
    layer.update(state, camera, 0.016);
    expect(detailed()).toEqual([]);
  });
});
