import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { REGIONS } from '../src/data/regions';
import { affordancesFor, describeTarget } from '../src/sim/affordances';
import { boulderGap, boulderTop, type Boulder } from '../src/sim/boulders';
import { ON_ROCK } from '../src/sim/climb';
import { getLayout } from '../src/sim/layout';
import { faceAt, rockAtPoint, rockInReach } from '../src/sim/rockClimb';
import { deserialize, serialize } from '../src/sim/save';
import { playerAgent, standingHeight } from '../src/sim/state';
import { bareRock, groundHeight } from '../src/sim/terrain';
import { travelTo } from '../src/sim/travel';
import { decode, encode, type Pose } from '../src/net/snapshot';
import type { AgentState, CharId, InputIntent, Variant } from '../src/sim/types';
import { IDLE_INTENT, stepWorld, submitIntent, type World } from '../src/sim/world';
import { boulderShape } from '../src/view/boulders';
import { createCharacter, initCharacterFactory } from '../src/view/character';
import { RockPose } from '../src/view/rockPose';
import { act, newWorld } from './helpers';
import { loadCharacterAssets } from './viewHelpers';

const stones = (): Boulder[] => getLayout().boulders;
const tallest = (): Boulder => [...stones()].sort((a, b) => b.size - a.size)[0];
const table = REGIONS.find(({ id }) => id === 'carved_rock')!;

function at(world: World): AgentState {
  const player = playerAgent(world.state);
  if (!player) throw new Error('no player');
  return player;
}

/** Steps with the stick and the camera both pointing one way in the world. */
function hold(world: World, seconds: number, yaw: number, intent: Partial<InputIntent> = {}, each?: (player: AgentState) => void): void {
  for (let t = 0; t < seconds; t += 1 / 60) {
    submitIntent(world, { ...IDLE_INTENT, look: { yaw, pitch: 0 }, ...intent });
    stepWorld(world, 1 / 60);
    each?.(at(world));
  }
}

const ahead = { move: { x: 0, y: 1 } };

/** Stands the player some way off a place on one side of it, facing it. */
function stand(world: World, x: number, z: number, away: number, angle: number): number {
  const spot = { x: x + Math.cos(angle) * away, z: z + Math.sin(angle) * away };
  Object.assign(at(world).body, { ...spot, y: standingHeight(spot.x, spot.z), vx: 0, vy: 0, vz: 0, mode: 'foot', grounded: true, climb: null, yaw: Math.atan2(-Math.cos(angle), -Math.sin(angle)) });
  return at(world).body.yaw;
}

/** Goes up to a rock and takes hold of it, with a jump unless walking on did it. */
function grab(world: World, yaw: number, seconds: number): void {
  for (let i = 0; i < seconds * 60 && at(world).body.mode !== 'climb'; i += 1) hold(world, 1 / 60, yaw, ahead);
  if (at(world).body.mode !== 'climb') hold(world, 0.1, yaw, { ...ahead, jump: true });
}

/** The least room between the stone and a standing body, taken as a post as thick as a person. */
function room(stone: Boulder, { x, y, z }: { x: number; y: number; z: number }): number {
  let least = Infinity;
  for (let high = 0.45; high <= 1.7; high += 0.125) least = Math.min(least, boulderGap(stone, x, y + high, z));
  return least;
}

