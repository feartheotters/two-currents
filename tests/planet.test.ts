import { describe, expect, it } from 'vitest';
import { LANDMARKS, ROUTES, TRAILS, VALLEY_ROUTES } from '../src/data/places';
import { apart, gap, nearTo, SEAM_CLEAR, VALLEY_HALF, WORLD_HALF, WORLD_SIZE, WORLD_STEP, wrap } from '../src/data/planet';
import { BLUFF, PORT } from '../src/data/places';
import { getProse } from '../src/data/prose';
import { REGIONS } from '../src/data/regions';
import { blackwaterAt, clearwaterAt } from '../src/data/rivers';
import { createBody, stepMotor, NO_MOVE } from '../src/sim/controller';
import { foundFlag, stepDiscovery, type Laps } from '../src/sim/discovery';
import { isLit } from '../src/sim/fires';
import { getLayout } from '../src/sim/layout';
import { emptyMap, isSeen, refit, reveal } from '../src/sim/mapping';
import { distance, pointAlong, polylineLength } from '../src/sim/math';
import { findPath, isPassable, nearestPassable, pathLength } from '../src/sim/nav';
import { deserialize, serialize } from '../src/sim/save';
import { groundBlend, groundHeight, riverMask } from '../src/sim/terrain';
import { peakWaterLevel } from '../src/sim/water';
import { treesNear } from '../src/sim/woods';
import { newWorld, run } from './helpers';

const PEAK = peakWaterLevel();
const EDGE = WORLD_HALF;

describe('a world that closes on itself', () => {
  it('measures the short way round', () => {
    expect(WORLD_SIZE % WORLD_STEP).toBe(0);
    expect(wrap(EDGE + 5)).toBe(-EDGE + 5);
    expect(wrap(-EDGE - 5)).toBe(EDGE - 5);
    expect(gap(WORLD_SIZE - 10)).toBe(-10);
    expect(nearTo(-EDGE + 3, EDGE - 3)).toBe(EDGE + 3);
    expect(apart({ x: EDGE - 4, z: -EDGE + 3 }, { x: -EDGE, z: EDGE })).toBeCloseTo(5, 6);
  });

  it('has no step in the ground at the seam, nor where the valley ends', () => {
    const e = 0.01;
    for (let v = -EDGE; v < EDGE; v += 7.3) {
      for (const [ax, az, bx, bz] of [[EDGE - e, v, -EDGE + e, v], [v, EDGE - e, v, -EDGE + e]]) expect(Math.abs(groundHeight(ax, az) - groundHeight(bx, bz)), `${ax},${az}`).toBeLessThan(0.05);
      if (Math.abs(v) > VALLEY_HALF) continue;
      for (const side of [-VALLEY_HALF, VALLEY_HALF]) for (const [ax, az, bx, bz] of [[side - e, v, side + e, v], [v, side - e, v, side + e]]) expect(Math.abs(groundHeight(ax, az) - groundHeight(bx, bz)), `${ax},${az}`).toBeLessThan(0.05);
    }
    expect(groundHeight(123 + WORLD_SIZE, -77 - WORLD_SIZE)).toBeCloseTo(groundHeight(123, -77), 6);
  });

  it('carries both rivers right round, deep enough to paddle at the lowest water', () => {
    for (let v = -EDGE; v < EDGE; v += 10) {
      expect(groundHeight(v, blackwaterAt(v)), `blackwater ${v}`).toBeLessThan(-0.8);
      expect(riverMask(v, blackwaterAt(v))).toBeGreaterThan(0.6);
      const mid = Math.abs(v - 180) < 60 ? -5 : groundHeight(clearwaterAt(v), v);
      if (!REGIONS.some((region) => region.id === 'turtle_beach' && Math.abs(gap(v - region.z)) < region.reach)) expect(mid, `clear river ${v}`).toBeLessThan(-0.8);
    }
  });

  it('lets someone walk, and find their way, over the seam', () => {
    let z = 0;
    while (![-6, -3, 0, 3, 6].every((x) => isPassable(EDGE + x, z, 0) && getLayout().colliders.clearance(EDGE + x, z) > 1)) z += 1;
    const path = findPath({ x: EDGE - 6, z }, { x: -EDGE + 6, z }, { level: 0 });
    expect(path && pathLength(path)).toBeLessThan(20);
    const world = newWorld('yara');
    const body = createBody(EDGE - 5, groundHeight(EDGE - 5, z), z);
    for (let i = 0; i < 200; i += 1) stepMotor(body, { ...NO_MOVE, dirX: 1, speed: 4 }, world.env, 1 / 60);
    expect(body.x).toBeLessThan(-EDGE + 20);
    expect(body.x).toBeGreaterThanOrEqual(-EDGE);
    expect(Math.abs(body.y - groundHeight(body.x, body.z))).toBeLessThan(0.7);
  });

  it('finds the trees near a point, over the seam too', () => {
    const { trees } = getLayout();
    for (const [x, z] of [[EDGE - 5, -EDGE + 5], [20, -140], [-560, 200]]) {
      const all = trees.flatMap((tree, i) => (distance(tree.x, tree.z, x, z) < 40 ? [i] : []));
      expect(new Set(treesNear(x, z, 40).filter((i) => distance(trees[i].x, trees[i].z, x, z) < 40))).toEqual(new Set(all));
      expect(all.length).toBeGreaterThan(5);
    }
  });
});

