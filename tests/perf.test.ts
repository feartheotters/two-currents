import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { LOVERS, RESIDENTS } from '../src/data/residents';
import { Capture, SEGMENTS } from '../src/app/capture';
import { percentile, PerfWindow, type FrameSample } from '../src/app/perf';
import { createCharacter, initCharacterFactory } from '../src/view/character';
import { countDrawCalls } from '../src/view/drawCount';
import { loadCharacterAssets } from './viewHelpers';

const ACTORS = 400;
const DRAW_CALL_BUDGET = 4000;

function sample(at: number, frameMs: number): FrameSample {
  return { at, frameMs, cpuMs: 4, calls: 120, tris: 400000, actors: 17, drawn: 8 };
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
    expect(perf.snapshot()).toEqual({ p50: 16, p95: 16, calls: 120, tris: 400000, actors: 17 });
    perf.reset();
    expect(perf.snapshot()).toEqual({ p50: 0, p95: 0, calls: 0, tris: 0, actors: 0 });
  });

  it('splits a sixty-second capture into its three segments', () => {
    expect(SEGMENTS.reduce((sum, segment) => sum + segment.seconds, 0)).toBe(60);
    const capture = new Capture();
    for (let t = 0; t < 60000; t += 20) capture.record(sample(t, 20));
    const result = capture.result({ browser: 'test', gpu: 'none', screen: '1x1', cores: 1 }, null);
    expect(result.segments.map((segment) => segment.frames)).toEqual([1000, 1000, 1000]);
    expect(result.total.p95).toBe(20);
    expect(capture.segmentAt(60001)).toBeNull();
  });
});
