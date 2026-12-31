import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { decode, encode } from '../src/net/snapshot';
import { DIVE, MOTOR } from '../src/data/rules';
import { EAGLES } from '../src/data/steeds';
import { createBody, NO_MOVE, stepMotor, type MotorEnv } from '../src/sim/controller';
import { diveLean } from '../src/sim/dive';
import { getLayout } from '../src/sim/layout';
import { getOffSteed, takeSeat } from '../src/sim/steeds';
import { playerAgent } from '../src/sim/state';
import type { Body, CharId, Landing, MoveCommand } from '../src/sim/types';
import { IDLE_INTENT, stepWorld, submitIntent, type World } from '../src/sim/world';
import { initCharacterFactory } from '../src/view/character';
import { CharacterLayer } from '../src/view/characters';
import { newWorld } from './helpers';
import { loadCharacterAssets } from './viewHelpers';

beforeAll(async () => initCharacterFactory(await loadCharacterAssets()));

const DT = 1 / 60;
const JUMP: MoveCommand = { ...NO_MOVE, jump: true, jumpHeld: true };

/** A deck that ends at z = 0, at height `top`, beside water with its surface at 0. */
function pier(top: number, depth: number): MotorEnv {
  const ground = (_x: number, z: number): number => (z > 0 ? -depth : top);
  return { waterLevel: 0, ground, surface: ground, resolve: (x, z) => ({ x, z, hit: false }) };
}

function play(body: Body, env: MotorEnv, first: MoveCommand, then: MoveCommand = NO_MOVE, seconds = 6): { path: Body[]; landings: Landing[] } {
  const path: Body[] = [];
  const landings: Landing[] = [];
  for (let i = 0; i < seconds / DT; i += 1) {
    const landing = stepMotor(body, i === 0 ? first : then, env, DT);
    if (landing) landings.push(landing);
    path.push({ ...body, dive: body.dive && { ...body.dive } });
  }
  return { path, landings };
}

/** The player on the end of the long pier, looking out over the river. */
function onPier(id: CharId, back = 0.5): { world: World; body: Body } {
  const world = newWorld(id);
  world.state.clock.hours = 34;
  stepWorld(world, DT);
  const player = playerAgent(world.state);
  if (!player) throw new Error('no player');
  const end = getLayout().ladders.reduce((far, one) => (one.z > far.z ? one : far));
  Object.assign(player.body, createBody(end.x - end.outX * back, end.top, end.z - end.outZ * back, Math.atan2(end.outX, end.outZ)));
  return { world, body: player.body };
}

