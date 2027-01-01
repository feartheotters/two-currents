import { describe, expect, it } from 'vitest';
import { LOADS, WINGS } from '../src/data/flight';
import { apart } from '../src/data/planet';
import { EAGLE, EAGLES } from '../src/data/steeds';
import { noteAnimals } from '../src/sim/combat';
import { layDown } from '../src/sim/drops';
import { slowest } from '../src/sim/flight';
import { buildingAt, getLayout } from '../src/sim/layout';
import { takeSeat } from '../src/sim/steeds';
import { deserialize, serialize } from '../src/sim/save';
import { standingHeight } from '../src/sim/state';
import { preyFor } from '../src/sim/talons';
import type { InputIntent, WorldEvent } from '../src/sim/types';
import { IDLE_INTENT, stepWorld, submitIntent, type World } from '../src/sim/world';
import { newWorld } from './helpers';

const STEP = 1 / 30;
const EAGLE_1 = EAGLES[0];
const OPEN = { x: 120, z: 5 };

function play(world: World, seconds: number, intent: () => InputIntent = () => IDLE_INTENT, until: () => boolean = () => false): WorldEvent[] {
  const events: WorldEvent[] = [];
  for (let t = 0; t < seconds && !until(); t += STEP) {
    submitIntent(world, intent());
    events.push(...stepWorld(world, STEP));
  }
  return events;
}
const press = (world: World): WorldEvent[] => play(world, STEP / 2, () => ({ ...IDLE_INTENT, attack: true }));
const says = (events: WorldEvent[], id: string): boolean => events.some(({ proseId }) => proseId === id);

/** The player on a tame eagle in flight, `high` over a place, heading along +z. */
function flying(at: { x: number; z: number }, high = 14, seed = 1300): World {
  const world = newWorld('yara', seed);
  const { body } = world.state.agents.yara;
  world.state.bonds[EAGLE_1.id] = { yara: 1 };
  const y = standingHeight(at.x, at.z) + high;
  noteAnimals(world.state, [{ id: EAGLE_1.id, species: 'eagle', ...at, y, yaw: 0 }]);
  const animal = world.state.combat.animals[EAGLE_1.id];
  Object.assign(animal, { mode: 'carry', with: 'yara' });
  Object.assign(body, { ...at, y: y + EAGLE.seat });
  takeSeat(body, EAGLE_1.id, 1, animal);
  Object.assign(body, { grounded: false });
  body.ride!.speed = EAGLE.cruise;
  return world;
}
const holds = (world: World) => world.state.talons[EAGLE_1.id]?.holds ?? null;

