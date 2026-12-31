import * as THREE from 'three';
import { VALLEY_HALF } from '../src/data/planet';
import { beforeAll, describe, expect, it } from 'vitest';
import { ROOF_MACAWS } from '../src/data/species';
import { CLOCK } from '../src/data/rules';
import { findBuilding, getLayout } from '../src/sim/layout';
import { noteAnimals } from '../src/sim/combat';
import { createInitialState, playerAgent, startGame } from '../src/sim/state';
import { groundHeight } from '../src/sim/terrain';
import type { GameState } from '../src/sim/types';
import { waterLevelAt } from '../src/sim/water';
import { ANIMAL_MODELS, STEED_MODELS, reach, Rig } from '../src/view/animals';
import type { Assets } from '../src/view/assets';
import { createFauna, type Fauna } from '../src/view/fauna';
import { createFlora } from '../src/view/flora';
import { blankSurfaces, loadAnimals, loadSteeds } from './viewHelpers';

describe('animals', () => {
  const scene = new THREE.Scene();
  const asked = new Set<string>();
  let assets: Assets;
  let fauna: Fauna;
  let state: GameState;

  /** Runs the animals up to `time`, watched from right beside `beside`, or from nowhere in particular. */
  const live = (time: number, hour: number, beside?: Rig): void => {
    state.world.waterLevel = waterLevelAt(hour);
    for (const { rig } of beside ? [{ rig: beside }] : fauna.rigs) fauna.update(state, time, hour % 24, rig.root.position.clone().add(new THREE.Vector3(3, 1, 0)));
    scene.updateMatrixWorld(true);
  };
  const all = (model: string) => fauna.rigs.filter((animal) => animal.model === model).map((animal) => animal.rig);
  const bone = (rig: Rig, name: string) => {
    const found = rig.root.getObjectByName(name);
    if (!found) throw new Error(name);
    return found.getWorldPosition(new THREE.Vector3());
  };

  beforeAll(async () => {
    assets = { ...blankSurfaces(), animals: { models: await loadAnimals(), map: new THREE.Texture(), data: new THREE.Texture() }, steeds: { models: await loadSteeds(), map: new THREE.Texture(), data: new THREE.Texture() } } as unknown as Assets;
    state = startGame(createInitialState(1300), 'yara', 1300);
    const turn = Rig.prototype.turn;
    Rig.prototype.turn = function spy(this: Rig, name: string, ...angles: number[]) {
      if (!this.boneNames().includes(name)) asked.add(`${this.root.name} ${name}`);
      for (const angle of angles) if (!Number.isFinite(angle)) asked.add(`${this.root.name} ${name} broken`);
      turn.call(this, name, ...(angles as [number, number, number]));
    };
    fauna = createFauna(scene, assets, createFlora(new THREE.Scene(), assets, null).forest);
  });

  it('has a sound, light model for every kind', () => {
    for (const model of [...ANIMAL_MODELS, ...STEED_MODELS]) {
      const steed = model === 'tapir' || model === 'eagle';
      const mesh = assets[steed ? 'steeds' : 'animals'].models.getObjectByName(`${model}_mesh`) as THREE.SkinnedMesh;
      expect(mesh?.isSkinnedMesh, model).toBe(true);
      const { index, attributes } = mesh.geometry;
      expect((index as THREE.BufferAttribute).count / 3, model).toBeLessThanOrEqual(steed ? 9500 : 6500);
      for (let i = 0; i < attributes.position.count; i += 1) {
        const [u, v] = [attributes.uv.getX(i), attributes.uv.getY(i)];
        const share = attributes.skinWeight.getX(i) + attributes.skinWeight.getY(i) + attributes.skinWeight.getZ(i) + attributes.skinWeight.getW(i);
        if (u < 0 || u > 1 || v < 0 || v > 1 || Math.abs(share - 1) > 0.01) throw new Error(`${model} point ${i}`);
      }
    }
  });

  it('draws the ones that have to do with someone where the sim says they are', () => {
    const { body } = playerAgent(state)!;
    const eye = new THREE.Vector3(body.x, body.y + 2, body.z);
    const cases = [
      ['jaguar_1', 'jaguar', 'stalk'], ['jaguar_1', 'jaguar', 'feed'], ['caiman_1', 'caiman', 'stalk'], ['caiman_1', 'caiman', 'feed'],
      ['otter_1', 'otter', 'lead'], ['otter_1', 'otter', 'stay'], ['otter_1', 'otter', 'leave'], ['macaw_perched_1', 'macaw', 'come'], ['macaw_perched_1', 'macaw', 'perch'],
      ['tapir_1', 'tapir', 'come'], ['tapir_1', 'tapir', 'stay'], ['eagle_1', 'eagle', 'come'], ['eagle_1', 'eagle', 'stay'], ['eagle_1', 'eagle', 'leave'],
    ] as const;
    for (const [id, species, mode] of cases) {
      state.combat.animals = {};
      noteAnimals(state, [{ id, species, x: body.x + 5, y: body.y, z: body.z, yaw: 1 }]);
      Object.assign(state.combat.animals[id], { mode, with: 'yara' });
      for (let i = 0; i < 12; i += 1) fauna.update(state, 500 + i / 30, 12, eye);
      const { rig } = fauna.rigs.find((animal) => (animal as unknown as { id: string }).id === id)!;
      if (mode === 'come' && species === 'macaw') expect(rig.root.visible, mode).toBe(false); // the model with open wings is drawn in its place
      else expect(Math.hypot(rig.root.position.x - body.x - 5, rig.root.position.z - body.z), `${id} ${mode}`).toBeLessThan(0.2);
      if (mode === 'perch') {
        fauna.settle(() => ({ at: new THREE.Vector3(1, 2, 3), yaw: 0 }));
        expect(rig.root.position.distanceTo(new THREE.Vector3(1, 2, 3))).toBeLessThan(0.3);
      }
    }
    state.combat.animals = {};
    expect([...asked]).toEqual([]);
  });

  it('poses them round the clock without a missing bone or a broken number', () => {
    for (let hour = 0; hour < 72; hour += 1.3) live(hour * 60, hour);
    expect([...asked]).toEqual([]);
    expect(fauna.rigs.length).toBeGreaterThanOrEqual(30);
  });

  it('says where the calm ones are, and follows the sim once one is attacked', () => {
    const own = startGame(createInitialState(7), 'yara', 7);
    const player = own.agents.yara.body;
    const jaguar = all('jaguar')[0].root;
    live(600, 10, all('jaguar')[0]);
    Object.assign(player, { x: jaguar.position.x + 6, z: jaguar.position.z });
    const seen = fauna.sightings(own).find(({ species }) => species === 'jaguar');
    expect(seen).toMatchObject({ x: jaguar.position.x, z: jaguar.position.z });
    noteAnimals(own, fauna.sightings(own));
    const record = own.combat.animals[(seen as { id: string }).id];
    for (const mode of ['charge', 'flee', 'down'] as const) {
      Object.assign(record, { mode, x: record.x + 1 });
      fauna.update(own, 601, 10, jaguar.position.clone());
      expect(jaguar.position.x).toBeCloseTo(record.x, 1);
      expect(jaguar.visible).toBe(true);
    }
    expect(Math.abs(jaguar.rotation.z)).toBeLessThan(0.1);
    own.clock.seconds += 2;
    fauna.update(own, 603, 10, jaguar.position.clone());
    expect(jaguar.rotation.z).toBeGreaterThan(1);
    record.mode = 'gone';
    fauna.update(own, 604, 10, jaguar.position.clone());
    expect(jaguar.visible).toBe(false);
    expect([...asked]).toEqual([]);
  });

  it('keeps dolphins and otters in the river, never aground', () => {
    for (const hour of [6, 7, 20, 30]) {
      for (let time = 0; time < 200; time += 9) {
        live(time, hour);
        for (const rig of [...all('boto'), ...all('otter')]) expect(waterLevelAt(hour) - groundHeight(rig.root.position.x, rig.root.position.z)).toBeGreaterThan(0.6);
      }
    }
  });

  it('floats a caiman only where there is water, and lies it on the ground where there is none', () => {
    for (const hour of [6, 17, 41, 66]) {
      let seen = 0;
      for (const rig of all('caiman')) {
        live(hour * 10, hour, rig);
        if (!rig.root.visible) continue;
        seen += 1;
        const { x, y, z } = rig.root.position;
        const afloat = Math.abs(y - waterLevelAt(hour)) < 0.12;
        if (afloat) expect(waterLevelAt(hour) - groundHeight(x, z)).toBeGreaterThan(0.2);
        else expect(y - groundHeight(x, z)).toBeLessThan(0.3);
      }
      expect(seen).toBeGreaterThanOrEqual(hour > 40 ? 6 : 4);
    }
  });

  it('seats every howler on a bough of a real tree', () => {
    live(10, 9);
    // The troop on the ridge is as it was before there was land beyond the valley.
    expect(all('howler').filter((rig) => rig.root.position.x < VALLEY_HALF)).toHaveLength(5);
    expect(all('howler').length).toBeGreaterThan(5);
    for (const rig of all('howler')) {
      const { x, y, z } = rig.root.position;
      expect(y - groundHeight(x, z)).toBeGreaterThan(5);
      expect(getLayout().trees.some((tree) => Math.hypot(tree.x - x, tree.z - z) < 5)).toBe(true);
    }
  });

  it('puts the tame macaws on roofs that exist, and the wild ones to bed at night', () => {
    expect(all('macaw_perched')).toHaveLength(ROOF_MACAWS.length);
    for (const { building } of ROOF_MACAWS) expect(findBuilding(building), building).toBeDefined();
    const awake = (hour: number) => all('macaw').filter((rig) => {
      live(10, hour, rig);
      return rig.root.visible;
    }).length;
    expect(awake(12)).toBe(all('macaw').length);
    expect(awake(23)).toBe(0);
  });

  it('walks the jaguar with its paws planted, clear of every trunk, and rests it by day', () => {
    const [cat] = all('jaguar');
    const player = playerAgent(state);
    if (player) player.body.x = -280;
    let time = 1000;
    for (let i = 0; i < 80; i += 1) live((time += 0.1), CLOCK.sunset + 1, cat);
    const names = ['jaguar_hand_l', 'jaguar_hand_r', 'jaguar_toes_l', 'jaguar_toes_r'];
    let before = names.map((name) => bone(cat, name));
    const start = cat.root.position.clone();
    let slid = 0;
    let planted = 0;
    for (let i = 0; i < 400; i += 1) {
      live((time += 1 / 60), CLOCK.sunset + 1, cat);
      const after = names.map((name) => bone(cat, name));
      // At any moment at least two feet carry it. The two that move least must hardly move.
      const moved = after.map((at, k) => at.distanceTo(before[k])).sort((a, b) => a - b);
      slid += moved[0] + moved[1];
      planted += 2;
      before = after;
      const { x, z } = cat.root.position;
      expect(getLayout().colliders.clearance(x, z)).toBeGreaterThan(0.2);
      for (const at of after) expect(at.y - groundHeight(at.x, at.z)).toBeGreaterThan(-0.06);
    }
    const travelled = cat.root.position.distanceTo(start);
    expect(travelled).toBeGreaterThan(3.5);
    expect(slid / planted).toBeLessThan(0.004); // metres a frame; the body moves 0.015
    for (let i = 0; i < 80; i += 1) live((time += 0.1), 12, cat);
    const chest = bone(cat, 'jaguar_chest');
    expect(chest.y - groundHeight(chest.x, chest.z)).toBeLessThan(0.42);
  });
});

