import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { gap } from '../src/data/planet';
import { SWING, VINES } from '../src/data/vines';
import { decode, encode } from '../src/net/snapshot';
import { affordancesFor, describeTarget } from '../src/sim/affordances';
import { barkAt, leapClear, trunkOf } from '../src/sim/climb';
import { createBody, NO_MOVE, stepMotor } from '../src/sim/controller';
import { getLayout } from '../src/sim/layout';
import { distance } from '../src/sim/math';
import { playerAgent, standingHeight } from '../src/sim/state';
import { handsOf, jumpForVine, leapAhead, nextFrom } from '../src/sim/swing';
import { groundHeight } from '../src/sim/terrain';
import type { Body, CharId, InputIntent } from '../src/sim/types';
import { vineId, vineOf, vinesNear, type Vine } from '../src/sim/vines';
import { IDLE_INTENT, stepWorld, submitIntent, type World } from '../src/sim/world';
import type { Assets } from '../src/view/assets';
import { initCharacterFactory } from '../src/view/character';
import { CharacterLayer } from '../src/view/characters';
import { createMaterials } from '../src/view/materials';
import { newWorld } from './helpers';
import { loadCharacterAssets } from './viewHelpers';

let assets: Assets;
beforeAll(async () => {
  assets = await loadCharacterAssets();
  initCharacterFactory(assets);
});

const DT = 1 / 60;
const valley = (): Vine[] => vinesNear(0, 0, 290);
const high = (vine: Vine): boolean => vine.ground > 5;

/** Two vines on high ground, one within a leap of the other. */
function pair(world: World): { from: Vine; to: Vine; yaw: number } {
  for (const from of valley().filter(high)) {
    for (const to of vinesNear(from.x, from.z, SWING.far)) {
      const yaw = Math.atan2(gap(to.x - from.x), gap(to.z - from.z));
      if (to.id !== from.id && nextFrom(from, yaw, world.env) === to.id) return { from, to, yaw };
    }
  }
  throw new Error('no two vines');
}

/** The player beside a vine, looking along `yaw`. */
function beside(id: CharId = 'kaue'): { world: World; body: Body; from: Vine; to: Vine; yaw: number; steps: (seconds: number, intent?: Partial<InputIntent>, each?: () => void) => string[] } {
  const world = newWorld(id);
  world.state.clock.hours = 34;
  stepWorld(world, DT);
  const { body } = playerAgent(world.state)!;
  const found = pair(world);
  const [x, z] = [found.from.x - Math.sin(found.yaw) * 1.3, found.from.z - Math.cos(found.yaw) * 1.3];
  Object.assign(body, createBody(x, groundHeight(x, z), z, found.yaw));
  const steps = (seconds: number, intent: Partial<InputIntent> = {}, each: () => void = () => undefined): string[] => {
    const said: string[] = [];
    for (let i = 0; i < seconds / DT; i += 1) {
      submitIntent(world, { ...IDLE_INTENT, look: { yaw: found.yaw, pitch: 0 }, ...intent });
      said.push(...stepWorld(world, DT).map(({ proseId }) => proseId ?? ''));
      each();
    }
    return said;
  };
  return { world, body, ...found, steps };
}

const holds = (body: Body, vine: Vine): boolean => body.mode === 'swing' && body.swing?.stage === 'hold' && body.swing.vine === vine.id;
const FORWARD = { move: { x: 0, y: 1 } };

describe('vines', () => {
  it('hang in the open between two trees, clear of the ground and of each other', () => {
    const vines = valley();
    expect(vines.length).toBeGreaterThan(300);
    for (const vine of vines) {
      expect(vineOf(vine.id)).toBe(vine);
      expect(vine.y - vine.length - vine.ground).toBeCloseTo(VINES.ends);
      expect(vine.y - vine.ground).toBeGreaterThanOrEqual(VINES.height[0]);
      expect(getLayout().colliders.clearance(vine.x, vine.z)).toBeGreaterThanOrEqual(VINES.room);
      expect((vine.from.y + vine.to.y) / 2).toBeGreaterThan(vine.y);
      for (const other of vinesNear(vine.x, vine.z, VINES.spacing - 0.01)) expect(other.id).toBe(vine.id);
    }
  });

  it('are offered to someone near, and not when the river has them', () => {
    const { world, from } = beside();
    const player = playerAgent(world.state)!;
    const target = describeTarget(world.state, vineId(from), standingHeight)!;
    expect(affordancesFor(world.state, player, target).map(({ id }) => id)).toEqual(['swing']);
    world.state.world.waterLevel = from.y - 3;
    expect(affordancesFor(world.state, player, target)).toEqual([]);
  });
});

