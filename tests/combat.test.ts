import { describe, expect, it } from 'vitest';
import { findTool } from '../src/data/items';
import { RESIDENTS } from '../src/data/residents';
import { CARRIED, FIGHT, fighterOf, FIGHTERS, QUARRY, WEAPONS, type WeaponId } from '../src/data/weapons';
import { affordancesFor, describeTarget } from '../src/sim/affordances';
import { damageOf, foesOf, noteAnimals } from '../src/sim/combat';
import { teleport } from '../src/sim/debug';
import { canBeFought, isDown } from '../src/sim/fighters';
import { getLayout } from '../src/sim/layout';
import { deserialize, serialize } from '../src/sim/save';
import { playerAgent, standingHeight } from '../src/sim/state';
import { IDLE_INTENT, stepWorld, submitIntent, type World } from '../src/sim/world';
import type { AgentState, WorldEvent } from '../src/sim/types';
import { act, newWorld, run } from './helpers';

/** Open ground on the plaza of Itá-Mirim, by day, with everyone else sent well away. */
function arena(weapon: WeaponId, foeId = 'raoni', gap = 1.3): { world: World; me: AgentState; foe: AgentState } {
  const world = newWorld('kaue');
  const { state } = world;
  state.clock.hours = 9;
  for (const id of Object.keys(state.agents)) if (id !== 'kaue' && id !== foeId) teleport(state, id, { x: -20 + Math.random(), z: -145 });
  teleport(state, 'kaue', { x: -150, z: -150 });
  teleport(state, foeId, { x: -150, z: -150 + gap });
  const me = playerAgent(state) as AgentState;
  state.characters.kaue.tools.push(...CARRIED);
  state.combat.wielding.kaue = weapon;
  state.agents[foeId].task = { ...state.agents[foeId].task, kind: 'wait', until: 1e6, arrived: true };
  return { world, me, foe: state.agents[foeId] };
}

const press = (world: World, yaw = 0): void => submitIntent(world, { ...IDLE_INTENT, look: { yaw, pitch: 0 }, attack: true });
/** Keeps attacking until `done`, or for `seconds`. */
function brawl(world: World, seconds: number, done: () => boolean): WorldEvent[] {
  const events: WorldEvent[] = [];
  for (let i = 0; i < seconds * 30 && !done(); i += 1) {
    const foe = foesOf(world.state)[0];
    const me = playerAgent(world.state) as AgentState;
    press(world, foe ? Math.atan2(foe.body.x - me.body.x, foe.body.z - me.body.z) : 0);
    events.push(...stepWorld(world, 1 / 30));
  }
  return events;
}

describe('weapons', () => {
  it('are each a tool to take from a rack in either town, and each does a different amount of harm', () => {
    const racks = getLayout().objects.filter((object) => object.type === 'weapon_rack');
    expect(racks.map((rack) => rack.settlement).sort()).toEqual(['igapo_acu', 'ita_mirim']);
    for (const id of CARRIED) expect(findTool(id)?.use.length, id).toBeGreaterThan(20);
    const world = newWorld('kaue');
    const rack = racks.find((object) => object.settlement === 'ita_mirim');
    if (!rack) throw new Error('no rack');
    teleport(world.state, 'kaue', { x: rack.standX, z: rack.standZ });
    for (const id of CARRIED.filter((weapon) => weapon !== 'bow')) act(world, rack.id, `take_${id}`, undefined, 2);
    expect(world.state.characters.kaue.tools).toEqual(CARRIED.filter((id) => id !== 'bow'));
    expect(new Set(Object.values(WEAPONS).map((weapon) => weapon.damage)).size).toBe(7);
    expect(damageOf(WEAPONS.bow, 'armoured', 1)).toBeLessThan(damageOf(WEAPONS.stone_axe, 'armoured', 1));
    expect(damageOf(WEAPONS.spear, 'animal', 1)).toBeGreaterThan(damageOf(WEAPONS.spear, 'person', 1));
  });

  it('all hurt a person who is hit, by about what the table says', () => {
    for (const id of ['fists', ...CARRIED] as WeaponId[]) {
      const { world, foe } = arena(id, 'raoni', WEAPONS[id].shot ? 9 : 1.1);
      press(world);
      run(world, 1.9);
      const lost = fighterOf('raoni').health - (world.state.combat.people[foe.id]?.health ?? fighterOf('raoni').health);
      const { damage, poison } = WEAPONS[id];
      expect(lost, id).toBeGreaterThan(damage * 0.8);
      expect(lost, id).toBeLessThan(damage * 1.2 + (poison ? 12 : 0));
    }
  });

  it('miss when nobody is there, and a wild swing past a bystander starts nothing', () => {
    const { world, foe } = arena('club');
    press(world, Math.PI * 0.6);
    run(world, 1.5);
    expect(world.state.combat.people[foe.id]).toBeUndefined();
  });

  it('are stopped by a tree', () => {
    const tree = getLayout().trees.find((entry) => getLayout().colliders.clearance(entry.x, entry.z + 3) > 1 && getLayout().colliders.clearance(entry.x, entry.z - 3) > 1);
    if (!tree) throw new Error('no tree');
    const { world, me, foe } = arena('bow');
    // Set down exactly, in line with the trunk.
    Object.assign(me.body, { x: tree.x, z: tree.z - 3, y: standingHeight(tree.x, tree.z - 3) });
    Object.assign(foe.body, { x: tree.x, z: tree.z + 3, y: standingHeight(tree.x, tree.z + 3) });
    press(world);
    run(world, 1.6);
    expect(world.state.combat.people[foe.id]).toBeUndefined();
    expect(world.state.combat.shots.map((shot) => shot.stuck)).toEqual([true]);
  });
});

