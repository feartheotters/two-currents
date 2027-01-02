import { describe, expect, it } from 'vitest';
import { getProse } from '../src/data/prose';
import { affordancesFor, describeTarget } from '../src/sim/affordances';
import { teleport } from '../src/sim/debug';
import { allHearths, arrivalAt, isOpen, titleOf } from '../src/sim/hearths';
import { getLayout } from '../src/sim/layout';
import { isPassable } from '../src/sim/nav';
import { deserialize, serialize } from '../src/sim/save';
import { createInitialState, standingHeight } from '../src/sim/state';
import { startTogether } from '../src/sim/together';
import { peakWaterLevel, waterLevelAt } from '../src/sim/water';
import { createWorld, IDLE_INTENT, stepWorld, submitIntent, type World } from '../src/sim/world';
import type { CharId } from '../src/sim/types';
import { act, newWorld, run } from './helpers';

const hearth = (id: string) => getLayout().objects.find((object) => object.id === id)!;

/** Puts someone beside a fire and lets them come to know it. */
function visit(world: World, id: string, who: CharId = 'yara') {
  const { standX: x, standZ: z } = hearth(id);
  teleport(world.state, who, { x, z });
  return run(world, 1);
}

const offers = (world: World, id: string): string[] => affordancesFor(world.state, world.state.agents.yara, describeTarget(world.state, id, standingHeight)!).map((entry) => entry.id);
const said = (events: ReturnType<typeof run>) => events.map(({ proseId }) => proseId);
const awayFrom = (world: World, id: string, who: CharId = 'yara') => Math.hypot(world.state.agents[who].body.x - hearth(id).standX, world.state.agents[who].body.z - hearth(id).standZ);

describe('knowing a hearth', () => {
  it('takes standing at it, on its own floor and with no wall between', () => {
    const world = newWorld();
    const { state } = world;
    expect(state.map.hearths).toEqual([]);
    expect(said(visit(world, 'plaza_fire'))).toContain('hint_hearth_first');
    expect(state.map.hearths).toEqual(['plaza_fire']);
    expect(said(visit(world, 'landing_hearth'))).toContain('hint_hearth_second');
    // Again says nothing.
    expect(said(visit(world, 'plaza_fire')).filter((id) => id?.includes('hearth'))).toEqual([]);
    // In the air over one.
    const { body } = state.agents.yara;
    const fire = hearth('sands_fire');
    Object.assign(body, { x: fire.standX, z: fire.standZ, y: standingHeight(fire.standX, fire.standZ) + 14, grounded: false });
    run(world, 0.7);
    expect(state.map.hearths).not.toContain('sands_fire');
  });

  it('gives every hearth a name of its own and a place to stand', () => {
    const names = allHearths().map((one) => Object.values(titleOf(one)).join());
    expect(names.length).toBeGreaterThan(15);
    expect(new Set(names).size).toBe(names.length);
    for (const one of allHearths()) {
      const spot = arrivalAt(one, waterLevelAt(6));
      expect(isPassable(spot.x, spot.z, waterLevelAt(6), 'foot'), one.id).toBe(true);
      // Not on the log.
      expect(Math.hypot(spot.x - one.standX, spot.z - one.standZ), one.id).toBeGreaterThan(0.6);
    }
    for (const id of ['hint_hearth_first', 'hint_hearth_second', 'toast_hearth_known', 'toast_hearth_arrived', 'toast_hearth_unknown', 'toast_hearth_feet', 'toast_hearth_danger', 'toast_hearth_flooded']) expect(getProse(id)?.text.length, id).toBeGreaterThan(8);
  });
});

