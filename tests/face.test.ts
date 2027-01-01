import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { PROSE } from '../src/data/prose';
import { LOVERS } from '../src/data/residents';
import { serialize } from '../src/sim/save';
import type { AgentState, GameState } from '../src/sim/types';
import { createCharacter, initCharacterFactory, skinnedMeshes } from '../src/view/character';
import { blinkAt, FaceMotion, lid, lidsWith, mouthAt, mouthKeys, murmurAt, seedOf } from '../src/view/faceMotion';
import { afterBlink, Pupils, restingWidth } from '../src/view/pupil';
import { newWorld } from './helpers';
import { loadCharacterAssets } from './viewHelpers';

const FRAME = 1 / 60;

function setup(): { state: GameState; agent: AgentState; other: AgentState; face: FaceMotion } {
  const { state } = newWorld('kaue');
  return { state, agent: state.agents.jurema, other: state.agents.kaya, face: new FaceMotion('jurema') };
}

/** Runs the face for a while. Returns the most each part moved. */
function run(face: FaceMotion, agent: AgentState, state: GameState, seconds: number, clockRuns = true): { open: number; round: number; smile: number; blinks: number } {
  const most = { open: 0, round: 0, smile: 0, blinks: 0 };
  let shut = false;
  for (let t = 0; t < seconds; t += FRAME) {
    if (clockRuns) state.clock.seconds += FRAME;
    const now = face.update(agent, state, FRAME);
    for (const value of Object.values(now)) expect(value >= 0 && value <= 1.001).toBe(true);
    most.open = Math.max(most.open, now.open);
    most.round = Math.max(most.round, now.round);
    most.smile = Math.max(most.smile, now.smile);
    if (now.blink > 0.7 && !shut) {
      most.blinks += 1;
      shut = true;
    }
    if (now.blink < 0.3) shut = false;
  }
  return most;
}

describe('blinking', () => {
  it('happens every three or four seconds, briefly, and closes the eyes fully', () => {
    const seed = seedOf('yara');
    let shut = 0;
    let most = 0;
    for (let t = 0; t < 240; t += FRAME) {
      const lid = blinkAt(seed, t);
      most = Math.max(most, lid);
      if (lid > 0.5) shut += FRAME;
    }
    expect(most).toBeGreaterThan(0.95);
    expect(shut / 240).toBeGreaterThan(0.02);
    expect(shut / 240).toBeLessThan(0.08);
  });

  it('falls fast, holds, and opens softly', () => {
    expect(lid(0.04)).toBeCloseTo(0.5, 2);
    for (const held of [0.08, 0.1, 0.129]) expect(lid(held)).toBe(1);
    expect(lid(0.2)).toBeGreaterThan(0.2);
    expect(lid(0.284)).toBeLessThan(0.04);
    // At 30 pictures a second, one of them always has the eye shut.
    for (let start = 0; start < 1 / 30; start += 0.003) expect(Math.max(...[0, 1, 2, 3, 4, 5].map((n) => lid(start + n / 30)))).toBe(1);
  });

  it('comes with a wide jump of the eyes', () => {
    const { state, agent, face } = setup();
    let most = 0;
    for (let i = 0; i < 12; i += 1) most = Math.max(most, face.update(agent, state, FRAME, i === 0).blink);
    expect(most).toBeGreaterThan(0.85);
  });

  it('leaves the lids where the eyes look', () => {
    expect(lidsWith(-0.3, 0)).toBeGreaterThan(0.2);
    expect(lidsWith(0.3, 0)).toBeLessThan(-0.1);
    for (const up of [-0.3, 0, 0.3]) expect(lidsWith(up, 1)).toBeCloseTo(1);
  });

  it('is not in step between people', () => {
    const together = (a: string, b: string) => {
      let count = 0;
      for (let t = 0; t < 120; t += FRAME) if (blinkAt(seedOf(a), t) > 0.5 && blinkAt(seedOf(b), t) > 0.5) count += 1;
      return count * FRAME;
    };
    expect(together('yara', 'kaue')).toBeLessThan(1.5);
  });

  it('carries on while the world is paused for a scene', () => {
    const { state, agent, face } = setup();
    expect(run(face, agent, state, 30, false).blinks).toBeGreaterThan(4);
  });
});

describe('pupils', () => {
  const settle = (eyes: Pupils, light: number, seconds: number, shut = 0) => {
    let now = 0;
    for (let t = 0; t < seconds; t += FRAME) now = eyes.update(light, shut, FRAME);
    return now;
  };

  it('are wide in the dark and small in the sun', () => {
    expect(restingWidth(0)).toBeGreaterThan(4.5);
    expect(restingWidth(1)).toBeLessThan(2.8);
  });

  it('wait, then close faster than they open', () => {
    const eyes = new Pupils();
    const dark = settle(eyes, 0, 2);
    expect(Math.abs(settle(eyes, 1, 0.15) - dark)).toBeLessThan(0.02);
    const bright = settle(eyes, 1, 0.6);
    expect(dark - bright).toBeGreaterThan(0.1);
    const small = settle(eyes, 1, 5);
    expect(settle(eyes, 0, 0.75) - small).toBeLessThan((dark - small) * 0.6);
  });

  it('draw in a little after a blink', () => {
    expect(afterBlink(0.2)).toBe(0);
    expect(afterBlink(0.9)).toBeCloseTo(0.2);
    expect(afterBlink(3)).toBeCloseTo(0);
  });
});

