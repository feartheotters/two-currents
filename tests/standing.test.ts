import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { standingHeight } from '../src/sim/state';
import type { AnimKey } from '../src/sim/types';
import { initCharacterFactory, type Character } from '../src/view/character';
import { CharacterLayer } from '../src/view/characters';
import { Standing } from '../src/view/standing';
import { newWorld } from './helpers';
import { loadCharacterAssets } from './viewHelpers';

const PLACE = { x: -150, z: -160 };
const PLACE_Y = standingHeight(PLACE.x, PLACE.z);
const STEP = 1 / 30;

beforeAll(async () => initCharacterFactory(await loadCharacterAssets()));

/** Yara alone in the plaza, seen up close. `play` runs her for some seconds and calls back after each frame. */
function alone() {
  const { state } = newWorld();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
  const layer = new CharacterLayer(new THREE.Scene());
  const { body } = state.agents.yara;
  for (const agent of Object.values(state.agents)) if (agent.id !== 'yara') Object.assign(agent.body, { x: 400, z: 400 });
  Object.assign(body, { ...PLACE, y: standingHeight(PLACE.x, PLACE.z), yaw: 0, vx: 0, vz: 0, mode: 'foot' });
  const play = (anim: AnimKey, seconds: number, speed = 0, each?: (yara: Character) => void): Character => {
    for (let t = 0; t < seconds; t += STEP) {
      state.agents.yara.anim = anim;
      body.vz = speed;
      body.z += speed * STEP;
      state.clock.seconds += STEP;
      camera.position.set(body.x, body.y + 1.5, body.z + 4);
      camera.lookAt(body.x, body.y + 1, body.z);
      camera.updateMatrixWorld();
      layer.update(state, camera, STEP);
      const yara = layer.get('yara') as Character;
      yara.root.updateMatrixWorld(true);
      each?.(yara);
    }
    return layer.get('yara') as Character;
  };
  return { play };
}
const at = (character: Character, name: string) => (character.root.getObjectByName(name) as THREE.Object3D).getWorldPosition(new THREE.Vector3());

describe('standing about', () => {
  it('goes from one leg to the other, never at a beat', () => {
    const standing = new Standing(5);
    const changes: number[] = [];
    let last = Math.sign(standing.on);
    for (let t = 0; t < 240; t += STEP) {
      standing.update(STEP, true, false);
      if (Math.sign(standing.on) !== last) changes.push(t);
      last = Math.sign(standing.on);
    }
    expect(changes.length).toBeGreaterThan(9);
    const gaps = changes.slice(1).map((t, i) => t - changes[i]);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(4);
  });

  it('rests the hands after a while, and lets go at once when there is something to do', () => {
    const standing = new Standing(5);
    let rested = false;
    for (let t = 0; t < 240 && !rested; t += STEP) {
      standing.update(STEP, true, false);
      if (standing.resting) rested = true;
    }
    expect(rested).toBe(true);
    for (let t = 0; t < 0.8; t += STEP) standing.update(STEP, false, false);
    expect(standing.resting).toBe(false);
  });

  it('has one hip up, the shoulders the other way, and feet that do not slide', () => {
    const { play } = alone();
    play('idle', 3);
    /** Height of the left shoulder over the right, while the left hip is up, and while it is down. */
    const shoulders: Record<'up' | 'down', number[]> = { up: [], down: [] };
    let moved = 0;
    const before = { l: new THREE.Vector3(), r: new THREE.Vector3() };
    play('idle', 60, 0, (yara) => {
      const hips = at(yara, 'thigh_l').y - at(yara, 'thigh_r').y;
      if (Math.abs(hips) > 0.008) shoulders[hips > 0 ? 'up' : 'down'].push(at(yara, 'upperarm_l').y - at(yara, 'upperarm_r').y);
      for (const side of ['l', 'r'] as const) {
        const ball = at(yara, `ball_${side}`);
        // On the ground it does not slide. A step is off it.
        if (ball.y - PLACE_Y < 0.03) moved = Math.max(moved, before[side].lengthSq() ? Math.hypot(ball.x - before[side].x, ball.z - before[side].z) : 0);
        before[side].copy(ball);
      }
    });
    const mean = (all: number[]) => all.reduce((sum, one) => sum + one, 0) / all.length;
    expect((shoulders.up.length + shoulders.down.length) * STEP).toBeGreaterThan(20);
    expect(mean(shoulders.up)).toBeLessThan(mean(shoulders.down) - 0.01);
    expect(moved).toBeLessThan(0.02);
  });
});

describe('skirts', () => {
  it('swing in a walk, stay near the legs, and settle within two seconds', () => {
    const { play } = alone();
    play('walk', 1.5, 1.3);
    const offs: number[] = [];
    let jerk = 0;
    let last: readonly number[] | null = null;
    play('walk', 2, 1.3, (yara) => {
      const now = yara.hem;
      offs.push(...now);
      if (last) now.forEach((off, i) => (jerk = Math.max(jerk, Math.abs(off - (last as readonly number[])[i]))));
      last = now;
    });
    expect(Math.max(...offs)).toBeGreaterThan(0.02);
    expect(Math.max(...offs)).toBeLessThan(0.07);
    expect(jerk).toBeLessThan(0.05);
    const most: number[] = [];
    play('idle', 2.2, 0, (yara) => most.push(Math.max(...yara.hem)));
    // A small step later on may set it going again.
    expect(Math.min(...most)).toBeLessThan(0.008);
  });
});
