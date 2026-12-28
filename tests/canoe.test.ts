import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { MOTOR } from '../src/data/rules';
import { decode, encode, type Pose } from '../src/net/snapshot';
import { getIn, HULL, wayOn, watched } from '../src/sim/boating';
import { teleport } from '../src/sim/debug';
import { angleDelta } from '../src/sim/math';
import { beginStory } from '../src/sim/story';
import { floodPeakHours, waterLevelAt } from '../src/sim/water';
import type { AgentState, Body } from '../src/sim/types';
import { IDLE_INTENT, stepWorld, submitIntent, type World } from '../src/sim/world';
import { buildCanoes } from '../src/view/canoe';
import type { Assets } from '../src/view/assets';
import { initCharacterFactory } from '../src/view/character';
import { CharacterLayer } from '../src/view/characters';
import { createMaterials } from '../src/view/materials';
import { newWorld } from './helpers';
import { blankSurfaces, loadCharacterAssets } from './viewHelpers';

const TICK = 1 / 60;
const me = (world: World): AgentState => world.state.agents[world.state.playerChar!];

function steps(world: World, seconds: number, each: (body: Body) => void = () => undefined): void {
  for (let i = 0; i < Math.round(seconds * 60); i += 1) {
    stepWorld(world, TICK);
    each(me(world).body);
  }
}

const steer = (world: World, yaw: number, on = 1): void => submitIntent(world, { ...IDLE_INTENT, move: { x: 0, y: on }, look: { yaw, pitch: 0 } });
const ask = (world: World, canoe: string, affordanceId: string): void => submitIntent(world, { ...IDLE_INTENT, affordance: { targetId: canoe, affordanceId } });

/** Already sitting in a canoe on open water, pointing down the river. */
function afloat(): World {
  const world = newWorld('yara');
  const { state } = world;
  const canoe = state.canoes.canoe_port_b;
  Object.assign(canoe, { x: -100, z: 244, yaw: Math.PI / 2, riderId: 'yara' });
  getIn(state, me(world).body, 'canoe_port_b');
  me(world).body.boat!.step = null;
  return world;
}

describe('a canoe on the water', () => {
  it('takes time to get going, glides on when the paddling stops, and goes no faster than it can be paddled', () => {
    const world = afloat();
    const { body } = me(world);
    steer(world, Math.PI / 2);
    steps(world, 0.5);
    expect(wayOn(body)).toBeLessThan(MOTOR.canoeCruise * 0.4);
    steps(world, 9);
    const speed = wayOn(body);
    expect(speed).toBeGreaterThan(MOTOR.canoeCruise * 0.75);
    expect(speed).toBeLessThan(MOTOR.canoeCruise * 1.25);
    steer(world, 0, 0);
    steps(world, 2);
    expect(wayOn(body)).toBeGreaterThan(speed * 0.45);
    steps(world, 14);
    expect(wayOn(body)).toBeLessThan(speed * 0.2);
  });

  it('paddles on both sides in turn to go straight', () => {
    const world = afloat();
    steer(world, Math.PI / 2);
    const sides: number[] = [];
    steps(world, 14, (body) => {
      if (body.boat!.stroke === 'drive' && sides[sides.length - 1] !== body.boat!.side) sides.push(body.boat!.side);
    });
    expect(sides.length).toBeGreaterThan(3);
    expect(Math.abs(angleDelta(me(world).body.yaw, Math.PI / 2))).toBeLessThan(0.12);
  });

  it('turns by paddling on the outside, and the bow takes its time coming round', () => {
    for (const way of [1, -1] as const) {
      const world = afloat();
      const { body } = me(world);
      steer(world, Math.PI / 2);
      steps(world, 5);
      const from = body.yaw;
      steer(world, from + way * 1.4);
      const sides: number[] = [];
      let fastest = 0;
      steps(world, 0.5);
      expect(Math.abs(angleDelta(from, body.yaw))).toBeLessThan(0.45);
      steps(world, 1.6, () => {
        if (body.boat!.phase > 0 && body.boat!.phase < 0.5) sides.push(body.boat!.side);
        fastest = Math.max(fastest, Math.abs(body.boat!.spin));
      });
      // Turning left is done on the right.
      expect(sides.length).toBeGreaterThan(0);
      expect(new Set(sides)).toEqual(new Set([-way]));
      expect(fastest).toBeLessThan(1.6);
      steps(world, 5);
      expect(Math.abs(angleDelta(body.yaw, from + way * 1.4))).toBeLessThan(0.25);
    }
  });
});