describe('boulders', () => {
  it('are drawn as the very stone that people bump into', () => {
    for (const stone of stones()) {
      const position = boulderShape(stone).attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < position.count; i += 7) expect(Math.abs(boulderGap(stone, position.getX(i), position.getY(i), position.getZ(i)))).toBeLessThan(0.002);
    }
  });

  it('keep the whole body out, from every side, walking or running', () => {
    const world = newWorld('kaue');
    for (const stone of stones()) {
      for (let side = 0; side < 8; side += 1) {
        const angle = (side / 8) * Math.PI * 2;
        const yaw = stand(world, stone.x, stone.z, stone.most + 0.6, angle);
        const low = at(world).body.y;
        hold(world, 1.6, yaw + 0.25, { ...ahead, sprint: side % 2 === 0 }, ({ body }) => {
          if (body.mode === 'foot' && Math.abs(body.y - low) < 0.3) expect(room(stone, body), `${stone.size} m, side ${side}`).toBeGreaterThan(0.2);
        });
      }
    }
  });

  it('can be climbed from every side, stood on, and climbed down again', () => {
    const world = newWorld('kaue');
    // One lies on the slope of the great rock itself, where there is no level ground to start from.
    const level = ({ x, z, most }: Boulder): boolean => Math.abs(groundHeight(x + most, z) - groundHeight(x - most, z)) + Math.abs(groundHeight(x, z + most) - groundHeight(x, z - most)) < 1;
    for (const stone of stones().filter((one) => one.size > 1.8 && level(one))) {
      const top = boulderTop(stone.x, stone.z)!;
      for (let side = 0; side < 6; side += 1) {
        const angle = (side / 6) * Math.PI * 2 + 0.2;
        const name = `${stone.size} m, side ${side}`;
        stand(world, stone.x, stone.z, stone.most + 0.4, angle);
        const { body } = at(world);
        const toward = () => Math.atan2(stone.x - body.x, stone.z - body.z);
        for (let i = 0; i < 60 && body.mode === 'foot'; i += 1) hold(world, 1 / 60, toward(), ahead);
        const yaw = toward();
        world.state.characters.kaue.stats.endurance = 10;
        grab(world, yaw, 0);
        expect(body.mode, name).toBe('climb');
        let tall = 0;
        for (let i = 0; i < 600 && body.mode === 'climb'; i += 1) {
          hold(world, 1 / 60, yaw, ahead);
          tall += 1;
          // Neither inside the stone nor away from it.
          if (i > 30 && body.mode === 'climb') {
            const face = faceAt(body.x, body.y + 0.9, body.z);
            expect(face.gap, name).toBeGreaterThan(0.05);
          }
        }
        expect(body.mode, `${name} after ${tall}`).toBe('foot');
        expect(body.y, name).toBeGreaterThan(top - 1.1);
        hold(world, 0.3, yaw);
        expect(body.grounded && body.mode === 'foot', name).toBe(true);
        // On over the far brow: they turn, hold on, and come down.
        let held = false;
        for (let i = 0; i < 900 && !(body.mode === 'foot' && body.grounded && body.y - groundHeight(body.x, body.z) < 0.6); i += 1) {
          hold(world, 1 / 60, yaw, ahead);
          held ||= body.mode === 'climb';
        }
        expect(held, name).toBe(true);
        expect(body.y - groundHeight(body.x, body.z), name).toBeLessThan(0.6);
        expect(world.state.characters.kaue.stats.health).toBe(100);
      }
    }
  });

  it('are offered to the Act key, and to a tap', () => {
    const world = newWorld('kaue');
    const stone = tallest();
    const yaw = stand(world, stone.x, stone.z, stone.most + 3, 1.2);
    const id = rockAtPoint(stone.x, boulderTop(stone.x, stone.z)!, stone.z, at(world).body);
    expect(id).not.toBeNull();
    act(world, id!, 'climb_rock', undefined, 4);
    const player = at(world);
    expect(player.body.climb?.tree).toBe(ON_ROCK);
    const target = describeTarget(world.state, id!, standingHeight)!;
    expect(affordancesFor(world.state, player, target).map((entry) => entry.id)).toEqual(['climb_down']);
    hold(world, 1, yaw, ahead);
    act(world, id!, 'climb_down', undefined, 4);
    expect(player.body.mode).toBe('foot');
    expect(rockInReach(player.body, yaw)).not.toBeNull();
    expect(rockInReach(player.body, yaw + Math.PI)).toBeNull();
  });

  it('are come down from by someone sent elsewhere', () => {
    const world = newWorld('kaue');
    const stone = tallest();
    stand(world, stone.x, stone.z, 0, 0);
    const { body } = at(world);
    expect(body.y).toBeGreaterThan(groundHeight(stone.x, stone.z) + 2);
    expect(travelTo(world, at(world), stone.x - 9, stone.z - 6)).toBe(true);
    for (let t = 0; t < 25; t += 1 / 60) stepWorld(world, 1 / 60);
    expect(Math.hypot(body.x - stone.x + 9, body.z - stone.z + 6)).toBeLessThan(1.5);
  });
});

