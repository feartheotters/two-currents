import { describe, expect, it } from 'vitest';
import { getSlot } from '../src/data/images';
import { getProse, PROSE, registerProse, renderProse, resolveVariant } from '../src/data/prose';
import { UI } from '../src/data/ui';
import { config, applyConfig, HEAT_LEVELS } from '../src/sim/config';
import { listGallery, unlockScene } from '../src/sim/gallery';
import { advanceScene, availableChoices, beginScene, chooseOption, isChoiceBeat, listScenes, registerScene, skipScene, getScene, type SceneBeat, type SceneDefinition } from '../src/sim/scenes';
import { createInitialState } from '../src/sim/state';
import type { Heat } from '../src/sim/types';
import { newWorld } from './helpers';

const TEST_SCENE: SceneDefinition = {
  id: 'test_scene',
  act: 2,
  title: 'Test',
  beats: [
    { proseId: 'open_flood', camera: { target: 'player', framing: 'close', duration: 1 } },
    { proseId: 'open_dispute', when: { stat: 'trailResonance', min: 5 } },
    { proseId: 'open_goal', effects: [{ stat: 'personal.longing', delta: 1 }] },
    {
      proseId: 'clue_found_intro',
      choices: [
        { id: 'warm', labelId: 'clue_guess_by_water', effects: [{ stat: 'personal.warmth', delta: 2 }], then: [{ proseId: 'clue_read_right' }] },
        { id: 'gift', labelId: 'clue_guess_by_ridge', requires: { hasItem: 'no_such_item' } },
      ],
    },
    { proseId: 'arrive_island_1', camera: { target: 'island', framing: 'orbit', duration: 2 } },
  ],
};

