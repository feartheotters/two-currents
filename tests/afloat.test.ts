import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { survey } from '../src/audio/ear';
import { affordancesFor, describeTarget, PILE_LIFT } from '../src/sim/affordances';
import { driftOf, getFloating } from '../src/sim/afloat';
import { teleport } from '../src/sim/debug';
import { flameOf, isLit } from '../src/sim/fires';
import { findObject, getLayout } from '../src/sim/layout';
import { deserialize, serialize } from '../src/sim/save';
import { standingHeight } from '../src/sim/state';
import { peakWaterLevel, waterLevelAt } from '../src/sim/water';
import type { GameState, WorldObject } from '../src/sim/types';
import { createSettlements } from '../src/view/buildings';
import type { Assets } from '../src/view/assets';
import type { FloatPart } from '../src/view/geo';
import { SINKS } from '../src/data/afloat';
import { act, newWorld, run } from './helpers';
import { blankSurfaces } from './viewHelpers';

const PEAK = peakWaterLevel();
const fire = findObject('landing_hearth') as WorldObject;
const ofType = (type: string): WorldObject => getLayout().objects.find((object) => object.type === type && getFloating().has(object.id)) as WorldObject;

/** Sets the clock, and the water with it. */
function at(state: GameState, hours: number): void {
  state.clock.hours = hours;
  state.world.waterLevel = waterLevelAt(hours);
}

const offered = (state: GameState, id: string): string[] => {
  const target = describeTarget(state, id, standingHeight);
  return target ? affordancesFor(state, state.agents.yara, target).map((entry) => entry.id) : [];
};

describe('fires and the flood', () => {
  it('puts out the landing fire when the river reaches it, and no fire that stays dry', () => {
    const { state } = newWorld();
    at(state, 35);
    expect(flameOf(state, fire)).toBe(1);
    // The hour of the player's own picture: day 2, 12:50.
    at(state, 24 + 12 + 50 / 60);
    expect(isLit(state, fire)).toBe(false);
    at(state, 66);
    const out = getLayout().objects.filter((object) => object.type === 'hearth' && object.tag !== 'cold' && !isLit(state, object));
    expect(out.map(({ id }) => id)).toEqual(['landing_hearth']);
  });

  it('lights it again some hours after the river has left it, or at once with firewood', () => {
    const { state } = newWorld();
    let bare = 70;
    while (waterLevelAt(bare) > 1.6) bare += 0.1;
    at(state, bare + 1);
    expect(isLit(state, fire)).toBe(false);
    at(state, bare + 7);
    expect(isLit(state, fire)).toBe(true);

    const world = newWorld();
    at(world.state, bare + 1);
    world.state.characters.yara.inventory = ['firewood'];
    teleport(world.state, 'yara', { x: fire.standX, z: fire.standZ });
    expect(offered(world.state, fire.id)).not.toContain('cook');
    const events = act(world, fire.id, 'light_fire', undefined, 4);
    expect(events.map(({ proseId }) => proseId)).toContain('toast_fire_lit');
    expect(isLit(world.state, fire)).toBe(true);
    expect(offered(world.state, fire.id)).toContain('cook');
  });

  it('says so to someone near, once, and gets a sleeper up', () => {
    const world = newWorld();
    const { state } = world;
    at(state, 36);
    teleport(state, 'yara', { x: fire.standX, z: fire.standZ });
    const events = [...act(world, fire.id, 'rest', undefined, 3)];
    expect(state.flags['yara.resting']).toBe(1);
    events.push(...run(world, 40));
    expect(events.filter(({ proseId }) => proseId === 'toast_fire_drowned')).toHaveLength(1);
    expect(events.filter(({ proseId }) => proseId === 'toast_woken_by_water')).toHaveLength(1);
    expect(state.agents.yara.anim).not.toBe('lie');
    expect(offered(state, fire.id)).toEqual(['look_drowned_fire']);
    expect(survey(fire.x, fire.z, state.world.waterLevel, (one) => isLit(state, one)).fire).toBeNull();
  });
});