describe('the cliffs of the Painted Rock', () => {
  it('can be climbed to the top, and held at the brow', () => {
    const world = newWorld('yara');
    const angle = 2;
    const yaw = stand(world, table.x, table.z, 43, angle);
    const { body } = at(world);
    const low = body.y;
    grab(world, yaw, 3);
    expect(body.mode).toBe('climb');
    for (let i = 0; i < 4000 && body.mode === 'climb'; i += 1) hold(world, 1 / 60, yaw, ahead);
    expect(body.mode).toBe('foot');
    expect(body.y - low).toBeGreaterThan(25);
    hold(world, 1, yaw, ahead);
    expect(body.grounded).toBe(true);
    // Back the way they came, looking out over the forest.
    for (let i = 0; i < 300 && body.mode === 'foot'; i += 1) hold(world, 1 / 60, yaw + Math.PI, ahead);
    expect(body.mode).toBe('climb');
    hold(world, 2, yaw + Math.PI);
    expect(body.mode).toBe('climb');
    expect(body.y - low).toBeGreaterThan(20);
    expect(world.state.characters.yara.stats.health).toBe(100);
  });

  it('tires a climber as swimming does, and lets someone who is spent down unharmed', () => {
    const world = newWorld('yara');
    const yaw = stand(world, table.x, table.z, 43, 2);
    const { body } = at(world);
    const { stats } = world.state.characters.yara;
    grab(world, yaw, 3);
    const spent = (seconds: number, intent: Partial<InputIntent>): number => {
      const before = stats.endurance;
      hold(world, seconds, yaw, intent);
      return before - stats.endurance;
    };
    stats.endurance = 10;
    expect(spent(7, ahead)).toBeCloseTo(1, 1);
    expect(spent(3.5, { move: { x: 0, y: -1 } })).toBeCloseTo(0.25, 1);
    expect(spent(7, {})).toBeCloseTo(0.25, 1);
    const high = body.y;
    stats.endurance = 0.3;
    // Still pressing up, they come all the way down.
    let top = high;
    for (let i = 0; i < 3000 && body.mode === 'climb'; i += 1) {
      hold(world, 1 / 60, yaw, ahead);
      top = Math.max(top, body.y);
    }
    expect(top - high).toBeLessThan(2);
    expect(body.mode).toBe('foot');
    expect(body.y).toBeLessThan(high - 1);
    expect(stats.health).toBe(100);
    // Rested, they can go up again.
    stats.endurance = 5;
    grab(world, yaw, 3);
    const low = body.y;
    hold(world, 4, yaw, ahead);
    expect(body.y - low).toBeGreaterThan(1);
  });

  it('are stone, and earth banks are not', () => {
    expect(bareRock(table.x + 36 * Math.cos(2), table.z + 36 * Math.sin(2))).toBeGreaterThan(0.9);
    expect(bareRock(0, 0)).toBe(0);
  });
});

describe('being on rock', () => {
  it('is kept in a save, and sent to the other player', () => {
    const world = newWorld('kaue');
    const stone = tallest();
    const yaw = stand(world, stone.x, stone.z, stone.most + 0.4, 0);
    grab(world, yaw, 1);
    hold(world, 1, yaw, ahead);
    const { body, anim } = at(world);
    expect(deserialize(serialize(world.state))?.agents.kaue.body.climb).toEqual(body.climb);
    const pose: Pose = { n: 1, x: body.x, y: body.y, z: body.z, yaw: body.yaw, vx: 0, vy: 0, vz: 0, mode: 'climb', grounded: false, anim, climb: body.climb! };
    const got = decode(encode({ seq: 1, at: 0, hours: 0, seconds: 0, speed: 1, ack: 0, ackAge: 0, led: 'free', poses: [pose, { ...pose, n: 2, climb: { tree: 7, angle: 1, height: 2, ready: true, sliding: false } }] }));
    expect(got?.poses[0].climb?.tree).toBe(ON_ROCK);
    expect(got?.poses[0].climb?.lean).toBeCloseTo(body.climb!.lean!, 3);
    expect(got?.poses[1].climb).toMatchObject({ tree: 7, ready: true });
    expect(got?.poses[1].climb?.lean).toBeUndefined();
  });
});

