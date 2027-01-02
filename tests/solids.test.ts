/* What nobody walks, swims or rides through: canoes, people, animals, roots, fires, racks. And that nobody is ever shut in by them. */

import { describe, expect, it } from 'vitest';
import { act, newWorld, run } from './helpers';
import { ARMS_REACH } from '../src/data/handling';
import { MOTOR } from '../src/data/rules';
import { boardings } from '../src/sim/boating';
import { targetIdOf, trunkOf } from '../src/sim/climb';
import { noteAnimals } from '../src/sim/combat';
import { stepMotor } from '../src/sim/controller';
import { teleport } from '../src/sim/debug';
import { getLayout, toWorld } from '../src/sim/layout';
import { hasPath, steerAlongPath, walkTo } from '../src/sim/mover';
import { distanceTo, keptOff, solidsNear, standingNear } from '../src/sim/solids';
import { groundHeight } from '../src/sim/terrain';
import type { AnimalRecord, Body, MoveCommand } from '../src/sim/types';
import { IDLE_INTENT, submitIntent, type World } from '../src/sim/world';
import { growPatch, youngStems } from '../src/view/planting';

const toward = (dirX: number, dirZ: number, more: Partial<MoveCommand> = {}): MoveCommand => ({ dirX, dirZ, sprint: false, jump: false, jumpHeld: false, speed: MOTOR.runSpeed, ...more });
const me = (world: World): Body => world.state.agents.yara.body;

/** The world with everyone but the player far off. */
function alone(): World {
  const world = newWorld('yara');
  for (const agent of Object.values(world.state.agents)) if (agent.id !== 'yara') Object.assign(agent.body, { x: 600, z: 600 });
  return world;
}

/** Walks, runs or swims for a while, and says how deep into anything they came. */
function walk(world: World, dirX: number, dirZ: number, seconds = 3, more: Partial<MoveCommand> = {}): number {
  let deepest = 0;
  for (let t = 0; t < seconds; t += 1 / 30) {
    stepMotor(me(world), toward(dirX, dirZ, more), world.env, 1 / 30);
    deepest = Math.max(deepest, inside(world));
  }
  return deepest;
}
function inside(world: World): number {
  const body = me(world);
  return Math.max(0, ...solidsNear(world.state, body, world.env.young).filter(({ low, high }) => body.y < high - 0.02 && body.y + 1.7 > low).map((solid) => MOTOR.radius - distanceTo(solid, body.x, body.z)));
}

/** Level open ground in the plaza, well away from its fire. */
const OPEN = { x: -150 + 14, z: -165 + 4 };
/** From 2.5 metres off on each of 8 sides, straight at the point. */
function storm(world: World, x: number, z: number, from = 2.5, more: Partial<MoveCommand> = {}): number {
  let deepest = 0;
  for (let i = 0; i < 8; i += 1) {
    const [dx, dz] = [Math.cos(i * 0.785), Math.sin(i * 0.785)];
    const start = { x: x + dx * from, z: z + dz * from };
    if (getLayout().colliders.clearance(start.x, start.z) < 0.4 || standingNear(start.x, start.z).some((solid) => distanceTo(solid, start.x, start.z) < 0.4)) continue;
    teleport(world.state, 'yara', start);
    deepest = Math.max(deepest, walk(world, -dx, -dz, 1.5, more));
  }
  return deepest;
}

const DEEP = 0.03;
const beast = (species: AnimalRecord['species'], x: number, z: number, more: Partial<AnimalRecord> = {}): AnimalRecord => ({ species, x, z, y: groundHeight(x, z), yaw: 0.4, health: 1, mode: 'calm', since: 0, endsAt: 0, homeX: x, homeZ: z, nextBite: 0, biteAt: -99, hurtAt: -99, poison: null, ...more });