describe('diving', () => {
  it('off the eagle takes a press of its own, not the one that got them off', () => {
    const { world, body } = onPier('yara');
    const level = world.env.waterLevel;
    const off = (): void => {
      Object.assign(body, { dive: null, x: -169, y: level + 9, z: 262 });
      takeSeat(body, EAGLES[0].id, 1, { x: -169, y: level + 9, z: 262, yaw: 0 });
      getOffSteed(body, body.ride!);
    };
    const hold = (jump: boolean, seconds: number): boolean => {
      let dived = false;
      for (let t = 0; t < seconds; t += DT) {
        submitIntent(world, { ...IDLE_INTENT, jump });
        stepWorld(world, DT);
        dived ||= body.dive !== null;
      }
      return dived;
    };
    off();
    expect(hold(true, 3)).toBe(false);
    hold(false, 0.5);
    off();
    expect(hold(false, 0.1)).toBe(false);
    expect(hold(true, 5)).toBe(true);
    expect(body).toMatchObject({ mode: 'swim', dive: null });
  });

  it('turns a jump at the water into a dive, and ends swimming', () => {
    const { path, landings } = play(createBody(0, 1.2, -0.4), pier(1.2, 4), JUMP);
    const stages = path.map(({ dive }) => dive?.stage ?? 'none').filter((stage, i, all) => stage !== all[i - 1]);
    expect(stages).toEqual(['gather', 'fly', 'under', 'none']);
    expect(path[path.length - 1]).toMatchObject({ mode: 'swim', y: -MOTOR.swimSubmerge });
    expect(landings).toHaveLength(1);
    expect(landings[0].depth).toBe(4);
  });

  it('goes in head first along its own line', () => {
    for (const [top, speed] of [[0.4, 0], [1.2, 0], [3, 0], [1.2, MOTOR.runSpeed]]) {
      const cmd = speed > 0 ? { ...JUMP, dirZ: 1 } : JUMP;
      const { path } = play({ ...createBody(0, top, -0.4 - speed * 0.12), vz: speed }, pier(top, 5), cmd);
      const entry = path.find(({ dive }) => dive?.stage === 'under');
      if (!entry?.dive) throw new Error(`no dive from ${top} m`);
      const lean = diveLean(entry.dive, 0);
      expect(lean, `${top} m`).toBeGreaterThan(Math.PI * 0.6);
      expect(lean).toBeLessThan(Math.PI);
    }
  });

  it('moves without a jolt from the first bend of the knees to the first stroke', () => {
    const { path } = play(createBody(0, 1.2, -0.4), pier(1.2, 5), JUMP);
    const last = path.findIndex(({ dive }, i) => i > 10 && !dive);
    for (let i = 2; i < last; i += 1) {
      if (path[i].dive?.stage === 'fly' && path[i - 1].dive?.stage === 'gather') continue;
      if (path[i - 1].dive?.stage === 'fly' && path[i - 2].dive?.stage === 'gather') continue;
      expect(Math.abs(path[i].y - 2 * path[i - 1].y + path[i - 2].y), `y at ${i}`).toBeLessThan(0.02);
      expect(Math.abs(path[i].z - 2 * path[i - 1].z + path[i - 2].z), `z at ${i}`).toBeLessThan(0.02);
    }
  });

  it('leaves it a plain jump where the water is too shallow, too far, or in the way of something', () => {
    const jumps = (body: Body, env: MotorEnv): void => {
      stepMotor(body, JUMP, env, DT);
      expect(body.dive ?? null).toBeNull();
      expect(body.vy).toBeGreaterThan(0);
    };
    jumps(createBody(0, 0.5, -0.4), pier(0.5, DIVE.shallowest - 0.1));
    // The higher the start, the deeper it has to be.
    jumps(createBody(0, 4, -0.4), pier(4, DIVE.shallowest + 0.2));
    jumps(createBody(0, 1.2, -6), pier(1.2, 5));
    jumps({ ...createBody(0, 1.2, -0.4), yaw: Math.PI }, pier(1.2, 5));
    jumps(createBody(0, 1.2, -0.4), { ...pier(1.2, 5), resolve: (x, z) => ({ x, z, hit: z > 1 }) });
    jumps(createBody(0, 1.2, -0.4), { ...pier(1.2, 5), boatAt: (_x, z) => z > 1 });
  });

  it('waits for the edge when a runner asks a little early, and jumps at once when there is no water ahead', () => {
    const run: MoveCommand = { ...NO_MOVE, dirZ: 1 };
    const from = (z: number, depth: number) => play({ ...createBody(0, 1.2, z), vz: MOTOR.runSpeed }, pier(1.2, depth), { ...run, jump: true }, run, 4).path;
    const early = from(-3.6, 5);
    expect(early[0].dive ?? null).toBeNull();
    expect(early[0].grounded).toBe(true);
    expect(early.slice(0, 40).some(({ dive }) => dive)).toBe(true);
    expect(from(-3.6, 0.6)[0].vy).toBeGreaterThan(0);
    expect(from(-9, 5)[0].vy).toBeGreaterThan(0);
  });

  it('never takes the hips to the bottom', () => {
    for (const depth of [1.4, 1.8, 2.5, 6]) {
      const { path } = play(createBody(0, 0.3, -0.4), pier(0.3, depth), JUMP);
      expect(path.some(({ dive }) => dive?.stage === 'under')).toBe(true);
      for (const { y, dive } of path) if (dive?.stage === 'under') expect(y + DIVE.hips).toBeGreaterThan(-depth + 0.25);
    }
  });

  it('lets someone falling from high up turn over while they hold Jump, and not otherwise', () => {
    const fall = (cmd: MoveCommand) => play({ ...createBody(0, 9, 3), vz: 2, grounded: false, airTime: 1, peak: 9 }, pier(1, 6), cmd, cmd);
    expect(fall(JUMP).path.some(({ dive }) => dive?.from === 'air')).toBe(true);
    expect(fall(NO_MOVE).path.every(({ dive }) => !dive)).toBe(true);
  });

  it('works from the pier, costs no health, and can be steered as they glide', () => {
    const { world, body } = onPier('kaue');
    const health = world.state.characters.kaue.stats.health;
    const events = [];
    for (let i = 0; i < 60 * 4; i += 1) {
      submitIntent(world, { ...IDLE_INTENT, look: { yaw: 0, pitch: 0 }, move: i > 70 ? { x: 1, y: 0 } : { x: 0, y: 0 }, jump: i === 0 });
      events.push(...stepWorld(world, DT));
    }
    expect(body).toMatchObject({ mode: 'swim', dive: null });
    expect(events.filter(({ type }) => type === 'plunge')).toHaveLength(1);
    expect(world.state.characters.kaue.stats.health).toBe(health);
  });

  it('goes over the side of a canoe, and leaves it empty', () => {
    const { world, body } = onPier('yara');
    const [id, canoe] = Object.entries(world.state.canoes)[0];
    Object.assign(canoe, { x: -169, z: 262, yaw: 0, riderId: 'yara' });
    Object.assign(body, { x: -169, z: 262, yaw: 0, mode: 'canoe', canoeId: id });
    for (let i = 0; i < 30; i += 1) stepWorld(world, DT);
    submitIntent(world, { ...IDLE_INTENT, jump: true });
    stepWorld(world, DT);
    expect(body.dive).toMatchObject({ from: 'boat' });
    submitIntent(world, IDLE_INTENT);
    for (let i = 0; i < 60 * 4; i += 1) stepWorld(world, DT);
    expect(body).toMatchObject({ mode: 'swim', canoeId: null });
    expect(canoe.riderId).toBeNull();
  });

  it('is the same on the other player\'s screen', () => {
    const { path } = play(createBody(0, 1.2, -0.4), pier(1.2, 5), JUMP);
    for (const body of [path[5], path[40], path[90]]) {
      const pose = { n: 1, ...body, anim: 'idle' as const, climb: null };
      const back = decode(encode({ seq: 1, at: 0, hours: 0, seconds: 0, speed: 1, ack: 0, ackAge: 0, led: 'free', poses: [pose, { ...pose, n: 2, dive: null }] }))?.poses;
      if (!body.dive || !back?.[0].dive) throw new Error('lost');
      const [sent, got] = [body.dive, back[0].dive];
      expect([got.stage, got.from]).toEqual([sent.stage, sent.from]);
      for (const key of ['t', 'seconds', 'yaw', 'speed', 'y', 'vy', 'sinks'] as const) expect(got[key], key).toBeCloseTo(sent[key], 1);
      expect(back[1].n).toBe(2);
      expect(back[1].dive ?? null).toBeNull();
    }
  });
});

