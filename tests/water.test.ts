import { describe, expect, it } from 'vitest';
import { PORT } from '../src/data/places';
import { createInitialState, startGame } from '../src/sim/state';
import type { Body, GameState } from '../src/sim/types';
import { QUALITY } from '../src/view/quality';
import { createWaveMap, lightUnder } from '../src/view/waterMesh';
import { cornerFor, LIGHT_DEPTH, Movers, partsIn, slantOf, WAVES } from '../src/view/waveField';
import * as THREE from 'three';

const LEVEL = 2.6;
const everywhere = () => true;

/** Yara alone by the end of the pier, over deep water. */
function yaraAs(body: Partial<Body>): GameState {
  const state = startGame(createInitialState(7), 'yara', 7);
  for (const agent of Object.values(state.agents)) Object.assign(agent.body, { x: 400, z: 400, y: 50, canoeId: null, mode: 'foot' });
  for (const canoe of Object.values(state.canoes)) Object.assign(canoe, { x: 400, z: 400 });
  Object.assign(state.agents.yara.body, { x: PORT.pierX, z: PORT.pierEndZ + 12, ...body });
  return state;
}
const hers = (state: GameState) => partsIn(state, LEVEL, (x, z) => Math.hypot(x - PORT.pierX, z - PORT.pierEndZ) < 40).filter(({ id }) => id.startsWith('yara'));

describe('waves round whatever is in the water', () => {
  it('come from swimmers and waders, not from someone on dry ground or on a deck', () => {
    expect(hers(yaraAs({ mode: 'swim', y: LEVEL - 1.2 }))).toHaveLength(3);
    expect(hers(yaraAs({ mode: 'foot', y: LEVEL - 0.4 }))).toHaveLength(1);
    expect(hers(yaraAs({ mode: 'foot', y: LEVEL + 1 }))).toHaveLength(0);
  });

  it('come from a canoe along its whole length, and not from one drawn up on land', () => {
    const state = yaraAs({ y: 50 });
    const canoe = Object.values(state.canoes)[0];
    Object.assign(canoe, { x: PORT.pierX, z: PORT.pierEndZ + 15, yaw: 0.6 });
    const hull = partsIn(state, LEVEL, everywhere);
    expect(hull).toHaveLength(7);
    expect(Math.max(...hull.map(({ x, z }) => Math.hypot(x - canoe.x, z - canoe.z)))).toBeGreaterThan(2);
  });

  it('are only made by moving', () => {
    const movers = new Movers();
    const part = { id: 'a', x: 0, z: 0, radius: 0.3, deep: 0.1, speed: 0 };
    expect(movers.since([part], 0.016)).toHaveLength(0);
    expect(movers.since([part], 0.016)).toHaveLength(0);
    expect(movers.since([{ ...part, x: 0.05 }], 0.016)).toMatchObject([{ x0: 0, x1: 0.05, drop: false }]);
    // Carried somewhere else by the story: no wave across the whole river.
    expect(movers.since([{ ...part, x: 40 }], 0.016)).toHaveLength(0);
  });

  it('do not lose a movement too slow to count in one frame', () => {
    const movers = new Movers();
    let gone = 0;
    for (let i = 0; i <= 100; i += 1) for (const push of movers.since([{ id: 'a', x: i * 0.0009, z: 0, radius: 0.3, deep: 0.1, speed: 0 }], 0.016)) gone += push.x1 - push.x0;
    expect(gone).toBeGreaterThan(0.08);
  });

  it('stay steady on both settings: no wave crosses a cell in one step', () => {
    for (const { waves } of Object.values(QUALITY)) {
      expect(WAVES.speed / WAVES.rate / waves.cell).toBeLessThan(0.7);
      expect(waves.cells % 2).toBe(0);
      expect(waves.cells * waves.cell).toBeGreaterThan(18);
    }
  });

  it('keep the grid on whole cells, so nothing shimmers as the player walks', () => {
    for (const x of [-500.03, -0.01, 0.07, 312.4]) expect(Number.isInteger(cornerFor(x, 192, 0.11))).toBe(true);
  });
});

describe('sunlight on the bed', () => {
  it('is only moved about by the waves, never made or lost', () => {
    const light = lightUnder((i, j) => [Math.sin(i / 5), Math.cos(j / 3)], 32, 4);
    expect(light.reduce((sum, v) => sum + v, 0) / light.length).toBeCloseTo(1, 4);
    expect(Math.max(...light)).toBeGreaterThan(1.5);
  });

  it('is even under flat water', () => {
    for (const v of lightUnder(() => [0, 0], 16, 4)) expect(v).toBeCloseTo(1, 5);
  });

  it('gathers into bright lines with dim water between, in the picture the river reads', () => {
    const data = createWaveMap().image.data as Uint8Array;
    const light = Array.from({ length: data.length / 4 }, (_, i) => data[i * 4 + 3]).sort((a, b) => a - b);
    const mean = light.reduce((sum, v) => sum + v, 0) / light.length;
    expect(light[Math.floor(light.length / 2)]).toBeLessThan(mean);
    expect(light[Math.floor(light.length * 0.98)]).toBeGreaterThan(mean * 2);
  });

  it('comes in at the slant of the sun, bent by the water', () => {
    expect(slantOf(new THREE.Vector3(0, 1, 0)).length()).toBeCloseTo(0);
    const low = slantOf(new THREE.Vector3(1, 0.2, 0).normalize());
    // However low the sun, light goes down at 49 degrees from straight down at most.
    expect(low.x).toBeLessThan(0);
    expect(low.length()).toBeLessThan(1.14);
    expect(LIGHT_DEPTH).toBeGreaterThan(0);
  });
});
