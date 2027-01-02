import { describe, expect, it } from 'vitest';
import { ISLAND, SETTLEMENT_SPAWN } from '../src/data/places';
import { CLOCK } from '../src/data/rules';
import { companionPlan, companionProgress } from '../src/sim/companion';
import { placeClue } from '../src/sim/clues';
import { companionAgent } from '../src/sim/state';
import { newWorld, run } from './helpers';

const HOUR = CLOCK.dayLengthSec / 24;

describe('AI companion movement', () => {
  it('plans a route that ends at the island for either lover', () => {
    for (const charId of ['yara', 'kaue'] as const) {
      const plan = companionPlan(charId);
      expect(plan.length).toBeGreaterThan(2);
      const last = plan[plan.length - 1];
      expect(last.kind === 'visit' ? last.objectId : '').toBe('island_fire');
    }
  });

  it('sets out from home after dawn, by the same sim step as everyone else', () => {
    const world = newWorld('yara');
    const kaue = companionAgent(world.state);
    if (!kaue) throw new Error('no companion');
    expect(kaue.id).toBe('kaue');
    const start = { x: kaue.body.x, z: kaue.body.z };
    run(world, HOUR * 2);
    const moved = Math.hypot(kaue.body.x - start.x, kaue.body.z - start.z);
    expect(moved).toBeGreaterThan(40);
    expect(companionProgress(world.state, 'kaue')).toBeGreaterThan(0);
    expect(Math.hypot(kaue.body.x - SETTLEMENT_SPAWN.kaue.x, kaue.body.z - SETTLEMENT_SPAWN.kaue.z)).toBeGreaterThan(40);
  });

  it('leaves physical signs along the way', () => {
    // One sign in five says to wait at the tree, so no single game proves which way he says he went.
    const meanings = [1300, 1301, 1302, 1303].flatMap((seed) => {
      const world = newWorld('yara', seed);
      run(world, HOUR * 5);
      const signs = world.state.clues.filter((clue) => clue.author === 'kaue').map((clue) => clue.meaning);
      expect(signs.length, `seed ${seed}`).toBeGreaterThan(0);
      return signs;
    });
    expect(meanings).not.toContain('by_water');
    expect(meanings.filter((meaning) => meaning === 'by_ridge').length).toBeGreaterThan(meanings.length / 2);
  });

  it('walks the ridge to the island and waits there', () => {
    const world = newWorld('yara');
    const kaue = companionAgent(world.state);
    if (!kaue) throw new Error('no companion');
    run(world, HOUR * 14.5);
    expect(Math.hypot(kaue.body.x - ISLAND.x, kaue.body.z - ISLAND.z)).toBeLessThan(ISLAND.arriveRadius);
    expect(companionProgress(world.state, 'kaue')).toBe(1);
  });

  it('paddles to the island when the companion is Yara', () => {
    const world = newWorld('kaue');
    const yara = companionAgent(world.state);
    if (!yara) throw new Error('no companion');
    // A few minutes more than straight through: she goes round the racks and people on the pier.
    run(world, HOUR * 9.8);
    expect(Math.hypot(yara.body.x - ISLAND.x, yara.body.z - ISLAND.z)).toBeLessThan(ISLAND.arriveRadius);
    expect(yara.body.mode).toBe('foot');
  });

  it('finds a sign the player left on its route, raising resonance', () => {
    const world = newWorld('yara');
    expect(placeClue(world.state, 'yara', 'east_gate_post', 'by_water')).not.toBeNull();
    const events = run(world, HOUR * 2);
    expect(world.state.clues.find((clue) => clue.author === 'yara')?.discovered).toBe(true);
    expect(world.state.world.trailResonance).toBeGreaterThan(0);
    expect(events.some((event) => event.type === 'clue_found')).toBe(true);
  });
});
