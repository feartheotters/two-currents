import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CLIMB, FALL, TRUNKS } from '../src/data/trunks';
import { affordancesFor } from '../src/sim/affordances';
import { barkAt, fallHarm, stretchOf, targetIdOf, trunkOf, trunkReach, trunksNear, type Trunk } from '../src/sim/climb';
import { getLayout } from '../src/sim/layout';
import { deserialize, serialize } from '../src/sim/save';
import { playerAgent } from '../src/sim/state';
import { groundHeight } from '../src/sim/terrain';
import { IDLE_INTENT, stepWorld, submitIntent, targetOf, type World } from '../src/sim/world';
import type { AgentState, InputIntent, WorldEvent } from '../src/sim/types';
import { TREES, type TreeKind } from '../src/view/trees';
import { act, newWorld } from './helpers';

const everyTrunk = (): Trunk[] => getLayout().trees.flatMap((_, index) => trunkOf(index) ?? []);
/** A tall tree standing by itself on dry ground, so nothing else is in the way. */
const lone = (): Trunk => {
  const found = everyTrunk().filter((trunk) => trunk.form === TRUNKS.canopy_tall && trunk.y > 4 && trunksNear(trunk.x, trunk.z, 6).length === 1).sort((a, b) => b.top - a.top)[0];
  if (!found) throw new Error('no lone tree');
  return found;
};

function at(world: World): AgentState {
  const player = playerAgent(world.state);
  if (!player) throw new Error('no player');
  return player;
}

function hold(world: World, seconds: number, intent: Partial<InputIntent>): WorldEvent[] {
  const events: WorldEvent[] = [];
  for (let t = 0; t < seconds; t += 1 / 60) {
    submitIntent(world, { ...IDLE_INTENT, look: { yaw: at(world).body.yaw, pitch: 0 }, ...intent });
    events.push(...stepWorld(world, 1 / 60));
  }
  return events;
}

/** Stands the player north of a trunk, facing it. */
function standBy(world: World, trunk: Trunk): AgentState {
  const player = at(world);
  const z = trunk.z - trunk.girth - 0.5;
  Object.assign(player.body, { x: trunk.x, z, y: groundHeight(trunk.x, z), yaw: 0, vx: 0, vy: 0, vz: 0, mode: 'foot', grounded: true });
  return player;
}

/** Takes hold and climbs to a height, or as far as it goes. */
function climbTo(world: World, trunk: Trunk, height: number): AgentState {
  const player = standBy(world, trunk);
  hold(world, 0.1, { move: { x: 0, y: 1 }, jump: true });
  expect(player.body.mode).toBe('climb');
  for (let i = 0; i < 1500 && (player.body.climb?.height ?? 99) < Math.min(height, trunk.top); i += 1) hold(world, 1 / 60, { move: { x: 0, y: 1 } });
  return player;
}

const health = (world: World): number => world.state.characters.kaue.stats.health;

describe('trunks', () => {
  it('has hundreds to climb, none of them spiny, too broad, or too small', () => {
    const species = new Set(everyTrunk().map((trunk) => getLayout().trees[trunk.index].species));
    expect(everyTrunk().length).toBeGreaterThan(300);
    expect([...species].sort()).toEqual(['acai', 'canopy', 'copaiba', 'igapo_tree']);
    for (const trunk of everyTrunk()) expect(trunk.top).toBeGreaterThan(4);
  });

  it('puts the climber\'s bark where the drawn bark is', () => {
    for (const kind of Object.keys(TRUNKS) as Array<keyof typeof TRUNKS>) {
      const form = TRUNKS[kind];
      const position = TREES[kind as TreeKind].build(true).wood.attributes.position as THREE.BufferAttribute;
      const point = new THREE.Vector3();
      const points = Array.from({ length: position.count }, (_, i) => point.fromBufferAttribute(position, i).clone());
      const fake: Trunk = { index: 0, x: 0, z: 0, y: 0, size: [1, 1, 1], yaw: 0, form, climb: { crown: 1, below: 0 }, girth: 0, top: 0 };
      // Every ring of the drawn trunk has corners exactly on the climber's bark.
      const rings = kind === 'acai' ? 7 : 9;
      const y = Math.pow(4 / rings, 1.7) * form.height;
      const sides = kind === 'acai' ? 8 : 11;
      for (let j = 0; j < sides; j += 1) {
        const bark = barkAt(fake, (j / sides) * Math.PI * 2, y);
        const nearest = Math.min(...points.map((one) => one.distanceTo(new THREE.Vector3(bark.x, bark.y, bark.z))));
        expect(nearest, `${kind} side ${j}`).toBeLessThan(0.002);
      }
    }
    expect(trunkReach(TRUNKS.canopy_round, 0, 0)).toBeGreaterThan(trunkReach(TRUNKS.canopy_round, 0, 0.5));
  });
});

