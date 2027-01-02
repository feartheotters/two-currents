import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { teleport } from '../src/sim/debug';
import { getLayout } from '../src/sim/layout';
import { bedTaken, freeBed, getSeats, groundBed, reposeOf, seatOf } from '../src/sim/repose';
import { playerAgent, standingHeight } from '../src/sim/state';
import type { AgentState, ObjectType, WorldObject } from '../src/sim/types';
import { stepWorld, submitIntent, type World } from '../src/sim/world';
import { IDLE_INTENT } from '../src/sim/players';
import { createCharacter, initCharacterFactory, type Character } from '../src/view/character';
import { hammockSag, ReposePose } from '../src/view/reposePose';
import { newWorld } from './helpers';
import { loadCharacterAssets } from './viewHelpers';

beforeAll(async () => {
  initCharacterFactory(await loadCharacterAssets());
});

const run = (world: World, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 60) stepWorld(world, 1 / 60);
};
const first = (type: ObjectType): WorldObject => {
  const found = getLayout().objects.find((object) => object.type === type);
  if (!found) throw new Error(`no ${type}`);
  return found;
};
function use(world: World, targetId: string, affordanceId: string): AgentState {
  const player = playerAgent(world.state);
  if (!player) throw new Error('no player');
  if (targetId !== 'self') teleport(world.state, player.id, targetId);
  submitIntent(world, { ...IDLE_INTENT, affordance: { targetId, affordanceId } });
  run(world, 0.5);
  return player;
}
function drawn(world: World, agent: AgentState): { character: Character; repose: ReposePose; at: (bone: string) => THREE.Vector3 } {
  const character = createCharacter(agent.variant, { id: agent.id, appearance: agent.appearance });
  const { body } = agent;
  character.root.position.set(body.x, body.y, body.z);
  character.root.rotation.y = body.yaw;
  character.setAnim(agent.anim);
  character.update(1);
  const repose = new ReposePose(character.root, character.poser);
  repose.update(world.state, agent, 2, true, 1);
  character.root.updateMatrixWorld(true);
  return { character, repose, at: (bone) => character.poser.joint(bone) };
}

describe('sitting', () => {
  it('is cross-legged on the ground when there is no seat', () => {
    for (const who of ['yara', 'kaue'] as const) {
      const world = newWorld(who);
      teleport(world.state, who, first('peach_palm').id);
      const player = use(world, 'self', 'sit_here');
      expect(seatOf(player)).toBeNull();
      expect(player.anim).toBe('sitGround');
      const { at } = drawn(world, player);
      const ground = standingHeight(player.body.x, player.body.z);
      expect(at('pelvis').y - ground).toBeLessThan(0.2);
      // Knees apart and low, shins crossed.
      const left = new THREE.Vector3(Math.cos(player.body.yaw), 0, -Math.sin(player.body.yaw));
      const across = (bone: string) => at(bone).sub(at('pelvis')).dot(left);
      expect(across('calf_l')).toBeGreaterThan(0.2);
      expect(across('calf_r')).toBeLessThan(-0.2);
      expect(across('foot_l')).toBeLessThan(0);
      expect(across('foot_r')).toBeGreaterThan(0);
    }
  });

  it('is on the seat when there is one', () => {
    for (const [target, affordance] of [[first('seat').id, 'sit'], ['plaza_fire', 'sit']] as const) {
      const world = newWorld('yara');
      const player = use(world, target, affordance);
      expect(player.anim).toBe('sit');
      const seat = seatOf(player);
      if (!seat) throw new Error('no seat');
      const { at } = drawn(world, player);
      expect(Math.hypot(at('pelvis').x - seat.x, at('pelvis').z - seat.z)).toBeLessThan(seat.half + 0.05);
      expect(at('pelvis').y - seat.y).toBeGreaterThan(0.05);
      expect(at('pelvis').y - seat.y).toBeLessThan(0.15);
    }
  });

  it('has a seat at every place where people sit to work', () => {
    for (const spot of getLayout().objects.filter(({ type, tag }) => type === 'workspot' && tag === 'sit')) expect(getSeats().some(({ x, z }) => Math.hypot(x - spot.standX, z - spot.standZ) < 0.1), spot.id).toBe(true);
  });
});

