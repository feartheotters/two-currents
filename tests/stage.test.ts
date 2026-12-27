import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { CLOTHING_LAYERS } from '../src/data/garments';
import { getProse } from '../src/data/prose';
import { lensView, type OnStage } from '../src/app/cinema';
import { onSet, Stage } from '../src/app/stage';
import { resolveAppearance } from '../src/sim/appearance';
import { deserialize, serialize } from '../src/sim/save';
import { advanceScene, beginScene, getScene, listScenes, type SceneBeat, type StageSet } from '../src/sim/scenes';
import { standingHeight } from '../src/sim/state';
import { stepWorld } from '../src/sim/world';
import { CHAR_IDS, type GameState } from '../src/sim/types';
import { initCharacterFactory } from '../src/view/character';
import { CharacterLayer } from '../src/view/characters';
import { newWorld, run } from './helpers';
import { loadCharacterAssets } from './viewHelpers';

/** Every staged beat of every scene, with the set in force. */
const staged = (beats: SceneBeat[]): Array<{ beat: SceneBeat; set: StageSet }> => {
  let set: StageSet | null = null;
  return beats.flatMap((beat) => {
    set = beat.stage ?? set;
    return set ? [{ beat, set }] : [];
  });
};
const river = () => {
  const scene = getScene('river_night');
  if (!scene) throw new Error('river_night is missing');
  return scene;
};

describe('the stage', () => {
  it('gives the world back exactly as it was, from anywhere', () => {
    const world = newWorld('yara');
    const { state } = world;
    run(world, 3);
    // Out on the river in a canoe, in the middle of saying something, with bare feet and a half-walked path.
    const [canoeId, canoe] = Object.entries(state.canoes)[0];
    canoe.riderId = 'yara';
    Object.assign(state.agents.yara.body, { mode: 'canoe', canoeId, x: canoe.x, z: canoe.z });
    state.agents.kaue.path = [1, 2, 3, 4];
    const before = JSON.stringify(state);
    const stage = new Stage();
    for (const { beat } of staged(river().beats)) if (beat.stage) stage.build(state, beat.stage);
    expect(JSON.stringify(state)).not.toBe(before);
    stage.strike(state);
    expect(JSON.stringify(state)).toBe(before);
    expect([stage.set, stage.cast]).toEqual([null, undefined]);
  });

  it('never gets into a save', () => {
    const { state } = newWorld('kaue');
    const before = serialize(state);
    const stage = new Stage();
    stage.build(state, staged(river().beats)[0].set);
    expect(serialize(stage.offstage(state))).toBe(before);
    expect(deserialize(serialize(stage.offstage(state)))?.meta.version).toBe(2);
    // Saving does not take the set down.
    expect(state.agents.kaue.appearance.nudity).toBe('under');
    stage.strike(state);
    expect(serialize(state)).toBe(before);
  });

  it('holds both lovers still while everyone else goes on living', () => {
    const world = newWorld('yara');
    const { state } = world;
    state.clock.hours = 10;
    run(world, 20);
    const stage = new Stage();
    stage.build(state, staged(river().beats)[0].set);
    const cast = JSON.stringify(CHAR_IDS.map((id) => state.agents[id]));
    const others = () => JSON.stringify(Object.values(state.agents).filter(({ charId }) => !charId).map(({ body }) => [body.x, body.z]));
    const was = others();
    const hours = state.clock.hours;
    for (let i = 0; i < 600; i += 1) stepWorld(world, 1 / 60, { cinematic: true, staged: stage.cast });
    expect(JSON.stringify(CHAR_IDS.map((id) => state.agents[id]))).toBe(cast);
    expect(others()).not.toBe(was);
    expect(state.clock.hours).toBe(hours);
  });

  it('changes the hour or the clothes only under a black screen, and never leaves the screen black', () => {
    for (const scene of listScenes()) {
      let last: StageSet | null = null;
      scene.beats.forEach((beat, i) => {
        if (!beat.stage) return;
        const moved = !last || last.hour !== beat.stage.hour || CHAR_IDS.some((id) => last?.cast[id].nudity !== beat.stage?.cast[id].nudity);
        if (moved) expect(scene.beats[i - 1]?.dark, `${scene.id} beat ${i}`).toBe(true);
        last = beat.stage;
      });
      expect(scene.beats[scene.beats.length - 1].dark ?? false, scene.id).toBe(false);
      for (const beat of scene.beats) if (beat.dark) expect(beat.proseId, scene.id).toBeUndefined();
    }
  });
});

describe('the night on the island', () => {
  it('plays from start to finish and changes nothing', () => {
    const { state } = newWorld('yara');
    const before = JSON.stringify(state);
    let runner = beginScene(river(), state, 'yara');
    const words: string[] = [];
    for (let i = 0; i < 40 && !runner.finished; i += 1) {
      if (runner.current?.proseId) words.push(runner.current.proseId);
      runner = advanceScene(runner, state);
    }
    expect(runner.finished).toBe(true);
    expect(words).toHaveLength(6);
    for (const id of words) expect(getProse(id)?.text.length).toBeGreaterThan(10);
    expect(JSON.stringify(state)).toBe(before);
  });

  it('has them in the underlayer to the waist in the river, and dressed on the bank at dawn', () => {
    const { state } = newWorld('yara');
    const stage = new Stage();
    const nights = new Set<number>();
    for (const { set } of staged(river().beats)) {
      stage.build(state, set);
      nights.add(set.hour);
      for (const id of CHAR_IDS) {
        const { body, appearance } = state.agents[id];
        const shown = resolveAppearance(id, appearance);
        const deep = set.waterLevel - body.y;
        const inRiver = set.hour > 12;
        expect(shown.nudity).toBe(inRiver ? 'under' : 'clad');
        expect(shown.pieces.some(({ layer }) => CLOTHING_LAYERS.includes(layer))).toBe(!inRiver);
        // The greenstone stays on all the way through.
        expect(shown.pieces.some(({ id: piece }) => piece === 'muiraquita_half')).toBe(true);
        if (inRiver) {
          expect(deep).toBeGreaterThan(0.85);
          expect(deep).toBeLessThan(1.1);
          expect(standingHeight(body.x, body.z)).toBeLessThan(body.y + 0.15);
        } else expect(deep).toBeLessThan(0.15);
      }
    }
    expect([...nights]).toEqual([21.5, 6]);
  });
});

