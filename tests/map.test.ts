import { describe, expect, it } from 'vitest';
import { MAP_LABELS, MAP_LEGEND, MAP_MARKS } from '../src/data/mapMarks';
import { SETTLEMENT_SPAWN, WORLD_HALF } from '../src/data/places';
import { wrap } from '../src/data/planet';
import { getProse } from '../src/data/prose';
import { affordancesFor, describeTarget } from '../src/sim/affordances';
import { teleport } from '../src/sim/debug';
import { getLayout } from '../src/sim/layout';
import { emptyMap, hasMap, isSeen, reveal, seenShare, setPin, sightFrom, toPin } from '../src/sim/mapping';
import { deserialize, serialize } from '../src/sim/save';
import { standingHeight } from '../src/sim/state';
import { isTaken } from '../src/sim/stats';
import { CHAR_IDS } from '../src/sim/types';
import { act, newWorld, run } from './helpers';

describe('finding the map', () => {
  it('is not carried at the start, and hangs a few steps from where each lover sets out', () => {
    for (const charId of CHAR_IDS) {
      const world = newWorld(charId);
      const { state } = world;
      const player = state.agents[charId];
      const roll = getLayout().objects.find((object) => object.id === `map_roll_${charId}`);
      if (!roll) throw new Error('no map roll');
      expect(hasMap(state, charId)).toBe(false);
      expect(Math.hypot(roll.x - SETTLEMENT_SPAWN[charId].x, roll.z - SETTLEMENT_SPAWN[charId].z)).toBeLessThan(5);
      const target = describeTarget(state, roll.id, standingHeight);
      if (!target) throw new Error('not a target');
      expect(affordancesFor(state, player, target).map(({ id }) => id)).toEqual(['take_map']);
      const events = act(world, roll.id, 'take_map');
      expect(hasMap(state, charId)).toBe(true);
      expect(isTaken(state, roll.id)).toBe(true);
      expect(events.some((event) => event.type === 'tool' && event.targetId === 'bark_map')).toBe(true);
      expect(state.journal.some((entry) => entry.proseId === 'journal_map_found')).toBe(true);
      // One map is enough. Neither roll offers another.
      expect(affordancesFor(state, player, target)).toEqual([]);
      expect(state.characters[charId].tools).toEqual(['bark_map']);
    }
  });

  it('has words for everything it says', () => {
    for (const id of ['hint_map', 'toast_map_found', 'journal_map_found', 'toast_pin_set', 'toast_pin_cleared']) expect(getProse(id)?.text.length, id).toBeGreaterThan(8);
  });
});

describe('the map fills in as you walk', () => {
  it('shows the ground around you and not the far side of the world', () => {
    const world = newWorld('yara');
    const { state } = world;
    expect(seenShare(state.map)).toBe(0);
    run(world, 1);
    const { x, z } = state.agents.yara.body;
    expect(isSeen(state.map, x, z)).toBe(true);
    expect(isSeen(state.map, x + 25, z)).toBe(true);
    expect(isSeen(state.map, 250, -250)).toBe(false);
    const first = seenShare(state.map);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(0.05);
    teleport(state, 'yara', 'island');
    run(world, 1);
    expect(seenShare(state.map)).toBeGreaterThan(first);
    expect(isSeen(state.map, x, z)).toBe(true);
  });

  it('shows more from high ground', () => {
    const { state } = newWorld('kaue');
    const { x, z } = state.agents.kaue.body;
    expect(sightFrom(x, z, 0)).toBeGreaterThan(sightFrom(SETTLEMENT_SPAWN.yara.x, SETTLEMENT_SPAWN.yara.z, 0) + 15);
    expect(sightFrom(x, z, 0)).toBeLessThanOrEqual(110);
  });

  it('only ever adds, and stays inside the world', () => {
    const map = emptyMap();
    expect(reveal(map, 0, 0, 30)).toBe(true);
    expect(reveal(map, 0, 0, 30)).toBe(false);
    reveal(map, WORLD_HALF + 500, -WORLD_HALF - 500, 40);
    expect(map.seen).toHaveLength(emptyMap().seen.length);
    for (const row of map.seen) expect(Number.isInteger(row)).toBe(true);
    reveal(map, 0, 0, 2000);
    expect(seenShare(map)).toBe(1);
  });
});

describe('marks on the map', () => {
  it('sets, measures and lifts the pin', () => {
    const map = emptyMap();
    expect(toPin(map, 0, 0)).toBeNull();
    setPin(map, { x: 30, z: -40 });
    expect(toPin(map, 0, 0)?.distance).toBeCloseTo(50, 5);
    // North is up the map, toward smaller z. East is a quarter turn on.
    setPin(map, { x: 0, z: -10 });
    expect(toPin(map, 0, 0)?.bearing).toBeCloseTo(0, 5);
    setPin(map, { x: 10, z: 0 });
    expect(toPin(map, 0, 0)?.bearing).toBeCloseTo(Math.PI / 2, 5);
    setPin(map, { x: 9999, z: Number.NaN });
    expect(map.pin).toBeNull();
    setPin(map, { x: 9999, z: -9999 });
    // Past the edge of the square is the other side of it.
    expect(map.pin).toEqual({ x: wrap(9999), z: wrap(-9999) });
    setPin(map, { x: WORLD_HALF - 5, z: 0 });
    expect(toPin(map, -WORLD_HALF + 5, 0)?.distance).toBeCloseTo(10, 5);
    setPin(map, null);
    expect(map.pin).toBeNull();
  });

  it('remembers where the other lover was last seen, once someone says', () => {
    const world = newWorld('yara');
    const { state } = world;
    const teller = Object.values(state.agents).find((agent) => agent.kind === 'resident' && agent.settlement === 'igapo_acu');
    if (!teller) throw new Error('nobody to ask');
    teller.sighting = { hours: 5, x: 40, z: -118 };
    teleport(state, 'yara', teller.id);
    act(world, teller.id, 'ask', undefined, 4);
    expect(state.map.rumour).toEqual({ hours: 5, x: 40, z: -118 });
  });

  it('survives a save, and an older save gets a blank map and no tools', () => {
    const world = newWorld('yara');
    const { state } = world;
    act(world, 'map_roll_yara', 'take_map');
    setPin(state.map, { x: 12, z: 34 });
    const loaded = deserialize(serialize(state));
    expect(loaded?.map).toEqual(state.map);
    expect(loaded?.characters.yara.tools).toEqual(['bark_map']);
    expect(loaded?.meta.version).toBe(2);
    const old = JSON.parse(serialize(state)) as Record<string, unknown> & { characters: Record<string, Record<string, unknown>> };
    delete old.map;
    delete old.characters.yara.tools;
    const upgraded = deserialize(JSON.stringify(old));
    expect(upgraded?.map).toEqual(emptyMap());
    expect(upgraded?.characters.yara.tools).toEqual([]);
  });

  it('draws only kinds of thing that exist, names places inside the world, and explains every mark', () => {
    const types = new Set(getLayout().objects.map((object) => object.type));
    for (const mark of MAP_MARKS) {
      expect(types.has(mark.type), mark.type).toBe(true);
      expect(MAP_LEGEND.some((row) => row.glyph === mark.glyph && row.label === mark.label)).toBe(true);
    }
    for (const label of MAP_LABELS) expect(Math.max(Math.abs(label.x), Math.abs(label.z))).toBeLessThan(WORLD_HALF - 10);
  });
});