describe('solid things', () => {
  it('stops whoever walks or runs at a beached canoe', () => {
    const world = alone();
    world.state.world.waterLevel = -1;
    world.state.canoes = { canoe_bluff: { ...world.state.canoes.canoe_bluff, ...OPEN, yaw: 0 } };
    teleport(world.state, 'yara', { x: OPEN.x + 2.5, z: OPEN.z });
    walk(world, -1, 0, 3);
    expect(me(world).x - OPEN.x).toBeGreaterThan(0.7);
    world.state.canoes.canoe_bluff.yaw = 0.3;
    expect(storm(world, OPEN.x, OPEN.z, 3.5)).toBeLessThan(DEEP);
    expect(storm(world, OPEN.x, OPEN.z, 3.5, { sprint: true })).toBeLessThan(DEEP);
    // It can be jumped over.
    world.state.canoes.canoe_bluff.yaw = 0;
    teleport(world.state, 'yara', { x: OPEN.x + 2.5, z: OPEN.z });
    walk(world, -1, 0, 0.25, { sprint: true });
    stepMotor(me(world), toward(-1, 0, { jump: true, jumpHeld: true, sprint: true }), world.env, 1 / 30);
    walk(world, -1, 0, 1.2, { jumpHeld: true, sprint: true });
    expect(me(world).x).toBeLessThan(OPEN.x - 0.7);
  });

  it('stops whoever walks at a person, and the person is not shoved', () => {
    const world = alone();
    const { body } = world.state.agents.raoni;
    Object.assign(body, { ...OPEN, y: groundHeight(OPEN.x, OPEN.z), vx: 0, vz: 0, mode: 'foot' });
    expect(storm(world, OPEN.x, OPEN.z)).toBeLessThan(DEEP);
    expect(body).toMatchObject(OPEN);
  });

  it('stops whoever walks at an animal, of every kind that is big enough', () => {
    const world = alone();
    for (const species of ['jaguar', 'tapir', 'eagle', 'otter', 'caiman', 'anaconda'] as const) {
      world.state.combat.animals = { it: beast(species, OPEN.x, OPEN.z) };
      teleport(world.state, 'yara', { x: OPEN.x + 2.5, z: OPEN.z });
      walk(world, -1, 0, 0.5);
      expect(solidsNear(world.state, me(world)).length, species).toBeGreaterThan(0);
      expect(storm(world, OPEN.x, OPEN.z), species).toBeLessThan(DEEP);
    }
    // An animal seen by the view counts, a butterfly does not.
    world.state.combat.animals = {};
    noteAnimals(world.state, [{ id: 'a', species: 'morpho', ...OPEN, y: 14, yaw: 0 }]);
    teleport(world.state, 'yara', OPEN);
    expect(solidsNear(world.state, me(world))).toHaveLength(0);
  });

  it('stops whoever walks at a fire, a rack, a hammock, or the roots of a tree', () => {
    const world = alone();
    world.state.world.waterLevel = -3;
    const layout = getLayout();
    const fire = layout.objects.find(({ id }) => id === 'maloca_0_hearth')!;
    const hammock = layout.objects.find(({ id }) => id === 'maloca_0_hammock_a')!;
    const igapo = layout.trees.find(({ species }) => species === 'igapo_tree')!;
    const kapok = layout.trees.find(({ species }) => species === 'samauma')!;
    for (const [name, { x, z }, off] of [['fire', fire, 1.4], ['hammock', hammock, 1.4], ['rack', layout.racks[0], 2.2], ['igapó', igapo, 2.5], ['kapok', kapok, 6]] as const) {
      expect(standingNear(x, z).some((solid) => distanceTo(solid, x, z) < 0.01), name).toBe(true);
      expect(storm(world, x, z, off), name).toBeLessThan(DEEP);
    }
  });

  it('leaves no gap between a longhouse door and its wall', () => {
    const world = alone();
    const house = getLayout().buildings.find(({ id }) => id === 'maloca_0')!;
    const out = toWorld(house, 1.6, house.halfWidth + 2);
    teleport(world.state, 'yara', out);
    const into = toWorld(house, 1.6, 0);
    const far = Math.hypot(into.x - out.x, into.z - out.z);
    walk(world, (into.x - out.x) / far, (into.z - out.z) / far, 1.2);
    expect(Math.hypot(me(world).x - out.x, me(world).z - out.z)).toBeLessThan(2.2);
    // The door itself is open.
    const [front, back] = [toWorld(house, 0, house.halfWidth + 2), toWorld(house, 0, 0)];
    teleport(world.state, 'yara', front);
    walk(world, (back.x - front.x) / far, (back.z - front.z) / far, 1.2);
    expect(Math.hypot(me(world).x - front.x, me(world).z - front.z)).toBeGreaterThan(3);
  });

  it('puts the stems of young trees in the way only where they are drawn', () => {
    const world = alone();
    const tree = growPatch(9, 9).young.find(({ kind, scale }) => kind === 'canopy_round' && scale > 0.5)!;
    expect(youngStems(tree.x, tree.z).some((stem) => distanceTo(stem, tree.x, tree.z) < 0)).toBe(true);
    teleport(world.state, 'yara', { x: tree.x + 0.9, z: tree.z });
    const bare = solidsNear(world.state, me(world)).length;
    world.env.young = youngStems;
    expect(world.env.solids!(me(world)).length).toBeGreaterThan(bare);
  });
});

