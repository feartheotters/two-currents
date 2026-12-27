import { describe, expect, it } from 'vitest';
import { findStat, MOMENTARY, STATS } from '../src/data/stats';
import { deserialize, loadGame, memoryStorage, migrateSave, saveGame, saveKey, serialize } from '../src/sim/save';
import { createInitialState, startGame } from '../src/sim/state';
import { bumpStat, readStat, setStat } from '../src/sim/stats';
import { CHAR_IDS } from '../src/sim/types';
import { newWorld } from './helpers';

const NEW = [
  { path: 'personal.arousal', initial: 1 },
  { path: 'personal.intimacy', initial: 0 },
  { path: 'personal.exposure', initial: 0 },
] as const;

const V1 = {
  version: 1,
  seed: 777,
  player: 'kaue',
  hours: 15.5,
  yara: { x: -160, z: 150, endurance: 6, longing: 3, warmth: 2, items: [] },
  kaue: { x: 40, z: -118, endurance: 4, longing: 5, warmth: 1, items: [] },
};

describe('arousal, intimacy and exposure', () => {
  it('are personal stats from 0 to 10, and start where they should for both lovers', () => {
    const { state } = newWorld('yara');
    for (const { path, initial } of NEW) {
      expect(findStat(path), path).toMatchObject({ scope: 'personal', min: 0, max: 10, initial });
      for (const lover of CHAR_IDS) expect(readStat(state, lover, path), `${lover} ${path}`).toBe(initial);
    }
  });

  it('clamp at 0 and at 10, whether bumped or set, one lover at a time', () => {
    for (const { path, initial } of NEW) {
      const { state } = newWorld('yara');
      bumpStat(state, 'yara', path, 99);
      expect(readStat(state, 'yara', path), path).toBe(10);
      bumpStat(state, 'yara', path, 1);
      expect(readStat(state, 'yara', path), path).toBe(10);
      bumpStat(state, 'yara', path, -99);
      expect(readStat(state, 'yara', path), path).toBe(0);
      bumpStat(state, 'yara', path, -1);
      expect(readStat(state, 'yara', path), path).toBe(0);
      setStat(state, 'yara', path, 42);
      expect(readStat(state, 'yara', path), path).toBe(10);
      setStat(state, 'yara', path, -42);
      expect(readStat(state, 'yara', path), path).toBe(0);
      expect(readStat(state, 'kaue', path), `kaue ${path}`).toBe(initial);
    }
  });

  it('are seeded into a v1 save, which keeps what it had and becomes v2', () => {
    const state = migrateSave(V1, 1);
    expect(state?.meta.version).toBe(2);
    expect(state?.characters.yara.personal).toEqual({ longing: 3, warmth: 2, arousal: 1, intimacy: 0, exposure: 0 });
    expect(state?.characters.kaue.personal).toEqual({ longing: 5, warmth: 1, arousal: 1, intimacy: 0, exposure: 0 });
  });

  it('are filled into a v2 save made before they existed', () => {
    const raw = JSON.parse(serialize(newWorld('yara').state)) as { characters: Record<string, { personal: Record<string, number> }> };
    for (const lover of CHAR_IDS) raw.characters[lover].personal = { longing: 7, warmth: 2 };
    const state = migrateSave(raw, 2);
    for (const lover of CHAR_IDS) expect(state?.characters[lover].personal).toEqual({ longing: 7, warmth: 2, arousal: 1, intimacy: 0, exposure: 0 });
  });
});

describe('stats of the moment', () => {
  it('names only stats that exist', () => {
    expect(MOMENTARY).toEqual(['personal.exposure']);
    for (const path of MOMENTARY) expect(STATS.some((stat) => stat.path === path), path).toBe(true);
  });

  it('leaves exposure out of the save, and starts it afresh on load, while the others carry over', () => {
    const storage = memoryStorage();
    const { state } = newWorld('yara');
    for (const lover of CHAR_IDS) {
      setStat(state, lover, 'personal.arousal', 6);
      setStat(state, lover, 'personal.intimacy', 4);
      setStat(state, lover, 'personal.exposure', 7);
    }
    expect(saveGame(storage, state)).toBe(true);
    expect(storage.getItem(saveKey(state.meta.sessionId))).not.toContain('exposure');
    // Saving happens every 25 seconds while you play. It must not change the game in hand.
    for (const lover of CHAR_IDS) expect(state.characters[lover].personal.exposure).toBe(7);
    const loaded = loadGame(storage);
    expect(loaded?.meta.version).toBe(2);
    for (const lover of CHAR_IDS) expect(loaded?.characters[lover].personal).toMatchObject({ arousal: 6, intimacy: 4, exposure: 0 });
  });

  it('ignores an exposure that found its way into a file', () => {
    const raw = JSON.parse(serialize(newWorld('yara').state)) as { characters: { yara: { personal: Record<string, number> } } };
    raw.characters.yara.personal.exposure = 9;
    expect(deserialize(JSON.stringify(raw))?.characters.yara.personal.exposure).toBe(0);
  });

  it('does not follow you into a new journey', () => {
    const { state } = newWorld('yara');
    setStat(state, 'yara', 'personal.exposure', 8);
    expect(startGame(state, 'yara', 5).characters.yara.personal.exposure).toBe(0);
    expect(createInitialState(5).characters.yara.personal.exposure).toBe(0);
  });
});