describe('people', () => {
  it('each have something to fight with', () => {
    for (const { id } of RESIDENTS) expect(FIGHTERS[id], id).toBeDefined();
  });

  it('fight back: they take up a weapon, come after the player and hurt them', () => {
    for (const { id } of RESIDENTS) {
      const { world, me } = arena('fists', id);
      press(world);
      const events = run(world, 14);
      expect(world.state.characters.kaue.stats.health, id).toBeLessThan(100);
      expect(events.some((event) => event.type === 'hurt' && event.agentId === me.id), id).toBe(true);
    }
  });

  it('go down when beaten, get up again later, and think less of you', () => {
    const { world, me, foe } = arena('stone_axe', 'potira');
    const before = foe.relationships[me.id];
    const events = brawl(world, 40, () => isDown(world.state, foe.id));
    expect(isDown(world.state, foe.id)).toBe(true);
    expect(events.some((event) => event.proseId === 'toast_fight_won')).toBe(true);
    expect(canBeFought(world.state, foe.id)).toBe(false);
    const target = describeTarget(world.state, foe.id, standingHeight);
    expect(target && affordancesFor(world.state, me, target)).toEqual([]);
    run(world, FIGHT.downSeconds + 3);
    expect(isDown(world.state, foe.id)).toBe(false);
    expect(world.state.agents[foe.id]).toBeDefined();
    expect(foe.relationships[me.id]).toBeLessThan(before - 30);
    expect(world.state.world.communityTrust).toBe(-1);
    expect(foesOf(world.state)).toEqual([]);
  });

  it('are helped by a friend standing near, but never by a crowd', () => {
    const { world } = arena('fists', 'raoni');
    for (const id of ['potira', 'jaci', 'caua', 'iracema']) {
      teleport(world.state, id, { x: -146, z: -147 });
      world.state.agents[id].task = { ...world.state.agents[id].task, kind: 'wait', until: 1e6, arrived: true };
    }
    press(world);
    run(world, 1);
    expect(foesOf(world.state).map((agent) => agent.id).sort()).toEqual(['iracema', 'raoni']);
  });

  it('let the player go when beaten, who gets up where they fell', () => {
    const { world, me } = arena('fists', 'iracema');
    world.state.characters.kaue.stats.health = 12;
    press(world);
    for (let i = 0; i < 900 && !isDown(world.state, me.id); i += 1) stepWorld(world, 1 / 30);
    expect(isDown(world.state, me.id)).toBe(true);
    const spot = { ...me.body };
    run(world, 9);
    expect(isDown(world.state, me.id)).toBe(false);
    expect(world.state.characters.kaue.stats.health).toBeGreaterThanOrEqual(FIGHT.playerUpHealth);
    expect(Math.hypot(me.body.x - spot.x, me.body.z - spot.z)).toBeLessThan(1);
    expect(foesOf(world.state)).toEqual([]);
    expect(world.state.phase).toBe('playing');
  });

  it('stop fighting when a scene begins, and when the player gets away', () => {
    const { world } = arena('fists');
    press(world);
    run(world, 1);
    expect(foesOf(world.state)).toHaveLength(1);
    stepWorld(world, 1 / 30, { cinematic: true });
    expect(foesOf(world.state)).toHaveLength(0);
    const second = arena('fists');
    press(second.world);
    run(second.world, 1);
    teleport(second.world.state, 'kaue', { x: -150, z: -110 });
    run(second.world, 1);
    expect(foesOf(second.world.state)).toHaveLength(0);
  });

  it('can be attacked from the wheel, but only with a weapon out, and never the other lover', () => {
    const { world, me, foe } = arena('club', 'raoni', 6);
    const offers = (id: string) => {
      const target = describeTarget(world.state, id, standingHeight);
      return target ? affordancesFor(world.state, me, target).map((entry) => entry.id) : [];
    };
    expect(offers('raoni')).toContain('attack');
    expect(offers('yara')).not.toContain('attack');
    act(world, foe.id, 'attack', undefined, 3);
    expect(world.state.combat.people[foe.id].health).toBeLessThan(fighterOf(foe.id).health);
    delete world.state.combat.wielding.kaue;
    delete world.state.combat.people[foe.id];
    expect(offers('raoni')).not.toContain('attack');
  });
});