describe('nobody is shut in', () => {
  it('lets whoever is inside something walk out of it, any way, without a jolt', () => {
    const world = alone();
    world.state.world.waterLevel = -1;
    world.state.canoes = { canoe_bluff: { ...world.state.canoes.canoe_bluff, ...OPEN, yaw: 0 } };
    for (let i = 0; i < 8; i += 1) {
      teleport(world.state, 'yara', OPEN);
      let [x, z, jolt] = [me(world).x, me(world).z, 0];
      for (let t = 0; t < 3; t += 1 / 30) {
        stepMotor(me(world), toward(Math.cos(i * 0.785), Math.sin(i * 0.785)), world.env, 1 / 30);
        jolt = Math.max(jolt, Math.hypot(me(world).x - x, me(world).z - z));
        [x, z] = [me(world).x, me(world).z];
      }
      expect(inside(world), `way ${i}`).toBeLessThan(DEEP);
      expect(jolt).toBeLessThan(0.16);
    }
  });

  it('has someone who stands in a doorway step out of the way', () => {
    const world = alone();
    const house = getLayout().buildings.find(({ id }) => id === 'maloca_0')!;
    const door = toWorld(house, 0, house.halfWidth);
    const [inner, outer] = [toWorld(house, 0, house.halfWidth - 1.6), toWorld(house, 0, house.halfWidth + 3)];
    const other = world.state.agents.raoni;
    teleport(world.state, 'yara', inner);
    const far = Math.hypot(outer.x - inner.x, outer.z - inner.z);
    const yaw = Math.atan2(outer.x - inner.x, outer.z - inner.z);
    for (let t = 0; t < 8; t += 1 / 30) {
      // They would go on standing there.
      if (t === 0) Object.assign(other.body, { ...door, y: me(world).y, vx: 0, vz: 0, mode: 'foot' });
      other.path = [];
      other.task = { kind: 'wait', until: 1e9, anim: 'idle', targetId: null, x: other.body.x, z: other.body.z, arrived: true } as never;
      submitIntent(world, { ...IDLE_INTENT, move: { x: 0, y: 1 }, look: { yaw, pitch: 0 } });
      run(world, 1 / 30);
    }
    expect(Math.hypot(me(world).x - inner.x, me(world).z - inner.z)).toBeGreaterThan(far - 0.6);
  });

  it('keeps every place to stand clear enough to use what is there', () => {
    // Someone kept out of a solid is then half a metre from the place at most, and can reach what it is there for.
    for (const { id, standX, standZ } of getLayout().objects) {
      for (const solid of standingNear(standX, standZ)) if (!solid.jamb) expect(MOTOR.radius - distanceTo(solid, standX, standZ), id).toBeLessThan(0.5);
    }
  });

  it('brings whoever walks up to a thing near enough to use it, from every side', () => {
    const world = alone();
    world.state.world.waterLevel = -1;
    const agent = world.state.agents.yara;
    const short: string[] = [];
    for (const { id, type, x, z, standX, standZ } of getLayout().objects) {
      if (type === 'workspot' || !standingNear(standX, standZ).some((solid) => !solid.jamb && distanceTo(solid, standX, standZ) < 0.45)) continue;
      for (let i = 0; i < 4; i += 1) {
        const from = { x: standX + Math.cos(i * 1.57 + 0.4) * 2.5, z: standZ + Math.sin(i * 1.57 + 0.4) * 2.5 };
        if (getLayout().colliders.clearance(from.x, from.z) < 0.4 || Math.abs(groundHeight(from.x, from.z) - groundHeight(standX, standZ)) > 0.6) continue;
        teleport(world.state, 'yara', from);
        walkTo(agent, standX, standZ, -1, 'foot');
        for (let t = 0; t < 8 && hasPath(agent); t += 1 / 30) stepMotor(agent.body, steerAlongPath(agent, MOTOR.runSpeed, 1 / 30), world.env, 1 / 30);
        const near = Math.hypot(agent.body.x - standX, agent.body.z - standZ) <= ARMS_REACH + keptOff(standX, standZ) || Math.hypot(agent.body.x - x, agent.body.z - z) < 0.95;
        if (!near) short.push(`${id} from ${i}: ${Math.hypot(agent.body.x - standX, agent.body.z - standZ).toFixed(2)}`);
      }
    }
    expect(short).toEqual([]);
  });

  it('still has canoes boarded, trees with roots climbed and people talked to', () => {
    const world = alone();
    world.state.world.waterLevel = 1.1;
    const canoe = world.state.canoes.canoe_port_a;
    Object.assign(me(world), { x: canoe.x + 0.82, z: canoe.z, y: 1.1 - MOTOR.swimSubmerge, mode: 'swim', grounded: false });
    walk(world, -1, 0, 1);
    expect(boardings(world.state, canoe, me(world)).length).toBeGreaterThan(0);

    const dry = alone();
    dry.state.world.waterLevel = -3;
    const index = getLayout().trees.findIndex(({ species }, i) => species === 'igapo_tree' && trunkOf(i));
    const trunk = trunkOf(index)!;
    expect(trunk.foot).toBeGreaterThan(trunk.girth);
    teleport(dry.state, 'yara', { x: trunk.x + 3, z: trunk.z });
    walk(dry, -1, 0, 2);
    act(dry, targetIdOf(trunk), 'climb', undefined, 4);
    expect(me(dry).mode).toBe('climb');

    const talk = newWorld('yara');
    Object.assign(talk.state.agents.raoni.body, { ...OPEN, y: groundHeight(OPEN.x, OPEN.z) });
    teleport(talk.state, 'yara', { x: OPEN.x + 4, z: OPEN.z });
    expect(act(talk, 'raoni', 'chat', undefined, 6).some(({ type }) => type === 'speech')).toBe(true);
  });
});