describe('swinging', () => {
  it('Jump beside a vine takes hold of it, and holding forward swings wider and wider', () => {
    const { body, from, steps } = beside();
    const said = steps(0.1, { jump: true });
    expect(body.mode).toBe('swing');
    expect([...said, ...steps(1)]).toContain('hint_swing');
    expect(holds(body, from)).toBe(true);
    const widest = [1.5, 2, 6].map((seconds) => {
      let out = 0;
      steps(seconds, FORWARD, () => {
        const hands = handsOf(body);
        expect(Math.hypot(gap(hands.x - from.x), hands.y - from.y, gap(hands.z - from.z))).toBeCloseTo(body.swing!.hold, 1);
        out = Math.max(out, distance(hands.x, hands.z, from.x, from.z));
      });
      return out;
    });
    expect(widest[1]).toBeGreaterThan(widest[0] + 0.3);
    expect(widest[2]).toBeGreaterThan(2.5);
    // Left alone, it dies down.
    steps(25);
    expect(Math.hypot(body.vx, body.vz)).toBeLessThan(1.5);
    expect(holds(body, from)).toBe(true);
  });

  it('Jump leaps to the next vine once it can be reached, without a break in the way they go', () => {
    const { world, body, from, to, yaw, steps } = beside();
    steps(0.1, { jump: true });
    steps(1);
    expect(leapAhead(body, yaw, world.env)).toMatchObject({ to: 'vine', set: false });
    steps(0.05, { jump: true });
    expect(leapAhead(body, yaw, world.env)).toMatchObject({ to: 'vine', set: true });
    let last = { ...body };
    const seen = new Set<string>();
    steps(14, {}, () => {
      if (holds(body, to)) return;
      expect(body.mode).toBe('swing');
      expect(Math.hypot(gap(body.x - last.x), body.y - last.y, gap(body.z - last.z))).toBeLessThan(0.3);
      seen.add(body.swing!.stage);
      last = { ...body };
    });
    expect(holds(body, from)).toBe(false);
    expect(holds(body, to)).toBe(true);
    expect([...seen]).toEqual(['hold', 'fly']);
    expect(world.state.characters.kaue.stats.health).toBe(100);
  });

  it('almost every vine leads on to another or to a tree, and the leap gets there', () => {
    const { env } = newWorld('kaue');
    let [tried, there] = [0, 0];
    for (const vine of valley().filter((one, i) => i % 9 === 0 && one.ground > 1)) {
      for (const yaw of [0, 1.6, 3.1, 4.7]) {
        const body = createBody(vine.x - 0.8, groundHeight(vine.x - 0.8, vine.z), vine.z, yaw);
        if (!jumpForVine(body, vine, env)) continue;
        for (let i = 0; i < 60; i += 1) stepMotor(body, NO_MOVE, env, DT);
        const goal = nextFrom(vine, yaw, env);
        if (goal === null) continue;
        tried += 1;
        for (let t = 0; t < 16 && body.mode === 'swing' && !(body.swing?.stage === 'hold' && body.swing.vine === goal); t += DT) stepMotor(body, { ...NO_MOVE, jump: t < 0.1, aim: yaw }, env, DT);
        if (goal < 0 ? body.mode === 'climb' && body.climb?.tree === trunkOf(-1 - goal)?.index : body.swing?.vine === goal) there += 1;
      }
    }
    expect(tried).toBeGreaterThan(80);
    expect(there / tried).toBeGreaterThan(0.98);
  });

  it('Act slides down to the ground, unhurt, and a second Jump lets go', () => {
    const { world, body, from, steps } = beside();
    steps(0.1, { jump: true });
    steps(1);
    steps(DT, { affordance: { targetId: vineId(from), affordanceId: 'slide_down' } });
    steps(4);
    expect(body.mode).toBe('foot');
    expect(body.grounded).toBe(true);
    expect(world.state.characters.kaue.stats.health).toBe(100);
    steps(DT, { affordance: { targetId: vineId(from), affordanceId: 'swing' } });
    steps(1.5);
    expect(holds(body, from)).toBe(true);
    steps(0.05, { jump: true });
    steps(0.05);
    // A double tap is not a change of mind.
    steps(0.05, { jump: true });
    expect(body.mode).toBe('swing');
    steps(0.6);
    expect(holds(body, from)).toBe(true);
    steps(0.05, { jump: true });
    expect(body.mode).toBe('foot');
    steps(2);
    expect(body.grounded).toBe(true);
  });

  it('tires the arms, and with none left they let themselves down', () => {
    const { world, body, from, steps } = beside();
    const { stats } = world.state.characters.kaue;
    steps(0.1, { jump: true });
    steps(1);
    const before = stats.endurance;
    steps(4, FORWARD);
    expect(stats.endurance).toBeLessThan(before);
    expect(holds(body, from)).toBe(true);
    stats.endurance = 0.01;
    expect(steps(6, FORWARD)).toContain('toast_climb_spent');
    expect(body.mode).toBe('foot');
    expect(stats.health).toBe(100);
  });

  it('comes through a snapshot', () => {
    const { body, steps } = beside();
    steps(0.1, { jump: true });
    for (const seconds of [0.05, 2]) {
      steps(seconds, FORWARD);
      const pose = { n: 1, ...body, anim: 'idle' as const, climb: null };
      const back = decode(encode({ seq: 1, at: 0, hours: 0, seconds: 0, speed: 1, ack: 0, ackAge: 0, led: 'free', poses: [pose] } as Parameters<typeof encode>[0]))?.poses[0];
      expect(back?.mode).toBe('swing');
      expect(back?.swing).toMatchObject({ vine: body.swing!.vine, stage: body.swing!.stage });
      expect(back!.swing!.hold).toBeCloseTo(body.swing!.hold, 1);
      expect(back!.swing!.leanX).toBeCloseTo(body.swing!.leanX, 2);
    }
  });
});