describe('resting', () => {
  const places: Array<[string, () => string, string]> = [['a platform', () => first('platform').id, 'rest'], ['a hammock', () => first('hammock').id, 'rest'], ['a floor mat', () => first('floor_mat').id, 'rest'], ['the ground by a fire', () => 'plaza_fire', 'rest']];
  for (const [name, target, affordance] of places) {
    it(`is lying down on ${name}`, () => {
      for (const who of ['yara', 'kaue'] as const) {
        const world = newWorld(who);
        const player = use(world, target(), affordance);
        expect(player.anim).toBe('lie');
        const place = reposeOf(player);
        if (!place) throw new Error('nowhere');
        const { at, character, repose } = drawn(world, player);
        const surface = (point: THREE.Vector3) => {
          if (place.kind === 'ground') return standingHeight(point.x, point.z);
          return place.y + (place.kind === 'hammock' ? hammockSag((point.x - place.x) * Math.sin(place.yaw) + (point.z - place.z) * Math.cos(place.yaw)) : 0);
        };
        for (const bone of ['pelvis', 'spine_03', 'Head', 'calf_l', 'calf_r', 'foot_l', 'foot_r', 'hand_l', 'hand_r']) {
          const above = at(bone).y - surface(at(bone));
          expect(above, `${who} ${bone}`).toBeGreaterThan(0.01);
          expect(above, `${who} ${bone}`).toBeLessThan(0.42);
        }
        expect(Math.hypot(at('pelvis').x - place.x, at('pelvis').z - place.z)).toBeLessThan(0.1);
        // Shoulders down, and the head on the same bed, not hung backward from the neck.
        const nest = place.kind === 'hammock' ? 0.14 : 0;
        expect(at('neck_01').y - surface(at('neck_01')), `${who} shoulders`).toBeLessThan(0.15 + nest);
        expect(at('Head').y - surface(at('Head')), `${who} head`).toBeLessThan(0.13 + nest);
        expect(at('neck_01').y - at('Head').y, `${who} neck`).toBeLessThan(0.05);
        // The face looks up, and the crown points away from the feet.
        const face = character.poser.partAt('face').sub(at('Head')).normalize();
        expect(face.y, `${who} face`).toBeGreaterThan(0.6);
        const feet = new THREE.Vector3(Math.sin(place.yaw), 0, Math.cos(place.yaw));
        expect(at('Head').sub(at('neck_01')).normalize().dot(feet), `${who} neck along the bed`).toBeLessThan(-0.85);
        // Hair lies on what they lie on, not on the floor of the house under a hammock.
        expect(Math.abs((repose.bed ?? -9) - surface(at('neck_01'))), `${who} hair`).toBeLessThan(0.15);
        // Stretched out, not curled up.
        expect(at('Head').distanceTo(at('foot_l'))).toBeGreaterThan(1.2);
      }
    });
  }

  it('is not for two in one bed', () => {
    const world = newWorld('yara');
    const player = use(world, 'maloca_0_hammock_b', 'rest');
    const { kaue, taina } = world.state.agents;
    expect(bedTaken(world.state, 'maloca_0_hammock_b', kaue)).toBe(true);
    expect(freeBed(world.state, taina)?.id).toBe('maloca_0_hammock_a');
    taina.homeId = 'maloca_0_hammock_b';
    expect(freeBed(world.state, taina)?.type).toBe('platform');
    expect(player.task.targetId).toBe('maloca_0_hammock_b');
  });

  it('finds clear ground, off the seat and away from the fire', () => {
    const world = newWorld('yara');
    teleport(world.state, 'yara', 'plaza_fire');
    const spot = groundBed(world.state, world.state.agents.yara);
    if (!spot) throw new Error('no ground');
    for (const d of [-0.85, 0, 0.85]) for (const seat of getSeats()) expect(Math.hypot(spot.x + Math.sin(spot.yaw) * d - seat.x, spot.z + Math.cos(spot.yaw) * d - seat.z)).toBeGreaterThan(0.6);
  });
});