describe('calls', () => {
  it('sounds each animal when it is seen to do the thing', async () => {
    const assets = { ...blankSurfaces(), animals: { models: await loadAnimals(), map: new THREE.Texture(), data: new THREE.Texture() }, steeds: { models: await loadSteeds(), map: new THREE.Texture(), data: new THREE.Texture() } } as unknown as Assets;
    const state = startGame(createInitialState(1300), 'yara', 1300);
    const fauna = createFauna(new THREE.Scene(), assets, createFlora(new THREE.Scene(), assets, null).forest);
    const listen = (hour: number, seconds: number, eye: THREE.Vector3) => {
      const heard = new Map<string, number>();
      state.world.waterLevel = waterLevelAt(hour);
      for (let t = 0; t < seconds; t += 0.1) {
        fauna.update(state, 500 + t, hour, eye);
        for (const { voice } of fauna.calls.splice(0)) heard.set(voice, (heard.get(voice) ?? 0) + 1);
      }
      return heard;
    };
    const pier = new THREE.Vector3(-165, 6, 226);
    const dawn = listen(6, 60, pier);
    // Five howlers call every 13 seconds, once each time, though they are far out of sight from here.
    expect((dawn.get('howl_deep') ?? 0) + (dawn.get('howl_high') ?? 0)).toBeGreaterThanOrEqual(20);
    expect((dawn.get('howl_deep') ?? 0) + (dawn.get('howl_high') ?? 0)).toBeLessThanOrEqual(26);
    // Two botos by the port, a breath about every ten seconds.
    expect(dawn.get('boto_blow')).toBeGreaterThanOrEqual(8);
    expect(Math.abs((dawn.get('boto_blow') ?? 0) - (dawn.get('boto_dive') ?? 0))).toBeLessThanOrEqual(2);
    expect(dawn.get('otter_call')).toBeGreaterThanOrEqual(2);
    const noon = listen(12, 60, pier);
    expect(noon.has('howl_deep')).toBe(false);
    expect(noon.has('jaguar_saw')).toBe(false);
    expect(listen(21, 130, pier).get('jaguar_saw')).toBeGreaterThanOrEqual(2);
    expect(listen(21, 60, pier).has('macaw_1')).toBe(false);
  });
});

describe('reach', () => {
  it('puts the end of a limb on the goal, bending the way it does at rest', () => {
    const [top, middle, end] = [{ y: 0.55, z: 0.27 }, { y: 0.36, z: 0.175 }, { y: 0.105, z: 0.245 }];
    for (const goal of [{ y: 0.12, z: 0.42 }, { y: 0.2, z: 0.1 }, { y: 0.3, z: 0.3 }]) {
      const { upper, lower } = reach(top, middle, end, goal);
      const turned = (from: { y: number; z: number }, to: { y: number; z: number }, angle: number) => ({ y: (to.y - from.y) * Math.cos(angle) - (to.z - from.z) * Math.sin(angle), z: (to.y - from.y) * Math.sin(angle) + (to.z - from.z) * Math.cos(angle) });
      const [a, b] = [turned(top, middle, upper), turned(middle, end, upper + lower)];
      expect(Math.hypot(top.y + a.y + b.y - goal.y, top.z + a.z + b.z - goal.z)).toBeLessThan(0.01);
    }
  });
});
