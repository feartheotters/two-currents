import { describe, expect, it } from 'vitest';
import { DOLPHINS, findDolphin, RIDE } from '../src/data/dolphins';
import { apart, wrap } from '../src/data/planet';
import { affordancesFor, describeTarget } from '../src/sim/affordances';
import { noteAnimals } from '../src/sim/combat';
import { isTame, nameFor, trustOf } from '../src/sim/bonds';
import { yawOf } from '../src/sim/math';
import { players } from '../src/sim/players';
import { mountOf, pushFor } from '../src/sim/riding';
import { deserialize, serialize } from '../src/sim/save';
import { standingHeight } from '../src/sim/state';
import { groundHeight } from '../src/sim/terrain';
import type { InputIntent, WorldEvent } from '../src/sim/types';
import { waterway } from '../src/sim/waterways';
import { IDLE_INTENT, stepWorld, submitIntent, type World } from '../src/sim/world';
import * as THREE from 'three';
import { beforeAll } from 'vitest';
import { createFauna } from '../src/view/fauna';
import { createFlora } from '../src/view/flora';
import { CharacterLayer } from '../src/view/characters';
import { initCharacterFactory } from '../src/view/character';
import type { Assets } from '../src/view/assets';
import { newWorld } from './helpers';
import { loadAnimals, loadSteeds, loadCharacterAssets } from './viewHelpers';

const HOME = DOLPHINS[0];
const STEP = 1 / 30;

/** Puts the player in the water by a calm dolphin. */
function beside(world: World, dolphin = HOME, off = 1.5): void {
  const { state } = world;
  const level = state.world.waterLevel;
  noteAnimals(state, [{ id: dolphin.id, species: 'boto', x: dolphin.x, y: level - 0.4, z: dolphin.z, yaw: 1 }]);
  Object.assign(state.agents.yara.body, { x: dolphin.x + off, z: dolphin.z, y: level - 1.28, mode: 'swim', grounded: false });
}

const grab = (world: World, id = HOME.id): void => submitIntent(world, { ...IDLE_INTENT, affordance: { targetId: id, affordanceId: 'hold_fin' } });

function play(world: World, seconds: number, each: () => InputIntent | null = () => IDLE_INTENT, until: () => boolean = () => false): WorldEvent[] {
  const events: WorldEvent[] = [];
  for (let t = 0; t < seconds && !until(); t += STEP) {
    const intent = each();
    if (intent) submitIntent(world, intent);
    events.push(...stepWorld(world, STEP));
  }
  return events;
}

/** Pushes toward a compass turn, whichever way the camera looks. */
const push = (yaw: number, more: Partial<InputIntent> = {}): InputIntent => ({ ...IDLE_INTENT, move: { x: 0, y: 1 }, look: { yaw, pitch: 0 }, ...more });

function ride(world: World, skilled: boolean): number {
  const { body } = world.state.agents.yara;
  grab(world);
  play(world, 1, undefined, () => body.mode === 'ride');
  expect(body.mode).toBe('ride');
  const from = world.state.clock.seconds;
  play(world, 200, () => { const way = pushFor(body); return skilled && way !== null ? push(way) : IDLE_INTENT; }, () => body.mode !== 'ride');
  return world.state.clock.seconds - from;
}

const tame = (world: World, id = HOME.id): void => void (world.state.bonds[id] = { yara: 1 });