describe('scene step sequencing', () => {
  it('walks beats in order, skips failed conditions, applies effects once', () => {
    const { state } = newWorld('yara');
    registerScene(TEST_SCENE);
    const longing = state.characters.yara.personal.longing;
    let runner = beginScene(TEST_SCENE, state, 'yara');
    expect(runner.current?.proseId).toBe('open_flood');
    expect(runner.camera?.framing).toBe('close');
    expect(runner.step).toBe(1);
    runner = advanceScene(runner, state);
    expect(runner.current?.proseId).toBe('open_goal');
    expect(state.characters.yara.personal.longing).toBe(longing + 1);
    expect(runner.camera?.target).toBe('player');
    runner = advanceScene(runner, state);
    expect(isChoiceBeat(runner)).toBe(true);
    expect(advanceScene(runner, state)).toBe(runner);
    expect(availableChoices(runner, state).map((choice) => choice.id)).toEqual(['warm']);
    const warmth = state.characters.yara.personal.warmth;
    runner = chooseOption(runner, state, 'warm');
    expect(state.characters.yara.personal.warmth).toBe(warmth + 2);
    expect(runner.current?.proseId).toBe('clue_read_right');
    runner = advanceScene(runner, state);
    expect(runner.current?.proseId).toBe('arrive_island_1');
    expect(runner.camera).toMatchObject({ target: 'island', framing: 'orbit' });
    runner = advanceScene(runner, state);
    expect(runner.finished).toBe(true);
    expect(runner.current).toBeNull();
  });

  it('skips to the next choice, and replays change nothing', () => {
    const { state } = newWorld('yara');
    const before = JSON.stringify(state.characters);
    let runner = beginScene(TEST_SCENE, state, 'yara', { replay: true });
    runner = skipScene(runner, state);
    expect(isChoiceBeat(runner)).toBe(true);
    runner = skipScene(chooseOption(runner, state, 'warm'), state);
    expect(runner.finished).toBe(true);
    expect(JSON.stringify(state.characters)).toBe(before);
  });

  it('unlocks a scene for the gallery once', () => {
    const { state } = newWorld('yara');
    unlockScene(state, 'opening_yara');
    unlockScene(state, 'opening_yara');
    unlockScene(state, 'sign_buriti_knot_by_water');
    expect(listGallery(state).map((entry) => entry.sceneId)).toEqual(['opening_yara']);
  });

  it('has prose, camera targets and image slots for every registered scene', () => {
    const walk = (beats: SceneBeat[]): SceneBeat[] => beats.flatMap((beat) => [beat, ...(beat.choices ?? []).flatMap((choice) => walk(choice.then ?? []))]);
    const scenes = listScenes().filter((scene) => scene.id !== 'test_scene');
    expect(scenes.length).toBeGreaterThanOrEqual(16);
    for (const scene of scenes) {
      const beats = walk(scene.beats);
      expect(beats.some((beat) => beat.camera), scene.id).toBe(true);
      for (const beat of beats) {
        if (beat.proseId) expect(getProse(beat.proseId), `${scene.id}: ${beat.proseId}`).toBeDefined();
        if (beat.imageSlot) expect(getSlot(beat.imageSlot), beat.imageSlot).toBeDefined();
        if (beat.camera) expect(beat.camera.duration).toBeGreaterThan(0);
        (beat.choices ?? []).forEach((choice) => expect(getProse(choice.labelId), choice.labelId).toBeDefined());
      }
    }
    for (const id of ['opening_yara', 'opening_kaue', 'causeway_drowns', 'arrive_island', 'ending_a', 'ending_b', 'ending_c']) expect(getScene(id), id).toBeDefined();
  });

  it('renders the heat variant of a line and falls back to the base', () => {
    expect(resolveVariant('end_a_2', 'warm')).toBe('end_a_2__warm');
    expect(resolveVariant('end_a_2', 'plain')).toBe('end_a_2');
    expect(resolveVariant('end_a_1', 'warm')).toBe('end_a_1');
    applyConfig({ content: { heat: 'warm' } });
    expect(config.content.variantOf('end_b_2')).toBe('end_b_2__warm');
    applyConfig({ content: { heat: 'plain' } });
    expect(config.content.variantOf('end_b_2')).toBe('end_b_2');
    expect(renderProse('ask_not_seen', { partner: 'Kauê' })).toContain('Kauê');
    expect(renderProse('no_such_line')).toContain('missing prose');
  });

  it('resolves explicit to the warm variant where there is one, and to the base where there is not', () => {
    registerProse({ id: 't_base_and_warm', act: 0, beat: 'test', mood: 'calm', text: 'base' });
    registerProse({ id: 't_base_and_warm__warm', act: 0, beat: 'test', mood: 'calm', variantOf: 't_base_and_warm', heat: 'warm', text: 'warm' });
    registerProse({ id: 't_base_only', act: 0, beat: 'test', mood: 'calm', text: 'base' });
    expect(resolveVariant('t_base_and_warm', 'explicit')).toBe('t_base_and_warm__warm');
    expect(renderProse('t_base_and_warm', {}, 'explicit')).toBe('warm');
    expect(resolveVariant('t_base_only', 'explicit')).toBe('t_base_only');
    expect(renderProse('t_base_only', {}, 'explicit')).toBe('base');
  });

  it('offers three levels in the settings, each with a name, and starts a new game on warm', () => {
    expect(HEAT_LEVELS).toEqual(['plain', 'warm', 'explicit']);
    for (const level of HEAT_LEVELS) expect(UI.toneNames[level]).toBeTruthy();
    expect(createInitialState(1).config.content.heat).toBe('warm');
  });

  it('falls from explicit to warm to plain, and never upwards', () => {
    const line = { act: 0, beat: 'test', mood: 'calm' } as const;
    const variant = (base: string, heat: Heat, text = `${base} ${heat}`) => registerProse({ ...line, id: `${base}__${heat}`, variantOf: base, heat, text });
    for (const id of ['t_none', 't_warm', 't_explicit', 't_all', 't_empty']) registerProse({ ...line, id, text: `${id} base` });
    variant('t_warm', 'warm');
    variant('t_explicit', 'explicit');
    for (const heat of ['plain', 'warm', 'explicit'] as const) variant('t_all', heat);
    variant('t_empty', 'explicit', '  ');
    variant('t_empty', 'warm', '');
    const at = (id: string) => (['explicit', 'warm', 'plain'] as const).map((heat) => resolveVariant(id, heat));
    expect(at('t_none')).toEqual(['t_none', 't_none', 't_none']);
    expect(at('t_warm')).toEqual(['t_warm__warm', 't_warm__warm', 't_warm']);
    expect(at('t_explicit')).toEqual(['t_explicit__explicit', 't_explicit', 't_explicit']);
    expect(at('t_all')).toEqual(['t_all__explicit', 't_all__warm', 't_all__plain']);
    // A variant with no words in it is a missing one.
    expect(at('t_empty')).toEqual(['t_empty', 't_empty', 't_empty']);
    expect(renderProse('t_empty', {}, 'explicit')).toBe('t_empty base');
  });

  it('shows words for every line at every level, even one a damaged save made up', () => {
    const ids = [...PROSE.values()].filter((entry) => !entry.variantOf).map((entry) => entry.id);
    for (const heat of ['plain', 'warm', 'explicit', 'no_such_level'] as Heat[]) {
      for (const id of ids) {
        const text = renderProse(id, {}, heat);
        expect(text.trim(), `${id} at ${heat}`).not.toBe('');
        expect(text, `${id} at ${heat}`).not.toContain('missing prose');
      }
    }
  });
});
