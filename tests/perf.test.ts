import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { LOVERS, RESIDENTS } from '../src/data/residents';
import { Capture, CAPTURE_HOUR, CAPTURE_SECONDS, CAPTURE_SEED, CAPTURE_START } from '../src/app/capture';
import { MOTOR } from '../src/data/rules';
import { setFlying, teleport } from '../src/sim/debug';
import { buildingAt, findBuilding } from '../src/sim/layout';
import { playerAgent, standingHeight } from '../src/sim/state';
import { stepWorld, submitIntent } from '../src/sim/world';
import { percentile, PerfWindow, type FrameSample } from '../src/app/perf';
import { createCharacter, initCharacterFactory } from '../src/view/character';
import { countDrawCalls } from '../src/view/drawCount';
import { newWorld } from './helpers';
import { loadCharacterAssets } from './viewHelpers';

const ACTORS = 400;
const DRAW_CALL_BUDGET = 4000;

function sample(at: number, frameMs: number): FrameSample {
  return { at, frameMs, cpuMs: 4, gpuMs: null, sharpness: 1, calls: 120, tris: 400000, actors: 17, drawn: 8 };
}

describe('frame budget', () => {
  beforeAll(async () => initCharacterFactory(await loadCharacterAssets()));

  it(`draws ${ACTORS} dressed people, with shadows, in at most ${DRAW_CALL_BUDGET} calls`, () => {
    const scene = new THREE.Scene();
    const people = [...Object.values(LOVERS), ...RESIDENTS];
    for (let i = 0; i < ACTORS; i += 1) {
      const person = people[i % people.length];
      scene.add(createCharacter(person.variant, { id: person.id, appearance: person.look }).root);
    }
    const count = countDrawCalls(scene);
    expect(scene.children).toHaveLength(ACTORS);
    expect(count.main).toBeGreaterThanOrEqual(ACTORS);
    expect(count.total, JSON.stringify(count)).toBeLessThanOrEqual(DRAW_CALL_BUDGET);
  });
});

describe('capture route', () => {
  it('walks, sprints, gets inside the longhouse, turns on the pier, runs the forest trail, then flies over the forest, using intents only', () => {
    const world = newWorld('kaue', CAPTURE_SEED);
    world.state.clock.hours = CAPTURE_HOUR;
    teleport(world.state, 'kaue', CAPTURE_START);
    const player = playerAgent(world.state);
    const house = findBuilding('maloca_2');
    if (!player || !house) throw new Error('setup');
    const capture = new Capture();
    const top = { walk: 0, sprint: 0, enter: 0, pier: 0, forest: 0, flight: 0 };
    const travelled = { walk: 0, sprint: 0, enter: 0, pier: 0, forest: 0, flight: 0 };
    let [lowest, highest] = [Infinity, 0];
    let pierHeight = 0;
    let wentInside = false;
    let last = { x: player.body.x, z: player.body.z };
    for (let ms = 0; capture.segmentAt(ms); ms += 1000 / 60) {
      const segment = capture.segmentAt(ms);
      if (!segment) break;
      const jump = capture.jump(ms);
      if (jump) {
        if (segment.id === 'pier') wentInside = buildingAt(player.body.x, player.body.z)?.id === house.id;
        if (segment.id === 'forest') pierHeight = player.body.y;
        if (jump.flying) setFlying(world.state, 'kaue', { ...jump, ...jump.flying });
        else teleport(world.state, 'kaue', jump);
        last = { x: player.body.x, z: player.body.z };
      }
      submitIntent(world, capture.intent(world.state, ms, 1 / 60));
      stepWorld(world, 1 / 60);
      if (segment.id === 'flight') {
        const up = player.body.y - standingHeight(player.body.x, player.body.z);
        [lowest, highest] = [Math.min(lowest, up), Math.max(highest, up)];
      }
      top[segment.id] = Math.max(top[segment.id], Math.hypot(player.body.vx, player.body.vz));
      travelled[segment.id] += Math.hypot(player.body.x - last.x, player.body.z - last.z);
      last = { x: player.body.x, z: player.body.z };
    }
    expect(travelled.walk).toBeGreaterThan(20);
    expect(top.walk).toBeLessThan(MOTOR.runSpeed);
    expect(top.sprint).toBeGreaterThan(MOTOR.runSpeed);
    expect(travelled.sprint).toBeGreaterThan(travelled.walk * 1.8);
    expect(wentInside).toBe(true);
    expect(travelled.pier).toBeLessThan(1);
    expect(pierHeight).toBeGreaterThan(3);
    expect(travelled.forest).toBeGreaterThan(60);
    expect(travelled.flight).toBeGreaterThan(250);
    expect(lowest).toBeGreaterThan(30);
    expect(highest).toBeLessThan(60);
  });
});

describe('perf window', () => {
  it('takes nearest-rank percentiles', () => {
    const values = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(values, 0.5)).toBe(50);
    expect(percentile(values, 0.95)).toBe(95);
    expect(percentile([], 0.5)).toBe(0);
  });

  it('forgets frames older than five seconds, and resets', () => {
    const perf = new PerfWindow();
    for (let t = 0; t < 4000; t += 100) perf.record(sample(t, 100));
    expect(perf.snapshot().p50).toBe(100);
    for (let t = 4000; t < 12000; t += 16) perf.record(sample(t, 16));
    expect(perf.snapshot()).toEqual({ p50: 16, p95: 16, calls: 120, tris: 400000, actors: 17, gpuP50: null });
    perf.reset();
    expect(perf.snapshot()).toEqual({ p50: 0, p95: 0, calls: 0, tris: 0, actors: 0, gpuP50: null });
  });

  it('splits a capture into its six legs', () => {
    expect(CAPTURE_SECONDS).toBe(120);
    const capture = new Capture();
    for (let t = 0; t < 120000; t += 20) capture.record(sample(t, 20));
    const result = capture.result({ browser: 'test', gpu: 'none', screen: '1x1', cores: 1 }, null, 'low', true);
    expect(result.segments.map((segment) => segment.frames)).toEqual([1000, 1000, 1000, 1000, 1000, 1000]);
    expect(result.total.p95).toBe(20);
    expect(capture.segmentAt(120001)).toBeNull();
  });
});
