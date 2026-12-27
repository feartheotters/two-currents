import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { LOVERS } from '../src/data/residents';
import { MOTOR } from '../src/data/rules';
import { playerAgent } from '../src/sim/state';
import type { CharId } from '../src/sim/types';
import { breathAt, KICKS, STROKE_SECONDS, SURFACES } from '../src/view/breaststroke';
import { createCharacter, initCharacterFactory } from '../src/view/character';
import { CharacterLayer } from '../src/view/characters';
import { newWorld } from './helpers';
import { loadCharacterAssets } from './viewHelpers';

const BOTH: CharId[] = ['kaue', 'yara'];
const STEPS = 38;

beforeAll(async () => initCharacterFactory(await loadCharacterAssets()));

/** One whole stroke at full speed. Heights are metres above the water. */
function stroke(id: CharId): Array<{ share: number; face: number; hands: number; pelvis: THREE.Vector3; turns: THREE.Quaternion[] }> {
  const { look, variant } = LOVERS[id];
  const swimmer = createCharacter(variant, { id, appearance: look });
  const level = swimmer.floatLine * look.scale;
  const bones = ['spine_03', 'Head', 'upperarm_l', 'lowerarm_l', 'hand_l', 'thigh_l', 'calf_l'].map((name) => swimmer.root.getObjectByName(name) as THREE.Object3D);
  const at = (name: string) => (swimmer.root.getObjectByName(name) as THREE.Object3D).getWorldPosition(new THREE.Vector3());
  swimmer.setAnim('swim', MOTOR.swimSpeed);
  for (let i = 0; i < STEPS * 2; i += 1) swimmer.update(STROKE_SECONDS / STEPS);
  return Array.from({ length: STEPS + 1 }, () => {
    swimmer.root.updateMatrixWorld(true);
    const now = { share: swimmer.stroke ?? -1, face: swimmer.face.y - level, hands: Math.max(at('hand_l').y, at('hand_r').y) - level, pelvis: at('pelvis'), turns: bones.map((bone) => bone.quaternion.clone()) };
    swimmer.update(STROKE_SECONDS / STEPS);
    return now;
  });
}

describe('swimming', () => {
  it('brings the face up for air once in every stroke, and puts it back in the water', () => {
    for (const id of BOTH) {
      const frames = stroke(id);
      const crossings = frames.slice(1).filter((frame, i) => frame.face > 0 !== frames[i].face > 0);
      expect(crossings, id).toHaveLength(2);
      // The eyes are about 7 cm above the mouth.
      for (const { share, face } of frames) if (breathAt(share) > 0.5) expect(face, `${id} at ${share.toFixed(2)}`).toBeGreaterThan(0.12);
      expect(Math.max(...frames.map(({ face }) => face)), id).toBeLessThan(0.35);
      expect(Math.min(...frames.map(({ face }) => face)), id).toBeLessThan(-0.05);
    }
  });

  it('keeps the hands in or just over the water, and never jerks, even where the stroke begins again', () => {
    for (const id of BOTH) {
      const frames = stroke(id);
      for (const { hands, share } of frames) expect(hands, `${id} at ${share.toFixed(2)}`).toBeLessThan(0.12);
      frames.slice(1).forEach((frame, i) => {
        expect(frame.pelvis.distanceTo(frames[i].pelvis), id).toBeLessThan(0.05);
        frame.turns.forEach((turn, bone) => expect(turn.angleTo(frames[i].turns[bone]), `${id} bone ${bone} at ${frame.share.toFixed(2)}`).toBeLessThan(0.6));
      });
    }
  });

  it('marks each stroke on the water twice: as the head comes up, and as the legs kick', () => {
    const world = newWorld('kaue');
    const player = playerAgent(world.state);
    if (!player) throw new Error('no player');
    Object.assign(player.body, { mode: 'swim', vz: MOTOR.swimSpeed, vx: 0, yaw: 0 });
    player.anim = 'swim';
    const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 900);
    camera.position.set(player.body.x, player.body.y + 2, player.body.z - 5);
    camera.lookAt(player.body.x, player.body.y + 1, player.body.z);
    camera.updateMatrixWorld(true);
    const heard: string[] = [];
    const layer = new CharacterLayer(new THREE.Scene(), (moment) => heard.push(moment));
    for (let i = 0; i < Math.round(STROKE_SECONDS * 3 * 60); i += 1) layer.update(world.state, camera, 1 / 60);
    expect(SURFACES).toBeLessThan(KICKS);
    expect(heard).toEqual(['surface', 'kick', 'surface', 'kick', 'surface', 'kick']);
  });
});
