import { describe, expect, it } from 'vitest';
import { AFFORDANCE_TABLE } from '../src/data/affordances';
import { findItem, ITEMS, TOOLS } from '../src/data/items';
import { getProse } from '../src/data/prose';
import { RULES } from '../src/data/rules';
import { ASK_FILTER, FISHING, PROP_USES, USES } from '../src/data/uses';
import { affordancesFor, describeTarget, getInteraction, SELF, selfTarget, type Target } from '../src/sim/affordances';
import { teleport } from '../src/sim/debug';
import { getLayout } from '../src/sim/layout';
import { packLimit, packRoom } from '../src/sim/pack';
import { deserialize, serialize } from '../src/sim/save';
import { standingHeight } from '../src/sim/state';
import { groundHeight } from '../src/sim/terrain';
import { waterOf } from '../src/sim/useObjects';
import { peakWaterLevel } from '../src/sim/water';
import { IDLE_INTENT, submitIntent, type World } from '../src/sim/world';
import type { CharId, GameState, WorldEvent, WorldObject } from '../src/sim/types';
import { act, newWorld, run } from './helpers';

const objects = (): WorldObject[] => getLayout().objects.filter((object) => object.type !== 'workspot');
const ofType = (type: string): WorldObject[] => objects().filter((object) => object.type === type);
const target = (state: GameState, id: string): Target => {
  const found = describeTarget(state, id, standingHeight);
  if (!found) throw new Error(`no target ${id}`);
  return found;
};

/** Everything a lover could be carrying, so nothing is refused for want of it. */
function kitOut(state: GameState, charId: CharId): void {
  const record = state.characters[charId];
  record.tools = TOOLS.map((tool) => tool.id);
  record.inventory = ['firewood', 'firewood', 'bait', 'mussels', 'mussels', 'palm_fibre', 'palm_fibre', 'clay', 'herbs', 'manioc_root', 'tucunare'];
  record.stats.endurance = 5;
}

/** Stands the player at a thing and does one action there. */
function use(world: World, object: WorldObject, affordanceId: string, arg?: string, seconds = 3): WorldEvent[] {
  const { state } = world;
  if (!state.playerChar) throw new Error('no player');
  teleport(state, state.playerChar, { x: object.standX, z: object.standZ });
  return act(world, object.id, affordanceId, arg, seconds);
}

const has = (state: GameState, itemId: string): number => state.characters.yara.inventory.filter((id) => id === itemId).length;
const said = (events: WorldEvent[]): string[] => events.flatMap((event) => (event.proseId ? [event.proseId] : []));

