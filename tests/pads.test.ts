import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { MOTOR, PAD } from '../src/data/rules';
import { decode, encode, type Pose } from '../src/net/snapshot';
import { affordancesFor, describeTarget } from '../src/sim/affordances';
import { getLayout } from '../src/sim/layout';
import { lieUnder, padNear, padOf, padTop, padUnder, startHaul, type Pad } from '../src/sim/pads';
import { reposeOf } from '../src/sim/repose';
import { standingHeight } from '../src/sim/state';
import type { AgentState, Body } from '../src/sim/types';
import { IDLE_INTENT, stepWorld, submitIntent, type World } from '../src/sim/world';
import { initCharacterFactory } from '../src/view/character';
import { CharacterLayer } from '../src/view/characters';
import { LilyPads } from '../src/view/lilies';
import { newWorld, run } from './helpers';
import { loadCharacterAssets } from './viewHelpers';

const me = (world: World): AgentState => world.state.agents[world.state.playerChar!];

/** A pad with water round it too deep to stand in, and nothing else near. */
function deepPad(world: World): Pad {
  const level = world.state.world.waterLevel;
  const clear = getLayout().lilies.flatMap((_, index) => padOf(index, level) ?? []).find((pad) => {
    const deep = [0, 1, 2, 3, 4, 5, 6, 7].every((k) => level - standingHeight(pad.x + Math.sin(k) * 3, pad.z + Math.cos(k) * 3) > 1.05);
    const alone = getLayout().lilies.every((other, i) => i === pad.index || Math.hypot(other.x - pad.x, other.z - pad.z) > 5);
    return deep && alone && getLayout().colliders.clearance(pad.x, pad.z) > 4;
  });
  if (!clear) throw new Error('no pad in open water');
  return clear;
}

/** The player in the water, `gap` metres south of the edge and facing it, at noon on the second day. */
function swimming(gap = 0.6): { world: World; pad: Pad; body: Body } {
  const world = newWorld('yara');
  world.state.clock.hours = 36;
  stepWorld(world, 1 / 60);
  const pad = deepPad(world);
  const { body } = me(world);
  Object.assign(body, { x: pad.x, z: pad.z - pad.r - gap, y: world.state.world.waterLevel - MOTOR.swimSubmerge, yaw: 0, mode: 'swim', grounded: false });
  return { world, pad, body };
}

const steer = (world: World, x: number, y: number, jump = false): void => submitIntent(world, { ...IDLE_INTENT, move: { x, y }, jump, look: { yaw: 0, pitch: 0 } });

/** Presses Jump beside the pad, lets go, and waits until they are up. */
function up(gap?: number): ReturnType<typeof swimming> {
  const scene = swimming(gap);
  steer(scene.world, 0, 0, true);
  stepWorld(scene.world, 1 / 60);
  steer(scene.world, 0, 0);
  run(scene.world, PAD.seconds + 0.2);
  return scene;
}

