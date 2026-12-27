import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { answering, TalkCamera } from '../src/app/talkCamera';
import { CAMERA } from '../src/data/rules';
import { requestAffordance, say, stepWorld, type World } from '../src/sim/world';
import { teleport } from '../src/sim/debug';
import { newWorld } from './helpers';

const FRAME = 1 / 60;

function meeting(): { world: World; camera: THREE.PerspectiveCamera; talk: TalkCamera; step(seconds: number, yaw?: number, frame?: number): void; toFace(): number } {
  const world = newWorld('kaue');
  const { state } = world;
  teleport(state, 'kaue', { x: -150, z: -152 });
  teleport(state, 'jaci', { x: -150, z: -150.4 });
  const jaci = state.agents.jaci;
  jaci.task = { kind: 'wait', until: 1e9, anim: 'idle', targetId: null, x: -150, z: -150.4, arrived: true };
  const camera = new THREE.PerspectiveCamera(68, 0.5, 0.15, 900);
  const talk = new TalkCamera();
  const head = () => new THREE.Vector3(jaci.body.x, jaci.body.y + 1.5, jaci.body.z);
  return {
    world,
    camera,
    talk,
    step(seconds, yaw = 0, frame = FRAME) {
      for (let t = 0; t < seconds; t += frame) {
        for (let s = 0; s < frame - 1e-6; s += FRAME) stepWorld(world, FRAME);
        camera.position.set(-150, 16.5, -157);
        camera.lookAt(-150, 15.6, -152);
        talk.update(state, camera, () => head(), yaw, 0.2, frame);
      }
    },
    toFace: () => camera.position.distanceTo(head()),
  };
}

describe('the close-up', () => {
  it('comes in on the person answering, looks at their face, and goes back', () => {
    const { world, camera, talk, step, toFace } = meeting();
    step(0.2);
    const far = toFace();
    expect(talk.active).toBe(false);
    expect(requestAffordance(world, world.state.agents.kaue, 'jaci', 'chat')).toBe(true);
    step(2);
    expect(answering(world.state)?.id).toBe('jaci');
    expect(far).toBeGreaterThan(5);
    expect(toFace()).toBeCloseTo(CAMERA.talk.distance, 1);
    const jaci = world.state.agents.jaci.body;
    const face = new THREE.Vector3(jaci.x, jaci.y + 1.5, jaci.z).project(camera);
    expect(Math.abs(face.x)).toBeLessThan(0.1);
    expect(Math.abs(face.y)).toBeLessThan(0.15);
    step(9);
    expect(talk.active).toBe(false);
    expect(toFace()).toBeCloseTo(far, 1);
  });

  it('frames the face just as well at ten frames a second', () => {
    const { world, step, toFace } = meeting();
    step(0.2);
    requestAffordance(world, world.state.agents.kaue, 'jaci', 'chat');
    step(1.6, 0, 0.1);
    expect(toFace()).toBeCloseTo(CAMERA.talk.distance, 1);
  });

  it('lets go when the player looks around, and stays away for that line', () => {
    const { world, talk, step } = meeting();
    requestAffordance(world, world.state.agents.kaue, 'jaci', 'chat');
    step(1.5);
    expect(talk.active).toBe(true);
    step(1.2, 0.5);
    expect(talk.active).toBe(false);
    step(1, 0.5);
    expect(talk.active).toBe(false);
  });

  it('ignores people who call out in passing', () => {
    const { world, talk, step } = meeting();
    say(world, world.state.agents.jaci, 'greet_warm_2', { name: 'Kauê' }, 3);
    step(1);
    expect(world.state.agents.jaci.speech).not.toBeNull();
    expect(talk.active).toBe(false);
  });
});
