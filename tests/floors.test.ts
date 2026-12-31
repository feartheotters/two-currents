import { describe, expect, it } from 'vitest';
import { nearestFocus } from '../src/app/picking';
import { MOTOR } from '../src/data/rules';
import { affordancesFor, describeTarget } from '../src/sim/affordances';
import { canHail, stillWith } from '../src/sim/attention';
import { noteAnimals, type Sighting } from '../src/sim/combat';
import { teleport } from '../src/sim/debug';
import { getLayout } from '../src/sim/layout';
import { standingHeight } from '../src/sim/state';
import { deckAt } from '../src/sim/terrain';
import type { AgentState } from '../src/sim/types';
import { requestAffordance, type World } from '../src/sim/world';
import { act, newWorld, run } from './helpers';

const DOOR = 'stilt_3_door';
/** On the pier, over deep water. */
const PIER = { x: -165, z: 215 };

const me = (world: World): AgentState => world.state.agents[world.state.playerChar as string];
const offered = (world: World, id: string): string[] => affordancesFor(world.state, me(world), describeTarget(world.state, id, standingHeight)!).map((entry) => entry.id);
const placeOf = (id: string) => getLayout().objects.find((object) => object.id === id)!;

function swimAt(world: World, x: number, z: number, level = world.state.world.waterLevel): void {
  world.state.world.waterLevel = level;
  Object.assign(me(world).body, { x, z, y: level - MOTOR.swimSubmerge, vx: 0, vy: 0, vz: 0, mode: 'swim', grounded: false });
}

function someone(world: World, at: { x: number; z: number }): AgentState {
  const npc = Object.values(world.state.agents).find((agent) => agent.kind === 'resident')!;
  teleport(world.state, npc.id, at);
  return npc;
}

/** Animals north of the spot on the pier, each at so many metres off and so high. */
function put(world: World, them: Record<string, [Sighting['species'], number, number]>): World['state']['combat']['animals'] {
  noteAnimals(world.state, Object.entries(them).map(([id, [species, dz, y]]) => ({ id, species, x: PIER.x, y, z: PIER.z + dz, yaw: 0 })));
  return world.state.combat.animals;
}

