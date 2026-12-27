import { describe, expect, it } from 'vitest';
import { clearSave, deserialize, detectVersion, loadGame, memoryStorage, migrateSave, saveGame, saveKey, serialize, LATEST_KEY } from '../src/sim/save';
import { SAVE_VERSION } from '../src/sim/state';
import { waterLevelAt } from '../src/sim/water';
import { newWorld, run } from './helpers';

const V1 = {
  version: 1,
  seed: 777,
  rng: 4242,
  player: 'kaue',
  hours: 15.5,
  resonance: 4,
  trust: -1,
  heat: 'warm',
  yara: { x: -160, z: 150, endurance: 6, longing: 3, warmth: 2, items: ['dried_pirarucu'] },
  kaue: { x: 40, z: -118, endurance: 4, longing: 5, warmth: 1, items: ['copaiba_oil', 'cacao_pods'] },
  clues: [{ anchor: 'east_gate_post', author: 'kaue', type: 'buriti_knot', meaning: 'by_ridge', at: 6.6, found: false }],
};

describe('migrateSave v1 to v2', () => {
  it('leaves off what was taken off', () => {
    const { state } = newWorld('yara');
    state.agents.yara.appearance.layers.head = null;
    state.agents.yara.appearance.layers.torso = null;
    const { layers } = deserialize(serialize(state))?.agents.yara.appearance ?? {};
    expect(layers).toEqual(state.agents.yara.appearance.layers);
  });

  it('detects versions in both shapes', () => {
    expect(detectVersion(V1)).toBe(1);
    expect(detectVersion(newWorld().state)).toBe(2);
    expect(detectVersion('nope')).toBeNull();
  });

  it('upgrades a flat v1 save into the v2 state shape', () => {
    const state = migrateSave(V1, 1);
    if (!state) throw new Error('migration failed');
    expect(state.meta.version).toBe(SAVE_VERSION);
    expect(state.meta.version).toBe(2);
    expect(state.meta.seed).toBe(777);
    expect(state.meta.rngState).toBe(4242);
    expect(state.meta.sessionId.length).toBeGreaterThan(0);
    expect(state.playerChar).toBe('kaue');
    expect(state.phase).toBe('playing');
    expect(state.config.content.heat).toBe('warm');
    expect(state.clock.hours).toBe(15.5);
    expect(state.world.trailResonance).toBe(4);
    expect(state.world.communityTrust).toBe(-1);
    expect(state.world.waterLevel).toBeCloseTo(waterLevelAt(15.5), 5);
    expect(state.agents.kaue.kind).toBe('player');
    expect([state.agents.kaue.body.x, state.agents.kaue.body.z]).toEqual([40, -118]);
    expect(state.characters.kaue.stats.endurance).toBe(4);
    expect(state.characters.kaue.personal).toMatchObject({ longing: 5, warmth: 1 });
    expect(state.characters.kaue.inventory).toEqual(['copaiba_oil', 'cacao_pods']);
    expect(state.clues).toHaveLength(1);
    expect(state.clues[0]).toMatchObject({ anchorId: 'east_gate_post', author: 'kaue', meaning: 'by_ridge', discovered: false });
    expect(Object.keys(state.agents).length).toBeGreaterThanOrEqual(16);
  });

  it('produces a state the world can keep stepping', () => {
    const state = migrateSave(V1, 1);
    if (!state) throw new Error('migration failed');
    const text = serialize(state);
    const again = deserialize(text);
    expect(again?.clock.hours).toBe(15.5);
  });

  it('rejects saves from the future and unreadable input', () => {
    expect(migrateSave({ meta: { version: 99 } }, 99)).toBeNull();
    expect(migrateSave(null, 1)).toBeNull();
    expect(deserialize('{not json')).toBeNull();
  });

  it('fills keys that a newer build added, without touching saved values', () => {
    const raw = JSON.parse(serialize(newWorld('yara').state)) as { world: Record<string, number>; characters: { yara: { personal: Record<string, number> } } };
    delete raw.characters.yara.personal.warmth;
    raw.world.trailResonance = 5;
    const state = migrateSave(raw, 2);
    expect(state?.characters.yara.personal.warmth).toBeDefined();
    expect(state?.world.trailResonance).toBe(5);
  });

  it('stays version 2, and keeps the heat level a game was saved at', () => {
    expect(SAVE_VERSION).toBe(2);
    for (const heat of ['plain', 'warm', 'explicit'] as const) {
      const { state } = newWorld('yara');
      state.config.content.heat = heat;
      const loaded = deserialize(serialize(state));
      expect(loaded?.meta.version).toBe(2);
      expect(loaded?.config.content.heat).toBe(heat);
    }
    // A v1 game that was on plain stays on plain, though new games now start on warm.
    expect(migrateSave({ version: 1, seed: 4, player: 'yara', heat: 'plain' }, 1)?.config.content.heat).toBe('plain');
  });
});

describe('save storage', () => {
  it('keys the save by sessionId and loads the latest', () => {
    const storage = memoryStorage();
    const world = newWorld('yara');
    run(world, 2);
    expect(saveGame(storage, world.state)).toBe(true);
    expect(storage.getItem(LATEST_KEY)).toBe(world.state.meta.sessionId);
    expect(storage.getItem(saveKey(world.state.meta.sessionId))).not.toBeNull();
    const loaded = loadGame(storage);
    expect(loaded?.meta.sessionId).toBe(world.state.meta.sessionId);
    expect(loaded?.meta.tick).toBe(world.state.meta.tick);
    expect(loaded?.agents.yara.body.x).toBeCloseTo(world.state.agents.yara.body.x, 6);
    clearSave(storage);
    expect(loadGame(storage)).toBeNull();
  });
});