describe('riding dolphins', () => {
  it('knows every dolphin in the game, and each has deep water at home', () => {
    const level = newWorld().state.world.waterLevel;
    expect(DOLPHINS.map(({ id }) => id)).toEqual(['boto_1', 'boto_2', 'boto_3', 'boto_4', 'boto_5', 'boto_6']);
    expect(new Set(DOLPHINS.map(({ name }) => name)).size).toBe(DOLPHINS.length);
    for (const { x, z } of DOLPHINS) expect(waterway({ x, z }, { x: x + 6, z }, level)).not.toBeNull();
  });

  it('takes hold of the fin, and the dolphin goes with its rider', () => {
    const world = newWorld();
    beside(world);
    grab(world);
    play(world, 1.2);
    const { body } = world.state.agents.yara;
    expect(body.mode).toBe('ride');
    const animal = world.state.combat.animals[HOME.id];
    expect(animal.mode).toBe('carry');
    expect(apart(animal, body)).toBeLessThan(0.1);
    expect(mountOf(body, world.state.world.waterLevel)?.x).toBeCloseTo(animal.x, 1);
  });

  it('swims after one that is a few metres off', () => {
    const world = newWorld();
    beside(world, HOME, 7);
    grab(world);
    play(world, 9, undefined, () => world.state.agents.yara.body.mode === 'ride');
    expect(world.state.agents.yara.body.mode).toBe('ride');
  });

  it('throws an unready rider within seconds, and waits for another try', () => {
    const world = newWorld();
    beside(world);
    const lasted = ride(world, false);
    expect(lasted).toBeGreaterThan(3);
    expect(lasted).toBeLessThan(12);
    expect(world.state.agents.yara.body.mode).not.toBe('ride');
    play(world, 5);
    const animal = world.state.combat.animals[HOME.id];
    expect(animal.mode).toBe('stay');
    expect(apart(animal, world.state.agents.yara.body)).toBeLessThan(16);
    expect(trustOf(world.state, HOME.id, 'yara')).toBeGreaterThan(0);
  });

  it('is held longer by pushing the way it throws you', () => {
    const [idle, skilled] = [newWorld(), newWorld()];
    [idle, skilled].forEach((world) => beside(world));
    expect(ride(skilled, true)).toBeGreaterThan(ride(idle, false) * 2);
  });

  it('is tamed by many short rides, one dolphin and one rider at a time', () => {
    const world = newWorld();
    const lengths: number[] = [];
    const events: WorldEvent[] = [];
    for (let i = 0; i < 40 && !isTame(world.state, HOME.id, 'yara'); i += 1) {
      world.state.combat.animals = {};
      beside(world);
      const { body } = world.state.agents.yara;
      grab(world);
      play(world, 1, undefined, () => body.mode === 'ride');
      const from = world.state.clock.seconds;
      events.push(...play(world, 100, undefined, () => body.mode !== 'ride' || isTame(world.state, HOME.id, 'yara')));
      lengths.push(world.state.clock.seconds - from);
    }
    expect(isTame(world.state, HOME.id, 'yara')).toBe(true);
    expect(lengths.length).toBeGreaterThan(3);
    expect(Math.max(...lengths.slice(-3))).toBeGreaterThan(lengths[0] * 1.5);
    expect(events.filter(({ proseId }) => proseId === 'toast_dolphin_tame')).toHaveLength(1);
    expect(trustOf(world.state, HOME.id, 'kaue')).toBe(0);
    expect(trustOf(world.state, 'boto_2', 'yara')).toBe(0);
    expect(nameFor(world.state, HOME.id, 'yara')).toBe(HOME.name);
  });

  it('a tame one goes where it is asked, and a wild one hardly does', () => {
    const turned = (known: boolean): number => {
      const world = newWorld();
      beside(world);
      if (known) tame(world);
      grab(world);
      play(world, 0.2);
      const { body } = world.state.agents.yara;
      const want = body.yaw + 1.2;
      const from = { x: body.x, z: body.z };
      play(world, 3, () => push(want));
      if (known) expect(body.ride?.grip).toBe(1);
      return Math.cos(yawOf(body.x - from.x, body.z - from.z) - want);
    };
    expect(turned(true)).toBeGreaterThan(0.9);
    expect(turned(true)).toBeGreaterThan(turned(false));
  });

  it('never runs aground, and never tires its rider', () => {
    const world = newWorld();
    beside(world);
    tame(world);
    grab(world);
    play(world, 0.2);
    const { state } = world;
    const { body } = state.agents.yara;
    state.characters.yara.stats.endurance = 5;
    for (const yaw of [0, 1.6, 3.1, -1.6]) {
      play(world, 25, () => {
        expect(state.world.waterLevel - groundHeight(body.x, body.z)).toBeGreaterThan(0.6);
        return push(yaw, { sprint: true });
      });
    }
    expect(body.mode).toBe('ride');
    expect(state.characters.yara.stats.endurance).toBeGreaterThanOrEqual(5);
  });

  it('lets go on a jump, but not on the press that is still held', () => {
    const world = newWorld();
    beside(world);
    tame(world);
    grab(world);
    const { body } = world.state.agents.yara;
    play(world, 1, () => ({ ...IDLE_INTENT, jump: true }));
    play(world, 0.1);
    grab(world);
    play(world, 1);
    expect(body.mode).toBe('ride');
    play(world, 0.1, () => ({ ...IDLE_INTENT, jump: true }));
    expect(body.mode).toBe('swim');
    play(world, 20);
    expect(world.state.combat.animals[HOME.id].mode).toBe('stay');
    expect(apart(world.state.combat.animals[HOME.id], body)).toBeLessThan(5);
  });

  it('has only the one thing to do while both hands are on the fin', () => {
    const world = newWorld();
    beside(world);
    grab(world);
    play(world, 0.3);
    const { state } = world;
    const offers = (id: string): string[] => affordancesFor(state, state.agents.yara, describeTarget(state, id, standingHeight)!).map((entry) => entry.id);
    expect(offers(HOME.id)).toEqual(['let_go_fin']);
    expect(offers('kaue')).toEqual([]);
  });
});