describe('talking', () => {
  it('shapes the sounds: a opens wide, u rounds, m closes the lips', () => {
    const peak = (text: string, part: 'open' | 'round') => Math.max(...mouthKeys(text, 9).map((key) => key[part]));
    expect(peak('a', 'open')).toBeGreaterThan(peak('i', 'open'));
    expect(peak('u', 'round')).toBeGreaterThan(0.8);
    expect(peak('a', 'round')).toBe(0);
    const [, , m] = mouthKeys('ama', 9);
    expect(m.open).toBe(0);
    expect(mouthKeys('Kauê, açaí', 9)).toEqual(mouthKeys('kaue, acai', 9));
  });

  it('fits every spoken line in the game inside its bubble, and ends with the mouth shut', () => {
    const spoken = [...PROSE.values()].filter((entry) => ['greet', 'ambient', 'ask', 'give', 'companion', 'chat'].includes(entry.beat));
    expect(spoken.length).toBeGreaterThan(35);
    for (const entry of spoken) {
      for (const seconds of [3.2, 6]) {
        const keys = mouthKeys(entry.text, seconds);
        const last = keys[keys.length - 1];
        expect(last.at, entry.id).toBeLessThan(seconds);
        expect(last.open).toBe(0);
        keys.slice(1).forEach((key, i) => expect(key.at).toBeGreaterThanOrEqual(keys[i].at));
        expect(mouthAt(keys, seconds)).toEqual({ open: 0, round: 0, smile: 0 });
      }
    }
  });

  it('moves with a bubble, rests without one, and shuts when the world is paused', () => {
    const { state, agent, face } = setup();
    expect(run(face, agent, state, 5).open).toBe(0);
    agent.speech = { proseId: 'chat_jurema_1', vars: {}, until: state.clock.seconds + 6 };
    expect(run(face, agent, state, 3).open).toBeGreaterThan(0.6);
    run(face, agent, state, 0.6, false);
    expect(face.now.open).toBeLessThan(0.02);
    run(face, agent, state, 4);
    expect(face.now.open).toBeLessThan(0.02);
  });

  it('smiles with a tender line and not with a tense one', () => {
    const smileFor = (proseId: string) => {
      const { state, agent, face } = setup();
      agent.speech = { proseId, vars: { name: 'Yara', item: 'manioc' }, until: state.clock.seconds + 5 };
      return run(face, agent, state, 4).smile;
    };
    expect(smileFor('give_thanks_gift')).toBeGreaterThan(smileFor('greet_cool_1') + 0.3);
  });

  it('takes turns between two residents chatting with nothing on screen', () => {
    let both = 0;
    const spoke = { a: 0, b: 0 };
    for (let t = 0; t < 60; t += 0.05) {
      const [a, b] = [murmurAt('jurema', 'kaya', t).open, murmurAt('kaya', 'jurema', t).open];
      if (a > 0.05) spoke.a += 1;
      if (b > 0.05) spoke.b += 1;
      if (a > 0.05 && b > 0.05) both += 1;
    }
    expect(both).toBe(0);
    expect(spoke.a).toBeGreaterThan(200);
    expect(spoke.b).toBeGreaterThan(200);

    const { state, agent, other, face } = setup();
    agent.task = { kind: 'chat', until: 1e9, anim: 'talk', targetId: other.id, x: 0, z: 0, arrived: true };
    other.task = { kind: 'chat', until: 1e9, anim: 'gesture', targetId: agent.id, x: 0, z: 0, arrived: true };
    agent.anim = 'talk';
    expect(run(face, agent, state, 8).open).toBeGreaterThan(0.4);
    other.speech = { proseId: 'ambient_1', vars: {}, until: state.clock.seconds + 9 };
    run(face, agent, state, 0.5);
    expect(run(face, agent, state, 7).open).toBeLessThan(0.05);
  });
});

describe('sleeping', () => {
  it('closes the eyes, and opens them on waking', () => {
    const { state, agent, face } = setup();
    agent.task = { kind: 'sleep', until: 1e9, anim: 'lie', targetId: null, x: 0, z: 0, arrived: true };
    agent.anim = 'lie';
    run(face, agent, state, 3);
    expect(face.now.blink).toBeGreaterThan(0.95);
    agent.task = { ...agent.task, kind: 'idle', anim: 'idle' };
    agent.anim = 'idle';
    state.clock.seconds += FRAME;
    let least = 1;
    for (let i = 0; i < 60; i += 1) least = Math.min(least, face.update(agent, state, FRAME).blink);
    expect(least).toBeLessThan(0.05);
  });
});

describe('on the model', () => {
  beforeAll(async () => initCharacterFactory(await loadCharacterAssets()));

  it('moves the lids, lips and lashes, and leaves the person\'s own face alone', () => {
    for (const { variant, id, look } of Object.values(LOVERS)) {
      const character = createCharacter(variant, { id, appearance: look });
      character.express({ blink: 1, open: 0.5, round: 0.2, smile: 0.1 });
      const moving = skinnedMeshes(character.root).filter((mesh) => mesh.visible && mesh.geometry.morphAttributes.position);
      expect(moving).toHaveLength(2);
      for (const mesh of moving) {
        expect(mesh.morphTargetInfluences?.slice(3)).toEqual([1, 0.5, 0.2, 0.1, 0]);
        const blink = mesh.geometry.morphAttributes.position!.find((face) => face.name === 'blink') as THREE.BufferAttribute;
        let furthest = 0;
        for (let i = 0; i < blink.count; i += 1) furthest = Math.max(furthest, -blink.getY(i));
        expect(furthest, `${id} ${mesh.name}`).toBeGreaterThan(0.005);
      }
    }
  });

  it('is not in the save', () => {
    expect(serialize(newWorld('yara').state)).not.toMatch(/blink|mouth/);
  });
});