describe('things the flood lifts', () => {
  it('leaves everything in its place until the water comes, and puts it back after', () => {
    expect(getFloating().size).toBeGreaterThan(5);
    for (const [id, one] of getFloating()) {
      expect(driftOf(id, 0), id).toBeNull();
      expect(driftOf(id, one.ground + one.start - 1e-6), id).toBeNull();
      expect(driftOf(id, PEAK)?.y, id).toBeGreaterThan(0.8);
    }
    expect(getFloating().has(ofType('jar')?.id ?? 'none')).toBe(false);
  });

  it('carries nothing into a wall, a deck or another thing', () => {
    const ends = [...getFloating().values()].map((one) => ({ id: one.id, x: one.x + one.toX, z: one.z + one.toZ, moved: Math.hypot(one.toX, one.toZ) }));
    for (const end of ends) {
      if (end.moved > 0) expect(getLayout().colliders.clearance(end.x, end.z), end.id).toBeGreaterThan(0.4);
      for (const other of ends) if (other !== end) expect(Math.hypot(other.x - end.x, other.z - end.z), `${end.id} and ${other.id}`).toBeGreaterThan(1);
    }
  });

  it('can still be used where it floats, by someone who has to swim there', () => {
    const world = newWorld();
    const wood = ofType('firewood');
    at(world.state, 65);
    const target = describeTarget(world.state, wood.id, standingHeight);
    expect(target?.y).toBeGreaterThan(waterLevelAt(65));
    teleport(world.state, 'yara', { x: wood.x + 7, z: wood.z + 5 });
    world.state.characters.yara.inventory = [];
    act(world, wood.id, 'take_firewood', undefined, 14);
    expect(world.state.characters.yara.inventory).toContain('firewood');
  });

  it('lets a swimmer through where a pile stood', () => {
    const { colliders } = getLayout();
    const wood = ofType('firewood');
    expect(colliders.resolve(wood.x, wood.z, 0.35, 0).hit).toBe(true);
    expect(colliders.resolve(wood.x, wood.z, 0.35, PEAK).hit).toBe(false);
  });

  it('is the same in a loaded game', () => {
    const { state } = newWorld();
    at(state, 50);
    const again = deserialize(serialize(state)) as GameState;
    for (const id of getFloating().keys()) expect(describeTarget(again, id, standingHeight)).toEqual(describeTarget(state, id, standingHeight));
  });
});

describe('what is drawn', () => {
  it('floats at the surface, stays whole, and comes back to where it stood', () => {
    const scene = new THREE.Scene();
    const settlements = createSettlements(scene, blankSurfaces() as Assets);
    const { state } = newWorld();
    const eye = new THREE.PerspectiveCamera();
    eye.position.set(fire.x, 4, fire.z + 6);
    const parts: Array<{ mesh: THREE.Mesh; part: FloatPart }> = [];
    scene.traverse((node) => {
      const mesh = node as THREE.Mesh;
      for (const part of (mesh.isMesh && (mesh.geometry.userData.floats as FloatPart[])) || []) parts.push({ mesh, part });
    });
    expect(parts.length).toBeGreaterThan(20);
    const spans = () => parts.map(({ mesh, part }) => {
      const box = new THREE.Box3();
      const point = new THREE.Vector3();
      for (let i = part.start; i < part.start + part.count; i += 1) box.expandByPoint(point.fromBufferAttribute(mesh.geometry.attributes.position as THREE.BufferAttribute, i).applyMatrix4(mesh.matrixWorld));
      return box;
    });
    const before = spans();
    let time = 0;
    const draw = (hours: number) => {
      at(state, hours);
      for (let i = 0; i < 4; i += 1) settlements.update(state, eye, 1, (time += 0.03));
    };
    draw(66);
    spans().forEach((box, i) => {
      expect(box.min.y, String(i)).toBeGreaterThan(PEAK - 0.55);
      expect(box.min.y, String(i)).toBeLessThan(PEAK + 0.45);
      expect(box.getSize(new THREE.Vector3()).length()).toBeLessThan(before[i].getSize(new THREE.Vector3()).length() * 1.5 + 0.1);
    });
    draw(10);
    spans().forEach((box, i) => {
      expect(box.min.distanceTo(before[i].min), String(i)).toBeLessThan(1e-4);
      expect(box.max.distanceTo(before[i].max), String(i)).toBeLessThan(1e-4);
    });
  });
});

describe('what has been put down out of a pack', () => {
  it('floats if it is light, stays on the bottom if it is heavy, and can be fetched by swimming', () => {
    const world = newWorld();
    const { state } = world;
    at(state, 65);
    const ground = standingHeight(fire.standX, fire.standZ);
    expect(state.world.waterLevel - ground).toBeGreaterThan(1);
    state.characters.yara.inventory = [];
    state.dropped = { drop_1: { item: 'clay', count: 2, x: fire.standX, z: fire.standZ }, drop_2: { item: 'bait', count: 1, x: fire.standX + 0.6, z: fire.standZ } };
    expect(SINKS.has('clay')).toBe(true);
    expect(describeTarget(state, 'drop_1', standingHeight)?.y).toBeCloseTo(ground + PILE_LIFT);
    expect(describeTarget(state, 'drop_2', standingHeight)?.y).toBeCloseTo(state.world.waterLevel + PILE_LIFT);
    teleport(state, 'yara', { x: fire.standX + 3, z: fire.standZ });
    run(world, 0.3);
    act(world, 'drop_1', 'pick_up', undefined, 8);
    act(world, 'drop_2', 'pick_up', undefined, 5);
    expect(state.characters.yara.inventory).toEqual(['clay', 'clay', 'bait']);
  });
});