describe('everything in the world is for something', () => {
  it('turns every prop into a thing with a use, and has a way to use every kind of thing', () => {
    const layout = getLayout();
    const made = new Set(layout.objects.map((object) => object.type));
    for (const [kind, prop] of Object.entries(PROP_USES)) {
      if (layout.decor.some((item) => item.kind === kind)) expect(made.has(prop.type), kind).toBe(true);
      expect(AFFORDANCE_TABLE.some((row) => row.targets.includes(prop.type)), prop.type).toBe(true);
    }
    expect(objects().length).toBeGreaterThan(layout.decor.length + 60);
    for (const row of AFFORDANCE_TABLE) expect(getInteraction(row.interaction), row.id).toBeDefined();
  });

  it('offers at least one thing to do with every single object', () => {
    const { state } = newWorld('yara');
    const empty = new Set<string>();
    for (const object of objects()) if (affordancesFor(state, state.agents.yara, target(state, object.id)).length === 0) empty.add(object.type);
    // Before the flood and empty-handed, the only thing with nothing to offer is a canoe aground.
    expect([...empty].filter((type) => type !== 'canoe')).toEqual([]);
    kitOut(state, 'yara');
    state.world.waterLevel = 2;
    // With everything in hand, only the stake the map was taken from is bare.
    for (const object of objects()) if (object.type !== 'map_roll') expect(affordancesFor(state, state.agents.yara, target(state, object.id)).length, object.id).toBeGreaterThan(0);
    expect(affordancesFor(state, state.agents.yara, selfTarget(state.agents.yara)).map(({ id }) => id)).toEqual(['eat_here', 'drink_gourd', 'make_camp', 'sit_here', 'drop', 'drop_all', 'weave_basket', 'light_torch']);
  });

  it('has somewhere to stand by every thing, close by and on the same footing', () => {
    for (const object of objects()) {
      if (object.type === 'canoe') continue;
      expect(Math.hypot(object.x - object.standX, object.z - object.standZ), object.id).toBeLessThan(3.6);
      expect(getLayout().colliders.clearance(object.standX, object.standZ), object.id).toBeGreaterThan(0.2);
      if (object.id in PROP_USES || /_\d+$/.test(object.id)) expect(Math.abs(standingHeight(object.x, object.z) - standingHeight(object.standX, object.standZ)), object.id).toBeLessThan(1.3);
    }
  });

  it('never says anything it has no words for, whatever you carry', () => {
    for (const kitted of [false, true]) {
      const world = newWorld('yara');
      const { state } = world;
      const seen = new Set<string>();
      for (const object of objects()) {
        if (seen.has(`${object.type}|${object.tag}`) || object.type === 'canoe') continue;
        seen.add(`${object.type}|${object.tag}`);
        for (const row of affordancesFor(state, state.agents.yara, target(state, object.id))) {
          if (kitted) kitOut(state, 'yara');
          state.fishing = null;
          const arg = row.ask === 'item' ? ITEMS.find((item) => (ASK_FILTER[row.id] ?? (() => true))(item) && state.characters.yara.inventory.includes(item.id))?.id : undefined;
          for (const id of said(use(world, object, row.id, arg, 2))) expect(getProse(id)?.text.length, `${row.id}: ${id}`).toBeGreaterThan(5);
        }
      }
      for (const id of ['eat_here', 'drink_gourd', 'make_camp']) for (const proseId of said(act(world, SELF, id, 'tucunare', 2))) expect(getProse(proseId), proseId).toBeDefined();
    }
  });

  it('names every item and tool, and every change of one thing into another ends in a real thing', () => {
    for (const item of ITEMS) {
      expect(item.name.length).toBeGreaterThan(2);
      for (const next of [item.cooksTo, item.driesTo, item.poundsTo]) if (next) expect(findItem(next), `${item.id} -> ${next}`).toBeDefined();
      if (item.cooksTo) expect(findItem(item.cooksTo)?.food).toBeGreaterThan(item.food);
    }
    for (const tool of TOOLS) expect(tool.use.length).toBeGreaterThan(10);
    for (const rule of FISHING) for (const [species] of [...rule.day, ...rule.night]) expect(findItem(species)?.cooksTo, species).toBeDefined();
  });
});