describe('the drawn forest', () => {
  it('stands each trunk exactly where the climber finds it', async () => {
    const { standingPlants } = await import('../src/view/flora');
    const standing = standingPlants();
    const kinds = new Map<string, number>();
    const byPlace = new Map(everyTrunk().map((trunk) => [`${trunk.x},${trunk.z}`, trunk]));
    let seen = 0;
    for (const plant of standing) {
      const nth = kinds.get(plant.kind) ?? 0;
      kinds.set(plant.kind, nth + 1);
      const trunk = plant.kind in TRUNKS ? byPlace.get(`${plant.x},${plant.z}`) : undefined;
      if (!trunk) continue;
      seen += 1;
      expect(trunk.form).toBe(TRUNKS[plant.kind as keyof typeof TRUNKS]);
      expect(trunk.y).toBeCloseTo(plant.y, 6);
      expect(trunk.yaw).toBe(plant.yaw);
      stretchOf(nth).forEach((share, axis) => expect(trunk.size[axis]).toBeCloseTo(share * plant.scale, 6));
    }
    expect(seen).toBe(everyTrunk().length);
  });
});

describe('climbing', () => {
  it('takes hold with a jump, goes up to the crown, round, and back down to its feet', () => {
    const world = newWorld('kaue');
    const trunk = lone();
    const player = climbTo(world, trunk, 99);
    expect(player.body.climb?.height).toBeCloseTo(trunk.top, 5);
    expect(player.body.y - trunk.y).toBeCloseTo(trunk.top, 1);
    expect(player.anim).toBe('climb');
    const before = player.body.climb?.angle ?? 0;
    hold(world, 1, { move: { x: 1, y: 0 } });
    expect((player.body.climb?.angle ?? 0)).toBeLessThan(before - 0.5);
    hold(world, trunk.top / CLIMB.down + 0.5, { move: { x: 0, y: -1 } });
    expect(player.body.mode).toBe('foot');
    expect(player.body.grounded).toBe(true);
    expect(health(world)).toBe(100);
  });

  it('is offered on any trunk, walks there, and lets itself down', () => {
    const world = newWorld('kaue');
    const trunk = lone();
    const player = standBy(world, trunk);
    player.body.z -= 3;
    const id = targetIdOf(trunk);
    act(world, id, 'climb', undefined, 4);
    expect(player.body.mode).toBe('climb');
    hold(world, 2, { move: { x: 0, y: 1 } });
    const target = targetOf(world, id, player);
    expect(target && affordancesFor(world.state, player, target).map((entry) => entry.id)).toEqual(['climb_down']);
    act(world, id, 'climb_down', undefined, 3);
    expect(player.body.mode).toBe('foot');
    expect(health(world)).toBe(100);
  });

  it('leaves other things alone until the climber is down', () => {
    const world = newWorld('kaue');
    const player = climbTo(world, lone(), 3);
    const events = act(world, 'plaza_post', 'leave_clue', 'by_water', 0.2);
    expect(events.some((event) => event.proseId === 'toast_up_a_tree')).toBe(true);
    expect(player.path.length).toBe(0);
  });

  it('is kept in a save, and older saves load without it', () => {
    const world = newWorld('kaue');
    const player = climbTo(world, lone(), 5);
    const loaded = deserialize(serialize(world.state));
    expect(loaded?.agents.kaue.body.climb).toEqual(player.body.climb);
    expect(loaded?.agents.yara.body.mode).toBe('foot');
  });

  it('does not grab a tree in passing', () => {
    const world = newWorld('kaue');
    const player = standBy(world, lone());
    hold(world, 0.1, { move: { x: 0, y: -1 }, jump: true });
    expect(player.body.mode).toBe('foot');
  });
});