describe('going from one to another', () => {
  it('is offered once a second one is known, and takes them there with what they carry', () => {
    const world = newWorld();
    const { state } = world;
    visit(world, 'plaza_fire');
    expect(offers(world, 'plaza_fire')).not.toContain('journey');
    visit(world, 'cove_fire');
    expect(offers(world, 'cove_fire')).toContain('journey');
    const pack = [...state.characters.yara.inventory];
    const events = act(world, 'cove_fire', 'journey', 'plaza_fire', 3);
    expect(said(events)).toContain('toast_hearth_arrived');
    expect(awayFrom(world, 'plaza_fire')).toBeLessThan(2);
    expect(state.agents.yara.body.y).toBeCloseTo(standingHeight(hearth('plaza_fire').standX, hearth('plaza_fire').standZ), 1);
    expect(state.characters.yara.inventory).toEqual(pack);
  });

  it('is not counted as walking round the world', () => {
    const world = newWorld();
    world.state.map.hearths = allHearths().map(({ id }) => id);
    visit(world, 'salt_fire');
    for (const to of ['mounds_fire', 'rock_fire', 'beach_fire', 'sands_fire', 'plaza_fire']) {
      const from = allHearths().find((one) => awayFrom(world, one.id) < 2.5)!;
      act(world, from.id, 'journey', to, 3);
      expect(awayFrom(world, to), to).toBeLessThan(2);
    }
    expect(world.state.flags.went_round ?? 0).toBe(0);
  });

  it('is refused to a hearth never visited, a flooded one, and with an enemy near', () => {
    const world = newWorld();
    const { state } = world;
    visit(world, 'plaza_fire');
    visit(world, 'landing_hearth');
    visit(world, 'plaza_fire');
    expect(said(act(world, 'plaza_fire', 'journey', 'island_fire', 3))).toContain('toast_hearth_unknown');
    expect(said(act(world, 'plaza_fire', 'journey', 'plaza_post', 3))).toContain('toast_hearth_unknown');
    const foe = Object.values(state.agents).find(({ kind }) => kind === 'resident')!;
    state.combat.people[foe.id] = { health: 50, foe: 'yara', until: 1e9, nextStrike: 1e9, hurtAt: -99, poison: null };
    const { standX: x, standZ: z } = hearth('plaza_fire');
    teleport(state, 'yara', { x, z });
    teleport(state, foe.id, { x: x + 6, z });
    submitIntent(world, { ...IDLE_INTENT, affordance: { targetId: 'plaza_fire', affordanceId: 'journey', arg: 'landing_hearth' } });
    expect(said(stepWorld(world, 1 / 30))).toContain('toast_hearth_danger');
    delete state.combat.people[foe.id];
    while (state.world.waterLevel < peakWaterLevel() - 0.3) {
      state.clock.hours += 0.5;
      state.world.waterLevel = waterLevelAt(state.clock.hours);
    }
    expect(isOpen(state, hearth('landing_hearth'))).toBe(false);
    expect(said(act(world, 'plaza_fire', 'journey', 'landing_hearth', 3))).toContain('toast_hearth_flooded');
    expect(awayFrom(world, 'plaza_fire')).toBeLessThan(2);
  });

  it('is called off by a step away before they are gone', () => {
    const world = newWorld();
    visit(world, 'cove_fire');
    visit(world, 'plaza_fire');
    act(world, 'plaza_fire', 'journey', 'cove_fire', 0.3);
    expect(world.state.agents.yara.task.journey?.to).toBe('cove_fire');
    submitIntent(world, { ...IDLE_INTENT, move: { x: 0, y: 1 } });
    run(world, 0.2);
    submitIntent(world, IDLE_INTENT);
    run(world, 2);
    expect(awayFrom(world, 'plaza_fire')).toBeLessThan(5);
  });
});

describe('two players, and older saves', () => {
  it('each know their own hearths and go alone', () => {
    const world = createWorld(startTogether(createInitialState(7), 'yara', 7));
    const { state } = world;
    visit(world, 'cove_fire', 'kaue');
    visit(world, 'landing_hearth', 'kaue');
    expect(state.other?.map.hearths).toEqual(expect.arrayContaining(['cove_fire', 'landing_hearth']));
    expect(state.map.hearths).not.toContain('cove_fire');
    const before = { ...state.agents.yara.body };
    submitIntent(world, { ...IDLE_INTENT, affordance: { targetId: 'landing_hearth', affordanceId: 'journey', arg: 'cove_fire' } }, 'kaue');
    const events = run(world, 3);
    expect(awayFrom(world, 'cove_fire', 'kaue')).toBeLessThan(2);
    expect(events.find(({ proseId }) => proseId === 'toast_hearth_arrived')?.for).toBe('kaue');
    expect(Math.hypot(state.agents.yara.body.x - before.x, state.agents.yara.body.z - before.z)).toBeLessThan(2);
  });

  it('load with the hearths kept, or taken from the ground they had seen', () => {
    const world = newWorld();
    visit(world, 'cove_fire');
    visit(world, 'plaza_fire');
    const text = serialize(world.state);
    expect(deserialize(text)?.map.hearths).toEqual(['cove_fire', 'plaza_fire']);
    const old = JSON.parse(text) as { map: { hearths?: string[] } };
    delete old.map.hearths;
    const recalled = deserialize(JSON.stringify(old))?.map.hearths ?? [];
    expect(recalled).toEqual(expect.arrayContaining(['cove_fire', 'plaza_fire']));
    expect(recalled).not.toContain('island_fire');
    expect(recalled).not.toContain('sands_fire');
  });
});