describe('house and yard', () => {
  it('cooks over firewood, dries on a rack over some hours, and pounds in the mortar', () => {
    const world = newWorld('yara');
    const { state } = world;
    state.characters.yara.inventory = ['tucunare', 'tucunare', 'manioc_root'];
    const hearth = ofType('hearth')[0];
    expect(said(use(world, hearth, 'cook', 'tucunare'))).toContain('toast_need');
    expect(use(world, ofType('firewood').find((pile) => pile.settlement === 'igapo_acu') ?? ofType('firewood')[0], 'take_firewood').length).toBeGreaterThan(0);
    use(world, hearth, 'cook', 'tucunare');
    expect([has(state, 'grilled_tucunare'), has(state, 'tucunare'), has(state, 'firewood')]).toEqual([1, 1, 0]);
    const rack = ofType('drying')[0];
    use(world, rack, 'hang_fish', 'tucunare');
    expect(has(state, 'tucunare')).toBe(0);
    expect(affordancesFor(state, state.agents.yara, target(state, rack.id)).map(({ id }) => id)).toEqual(['take_dried']);
    expect(said(use(world, rack, 'take_dried'))).toContain('toast_still_drying');
    state.clock.hours += USES.dryingHours + 0.1;
    use(world, rack, 'take_dried');
    expect(has(state, 'dried_fish')).toBe(1);
    expect(affordancesFor(state, state.agents.yara, target(state, rack.id)).map(({ id }) => id)).toEqual(['hang_fish']);
    use(world, ofType('mortar')[0], 'pound', 'manioc_root');
    expect([has(state, 'farinha'), has(state, 'manioc_root')]).toEqual([1, 0]);
  });

  it('gives tools once, and they do what they say', () => {
    const world = newWorld('yara');
    const { state } = world;
    const tools = state.characters.yara.tools;
    const home = (type: string) => ofType(type).find((object) => object.settlement === 'igapo_acu') ?? ofType(type)[0];
    expect(packLimit(state, 'yara')).toBe(USES.packBase);
    use(world, objects().find((object) => object.tag === 'stack' && object.settlement === 'igapo_acu') as WorldObject, 'take_from_basket');
    expect(packLimit(state, 'yara')).toBe(USES.packBase + (findItem('carry_basket')?.room ?? 0));
    for (const [type, action, tool] of [['bow_rack', 'take_bow', 'bow'], ['net_frame', 'take_net', 'cast_net'], ['paddles', 'take_paddle', 'paddle'], ['gourds', 'take_gourd', 'gourd'], ['mats', 'take_mat', 'sleeping_mat']] as const) {
      const events = use(world, home(type), action);
      expect(tools).toContain(tool);
      expect(events.some((event) => event.type === 'tool' && event.targetId === tool)).toBe(true);
      expect(affordancesFor(state, state.agents.yara, target(state, home(type).id)).map(({ id }) => id)).not.toContain(action);
    }
    expect(new Set(tools).size).toBe(tools.length);
    // The gourd holds two drinks, and fills again at a jar.
    state.characters.yara.stats.endurance = 2;
    act(world, SELF, 'drink_gourd', undefined, 2);
    act(world, SELF, 'drink_gourd', undefined, 2);
    // A little more comes back by itself meanwhile.
    expect(state.characters.yara.stats.endurance).toBeCloseTo(2 + 2 * USES.gourdGain + 4 / RULES.recoverEnduranceSec, 1);
    expect(said(act(world, SELF, 'drink_gourd', undefined, 2))).toContain('toast_gourd_empty');
    use(world, home('jar'), 'drink');
    expect(said(act(world, SELF, 'drink_gourd', undefined, 2))).toContain('toast_drank');
    // Taking from your own town costs nothing.
    expect(state.world.communityTrust).toBe(0);
  });

  it('remembers, once, a stranger who helps herself in the other town', () => {
    const world = newWorld('yara');
    const { state } = world;
    const theirs = ofType('firewood').filter((pile) => pile.settlement === 'ita_mirim');
    expect(said(use(world, theirs[0], 'take_firewood'))).toContain('toast_trespass');
    expect(state.world.communityTrust).toBe(-1);
    use(world, theirs[1], 'take_firewood');
    expect(state.world.communityTrust).toBe(-1);
  });

  it('eats from the pack, rests on a mat where it is dry, and goes faster with a good paddle', () => {
    const world = newWorld('yara');
    const { state } = world;
    state.characters.yara.inventory = ['acai_berries'];
    state.characters.yara.stats.endurance = 4;
    act(world, SELF, 'eat_here', 'acai_berries', 2);
    expect(state.characters.yara.stats.endurance).toBeCloseTo(6 + 2 / RULES.recoverEnduranceSec, 1);
    expect(has(state, 'acai_berries')).toBe(0);
    expect(affordancesFor(state, state.agents.yara, selfTarget(state.agents.yara)).map(({ id }) => id)).toEqual(['eat_here', 'sit_here', 'weave_basket', 'light_torch']);
    state.characters.yara.tools.push('sleeping_mat');
    teleport(state, 'yara', 'island');
    act(world, SELF, 'make_camp', undefined, 0.5);
    expect(state.clock.speed).toBeGreaterThan(1);
    const paddled = (withPaddle: boolean): number => {
      const river = newWorld('yara');
      const canoe = Object.keys(river.state.canoes)[0];
      river.state.clock.hours = 60;
      if (withPaddle) river.state.characters.yara.tools.push('paddle');
      teleport(river.state, 'yara', canoe);
      act(river, canoe, 'board', undefined, 9);
      expect(river.state.agents.yara.body.mode).toBe('canoe');
      let fastest = 0;
      for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        submitIntent(river, { ...IDLE_INTENT, move: { x: 0, y: 1 }, look: { yaw, pitch: 0 } });
        for (let i = 0; i < 60; i += 1) {
          run(river, 1 / 30);
          fastest = Math.max(fastest, Math.hypot(river.state.agents.yara.body.vx, river.state.agents.yara.body.vz));
        }
      }
      return fastest;
    };
    expect(paddled(true)).toBeGreaterThan(paddled(false) * 1.15);
  });
});