describe('getting in and out', () => {
  it('climbs down the ladder at the port, sits, and lands back up it, without a jump anywhere', () => {
    const world = newWorld('yara');
    teleport(world.state, 'yara', { x: -155, z: 228 });
    const { body } = me(world);
    let last = { ...watched(body, world.state.world.waterLevel) };
    let leap = 0;
    const by = new Set<string>();
    const watch = (): void => {
      const now = watched(body, world.state.world.waterLevel);
      leap = Math.max(leap, Math.hypot(now.x - last.x, now.y - last.y, now.z - last.z));
      last = { ...now };
      if (body.boat?.step) by.add(`${body.boat.step.way} ${body.boat.step.by}`);
    };
    ask(world, 'canoe_port_b', 'board');
    steps(world, 12, watch);
    expect(body.mode).toBe('canoe');
    expect(body.boat?.step).toBeNull();
    ask(world, 'canoe_port_b', 'land');
    steps(world, 16, watch);
    expect(body.mode).toBe('foot');
    expect(body.y).toBeGreaterThan(world.state.world.waterLevel + 2);
    expect([...by]).toEqual(['in ladder', 'out ladder']);
    expect(leap).toBeLessThan(0.15);
    expect(world.state.canoes.canoe_port_b.riderId).toBeNull();
  });

  it('puts the other lover in the bow, clear of the paddler', () => {
    const world = newWorld('yara');
    const { state } = world;
    state.clock.hours = floodPeakHours();
    state.world.waterLevel = waterLevelAt(state.clock.hours);
    state.ending = { id: 'ending_a', converged: true, coda: 'tender' };
    beginStory(state);
    const canoe = state.canoes.canoe_bluff;
    teleport(state, 'yara', { x: canoe.x + 2.2, z: canoe.z - 1 });
    const { yara, kaue } = state.agents;
    Object.assign(kaue.body, { x: yara.body.x + 1, z: yara.body.z + 1, y: yara.body.y });
    ask(world, 'canoe_bluff', 'board');
    let along = -9;
    steps(world, 16, () => {
      if (kaue.body.boat?.step) along = kaue.body.boat.step.along;
    });
    expect(yara.body.boat).toMatchObject({ seat: 'stern', step: null });
    expect(kaue.body.boat).toMatchObject({ seat: 'bow', step: null });
    expect(along - HULL.stern).toBeGreaterThan(0.8);
  });
});

describe('the same canoe for the other player', () => {
  it('carries the stroke and the climbing in and out', () => {
    const world = afloat();
    const { body } = me(world);
    steer(world, 2.4);
    steps(world, 2.3);
    const send = (): Body['boat'] => {
      const pose: Pose = { n: 1, x: body.x, y: body.y, z: body.z, vx: 0, vy: 0, vz: 0, yaw: body.yaw, mode: 'canoe', anim: 'idle', grounded: false, climb: null, boat: body.boat };
      return decode(encode({ seq: 1, at: 1, hours: 1, seconds: 1, speed: 1, ack: 1, ackAge: 0, led: 'free', poses: [pose] }))!.poses[0].boat;
    };
    const got = send()!;
    expect(got).toMatchObject({ seat: 'stern', stroke: body.boat!.stroke, side: body.boat!.side });
    expect(got.phase).toBeCloseTo(body.boat!.phase, 1);
    expect(got.spin).toBeCloseTo(body.boat!.spin, 2);
    body.boat!.step = { way: 'out', t: 1.25, x: 12.5, y: 0.4, z: -80.25, yaw: 1.2, along: -1.125, side: -1, by: 'ladder' };
    const step = send()!.step!;
    expect(step).toMatchObject({ way: 'out', side: -1, by: 'ladder' });
    for (const key of ['t', 'x', 'y', 'z', 'yaw', 'along'] as const) expect(step[key]).toBeCloseTo(body.boat!.step[key], 1);
  });
});

describe('the paddler', () => {
  beforeAll(async () => initCharacterFactory(await loadCharacterAssets()));

  it('keeps both hands on the shaft through every stroke, and dips the blade in the water', () => {
    const world = afloat();
    const { state } = world;
    const scene = new THREE.Scene();
    const canoes = buildCanoes(scene, createMaterials(blankSurfaces() as unknown as Assets));
    const heard: string[] = [];
    const layer = new CharacterLayer(scene, (moment) => heard.push(moment), null, null, canoes.get);
    const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 900);
    const { body } = me(world);
    steer(world, Math.PI / 2);
    let off = 0;
    let deepest = 9;
    let time = 0;
    const [head, end, at] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < 60 * 9; i += 1) {
      stepWorld(world, TICK);
      time += TICK;
      camera.position.set(body.x - 4, 3, body.z);
      camera.lookAt(body.x, 0.6, body.z);
      camera.updateMatrixWorld(true);
      canoes.update(state, time);
      layer.update(state, camera, TICK);
      if (i < 60) continue;
      const { paddle } = canoes.get('canoe_port_b')!;
      paddle.updateMatrixWorld(true);
      paddle.getWorldPosition(head);
      end.set(0, 1.4, 0).applyMatrix4(paddle.matrixWorld);
      const shaft = new THREE.Line3(head, end);
      for (const side of ['l', 'r']) {
        const palm = (layer.get('yara')!.root.getObjectByName(`hand_${side}`) as THREE.Object3D).getWorldPosition(new THREE.Vector3());
        off = Math.max(off, shaft.closestPointToPoint(palm, true, at).distanceTo(palm));
      }
      deepest = Math.min(deepest, end.y - state.world.waterLevel);
    }
    // From the wrist to the middle of a closed fist is about ten centimetres.
    expect(off).toBeLessThan(0.17);
    expect(deepest).toBeLessThan(-0.1);
    expect(heard.filter((moment) => moment === 'dip').length).toBeGreaterThan(4);
  });
});