describe('held poses', () => {
  const scene = new THREE.Scene();
  let people: CharacterLayer;
  let state: GameState;
  let camera: THREE.PerspectiveCamera;
  const stage = new Stage();

  beforeAll(async () => {
    initCharacterFactory(await loadCharacterAssets());
    people = new CharacterLayer(scene);
    state = newWorld('yara').state;
    camera = new THREE.PerspectiveCamera(50, 1.6, 0.15, 900);
  });

  const at = (id: string, part: 'face' | 'chest' | 'hand_l' | 'hand_r'): THREE.Vector3 => {
    const point = people.partAt(id, part);
    if (!point) throw new Error(`${id} has no ${part}`);
    return point;
  };
  const settle = (set: StageSet, seconds: number): void => {
    stage.build(state, set);
    people.pose({ yara: set.cast.yara.hold ?? null, kaue: set.cast.kaue.hold ?? null });
    for (let t = 0; t < seconds; t += 0.05) people.update(state, camera, 0.05);
  };

  it('bring hands and faces together where the scene says, and keep them there', () => {
    for (const { beat, set } of staged(river().beats)) {
      if (!beat.stage) continue;
      settle(set, 3);
      const first = at('yara', 'hand_l').add(at('kaue', 'face'));
      const { yara, kaue } = set.cast;
      if (yara.hold?.hands?.l === 'held') for (const [mine, theirs] of [['hand_l', 'hand_r'], ['hand_r', 'hand_l']] as const) expect(at('yara', mine).distanceTo(at('kaue', theirs))).toBeLessThan(0.08);
      if (yara.hold?.hands?.r === 'beside') expect(at('yara', 'hand_r').distanceTo(at('kaue', 'hand_l'))).toBeLessThan(0.08);
      for (const side of ['l', 'r'] as const) if (kaue.hold?.hands?.[side] === 'cheek') expect(at('kaue', `hand_${side}`).distanceTo(at('yara', 'face'))).toBeLessThan(0.16);
      // A pose must not add to itself. A minute later it is where it was, give or take a breath.
      for (let i = 0; i < 1200; i += 1) people.update(state, camera, 0.05);
      expect(at('yara', 'hand_l').add(at('kaue', 'face')).distanceTo(first)).toBeLessThan(0.05);
    }
  });

  it('let go completely when the scene is over', () => {
    const free = () => {
      people.pose(null);
      for (let i = 0; i < 40; i += 1) people.update(state, camera, 0.05);
      scene.updateMatrixWorld(true);
      return at('yara', 'hand_l').sub(at('yara', 'chest'));
    };
    stage.build(state, staged(river().beats)[0].set);
    const before = free();
    settle(staged(river().beats)[0].set, 60);
    expect(at('yara', 'hand_l').sub(at('yara', 'chest')).distanceTo(before)).toBeGreaterThan(0.15);
    // The same moment of the breath, some whole idle loops later.
    expect(free().distanceTo(before)).toBeLessThan(0.03);
  });

  it('are framed on a phone and a desktop, from above the water, with room for the words', () => {
    for (const { beat, set } of staged(river().beats)) {
      const lens = beat.camera?.lens;
      if (!lens || beat.dark) continue;
      settle(set, 3);
      const seen: OnStage = { set, partAt: (id, part) => people.partAt(id, part) };
      const subject = Array.isArray(lens.on) ? lens.on.map(({ who, part }) => at(who, part)) : [new THREE.Vector3(onSet(set, lens.on).x, set.waterLevel + lens.on.up, onSet(set, lens.on).z)];
      for (const aspect of [390 / 844, 1280 / 720, 844 / 390]) for (const seconds of [0, 20]) {
        const view = lensView(lens, seen, seconds, aspect);
        if (!view) throw new Error('nothing to look at');
        const eye = new THREE.PerspectiveCamera(view.fov, aspect, 0.15, 900);
        eye.position.copy(view.position);
        eye.lookAt(view.look);
        eye.updateMatrixWorld(true);
        expect(view.position.y).toBeGreaterThan(set.waterLevel + 0.1);
        for (const id of CHAR_IDS) expect(view.position.distanceTo(at(id, 'face'))).toBeGreaterThan(0.3);
        for (const point of subject) {
          const spot = point.clone().project(eye);
          expect(Math.abs(spot.x), `${beat.proseId ?? 'silent'} at ${aspect.toFixed(2)}`).toBeLessThan(0.85);
          expect(spot.y).toBeGreaterThan(-0.1);
          expect(spot.y).toBeLessThan(0.75);
        }
      }
    }
  });
});