describe('the river', () => {
  const stake = () => ofType('fishing_spot')[0];
  const fishing = (tool: string, hours = 10) => {
    const world = newWorld('yara');
    world.state.characters.yara.tools.push(tool);
    world.state.clock.hours = hours;
    return world;
  };

  it('has stakes on banks with fishable water within a cast, mussel beds at three depths, pens, and clay', () => {
    expect(ofType('fishing_spot').length).toBeGreaterThanOrEqual(7);
    for (const spot of ofType('fishing_spot')) {
      const water = waterOf(spot);
      expect(Math.hypot(spot.x - water.x, spot.z - water.z), spot.id).toBeLessThan(15);
      expect(Math.hypot(spot.x - water.x, spot.z - water.z), spot.id).toBeGreaterThan(2);
      expect(groundHeight(water.x, water.z), spot.id).toBeLessThan(0.7);
      // The fisher keeps their feet at the height of the flood.
      expect(peakWaterLevel() - standingHeight(spot.standX, spot.standZ), spot.id).toBeLessThan(0.75);
    }
    const heights = ofType('shell_bed').map((bed) => groundHeight(bed.x, bed.z));
    expect(heights.length).toBeGreaterThanOrEqual(9);
    for (const level of [0, 1, 2, 3]) expect(heights.some((h) => level - h < 0.95 && level - h > -1.2), `nothing to gather at ${level}`).toBe(true);
    // Two by the water each town uses, and one on the island's own shore for the story after the flood.
    expect(ofType('shell_pen').map((pen) => pen.id)).toEqual(['shell_pen_12', 'shell_pen_13', 'shell_pen_island']);
    expect(ofType('clay_bank')).toHaveLength(2);
    expect(ofType('copaiba').length).toBeGreaterThanOrEqual(4);
  });

  it('needs something to fish with, light for a bow, bait for a line, and water in the pool', () => {
    const none = newWorld('yara');
    expect(said(use(none, stake(), 'cast'))).toEqual(['toast_fish_no_tool']);
    expect(said(use(fishing('bow', 22), stake(), 'cast'))).toEqual(['toast_fish_too_dark']);
    const line = fishing('hand_line');
    expect(said(use(line, stake(), 'cast'))).toEqual(['toast_fish_no_bait']);
    line.state.characters.yara.inventory = ['bait'];
    expect(said(use(line, stake(), 'cast', undefined, 0.5))).toEqual(['toast_fish_cast']);
    expect(has(line.state, 'bait')).toBe(0);
    const pool = ofType('fishing_spot').find((spot) => groundHeight(waterOf(spot).x, waterOf(spot).z) > 0.2);
    if (!pool) throw new Error('no flood pool');
    const dry = fishing('cast_net');
    expect(said(use(dry, pool, 'cast'))).toEqual(['toast_fish_no_water']);
    dry.state.clock.hours = 44;
    run(dry, 0.1);
    expect(said(use(dry, pool, 'cast', undefined, 0.5))).toEqual(['toast_fish_cast']);
  });

  it('lands the fish only in the moment after the bite', () => {
    const waitForBite = (world: World): void => {
      for (let i = 0; i < 400 && !world.state.fishing?.told; i += 1) run(world, 1 / 30);
      expect(world.state.fishing?.told).toBe(true);
    };
    const caught = fishing('cast_net');
    use(caught, stake(), 'cast', undefined, 0.3);
    expect(affordancesFor(caught.state, caught.state.agents.yara, target(caught.state, stake().id)).map(({ id }) => id)).toEqual(['strike']);
    waitForBite(caught);
    const events = act(caught, stake().id, 'strike', undefined, 0.3);
    expect(events.some((event) => event.type === 'catch')).toBe(true);
    expect(caught.state.characters.yara.inventory.filter((id) => id === 'piaba' || id === 'tucunare')).toHaveLength(2);
    expect(caught.state.fishing).toBeNull();

    const early = fishing('cast_net');
    use(early, stake(), 'cast', undefined, 0.3);
    expect(said(act(early, stake().id, 'strike', undefined, 0.3))).toContain('toast_fish_too_soon');
    expect(early.state.characters.yara.inventory).toHaveLength(1);

    const late = fishing('cast_net');
    use(late, stake(), 'cast', undefined, 0.3);
    expect(said(run(late, 12))).toEqual(expect.arrayContaining(['toast_fish_bite', 'toast_fish_got_away']));
    expect(late.state.fishing).toBeNull();

    const gone = fishing('cast_net');
    use(gone, stake(), 'cast', undefined, 0.3);
    submitIntent(gone, { ...IDLE_INTENT, move: { x: 0, y: 1 } });
    expect(said(run(gone, 1))).toContain('toast_fish_reeled_in');
  });

  it('catches different fish by day and by night, and a line in the water survives a save', () => {
    const night = fishing('hand_line', 23);
    const seen = new Set<string>();
    for (let i = 0; i < 40; i += 1) {
      night.state.characters.yara.inventory = ['bait'];
      use(night, stake(), 'cast', undefined, 0.2);
      if (night.state.fishing) seen.add(night.state.fishing.species);
      if (i === 0) expect(deserialize(serialize(night.state))?.fishing).toEqual(night.state.fishing);
      night.state.fishing = null;
    }
    expect(seen.has('surubim')).toBe(true);
    expect(seen.has('tucunare')).toBe(false);
  });

  it('gives mussels from a shallow bed, none from one the flood has covered, and more from a seeded pen', () => {
    const world = newWorld('yara');
    const { state } = world;
    const bed = ofType('shell_bed').sort((a, b) => groundHeight(a.x, a.z) - groundHeight(b.x, b.z))[0];
    use(world, bed, 'gather_shellfish');
    expect(has(state, 'mussels')).toBe(USES.bedYield);
    expect(said(use(world, bed, 'gather_shellfish'))).toContain('toast_picked_clean');
    // By the second afternoon the flood is well over the lowest bed.
    const flooded = newWorld('yara');
    flooded.state.clock.hours = 40;
    run(flooded, 0.1);
    expect(flooded.state.world.waterLevel - groundHeight(bed.x, bed.z)).toBeGreaterThan(1);
    flooded.state.agents.yara.pending = { affordanceId: 'gather_shellfish', targetId: bed.id };
    teleport(flooded.state, 'yara', { x: bed.x, z: bed.z });
    expect(said(run(flooded, 0.2))).toContain('toast_bed_too_deep');
    const pen = ofType('shell_pen')[0];
    use(world, pen, 'seed_pen');
    expect(has(state, 'mussels')).toBe(0);
    expect(said(use(world, pen, 'gather_pen'))).toContain('toast_pen_growing');
    state.clock.hours += USES.penHours + 0.5;
    use(world, pen, 'gather_pen');
    expect(has(state, 'mussels')).toBe(USES.penYield);
    expect(affordancesFor(state, state.agents.yara, target(state, pen.id)).map(({ id }) => id)).toEqual(['seed_pen']);
  });

  it('carries no more than the pack holds', () => {
    const world = newWorld('yara');
    const { state } = world;
    state.characters.yara.inventory = ITEMS.map(({ id }) => id).filter((id) => id !== 'mussels' && id !== 'clay').slice(0, USES.packBase - 1);
    const bed = ofType('shell_bed').sort((a, b) => groundHeight(a.x, a.z) - groundHeight(b.x, b.z))[0];
    use(world, bed, 'gather_shellfish');
    expect([has(state, 'mussels'), packRoom(state, 'yara')]).toEqual([USES.bedYield, 0]);
    expect(said(use(world, ofType('clay_bank')[0], 'dig_clay'))).toEqual(['toast_pack_full']);
  });
});