describe('jumping down', () => {
  const drop = (height: number): { lost: number; events: WorldEvent[]; world: World } => {
    const world = newWorld('kaue');
    const player = climbTo(world, lone(), height);
    hold(world, 0.05, {});
    const events = hold(world, 0.05, { jump: true });
    expect(player.body.mode).toBe('foot');
    for (let i = 0; i < 240 && !player.body.grounded; i += 1) events.push(...hold(world, 1 / 60, {}));
    return { lost: 100 - health(world), events, world };
  };

  it('costs nothing from low down, and more with every metre', () => {
    const [low, middle, high] = [drop(1.8), drop(5), drop(9)];
    expect(low.lost).toBe(0);
    expect(middle.lost).toBeGreaterThan(10);
    expect(high.lost).toBeGreaterThan(middle.lost + 25);
    expect(high.events.some((event) => event.type === 'landing')).toBe(true);
    expect(high.events.some((event) => event.proseId === 'toast_fall_hard')).toBe(true);
  });

  it('knocks the player out from high enough when already hurt, and they get up again', () => {
    const world = newWorld('kaue');
    const player = climbTo(world, lone(), 9);
    world.state.characters.kaue.stats.health = 20;
    hold(world, 0.05, {});
    const events = hold(world, 2, { jump: true });
    expect(events.some((event) => event.proseId === 'toast_fall_out')).toBe(true);
    expect(events.some((event) => event.proseId === 'toast_fight_beaten')).toBe(false);
    hold(world, 9, {});
    expect(health(world)).toBeGreaterThan(0);
    expect(player.body.mode).toBe('foot');
  });

  it('is free into deep water', () => {
    expect(fallHarm(12, FALL.softWater)).toBe(0);
    expect(fallHarm(12, FALL.softWater / 2)).toBeLessThan(fallHarm(12, 0));
    const world = newWorld('kaue');
    world.state.clock.hours = 62;
    stepWorld(world, 1 / 60);
    const trunk = everyTrunk().find((one) => world.state.world.waterLevel - one.y > 2 && trunksNear(one.x, one.z, 6).length === 1);
    if (!trunk) throw new Error('no flooded tree');
    const player = at(world);
    Object.assign(player.body, { x: trunk.x, z: trunk.z - trunk.girth - 0.5, y: world.state.world.waterLevel - 1.28, yaw: 0, mode: 'swim', grounded: false });
    act(world, targetIdOf(trunk), 'climb', undefined, 0.5);
    expect(player.body.mode).toBe('climb');
    hold(world, 8, { move: { x: 0, y: 1 } });
    hold(world, 0.05, {});
    const events = hold(world, 2.5, { jump: true });
    expect(player.body.mode).toBe('swim');
    expect(events.some((event) => event.type === 'plunge')).toBe(true);
    expect(health(world)).toBe(100);
  });

  it('never charges for an ordinary jump', () => {
    const world = newWorld('kaue');
    const player = at(world);
    for (let i = 0; i < 4; i += 1) hold(world, 0.4, { jump: true, move: { x: 0, y: 1 } });
    hold(world, 1, {});
    expect(player.body.grounded).toBe(true);
    expect(health(world)).toBe(100);
  });
});