describe('lily pads', () => {
  it('are climbed onto with Jump, over the edge and up, and hold whoever is on them', () => {
    const { world, pad, body } = swimming();
    steer(world, 0, 0, true);
    stepWorld(world, 1 / 60);
    expect(body.haul?.pad).toBe(pad.index);
    steer(world, 0, 0);
    let [x, y, z] = [body.x, body.y, body.z];
    for (let i = 0; i < PAD.seconds * 60 + 5; i += 1) {
      stepWorld(world, 1 / 60);
      expect(Math.hypot(body.x - x, body.y - y, body.z - z)).toBeLessThan(0.05);
      [x, y, z] = [body.x, body.y, body.z];
    }
    expect(body.haul).toBeNull();
    expect(padUnder(body, world.state.world.waterLevel)?.index).toBe(pad.index);
    run(world, 5);
    expect(body.mode).toBe('foot');
    expect(body.y).toBeCloseTo(padTop(world.state.world.waterLevel), 3);
  });

  it('are swum to from further off when the player asks to climb on, or double taps one', () => {
    for (const ask of ['wheel', 'double tap']) {
      const { world, pad, body } = swimming(6);
      submitIntent(world, ask === 'wheel' ? { ...IDLE_INTENT, affordance: { targetId: `pad_${pad.index}`, affordanceId: 'climb_pad' } } : { ...IDLE_INTENT, travel: { x: pad.x + 0.2, z: pad.z } });
      run(world, 10);
      expect(padUnder(body, world.state.world.waterLevel)?.index, ask).toBe(pad.index);
    }
  });

  it('offer climbing on from the water, and sitting once on them', () => {
    const offered = ({ world, pad }: ReturnType<typeof swimming>): string[] => affordancesFor(world.state, me(world), describeTarget(world.state, `pad_${pad.index}`, standingHeight)!).map(({ id }) => id);
    expect(offered(swimming())).toEqual(['climb_pad']);
    const scene = up();
    expect(offered(scene)).toEqual(['sit_pad']);
    submitIntent(scene.world, { ...IDLE_INTENT, affordance: { targetId: `pad_${scene.pad.index}`, affordanceId: 'sit_pad' } });
    run(scene.world, 2);
    expect(reposeOf(me(scene.world))).toMatchObject({ kind: 'floor', x: scene.body.x, y: scene.body.y });
  });

  it('can be walked about on, jumped on, and left over the edge', () => {
    const { world, pad, body } = up();
    const level = () => world.state.world.waterLevel;
    steer(world, 0, 0, true);
    stepWorld(world, 1 / 60);
    steer(world, 0, 0);
    run(world, 0.15);
    expect(body.grounded).toBe(false);
    run(world, 1);
    expect(padUnder(body, level())?.index).toBe(pad.index);
    steer(world, 0, 1);
    run(world, 2);
    steer(world, 0, 0);
    run(world, 1);
    expect(body.mode).toBe('swim');
    expect(Math.hypot(body.x - pad.x, body.z - pad.z)).toBeGreaterThan(pad.r + 0.4);
  });

  it('turn a swimmer aside instead of letting them through', () => {
    const { world, pad, body } = swimming(2);
    body.x += 0.1;
    steer(world, 0, 1);
    let nearest = Infinity;
    for (let i = 0; i < 60 * 6; i += 1) {
      stepWorld(world, 1 / 60);
      nearest = Math.min(nearest, Math.hypot(body.x - pad.x, body.z - pad.z) - pad.r);
    }
    expect(nearest).toBeGreaterThan(PAD.clear - 0.1);
    expect(body.mode).toBe('swim');
  });

  it('do not stop a long fall', () => {
    const { world, pad, body } = swimming();
    Object.assign(body, { x: pad.x, z: pad.z, y: world.state.world.waterLevel + 6, mode: 'foot', grounded: false, vy: 0, peak: world.state.world.waterLevel + 6 });
    run(world, 2);
    expect(body.mode).toBe('swim');
  });

  it('never become the dry ground a tired swimmer is carried back to', () => {
    const { world, pad } = up();
    run(world, 3);
    const spot = world.dryGround.get('yara');
    expect(!spot || Math.hypot(spot.x - pad.x, spot.z - pad.z) > pad.r).toBe(true);
  });

  it('lie on the mud, and hold nobody, until the river reaches them', () => {
    const { world, pad } = swimming();
    const ground = standingHeight(pad.x, pad.z);
    expect(padOf(pad.index, ground + 0.05)).toBeNull();
    expect(padNear(pad.x, pad.z, world.state.world.waterLevel)?.index).toBe(pad.index);
  });

  it('go down under the feet of whoever is on them, exactly as far as the sim says', () => {
    const { pad } = swimming();
    for (const [dx, dz] of [[0, 0], [pad.r * 0.8, 0], [-0.3, 0.4]]) {
      const lie = lieUnder(pad, [{ x: pad.x + dx, z: pad.z + dz, share: 1 }]);
      expect(lie.up + lie.tiltX * dx + lie.tiltZ * dz).toBeCloseTo(-PAD.sinks, 6);
      // The far side comes up.
      expect(lie.tiltX * dx + lie.tiltZ * dz).toBeLessThanOrEqual(0);
    }
  });

  it('are told of to a second player', () => {
    const { body, world, pad } = swimming();
    startHaul(body, pad);
    run(world, 1);
    const pose: Pose = { n: 1, x: body.x, y: body.y, z: body.z, yaw: body.yaw, vx: 0, vy: 0, vz: 0, mode: body.mode, grounded: true, anim: 'idle', climb: null, haul: body.haul };
    const other: Pose = { ...pose, n: 2, haul: null };
    const read = decode(encode({ seq: 1, at: 0, hours: 0, seconds: 0, speed: 1, ack: 0, ackAge: 0, led: 'held', poses: [pose, other] }));
    expect(read?.poses[0].haul).toMatchObject({ pad: pad.index });
    expect(read?.poses[0].haul?.t).toBeCloseTo(body.haul!.t, 3);
    expect(read?.poses[0].haul?.angle).toBeCloseTo(Math.atan2(Math.sin(body.haul!.angle), Math.cos(body.haul!.angle)), 3);
    expect(read?.poses[1]).toMatchObject({ n: 2 });
  });
});

describe('climbing onto a lily pad, as it is seen', () => {
  beforeAll(async () => initCharacterFactory(await loadCharacterAssets()));

  it('puts both palms on the leaf, keeps the knees above it, and ends standing without a jerk', () => {
    const { world, pad, body } = swimming();
    const layer = new CharacterLayer(new THREE.Scene());
    const camera = new THREE.PerspectiveCamera(55, 0.5, 0.1, 400);
    const lilies = new LilyPads(new THREE.Scene(), getLayout().lilies);
    startHaul(body, pad);
    let last: THREE.Vector3 | null = null;
    for (let i = 0; i < PAD.seconds * 60 + 40; i += 1) {
      stepWorld(world, 1 / 60);
      const level = world.state.world.waterLevel;
      camera.position.set(body.x - 3, level + 2, body.z);
      camera.lookAt(body.x, level, body.z);
      camera.updateMatrixWorld(true);
      layer.update(world.state, camera, 1 / 60);
      lilies.update(level, i / 60, [body]);
      const { poser, root } = layer.get('yara')!;
      root.updateMatrixWorld(true);
      const inside = (point: THREE.Vector3): boolean => Math.hypot(point.x - pad.x, point.z - pad.z) < pad.r;
      const t = body.haul?.t ?? 1;
      if (t > 0.18 && t < 0.68) for (const side of ['l', 'r']) {
        const hand = poser.joint(`hand_${side}`);
        expect(inside(hand), `${side} hand at ${t.toFixed(2)}`).toBe(true);
        expect(Math.abs(hand.y - padTop(level)), `${side} hand at ${t.toFixed(2)}`).toBeLessThan(0.125);
      }
      for (const joint of ['calf_l', 'calf_r', 'foot_l', 'foot_r']) {
        const at = poser.joint(joint);
        if (inside(at) && t > 0.45) expect(at.y, `${joint} at ${t.toFixed(2)}`).toBeGreaterThan(padTop(level) - 0.02);
      }
      const hips = poser.joint('pelvis');
      if (last) expect(hips.distanceTo(last), `hips at ${t.toFixed(2)}`).toBeLessThan(0.06);
      last = hips;
    }
    expect(layer.get('yara')!.root.rotation.x).toBe(0);
  });
});