describe('the forest', () => {
  it('gives oil from a tapped copaíba once a day, and fibre from the palms', () => {
    const world = newWorld('yara');
    const { state } = world;
    state.characters.yara.inventory = [];
    const tree = ofType('copaiba')[0];
    use(world, tree, 'tap_copaiba');
    expect(said(use(world, tree, 'tap_copaiba'))).toContain('toast_tree_resting');
    expect(has(state, 'copaiba_oil')).toBe(1);
    use(world, ofType('acai')[0], 'cut_fibre');
    use(world, ofType('peach_palm')[0], 'cut_fibre');
    expect(has(state, 'palm_fibre')).toBe(2);
    use(world, ofType('loom')[0], 'weave');
    expect([state.characters.yara.tools, has(state, 'palm_fibre')]).toEqual([['hand_line'], 0]);
  });

  it('carries a drummed root to the other lover, if they are near enough to hear', () => {
    const world = newWorld('yara');
    const { state } = world;
    const root = ofType('drum_root')[0];
    expect(said(use(world, root, 'drum'))).toContain('toast_drum_unheard');
    expect(state.world.trailResonance).toBe(0);
    teleport(state, 'kaue', { x: root.x - 120, z: root.z - 60 });
    const events = use(world, root, 'drum');
    expect(events.some((event) => event.type === 'drum')).toBe(true);
    expect(state.world.trailResonance).toBe(1);
    teleport(state, 'kaue', { x: root.x - 120, z: root.z - 60 });
    use(world, root, 'drum');
    expect(state.world.trailResonance).toBe(1);
  });
});