describe('the look of a dive', () => {
  it('never snaps, points hands first, and splashes once for the hands and once for the feet', () => {
    for (const id of ['yara', 'kaue'] as const) {
      const { world, body } = onPier(id);
      const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 900);
      const heard: string[] = [];
      const layer = new CharacterLayer(new THREE.Scene(), (moment) => heard.push(moment));
      const names = ['pelvis', 'Head', 'hand_l', 'hand_r', 'foot_l', 'foot_r', 'calf_l', 'calf_r', 'lowerarm_l', 'lowerarm_r'];
      let was: THREE.Vector3[] | null = null;
      let entry: THREE.Vector3[] | null = null;
      for (let i = 0; i < 60 * 4.5; i += 1) {
        submitIntent(world, { ...IDLE_INTENT, jump: i === 40 });
        stepWorld(world, DT);
        camera.position.set(body.x + 6, body.y + 1.5, body.z);
        camera.lookAt(body.x, body.y + 0.8, body.z);
        camera.updateMatrixWorld(true);
        layer.update(world.state, camera, DT);
        const root = layer.get(id)!.root;
        root.updateMatrixWorld(true);
        const now = names.map((name) => root.getObjectByName(name)!.getWorldPosition(new THREE.Vector3()));
        // Nothing goes faster than an arm being swung: 12 m/s.
        if (was) now.forEach((at, j) => expect(at.distanceTo(was![j]), `${id} ${names[j]} at ${i} ${body.dive?.stage} ${body.dive?.t.toFixed(2)}`).toBeLessThan(0.2));
        was = now;
        if (!entry && body.dive?.stage === 'under') entry = now;
      }
      if (!entry) throw new Error('no dive');
      const [pelvis, head, left, right, foot] = entry.map(({ y }) => y);
      expect(Math.max(left, right)).toBeLessThan(head);
      expect(head).toBeLessThan(pelvis);
      expect(pelvis).toBeLessThan(foot);
      expect(Math.abs(Math.min(left, right) - world.state.world.waterLevel)).toBeLessThan(0.3);
      expect(heard.slice(0, 2)).toEqual(['dive', 'kick']);
      expect(heard.filter((moment) => moment === 'dive' || moment === 'plunge')).toHaveLength(1);
    }
  });
});