describe('swooping', () => {
  it.each([[30, 0], [40, 12], [25, -18], [-20, 6], [6, 3]])('takes a thing off the ground %i m ahead and %i m aside, and never stops in the air', (ahead, aside) => {
    const world = flying(OPEN);
    const { body } = world.state.agents.yara;
    const id = layDown(world.state, 'manioc_root', 3, { x: OPEN.x + aside, z: OPEN.z + ahead });
    expect(preyFor(world.state, world.state.agents.yara)?.id).toBe(id);
    press(world);
    let least = 99;
    const events = play(world, 22, undefined, () => {
      least = Math.min(least, body.ride!.speed);
      return holds(world) !== null;
    });
    expect(holds(world)).toEqual({ kind: 'thing', item: 'manioc_root', count: 3 });
    expect(says(events, 'toast_snatched')).toBe(true);
    expect(world.state.dropped[id]).toBeUndefined();
    expect(least).toBeGreaterThan(slowest(WINGS.eagle) - 0.5);
    play(world, 2);
    expect(body.y - standingHeight(body.x, body.z)).toBeGreaterThan(3);
    const from = { ...body };
    press(world);
    play(world, 4, undefined, () => Object.values(world.state.dropped).some(({ fall }) => !fall));
    const [pile] = Object.values(world.state.dropped);
    expect(pile).toMatchObject({ item: 'manioc_root', count: 3 });
    expect(pile.fall).toBeUndefined();
    // It went on the way the eagle was going.
    expect(apart(from, pile)).toBeGreaterThan(2);
    expect(body.grounded).toBe(false);
  });

  it.each(['caiman', 'jaguar', 'howler', 'otter'] as const)('carries off a %s, and lets it fall', (species) => {
    const world = flying(OPEN);
    const at = { x: OPEN.x + 3, z: OPEN.z + 32 };
    const id = `${species}_77`;
    noteAnimals(world.state, [{ id, species, ...at, y: standingHeight(at.x, at.z), yaw: 2 }]);
    press(world);
    play(world, 22, undefined, () => holds(world) !== null);
    expect(holds(world)).toEqual({ kind: 'animal', id });
    play(world, 3);
    const animal = world.state.combat.animals[id];
    const eagle = world.state.combat.animals[EAGLE_1.id];
    expect(animal.mode).toBe('held');
    expect(apart(animal, eagle)).toBeLessThan(0.1);
    expect(animal.y).toBeLessThan(eagle.y - 1);
    expect(animal.y).toBeGreaterThan(standingHeight(animal.x, animal.z) + 0.4);
    press(world);
    play(world, 5, undefined, () => animal.mode !== 'falling');
    expect(animal.mode).not.toBe('falling');
    expect(animal.y).toBeLessThan(standingHeight(animal.x, animal.z) + 2);
    expect(holds(world)).toBeNull();
  });

  it('carries off a person, who does not thank anyone for it, and who gets home again', () => {
    const world = flying(OPEN);
    const { state } = world;
    const who = state.agents.caua;
    const at = { x: OPEN.x, z: OPEN.z + 30 };
    Object.assign(who.body, { ...at, y: standingHeight(at.x, at.z) });
    press(world);
    expect(state.talons[EAGLE_1.id]?.aim).toBe('caua');
    play(world, 22, undefined, () => holds(world) !== null);
    expect(holds(world)).toEqual({ kind: 'person', id: 'caua' });
    expect(who.relationships.yara).toBeLessThan(0);
    expect(who.speech?.proseId ?? '').toMatch(/^talon_cry/);
    play(world, 6, () => ({ ...IDLE_INTENT, jump: true }));
    expect(who.anim).toBe('fall');
    const high = who.body.y - standingHeight(who.body.x, who.body.z);
    expect(high).toBeGreaterThan(7);
    press(world);
    play(world, 6, undefined, () => !who.fall);
    expect(who.fall).toBeNull();
    expect(Math.abs(who.body.y - Math.max(standingHeight(who.body.x, who.body.z), state.world.waterLevel - 0.3))).toBeLessThan(0.5);
    // Hurt, or down for a while. Never worse.
    play(world, 30);
    expect(state.combat.moves.caua?.kind ?? 'up').not.toBe('down');
  });

  it('puts what it holds down before it lands', () => {
    const world = flying(OPEN, 10);
    layDown(world.state, 'clay', 1, { x: OPEN.x, z: OPEN.z + 25 });
    press(world);
    play(world, 22, undefined, () => holds(world) !== null);
    play(world, 2);
    const events = play(world, 40, () => ({ ...IDLE_INTENT, sink: true }), () => world.state.agents.yara.body.grounded);
    expect(world.state.agents.yara.body.grounded).toBe(true);
    expect(says(events, 'toast_set_down')).toBe(true);
    expect(holds(world)).toBeNull();
  });

  it('drops nobody into a house', () => {
    const world = flying(OPEN, 20);
    const house = getLayout().buildings[0];
    const { state } = world;
    Object.assign(state.agents.yara.body, { x: house.x, z: house.z - 14, y: standingHeight(house.x, house.z) + 20 });
    state.talons[EAGLE_1.id] = { aim: null, holds: { kind: 'thing', item: 'clay', count: 1 }, since: -9 };
    play(world, 0.2);
    press(world);
    play(world, 6, undefined, () => Object.values(state.dropped).some(({ fall }) => !fall));
    const [pile] = Object.values(state.dropped);
    expect(buildingAt(pile.x, pile.z)).toBeFalsy();
  });

  it('leaves alone what it should', () => {
    const world = flying(OPEN);
    const { state } = world;
    const near = { x: OPEN.x, z: OPEN.z + 30 };
    Object.assign(state.agents.kaue.body, { ...near, y: standingHeight(near.x, near.z) });
    expect(preyFor(state, state.agents.yara)?.id).not.toBe('kaue');
    expect(LOADS.boto).toBeUndefined();
    const events = play(world, 0.1);
    expect(says(events, 'toast_swoop_nothing')).toBe(false);
    press(world);
    play(world, 1);
    play(world, 0.2, () => ({ ...IDLE_INTENT, jump: true }));
    expect(state.talons[EAGLE_1.id]?.aim ?? null).toBeNull();
  });
});

describe('saving', () => {
  it('keeps what hangs from the feet, and lets a save from before the talons load', () => {
    const world = flying(OPEN);
    layDown(world.state, 'manioc_root', 3, { x: OPEN.x, z: OPEN.z + 30 });
    press(world);
    play(world, 22, undefined, () => holds(world) !== null);
    const text = serialize(world.state);
    world.state = deserialize(text)!;
    expect(holds(world)).toEqual({ kind: 'thing', item: 'manioc_root', count: 3 });
    press(world);
    play(world, 4);
    expect(holds(world)).toBeNull();
    expect(Object.values(world.state.dropped)[0]).toMatchObject({ item: 'manioc_root', count: 3 });
    const old = JSON.parse(text);
    for (const part of [old, old.world]) if (part) delete part.talons;
    expect(deserialize(JSON.stringify(old))?.talons).toEqual({});
  });
});

describe('energy', () => {
  it('takes none of the rider\'s to go fast, swoop and carry on a tame eagle', () => {
    const world = flying(OPEN);
    world.state.characters.yara.stats.endurance = 5;
    layDown(world.state, 'manioc_root', 3, { x: OPEN.x, z: OPEN.z + 30 });
    press(world);
    play(world, 22, () => ({ ...IDLE_INTENT, sprint: true }), () => holds(world) !== null);
    expect(holds(world)).not.toBeNull();
    play(world, 6, () => ({ ...IDLE_INTENT, sprint: true }));
    expect(world.state.characters.yara.stats.endurance).toBeGreaterThanOrEqual(5);
  });
});