describe('the places beyond the valley', () => {
  it('stand clear of the seam and of the valley, with a name and words of their own', () => {
    expect(new Set(REGIONS.map(({ id }) => id)).size).toBe(REGIONS.length);
    for (const region of REGIONS) {
      expect(Math.max(Math.abs(region.x), Math.abs(region.z)), region.id).toBeLessThanOrEqual(EDGE - SEAM_CLEAR);
      expect(region.found).toBeLessThan(region.reach);
      expect(LANDMARKS.some(({ id, name }) => id === region.id && name === region.place)).toBe(true);
      expect(getProse(foundFlag(region.id))?.text.length, region.id).toBeGreaterThan(20);
    }
    const ids = getLayout().objects.map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('have things that can be reached on foot, high and dry at the crest', () => {
    for (const region of REGIONS) {
      for (const thing of region.things ?? []) {
        const at = getLayout().objects.find(({ id }) => id === thing.id);
        if (!at) throw new Error(thing.id);
        expect(groundHeight(at.standX, at.standZ), thing.id).toBeGreaterThan(PEAK);
        expect(nearestPassable(at.standX, at.standZ, PEAK, 'foot', 1), thing.id).not.toBeNull();
      }
      for (const house of region.houses ?? []) expect(getLayout().buildings.some(({ id }) => id === house.id)).toBe(true);
    }
  });

  it('keep their trails gentle, clear of trees, and dry at the crest', () => {
    const far = TRAILS.filter((name) => !VALLEY_ROUTES[name]);
    expect(far.length).toBeGreaterThan(5);
    for (const name of far) {
      const points = ROUTES[name];
      for (let along = 0; along < polylineLength(points) - 1; along += 1) {
        const [a, b] = [pointAlong(points, along), pointAlong(points, along + 1)];
        const [low, high] = [groundHeight(a.x, a.z), groundHeight(b.x, b.z)];
        expect(low, `${name} at ${a.x.toFixed(0)},${a.z.toFixed(0)}`).toBeGreaterThan(PEAK);
        expect(Math.abs(high - low), `${name} at ${a.x.toFixed(0)},${a.z.toFixed(0)}`).toBeLessThan(0.55);
        expect(getLayout().colliders.clearance(a.x, a.z), `${name} at ${a.x.toFixed(0)},${a.z.toFixed(0)}`).toBeGreaterThan(0.6);
        expect(groundBlend(a.x, a.z).earth).toBeGreaterThan(0.5);
      }
    }
  });

  it('do not open a dry way round the flood that parts the towns', () => {
    for (const level of [2.2, PEAK]) expect(findPath({ x: PORT.x, z: 130 }, BLUFF, { level, maxExpand: 4e6 }), `${level}`).toBeNull();
  });

  it('have cold fires, which burn once someone brings wood', () => {
    const { state } = newWorld('yara');
    const fire = getLayout().objects.find(({ id }) => id === 'cove_fire');
    if (!fire) throw new Error('no fire');
    expect(isLit(state, fire)).toBe(false);
    state.flags.fed_cove_fire = state.clock.hours + 4;
    expect(isLit(state, fire)).toBe(true);
  });
});

describe('finding them', () => {
  it('tells of each place once, and writes it down', () => {
    const world = newWorld('yara');
    const { state } = world;
    const [region] = REGIONS;
    Object.assign(state.agents.yara.body, { x: region.x, z: region.z + 40, y: groundHeight(region.x, region.z + 40) });
    const events = run(world, 1.2);
    expect(events.filter(({ proseId }) => proseId === foundFlag(region.id))).toHaveLength(1);
    expect(state.flags[foundFlag(region.id)]).toBe(1);
    expect(state.journal.filter(({ proseId }) => proseId === foundFlag(region.id))).toHaveLength(1);
  });

  it('knows a walk right round the world from a step over the seam and back', () => {
    const { state } = newWorld('yara');
    const laps: Laps = new Map();
    const said: string[] = [];
    const go = (x: number, z: number): void => {
      Object.assign(state.agents.yara.body, { x: wrap(x), z });
      stepDiscovery(state, laps, state.agents.yara, ({ proseId }) => proseId && said.push(proseId));
    };
    for (let x = -150; x < EDGE + 40; x += 20) go(x, -40);
    for (let x = EDGE + 40; x > -150; x -= 20) go(x, -40);
    expect(said).not.toContain('went_round');
    for (let x = -150; x < WORLD_SIZE - 150; x += 20) go(x, -40);
    expect(said.filter((id) => id === 'went_round')).toHaveLength(1);
  });

  it('keeps the walked map of an older, smaller world in the middle of this one', () => {
    const { state } = newWorld('yara');
    const old = JSON.parse(serialize(state)) as { map: { seen: number[] } };
    old.map.seen = new Array<number>(30).fill(0);
    // The square the port stood in, in a world 600 m across cut into 20 m squares.
    old.map.seen[Math.floor((PORT.z + 300) / 20)] = 1 << Math.floor((PORT.x + 300) / 20);
    const map = deserialize(JSON.stringify(old))?.map;
    if (!map) throw new Error('not read');
    expect(map.seen).toHaveLength(emptyMap().seen.length);
    expect(isSeen(map, PORT.x, PORT.z)).toBe(true);
    expect(isSeen(map, PORT.x + 40, PORT.z)).toBe(false);
    const edge = emptyMap();
    reveal(edge, EDGE - 2, 0, 40);
    expect(isSeen(edge, -EDGE + 10, 0)).toBe(true);
    expect(refit(edge.seen)).toEqual(edge.seen);
  });
});
