import { describe, expect, it } from 'vitest';
import { clueSceneIdFor } from '../src/data/clues';
import { RULES } from '../src/data/rules';
import { canPlaceClue, discoverCluesNear, isAnchor, placeClue, readClue, unreadClueAt } from '../src/sim/clues';
import { findObject } from '../src/sim/layout';
import { advanceScene, beginScene, chooseOption, getScene, isChoiceBeat } from '../src/sim/scenes';
import { newWorld } from './helpers';

const POST = 'pier_post';

describe('clue discovery and resonance scoring', () => {
  it('places one sign per lover per anchor, only on anchors', () => {
    const { state } = newWorld();
    expect(isAnchor(POST)).toBe(true);
    expect(isAnchor('work_kiln')).toBe(false);
    expect(placeClue(state, 'kaue', POST, 'by_ridge')).not.toBeNull();
    expect(canPlaceClue(state, 'kaue', POST)).toBe(false);
    expect(canPlaceClue(state, 'yara', POST)).toBe(true);
    expect(placeClue(state, 'kaue', 'work_kiln', 'by_ridge')).toBeNull();
    expect(state.clues).toHaveLength(1);
  });

  it('scores a discovery once, for the partner only', () => {
    const { state } = newWorld();
    placeClue(state, 'kaue', POST, 'by_ridge');
    const warmth = state.characters.yara.personal.warmth;
    const post = findObject(POST);
    if (!post) throw new Error('missing post');
    expect(discoverCluesNear(state, 'kaue', post.x, post.z, 5)).toHaveLength(0);
    expect(discoverCluesNear(state, 'yara', post.x + 40, post.z, 5)).toHaveLength(0);
    expect(discoverCluesNear(state, 'yara', post.x, post.z, 5)).toHaveLength(1);
    expect(state.world.trailResonance).toBe(RULES.companionReadResonance);
    expect(state.characters.yara.personal.warmth).toBe(warmth + 1);
    expect(discoverCluesNear(state, 'yara', post.x, post.z, 5)).toHaveLength(0);
    expect(state.world.trailResonance).toBe(RULES.companionReadResonance);
  });

  it('rewards a right reading and costs longing for a wrong one', () => {
    const { state } = newWorld();
    const first = placeClue(state, 'kaue', POST, 'by_ridge');
    const second = placeClue(state, 'kaue', 'landing_post', 'wait_samauma');
    if (!first || !second) throw new Error('clues not placed');
    const longing = state.characters.yara.personal.longing;
    expect(readClue(state, 'yara', first.id, 'by_ridge')).toBe(true);
    expect(state.world.trailResonance).toBe(RULES.clueReadResonance);
    expect(readClue(state, 'yara', second.id, 'by_water')).toBe(false);
    expect(state.world.trailResonance).toBe(RULES.clueReadResonance);
    expect(state.characters.yara.personal.longing).toBe(longing + RULES.clueMisreadLonging);
  });

  it('scores a sign through its reading scene, which is how the player reads one', () => {
    const { state } = newWorld();
    const clue = placeClue(state, 'kaue', POST, 'by_ridge');
    if (!clue) throw new Error('clue not placed');
    expect(unreadClueAt(state, 'yara', POST)?.id).toBe(clue.id);
    const scene = getScene(clueSceneIdFor(clue.type, clue.meaning));
    if (!scene) throw new Error('missing sign scene');
    let runner = beginScene(scene, state, 'yara');
    while (!isChoiceBeat(runner) && !runner.finished) runner = advanceScene(runner, state);
    runner = chooseOption(runner, state, 'by_ridge');
    expect(state.world.trailResonance).toBe(RULES.clueReadResonance);
    expect(runner.current?.proseId).toBe('clue_read_right');
  });

  it('can reach the resonance goal with three signs read rightly', () => {
    const { state } = newWorld();
    for (const anchor of [POST, 'landing_post', 'island_root']) {
      const clue = placeClue(state, 'kaue', anchor, 'by_ridge');
      if (clue) readClue(state, 'yara', clue.id, 'by_ridge');
    }
    expect(state.world.trailResonance).toBeGreaterThanOrEqual(RULES.resonanceGoal);
  });
});
