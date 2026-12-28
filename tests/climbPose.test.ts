import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { TRUNKS } from '../src/data/trunks';
import { barkAt, stepClimb, takeHold, trunkOf, type Trunk } from '../src/sim/climb';
import { getLayout } from '../src/sim/layout';
import type { AgentState, Variant } from '../src/sim/types';
import { createCharacter, initCharacterFactory } from '../src/view/character';
import { poseClimber } from '../src/view/climbPose';
import { newWorld } from './helpers';
import { loadCharacterAssets } from './viewHelpers';

beforeAll(async () => {
  initCharacterFactory(await loadCharacterAssets());
});

/** How far a point is outside the bark, in metres. Negative is inside the wood. */
function outside(trunk: Trunk, point: THREE.Vector3): number {
  const height = point.y - trunk.y;
  const inner = barkAt(trunk, 0, height);
  const middle = { x: inner.x - inner.reach, z: inner.z };
  const [dx, dz] = [point.x - middle.x, point.z - middle.z];
  return Math.hypot(dx, dz) - barkAt(trunk, Math.atan2(dz, dx), height).reach;
}

function measure(id: 'yara' | 'kaue', kind: keyof typeof TRUNKS): Record<string, [number, number]> {
  const agent: AgentState = newWorld(id).state.agents[id];
  const trunk = getLayout().trees.flatMap((_, index) => trunkOf(index) ?? []).filter((one) => one.form === TRUNKS[kind])[3];
  const character = createCharacter(agent.variant as Variant, { id, appearance: agent.appearance });
  const { body } = agent;
  Object.assign(body, { x: trunk.x + trunk.girth + 0.4, z: trunk.z, y: trunk.y, yaw: -Math.PI / 2 });
  takeHold(body, trunk);
  const found: Record<string, [number, number]> = {};
  const note = (name: string, gap: number) => (found[name] = [Math.min(found[name]?.[0] ?? 9, gap), Math.max(found[name]?.[1] ?? -9, gap)]);
  for (let i = 0; i < 240; i += 1) {
    stepClimb(body, { up: 1, around: 0, leap: false, yaw: 0 }, -5, 1 / 60);
    if (i < 90 || i % 4) continue;
    character.root.position.set(body.x, body.y, body.z);
    character.root.rotation.y = body.yaw;
    character.update(1 / 15);
    character.root.updateMatrixWorld(true);
    poseClimber(character.poser, body, agent.appearance.scale, 1);
    const at = (name: string) => character.root.getObjectByName(name)?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3();
    for (const side of ['l', 'r'] as const) {
      note(`palm_${side}`, outside(trunk, character.poser.partAt(`hand_${side}`)));
      note(`knuckles_${side}`, outside(trunk, at(`middle_01_${side}`)));
      note(`tip_${side}`, outside(trunk, at(`middle_03_${side}`)));
      note(`elbow_${side}`, outside(trunk, at(`lowerarm_${side}`)));
      note(`knee_${side}`, outside(trunk, at(`calf_${side}`)));
      note(`ankle_${side}`, outside(trunk, at(`foot_${side}`)));
      note(`ball_${side}`, outside(trunk, at(`ball_${side}`)));
    }
    note('hips', outside(trunk, at('pelvis')));
    note('head', outside(trunk, at('Head')));
  }
  return found;
}

describe('a climber on the bark', () => {
  for (const id of ['yara', 'kaue'] as const) {
    for (const kind of Object.keys(TRUNKS) as Array<keyof typeof TRUNKS>) {
      it(`${id} holds a ${kind} without going into it`, () => {
        const found = measure(id, kind);
        if (process.env.SHOW) console.log(id, kind, Object.entries(found).map(([name, [low, high]]) => `${name} ${low.toFixed(2)}..${high.toFixed(2)}`).join('  '));
        for (const side of ['l', 'r']) {
          expect(found[`palm_${side}`][0]).toBeGreaterThan(0.01);
          expect(found[`palm_${side}`][1]).toBeLessThan(0.16);
          expect(found[`knee_${side}`][0]).toBeGreaterThan(0.04);
          expect(found[`ball_${side}`][0]).toBeGreaterThan(0);
        }
      });
    }
  }
});