describe('a body on a vine', () => {
  for (const id of ['yara', 'kaue'] as const) {
    it(`${id} has both hands on it, long arms, and never jerks`, () => {
      const { world, body, steps } = beside(id);
      const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 900);
      const layer = new CharacterLayer(new THREE.Scene(), () => undefined);
      const names = ['pelvis', 'Head', 'hand_l', 'hand_r', 'foot_l', 'foot_r', 'calf_l', 'calf_r', 'lowerarm_l', 'lowerarm_r'];
      let was: THREE.Vector3[] | null = null;
      let held = 0;
      let straightest = 0;
      let bentest = 9;
      const draw = (): void => {
        camera.position.set(body.x + 6, body.y + 1.5, body.z);
        camera.lookAt(body.x, body.y + 0.8, body.z);
        camera.updateMatrixWorld(true);
        layer.update(world.state, camera, DT);
        const { root, poser } = layer.get(id)!;
        root.updateMatrixWorld(true);
        const now = names.map((name) => root.getObjectByName(name)!.getWorldPosition(new THREE.Vector3()));
        const { swing } = body;
        if (was) now.forEach((at, j) => expect(at.distanceTo(was![j]), `${names[j]} ${body.mode} ${swing?.stage} ${swing?.t.toFixed(2)}`).toBeLessThan(0.36));
        was = now;
        held = swing?.stage === 'hold' ? held + DT : 0;
        if (held < 0.3 || !swing) return;
        const hands = handsOf(body);
        const line = new THREE.Vector3(body.x, body.y, body.z).sub(new THREE.Vector3(hands.x, hands.y, hands.z)).normalize();
        for (const side of ['l', 'r'] as const) {
          const palm = poser.partAt(`hand_${side}`).sub(new THREE.Vector3(hands.x, hands.y, hands.z));
          expect(palm.addScaledVector(line, -palm.dot(line)).length(), `${side} hand off the vine`).toBeLessThan(0.075);
          const [shoulder, elbow, wrist] = ['upperarm', 'lowerarm', 'hand'].map((name) => root.getObjectByName(`${name}_${side}`)!.getWorldPosition(new THREE.Vector3()));
          const elbowBend = shoulder.sub(elbow).angleTo(wrist.sub(elbow));
          expect(elbowBend).toBeGreaterThan(1.75);
          const { hip, ankle, length } = poser.leg(side);
          const share = hip.distanceTo(ankle) / length;
          straightest = Math.max(straightest, share);
          bentest = Math.min(bentest, share);
        }
      };
      steps(0.3, {}, draw);
      steps(0.1, { jump: true }, draw);
      steps(8, FORWARD, draw);
      steps(0.05, { jump: true }, draw);
      steps(6, {}, draw);
      // The legs reach out in front and fold behind.
      expect(straightest).toBeGreaterThan(0.87);
      expect(bentest).toBeGreaterThan(0.45);
      expect(bentest).toBeLessThan(0.8);
    });
  }
});