describe('whistling', () => {
  const swimAt = (world: World, x: number, z: number): void => void Object.assign(world.state.agents.yara.body, { x: wrap(x), z, y: world.state.world.waterLevel - 1.28, mode: 'swim', grounded: false });
  const call = (world: World): WorldEvent[] => {
    submitIntent(world, { ...IDLE_INTENT, whistle: true });
    return play(world, 0.1);
  };

  it('brings nothing until a dolphin is tame', () => {
    const world = newWorld();
    beside(world);
    expect(call(world).map(({ proseId }) => proseId)).toContain('toast_whistle_nobody');
    expect(world.state.combat.animals[HOME.id].mode).toBe('calm');
  });

  // Up and down the river, on the other river, and right round the world.
  it.each([[150, 260], [-240, 268], [274, -200], [600, 330], [-1000, 250], [274, 900]])('brings a tame one from its home to %i, %i', (x, z) => {
    const world = newWorld();
    tame(world);
    const way = waterway({ x, z }, { x, z }, world.state.world.waterLevel);
    expect(way).not.toBeNull();
    swimAt(world, way![0].x, way![0].z);
    const started = performance.now();
    call(world);
    expect(performance.now() - started).toBeLessThan(1500);
    const animal = world.state.combat.animals[HOME.id];
    expect(animal.mode).toBe('come');
    const events = play(world, 25, undefined, () => animal.mode === 'stay');
    expect(events.map(({ proseId }) => proseId)).toContain('toast_dolphin_here');
    expect(apart(animal, world.state.agents.yara.body)).toBeLessThan(4);
    grab(world);
    play(world, 6, undefined, () => world.state.agents.yara.body.mode === 'ride');
    expect(world.state.agents.yara.body.mode).toBe('ride');
  });

  it('is not heard on dry land', () => {
    const world = newWorld();
    tame(world);
    expect(call(world).map(({ proseId }) => proseId)).toContain('toast_whistle_dry');
  });

  it('comes from where it is when it is in sight, and goes home when left', () => {
    const world = newWorld();
    beside(world, HOME, 20);
    tame(world);
    const { state } = world;
    call(world);
    const animal = state.combat.animals[HOME.id];
    expect(apart(animal, HOME)).toBeLessThan(3);
    play(world, 15, undefined, () => animal.mode === 'stay');
    swimAt(world, HOME.x - 90, 268);
    play(world, 8);
    expect(state.combat.animals[HOME.id]).toBeUndefined();
  });
});

describe('what becomes of a dolphin', () => {
  it('trust is kept in a save, a save made on its back loads, and old saves have none', () => {
    const world = newWorld();
    beside(world);
    world.state.bonds[HOME.id] = { yara: 0.5 };
    grab(world);
    play(world, 1);
    const text = serialize(world.state);
    const again = deserialize(text)!;
    expect(trustOf(again, HOME.id, 'yara')).toBeGreaterThanOrEqual(0.5);
    expect(again.agents.yara.body.ride!.mount).toBe(HOME.id);
    const old = JSON.parse(text);
    const inner = old.bonds ? old : old.state;
    delete inner.bonds;
    expect(deserialize(JSON.stringify(old))!.bonds).toEqual({});
  });

  it('forgets whoever attacks it', async () => {
    const { betray } = await import('../src/sim/dolphins');
    const world = newWorld();
    beside(world);
    tame(world);
    grab(world);
    play(world, 0.5);
    betray(world.state, HOME.id, 'yara', false);
    expect(world.state.agents.yara.body.mode).not.toBe('ride');
    expect(trustOf(world.state, HOME.id, 'yara')).toBeCloseTo(1 - RIDE.betrayed);
    betray(world.state, HOME.id, 'kaue', true);
    expect(trustOf(world.state, HOME.id, 'yara')).toBe(0);
    expect(players(world.state)).toHaveLength(1);
    expect(findDolphin(HOME.id)).toBe(HOME);
  });
});

describe('how it looks', () => {
  let assets: Assets;
  beforeAll(async () => {
    assets = await loadCharacterAssets();
    assets.animals.models = (await loadAnimals()) as THREE.Group;
    assets.steeds.models = (await loadSteeds()) as THREE.Group;
    initCharacterFactory(assets);
  }, 30000);

  it('hands are on the fin, the head is out of the water, and the dolphin is under its rider', () => {
    const world = newWorld();
    beside(world);
    tame(world);
    grab(world);
    play(world, 1.5);
    const { state } = world;
    const { body } = state.agents.yara;
    const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 500);
    camera.position.set(body.x - 4, body.y + 3, body.z - 4);
    camera.lookAt(body.x, body.y + 1, body.z);
    camera.updateMatrixWorld(true);
    const scene = new THREE.Scene();
    const fauna = createFauna(scene, assets, createFlora(new THREE.Scene(), assets, null).forest);
    const people = new CharacterLayer(scene, undefined, null, null, null, fauna.steed);
    for (let i = 0; i < 20; i += 1) {
      fauna.update(state, 100 + i / 60, 10, camera.position);
      people.update(state, camera, 1 / 60);
    }
    scene.updateMatrixWorld(true);
    const level = state.world.waterLevel;
    const mount = mountOf(body, level)!;
    const rig = fauna.rigs.filter(({ model }) => model === 'boto')[0].rig.root;
    expect(rig.visible).toBe(true);
    expect(rig.position.distanceTo(new THREE.Vector3(mount.x, mount.y, mount.z))).toBeLessThan(0.05);
    const fin = rig.localToWorld(new THREE.Vector3(0, 0.2, -0.17));
    for (const hand of ['hand_l', 'hand_r'] as const) expect(people.partAt('yara', hand)!.distanceTo(fin)).toBeLessThan(0.2);
    expect(people.partAt('yara', 'face')!.y).toBeGreaterThan(level + 0.05);
  });
});