describe('hands and feet on rock', () => {
  beforeAll(async () => initCharacterFactory(await loadCharacterAssets()));

  const BONES = ['pelvis', 'spine_03', 'Head', 'lowerarm_l', 'lowerarm_r', 'calf_l', 'calf_r', 'foot_l', 'foot_r', 'ball_l', 'ball_r'];

  for (const id of ['yara', 'kaue'] as CharId[]) {
    for (const [name, x, z, angle, away] of [['a boulder', null, null, 0.7, 0.4], ['a cliff', table.x, table.z, 2, 43]] as const) {
      it(`${id} holds on to ${name} without going into it`, () => {
        const world = newWorld(id);
        const stone = tallest();
        const yaw = stand(world, x ?? stone.x, z ?? stone.z, x === null ? stone.most + away : away, angle);
        const agent = at(world);
        const { body } = agent;
        grab(world, yaw, x === null ? 1.2 : 3);
        expect(body.mode).toBe('climb');
        const character = createCharacter(agent.variant as Variant, { id, appearance: agent.appearance });
        const pose = new RockPose();
        const found: Record<string, [number, number]> = {};
        const note = (part: string, { x: px, y, z: pz }: THREE.Vector3) => {
          const { gap } = faceAt(px, y, pz);
          found[part] = [Math.min(found[part]?.[0] ?? 9, gap), Math.max(found[part]?.[1] ?? -9, gap)];
        };
        for (let i = 0; i < 330 && body.mode === 'climb'; i += 1) {
          hold(world, 1 / 60, yaw, i < 200 ? ahead : { move: { x: 1, y: 0 } });
          if (body.mode !== 'climb') break;
          character.root.position.set(body.x, body.y, body.z);
          character.root.rotation.set(0, body.yaw, 0);
          character.root.rotateX(body.climb?.lean ?? 0);
          character.update(1 / 60);
          character.root.updateMatrixWorld(true);
          pose.update(character.root, character.poser, body, agent.appearance.scale, 1, 1 / 60);
          if (i < 40 || i % 4) continue;
          character.root.updateMatrixWorld(true);
          for (const side of ['l', 'r'] as const) note(`palm_${side}`, character.poser.partAt(`hand_${side}`));
          for (const bone of BONES) note(bone, character.root.getObjectByName(bone)!.getWorldPosition(new THREE.Vector3()));
        }
        if (process.env.SHOW) console.log(id, name, Object.entries(found).map(([part, [low, high]]) => `${part} ${low.toFixed(2)}..${high.toFixed(2)}`).join('  '));
        for (const side of ['l', 'r']) {
          expect(found[`palm_${side}`][0]).toBeGreaterThan(0);
          expect(found[`palm_${side}`][1]).toBeLessThan(0.3);
          expect(found[`ball_${side}`][0]).toBeGreaterThan(-0.02);
          expect(found[`calf_${side}`][0]).toBeGreaterThan(0.02);
        }
        for (const side of ['l', 'r']) expect(found[`lowerarm_${side}`][0]).toBeGreaterThan(0);
        expect(found.pelvis[0]).toBeGreaterThan(0.1);
        expect(found.spine_03[0]).toBeGreaterThan(0.1);
        expect(found.Head[0]).toBeGreaterThan(0.1);
      });
    }
  }

  for (const id of ['yara', 'kaue'] as CharId[]) {
    it(`${id} climbs up and down on long arms and legs, one limb after another`, () => {
      const world = newWorld(id);
      const yaw = stand(world, table.x, table.z, 43, 2);
      const agent = at(world);
      const { body } = agent;
      grab(world, yaw, 3);
      hold(world, 4, yaw, ahead);
      expect(body.mode).toBe('climb');
      const character = createCharacter(agent.variant as Variant, { id, appearance: agent.appearance });
      const { root } = character;
      const pose = new RockPose();
      const joint = (name: string): THREE.Vector3 => root.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
      const bend = (from: string, middle: string, to: string): number => THREE.MathUtils.radToDeg(joint(from).sub(joint(middle)).angleTo(joint(to).sub(joint(middle))));
      for (const way of [1, -1]) {
        const [arms, legs]: number[][] = [[], []];
        for (let i = 0; i < 180; i += 1) {
          hold(world, 1 / 60, yaw, { move: { x: 0, y: way } });
          root.position.set(body.x, body.y, body.z);
          root.rotation.set(0, body.yaw, 0);
          root.rotateX(body.climb?.lean ?? 0);
          character.update(1 / 60);
          root.updateMatrixWorld(true);
          pose.update(root, character.poser, body, agent.appearance.scale, 1, 1 / 60);
          // The first round is spent turning back.
          if (i < 60) continue;
          root.updateMatrixWorld(true);
          for (const side of ['l', 'r']) {
            arms.push(bend(`upperarm_${side}`, `lowerarm_${side}`, `hand_${side}`));
            legs.push(bend(`thigh_${side}`, `calf_${side}`, `foot_${side}`));
          }
        }
        const share = (angles: number[], over: number): number => angles.filter((angle) => angle > over).length / angles.length;
        if (process.env.SHOW) console.log(id, way, ...[arms, legs].map((angles) => [0, 0.25, 0.5, 0.75, 0.999].map((part) => angles.sort((a, b) => a - b)[Math.floor(part * angles.length)].toFixed(0)).join(' ')));
        // They used to fold up like a crab: feet at the hips on the way down, and both knees out.
        expect(share(arms, 110)).toBeGreaterThan(0.5);
        expect(share(legs, 110)).toBeGreaterThan(0.5);
        expect(share(legs, 145)).toBeGreaterThan(0.15);
        expect(Math.min(...legs)).toBeGreaterThan(55);
      }
    });
  }
});