describe('from a vine to a tree and down again', () => {
  for (const way of ['north', 'east', 'south', 'west'] as const) {
    it(`leaves no tilt on the body, leaping ${way}`, () => {
      const { world, body } = beside('yara');
      const look = { north: 0, east: Math.PI / 2, south: Math.PI, west: -Math.PI / 2 }[way];
      const vine = valley().filter(high).find((one) => (nextFrom(one, look, world.env) ?? 0) < 0)!;
      const [x, z] = [vine.x - Math.sin(look) * 1.3, vine.z - Math.cos(look) * 1.3];
      Object.assign(body, createBody(x, groundHeight(x, z), z, look), { swing: null, climb: null });
      const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 900);
      // With materials, as in the game: the layer that holds weapons also touches the root.
      const layer = new CharacterLayer(new THREE.Scene(), () => undefined, createMaterials(assets));
      const go = (seconds: number, intent: Partial<InputIntent> = {}, each: () => void = () => undefined): void => {
        for (let i = 0; i < seconds / DT; i += 1) {
          submitIntent(world, { ...IDLE_INTENT, look: { yaw: look, pitch: 0 }, ...intent });
          stepWorld(world, DT);
          camera.position.set(body.x + 5, body.y + 1.5, body.z + 3);
          camera.lookAt(body.x, body.y + 0.8, body.z);
          camera.updateMatrixWorld(true);
          layer.update(world.state, camera, DT);
          each();
        }
      };
      const tilt = (): number => {
        const { root } = layer.get('yara')!;
        return new THREE.Vector3(0, 1, 0).applyQuaternion(root.quaternion).angleTo(new THREE.Vector3(0, 1, 0));
      };
      go(0.1, { jump: true });
      go(1);
      go(0.05, { jump: true });
      for (let t = 0; t < 16 && body.mode === 'swing'; t += DT) go(DT);
      expect(body.mode).toBe('climb');
      // Hands on the bark, and no longer leaning as they did on the vine.
      go(0.8, FORWARD);
      go(1.5, FORWARD, () => {
        expect(body.mode).toBe('climb');
        expect(tilt(), 'on the trunk').toBeLessThan(0.02);
        const trunk = trunkOf(body.climb!.tree)!;
        for (const side of ['hand_l', 'hand_r'] as const) {
          const palm = layer.get('yara')!.poser.partAt(side);
          const inner = barkAt(trunk, 0, palm.y - trunk.y);
          const [dx, dz] = [palm.x - inner.x + inner.reach, palm.z - inner.z];
          expect(Math.hypot(dx, dz) - barkAt(trunk, Math.atan2(dz, dx), palm.y - trunk.y).reach, `${side} off the bark`).toBeLessThan(0.16);
        }
      });
      // Straight back from the trunk, past any vine that hangs there, and a walk.
      leapClear(body, body.climb!.angle, body.yaw);
      go(2.5);
      expect(body.mode).toBe('foot');
      go(1, FORWARD, () => expect(tilt(), 'walking').toBeLessThan(0.02));
    });
  }
});
