import { describe, expect, it } from 'vitest';
import { getProse } from '../src/data/prose';
import { RULES } from '../src/data/rules';
import { teleport } from '../src/sim/debug';
import { pickEndingId, resolveEnding } from '../src/sim/endings';
import { advanceScene, beginScene, getScene, type SceneRunner } from '../src/sim/scenes';
import { floodPeakHours } from '../src/sim/water';
import { stepWorld } from '../src/sim/world';
import type { EndingId, GameState } from '../src/sim/types';
import { newWorld } from './helpers';

function meetOnIsland(state: GameState): void {
  teleport(state, 'yara', 'island_fire');
  teleport(state, 'kaue', 'island_root');
}

/** Plays a scene to its end and returns the prose ids shown. */
function playThrough(state: GameState, sceneId: string): string[] {
  const scene = getScene(sceneId);
  if (!scene) throw new Error(`missing scene ${sceneId}`);
  const shown: string[] = [];
  let runner: SceneRunner = beginScene(scene, state, 'yara', { replay: true });
  while (!runner.finished) {
    if (runner.current?.proseId) shown.push(runner.current.proseId);
    runner = advanceScene(runner, state);
  }
  return shown;
}

describe('all three endings are reachable', () => {
  it('picks the ending from resonance, trust and whether they met', () => {
    expect(pickEndingId({ trailResonance: RULES.resonanceGoal, communityTrust: RULES.trustGoal }, true)).toBe('ending_a');
    expect(pickEndingId({ trailResonance: RULES.resonanceGoal, communityTrust: 0 }, true)).toBe('ending_b');
    expect(pickEndingId({ trailResonance: RULES.resonanceGoal - 1, communityTrust: 5 }, true)).toBe('ending_c');
    expect(pickEndingId({ trailResonance: 10, communityTrust: 5 }, false)).toBe('ending_c');
  });

  const cases: Array<{ id: EndingId; setup(state: GameState): void }> = [
    { id: 'ending_a', setup: (state) => { state.world.trailResonance = 6; state.world.communityTrust = 1; meetOnIsland(state); } },
    { id: 'ending_b', setup: (state) => { state.world.trailResonance = 6; state.world.communityTrust = 0; meetOnIsland(state); } },
    { id: 'ending_c', setup: (state) => { state.world.trailResonance = 2; meetOnIsland(state); } },
    { id: 'ending_c', setup: (state) => { state.world.trailResonance = 8; state.world.communityTrust = 2; state.clock.hours = floodPeakHours(); } },
  ];

  for (const entry of cases) {
    it(`reaches ${entry.id} through the world step, by playing a scene id`, () => {
      const world = newWorld('yara');
      entry.setup(world.state);
      const events = stepWorld(world, 1 / 60);
      const ending = events.find((event) => event.type === 'ending');
      expect(ending?.sceneId).toBe(entry.id);
      expect(world.state.phase).toBe('ended');
      expect(world.state.ending?.id).toBe(entry.id);
      const shown = playThrough(world.state, entry.id);
      expect(shown.length).toBeGreaterThanOrEqual(5);
      shown.forEach((proseId) => expect(getProse(proseId), proseId).toBeDefined());
      expect(getProse(`${entry.id}_summary`)).toBeDefined();
    });
  }

  it('does not end the game while the lovers are apart and the flood is rising', () => {
    const world = newWorld('yara');
    world.state.world.trailResonance = 9;
    stepWorld(world, 1 / 60);
    expect(world.state.phase).toBe('playing');
    expect(resolveEnding(world.state).converged).toBe(false);
  });

  it('colours the last beat by the lovers\' personal state', () => {
    const world = newWorld('yara');
    world.state.world.trailResonance = 6;
    world.state.world.communityTrust = 1;
    world.state.characters.yara.personal.warmth = 9;
    world.state.characters.yara.personal.longing = 1;
    meetOnIsland(world.state);
    stepWorld(world, 1 / 60);
    expect(world.state.ending?.coda).toBe('tender');
    const shown = playThrough(world.state, 'ending_a');
    expect(shown).toContain('end_a_tender');
    expect(shown).not.toContain('end_a_aching');
  });
});