describe('a floor between', () => {
  it('hides everything on the boards from a swimmer underneath, at any height of the river', () => {
    const world = newWorld('yara');
    for (const level of [0, 1.1, 2.1, 3]) {
      for (const object of getLayout().objects) {
        if (object.type === 'workspot' || deckAt(object.x, object.z) !== 3.6) continue;
        swimAt(world, object.standX, object.standZ, level);
        expect(offered(world, object.id), `${object.id} at ${level}`).toEqual([]);
        const focus = nearestFocus(world.state, me(world), 0);
        if (focus && focus.type !== 'canoe') expect(focus.y, focus.id).toBeLessThan(3.6);
      }
    }
  });

  it('offers the same things to someone standing on the boards', () => {
    const world = newWorld('yara');
    const door = placeOf(DOOR);
    teleport(world.state, 'yara', { x: door.standX, z: door.standZ });
    expect(offered(world, DOOR)).toEqual(expect.arrayContaining(['leave_clue', 'enter']));
    expect(act(world, DOOR, 'leave_clue', 'safe', 3).some((event) => event.type === 'clue_placed')).toBe(true);
  });

  it('keeps people on the boards and swimmers under them apart, both ways', () => {
    const world = newWorld('yara');
    const npc = someone(world, PIER);
    swimAt(world, PIER.x, PIER.z + 1, 3);
    expect(offered(world, npc.id)).toEqual([]);
    expect(canHail(world.state, me(world), npc)).toBe(false);
    expect(stillWith(world.state, me(world), npc)).toBe(false);
    // The other way up.
    teleport(world.state, 'yara', { x: PIER.x, z: PIER.z + 1 });
    expect(offered(world, npc.id)).toContain('greet');
    Object.assign(npc.body, { y: 3 - MOTOR.swimSubmerge, mode: 'swim' });
    expect(offered(world, npc.id)).toEqual([]);
    // And both in the water together.
    swimAt(world, PIER.x, PIER.z + 1, 3);
    expect(offered(world, npc.id)).toContain('greet');
  });

  it('lets a swimmer beside a deck talk to someone at its edge only when the river is high', () => {
    const world = newWorld('yara');
    const npc = someone(world, { x: -153.4, z: 232 });
    swimAt(world, -152.2, 232, 3);
    expect(offered(world, npc.id)).toContain('greet');
    swimAt(world, -152.2, 232, 0);
    expect(offered(world, npc.id)).toEqual([]);
  });

  it('leaves canoes at their moorings to those above, beside and below', () => {
    const world = newWorld('yara');
    const canoe = world.state.canoes.canoe_port_b;
    teleport(world.state, 'yara', { x: canoe.x - 2.2, z: canoe.z });
    expect(me(world).body.y).toBeCloseTo(3.6);
    expect(offered(world, 'canoe_port_b')).toContain('board');
    swimAt(world, canoe.x - 2, canoe.z);
    expect(offered(world, 'canoe_port_b')).toContain('board');
    swimAt(world, canoe.x + 1.5, canoe.z);
    expect(offered(world, 'canoe_port_b')).toContain('board');
  });

  it('does not do through the floor what was asked for from further off', () => {
    const world = newWorld('yara');
    const door = placeOf(DOOR);
    teleport(world.state, 'yara', { x: door.standX + 1, z: door.standZ });
    expect(requestAffordance(world, me(world), DOOR, 'leave_clue', 'safe')).toBe(true);
    swimAt(world, door.standX, door.standZ);
    me(world).path = [];
    const events = run(world, 0.2);
    expect(events.some((event) => event.type === 'clue_placed')).toBe(false);
    expect(events.some((event) => event.proseId === 'toast_no_way')).toBe(true);
    expect(me(world).pending).toBeNull();
  });

  it('holds for the animals, but never keeps a rider from getting off', () => {
    const world = newWorld('yara');
    const { tapir_1: tapir, eagle_1: eagle } = put(world, { otter_1: ['otter', 2, -0.1], tapir_1: ['tapir', 2, 3.6], eagle_1: ['eagle', 0, 8] });
    swimAt(world, PIER.x, PIER.z);
    expect(offered(world, 'otter_1')).toContain('watch_animal');
    expect(offered(world, 'tapir_1')).toEqual([]);
    teleport(world.state, 'yara', PIER);
    expect(offered(world, 'otter_1')).toEqual([]);
    expect(offered(world, 'tapir_1')).toContain('mount_tapir');
    // On the eagle, over a tapir: on the boards it can be leapt onto, under them it cannot.
    Object.assign(me(world).body, { y: 8, mode: 'ride', grounded: false, ride: { mount: 'eagle_1', trust: 1 } });
    expect(offered(world, 'eagle_1')).toEqual(['leap_tapir']);
    tapir.y = 0;
    expect(offered(world, 'eagle_1')).toEqual(['dismount']);
    // Low over the water, with the bird half over the edge of the deck.
    Object.assign(me(world).body, { x: -161.5, y: 1 });
    Object.assign(eagle, { x: -163.6, y: 1.5 });
    expect(offered(world, 'eagle_1')).toEqual(['dismount']);
  });

  it('keeps a caiman that follows a swimmer in the water under the boards', () => {
    const world = newWorld('yara');
    const { caiman_1: caiman } = put(world, { caiman_1: ['caiman', 6, -0.05] });
    for (let i = 0; i < 120; i += 1) {
      swimAt(world, PIER.x, PIER.z);
      run(world, 1 / 30);
      expect(caiman.y).toBeLessThan(1);
    }
    expect(['stalk', 'charge']).toContain(caiman.mode);
    expect(caiman.z).toBeLessThan(PIER.z + 5);
  });
});