describe('animals', () => {
  const release = (world: World, species: keyof typeof QUARRY, x: number, z: number, y = standingHeight(x, z)) => noteAnimals(world.state, [{ id: 'beast', species, x, y, z, yaw: 0 }]);

  it('that can hurt you do, and go down to a spear', () => {
    const { world } = arena('spear', 'raoni', 30);
    release(world, 'jaguar', -150, -148);
    press(world);
    run(world, 0.5);
    expect(world.state.combat.animals.beast.mode).toBe('charge');
    run(world, 4);
    expect(world.state.characters.kaue.stats.health).toBeLessThan(100);
    world.state.characters.kaue.stats.health = 100;
    for (let i = 0; i < 1200 && world.state.combat.animals.beast?.mode === 'charge'; i += 1) {
      const [beast, me] = [world.state.combat.animals.beast, playerAgent(world.state) as AgentState];
      world.state.characters.kaue.stats.health = 100;
      press(world, Math.atan2(beast.x - me.body.x, beast.z - me.body.z));
      stepWorld(world, 1 / 30);
    }
    expect(['down', 'flee']).toContain(world.state.combat.animals.beast.mode);
  });

  it('fall out of the air when shot, and can be dressed', () => {
    const { world, me } = arena('bow', 'raoni', 30);
    release(world, 'macaw', -150, -138, standingHeight(-150, -138) + 6);
    press(world);
    run(world, 4);
    const bird = world.state.combat.animals.beast;
    expect(bird.mode).toBe('down');
    expect(bird.y).toBeCloseTo(standingHeight(bird.x, bird.z), 1);
    act(world, 'beast', 'dress_game', undefined, 10);
    expect(world.state.characters.kaue.inventory).toContain('macaw_feather');
    expect(bird.mode).toBe('gone');
    expect(me.pending).toBeNull();
  });
});

describe('fights and saves', () => {
  it('survive saving in the middle, and old saves get full health and no fights', () => {
    const { world } = arena('club');
    press(world);
    run(world, 1);
    const saved = deserialize(serialize(world.state));
    expect(saved?.combat.people.raoni.health).toBe(world.state.combat.people.raoni.health);
    const old = JSON.parse(serialize(world.state)) as { combat?: unknown; characters: { kaue: { stats: { health?: number } } } };
    delete old.combat;
    delete old.characters.kaue.stats.health;
    const loaded = deserialize(JSON.stringify(old));
    expect(loaded?.combat.people).toEqual({});
    expect(loaded?.characters.kaue.stats.health).toBe(100);
  });

  it('heal with time and with a remedy', () => {
    const { world } = arena('club', 'raoni', 40);
    const { stats, inventory } = world.state.characters.kaue;
    stats.health = 30;
    inventory.push('remedy');
    act(world, 'self', 'tend_wounds', 'remedy', 1);
    expect(stats.health).toBeGreaterThanOrEqual(100);
    stats.health = 50;
    run(world, 10);
    expect(stats.health).toBeGreaterThan(55);
  });
});
