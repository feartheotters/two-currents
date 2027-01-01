import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { apart, gap } from '../src/data/planet';
import { CALLED, EAGLE, EAGLES, LEAP, STEEDS, TAPIR, TAPIRS, type Steed } from '../src/data/steeds';
import { CLIMB } from '../src/data/trunks';
import { affordancesFor, describeTarget } from '../src/sim/affordances';
import { MOTOR, RULES } from '../src/data/rules';
import { teleport } from '../src/sim/debug';
import { isTame, nameFor, trustOf } from '../src/sim/bonds';
import { takeHold, trunksNear } from '../src/sim/climb';
import { noteAnimals } from '../src/sim/combat';
import { tapirBelow } from '../src/sim/herd';
import { getLayout } from '../src/sim/layout';
import { nearestPassable } from '../src/sim/nav';
import { mountOf, pushFor } from '../src/sim/riding';
import { deserialize, serialize } from '../src/sim/save';
import { standingHeight } from '../src/sim/state';
import { peakWaterLevel } from '../src/sim/water';
import type { InputIntent, WorldEvent } from '../src/sim/types';
import { createWorld, IDLE_INTENT, stepWorld, submitIntent, type World } from '../src/sim/world';
import { decode, encode, type Snapshot } from '../src/net/snapshot';
import { readIntent } from '../src/net/messages';
import type { Assets } from '../src/view/assets';
import { CharacterLayer } from '../src/view/characters';
import { initCharacterFactory } from '../src/view/character';
import { createFauna } from '../src/view/fauna';
import { createFlora } from '../src/view/flora';
import { newWorld } from './helpers';
import { loadAnimals, loadCharacterAssets, loadSteeds } from './viewHelpers';

const STEP = 1 / 30;
const [TAPIR_1, EAGLE_1] = [TAPIRS[0], EAGLES[0]];
const seatHeight = (steed: Steed): number => standingHeight(steed.x, steed.z) + (steed.kind === 'eagle' ? EAGLE.stands : 0);

/** A calm animal where it lives, or somewhere else, and the player beside it. */
function beside(world: World, steed: Steed, at: { x: number; z: number } = steed, off = 1.6): void {
  const y = standingHeight(at.x, at.z) + (steed.kind === 'eagle' ? EAGLE.stands : 0);
  noteAnimals(world.state, [...Object.entries(world.state.combat.animals).filter(([, { mode }]) => mode === 'calm').map(([id, a]) => ({ id, species: a.species as 'tapir', x: a.x, y: a.y, z: a.z, yaw: a.yaw })), { id: steed.id, species: steed.kind, x: at.x, y, z: at.z, yaw: 1 }]);
  Object.assign(world.state.agents.yara.body, { x: at.x + off, z: at.z, y: standingHeight(at.x + off, at.z), mode: 'foot', grounded: true });
}

const ask = (world: World, id: string, affordanceId: string): void => submitIntent(world, { ...IDLE_INTENT, affordance: { targetId: id, affordanceId } });
const tame = (world: World, ...steeds: Steed[]): void => steeds.forEach(({ id }) => (world.state.bonds[id] = { yara: 1 }));

function play(world: World, seconds: number, each: () => InputIntent | null = () => IDLE_INTENT, until: () => boolean = () => false): WorldEvent[] {
  const events: WorldEvent[] = [];
  for (let t = 0; t < seconds && !until(); t += STEP) {
    const intent = each();
    if (intent) submitIntent(world, intent);
    events.push(...stepWorld(world, STEP));
  }
  return events;
}

const push = (yaw: number, more: Partial<InputIntent> = {}): InputIntent => ({ ...IDLE_INTENT, move: { x: 0, y: 1 }, look: { yaw, pitch: 0 }, ...more });
const says = (events: WorldEvent[], id: string): boolean => events.some(({ proseId }) => proseId === id);

function getOn(world: World, steed: Steed): void {
  ask(world, steed.id, `mount_${steed.kind}`);
  play(world, 4, undefined, () => world.state.agents.yara.body.mode === 'ride');
  expect(world.state.agents.yara.body.mode).toBe('ride');
}

/** On a tame eagle, this high above the ground it started from. */
function aloft(world: World, high: number): void {
  const { body } = world.state.agents.yara;
  tame(world, EAGLE_1);
  beside(world, EAGLE_1);
  getOn(world, EAGLE_1);
  play(world, 0.1);
  play(world, 20, () => ({ ...IDLE_INTENT, jump: true }), () => body.y > standingHeight(body.x, body.z) + high);
  play(world, 1.5);
  expect(body.mode).toBe('ride');
}

describe('where they live', () => {
  it('is dry ground with room, even at the height of the flood', () => {
    for (const steed of STEEDS) {
      expect(standingHeight(steed.x, steed.z), steed.id).toBeGreaterThan(peakWaterLevel() + 0.3);
      if (steed.kind === 'eagle') for (let a = 0; a < 6.2; a += 0.5) expect(getLayout().colliders.clearance(steed.x + Math.cos(a) * 3, steed.z + Math.sin(a) * 3), steed.id).toBeGreaterThan(0.3);
    }
  });

  it('has a tapir and a tall tree near the eagle by each town', () => {
    for (const eagle of EAGLES) {
      const tapir = [...TAPIRS].sort((a, b) => apart(a, eagle) - apart(b, eagle))[0];
      expect(apart(tapir, eagle), eagle.id).toBeLessThan(60);
    }
    for (const tapir of TAPIRS) expect(trunksNear(tapir.x, tapir.z, 6).filter(({ top }) => top > 8).length, tapir.id).toBeGreaterThan(0);
  });
});

describe('the tapir', () => {
  it('throws a rider who does nothing, and keeps one who pushes with the arrow until it is tame', () => {
    const idle = newWorld();
    beside(idle, TAPIR_1);
    getOn(idle, TAPIR_1);
    const thrown = play(idle, 30, undefined, () => idle.state.agents.yara.body.mode !== 'ride');
    expect(says(thrown, 'toast_thrown_tapir')).toBe(true);
    play(idle, 2);
    expect(idle.state.agents.yara.body.grounded).toBe(true);
    expect(idle.state.characters.yara.stats.health).toBe(100);

    const world = newWorld();
    const { body } = world.state.agents.yara;
    const events: WorldEvent[] = [];
    for (let rides = 0; rides < 12 && !isTame(world.state, TAPIR_1.id, 'yara'); rides += 1) {
      world.state.combat.animals = {};
      beside(world, TAPIR_1);
      getOn(world, TAPIR_1);
      events.push(...play(world, 60, () => { const way = pushFor(body); return way === null ? IDLE_INTENT : push(way); }, () => body.mode !== 'ride' || isTame(world.state, TAPIR_1.id, 'yara')));
    }
    expect(isTame(world.state, TAPIR_1.id, 'yara')).toBe(true);
    expect(isTame(world.state, TAPIR_1.id, 'kaue')).toBe(false);
    expect(says(events, 'toast_tapir_tame')).toBe(true);
    expect(nameFor(world.state, TAPIR_1.id, 'yara')).toBe(TAPIR_1.name);
  });

  it('goes where a rider it knows steers it, faster than anyone runs, with its feet on the ground', () => {
    const world = newWorld();
    const { body } = world.state.agents.yara;
    tame(world, TAPIR_1);
    beside(world, TAPIR_1, { x: 120, z: 5 });
    getOn(world, TAPIR_1);
    play(world, 1);
    const from = { x: body.x, z: body.z };
    let [fastest, off] = [0, 0];
    play(world, 6, () => push(0.5, { sprint: true }), () => {
      const at = mountOf(body, world.state.world.waterLevel)!;
      off = Math.max(off, Math.abs(at.y - standingHeight(at.x, at.z)));
      fastest = Math.max(fastest, body.ride!.speed);
      return false;
    });
    expect(fastest).toBeGreaterThan(7);
    expect(apart(from, body)).toBeGreaterThan(15);
    expect(off).toBeLessThan(0.6);
    const still = play(world, 2);
    expect(body.ride!.speed).toBeLessThan(0.3);
    expect(still).toBeDefined();
    play(world, 0.5, () => ({ ...IDLE_INTENT, jump: true }), () => body.mode === 'foot');
    expect(body.mode).toBe('foot');
  });

  it('swims, with its rider above the water', () => {
    const world = newWorld();
    const { body } = world.state.agents.yara;
    const level = world.state.world.waterLevel;
    tame(world, TAPIR_1);
    beside(world, TAPIR_1);
    getOn(world, TAPIR_1);
    play(world, 1);
    Object.assign(body, { x: 60, z: 244, y: level - TAPIR.floats + TAPIR.seat });
    play(world, 3, () => push(Math.PI / 2));
    expect(body.mode).toBe('ride');
    expect(mountOf(body, level)!.y).toBeCloseTo(world.state.world.waterLevel - TAPIR.floats, 1);
    expect(body.x).toBeGreaterThan(63);
  });
});

describe('the eagle', () => {
  it('takes a stranger up, and comes down before it tips them off', () => {
    const world = newWorld();
    const { body } = world.state.agents.yara;
    beside(world, EAGLE_1);
    getOn(world, EAGLE_1);
    let highest = 0;
    const events = play(world, 60, undefined, () => {
      highest = Math.max(highest, body.y - standingHeight(body.x, body.z));
      return body.mode !== 'ride';
    });
    expect(highest).toBeGreaterThan(5);
    expect(says(events, 'toast_thrown_eagle')).toBe(true);
    play(world, 3);
    expect(world.state.characters.yara.stats.health).toBe(100);
    // It goes back to where it stands, and the view has it again.
    play(world, 40, undefined, () => !world.state.combat.animals[EAGLE_1.id]);
    expect(world.state.combat.animals[EAGLE_1.id]).toBeUndefined();
  });

  it('is tamed by riding it', () => {
    const world = newWorld();
    const { body } = world.state.agents.yara;
    let rides = 0;
    const events: WorldEvent[] = [];
    while (rides < 14 && !isTame(world.state, EAGLE_1.id, 'yara')) {
      rides += 1;
      world.state.combat.animals = {};
      beside(world, EAGLE_1);
      getOn(world, EAGLE_1);
      events.push(...play(world, 90, () => { const way = pushFor(body); return way === null ? IDLE_INTENT : push(way); }, () => body.mode !== 'ride' || isTame(world.state, EAGLE_1.id, 'yara')));
    }
    expect(isTame(world.state, EAGLE_1.id, 'yara')).toBe(true);
    expect(says(events, 'toast_eagle_tame')).toBe(true);
    expect(world.state.characters.yara.stats.health).toBe(100);
  });

  it('rises, circles when left to itself, flies, comes down and lands as asked', () => {
    const world = newWorld();
    const { body } = world.state.agents.yara;
    aloft(world, 25);
    // Nothing holds a bird up that stands still. Left to itself it goes round and round, and keeps its height.
    const wait = { x: body.x, y: body.y, z: body.z };
    let [least, farthest] = [99, 0];
    play(world, 20, undefined, () => {
      least = Math.min(least, Math.hypot(body.vx, body.vz));
      farthest = Math.max(farthest, apart(wait, body));
      return false;
    });
    expect(least).toBeGreaterThan(9);
    expect(farthest).toBeGreaterThan(30);
    expect(farthest).toBeLessThan(85);
    expect(Math.abs(body.y - wait.y)).toBeLessThan(4);
    const hover = { x: body.x, z: body.z };
    play(world, 5, () => push(Math.PI / 2, { sprint: true }));
    expect(apart(hover, body)).toBeGreaterThan(45);
    play(world, 20, () => ({ ...IDLE_INTENT, jump: true }));
    expect(body.y - standingHeight(body.x, body.z)).toBeLessThan(EAGLE.ceiling + 4);
    Object.assign(body, { x: EAGLE_1.x, z: EAGLE_1.z });
    const down = play(world, 30, () => ({ ...IDLE_INTENT, sink: true }), () => body.grounded);
    expect(body.grounded).toBe(true);
    expect(down.some(({ type }) => type === 'hurt')).toBe(false);
    ask(world, EAGLE_1.id, 'dismount');
    play(world, 1);
    expect(body.mode).toBe('foot');
    expect(world.state.combat.animals[EAGLE_1.id].mode).toBe('stay');
  });

  it('never goes into the ground, a trunk or a house, wherever it is flown', () => {
    const world = newWorld();
    const { body } = world.state.agents.yara;
    aloft(world, 6);
    let [lowest, nearest] = [99, 99];
    // Low over the village, and on through the forest.
    play(world, 25, () => push(-Math.PI / 2 + 0.3 * Math.sin(world.state.clock.seconds), { sprint: true, sink: world.state.clock.seconds % 3 < 1.4 }), () => {
      const at = mountOf(body, world.state.world.waterLevel)!;
      const over = at.y - standingHeight(at.x, at.z);
      lowest = Math.min(lowest, over);
      if (over < EAGLE.walls - 0.5) nearest = Math.min(nearest, getLayout().colliders.clearance(at.x, at.z));
      return false;
    });
    expect(lowest).toBeGreaterThan(0.7);
    expect(nearest).toBeGreaterThan(0.2);
  });

  it('will not let anyone jump to their death', () => {
    const world = newWorld();
    const { body } = world.state.agents.yara;
    aloft(world, 25);
    ask(world, EAGLE_1.id, 'dismount');
    expect(says(play(world, 1), 'toast_too_high')).toBe(true);
    expect(body.mode).toBe('ride');
  });
});

describe('leaping onto the tapir', () => {
  /** A tapir standing this far from the player, to the east. */
  function standing(world: World, away: number): void {
    const { body } = world.state.agents.yara;
    const at = { x: body.x + away, z: body.z };
    noteAnimals(world.state, [{ id: TAPIR_1.id, species: 'tapir', ...at, y: standingHeight(at.x, at.z), yaw: 0 }]);
  }

  it.each([[8, 0], [20, 9], [30, 12]])('lands on it from the eagle, %i m up and %i m to one side, unhurt', (high, away) => {
    const world = newWorld();
    const { state } = world;
    const { body } = state.agents.yara;
    tame(world, TAPIR_1);
    aloft(world, high);
    standing(world, away);
    const target = describeTarget(state, EAGLE_1.id, standingHeight)!;
    expect(affordancesFor(state, state.agents.yara, target).map(({ id }) => id)).toEqual(['leap_tapir']);
    ask(world, EAGLE_1.id, 'leap_tapir');
    const events = play(world, 5, undefined, () => body.mode === 'ride' && body.ride!.mount === TAPIR_1.id);
    expect(body.ride?.mount).toBe(TAPIR_1.id);
    expect(says(events, 'toast_leapt_tame')).toBe(true);
    play(world, 1);
    expect(body.mode).toBe('ride');
    expect(state.characters.yara.stats.health).toBe(100);
    // The eagle finds somewhere to come down, and waits.
    play(world, 25, undefined, () => state.combat.animals[EAGLE_1.id].y < standingHeight(state.combat.animals[EAGLE_1.id].x, state.combat.animals[EAGLE_1.id].z) + EAGLE.stands + 0.2);
    expect(state.combat.animals[EAGLE_1.id].mode).toBe('stay');
  });

  it('is not offered when it is out of reach', () => {
    const world = newWorld();
    aloft(world, 10);
    standing(world, 40);
    expect(tapirBelow(world.state, world.state.agents.yara)).toBeNull();
  });

  it('lands on it from a tall tree with the jump key, and a wild one takes to it', () => {
    const world = newWorld();
    const { state } = world;
    const { body } = state.agents.yara;
    const trunk = trunksNear(TAPIR_1.x, TAPIR_1.z, 30).filter(({ top, climb }) => top > 6 && !climb.sides)[0];
    Object.assign(body, { x: trunk.x + trunk.girth + 0.5, z: trunk.z, y: trunk.y + 6, mode: 'foot' });
    takeHold(body, trunk);
    play(world, 0.5);
    standing(world, 4);
    expect(tapirBelow(state, state.agents.yara)).toBe(TAPIR_1.id);
    const events = play(world, 4, () => ({ ...IDLE_INTENT, jump: true }), () => body.mode === 'ride');
    expect(body.ride?.mount).toBe(TAPIR_1.id);
    expect(trustOf(state, TAPIR_1.id, 'yara')).toBeGreaterThanOrEqual(LEAP.daring);
    expect(says(events, 'toast_leapt_wild')).toBe(true);
    expect(state.characters.yara.stats.health).toBe(100);
    expect(CLIMB.leapOut).toBeLessThan(LEAP.fromTree);
  });

  it('catches anyone who falls on it by themselves', () => {
    const world = newWorld();
    const { body } = world.state.agents.yara;
    Object.assign(body, { x: 120, z: 5, y: standingHeight(120, 5) + 9, mode: 'foot', grounded: false, peak: standingHeight(120, 5) + 9 });
    standing(world, 0.5);
    play(world, 3, undefined, () => body.mode === 'ride' || body.grounded);
    expect(body.ride?.mount).toBe(TAPIR_1.id);
    expect(world.state.characters.yara.stats.health).toBe(100);
  });
});

describe('calling them', () => {
  it('brings both, from anywhere, and they wait', () => {
    const world = newWorld();
    const { state } = world;
    const { body } = state.agents.yara;
    tame(world, TAPIR_1, EAGLE_1);
    Object.assign(body, { x: 120, z: 5, y: standingHeight(120, 5) });
    const events = play(world, 0.1, () => ({ ...IDLE_INTENT, whistle: true }));
    expect(Object.keys(state.combat.animals)).toEqual(expect.arrayContaining([TAPIR_1.id, EAGLE_1.id]));
    events.push(...play(world, 40, undefined, () => [TAPIR_1, EAGLE_1].every(({ id }) => state.combat.animals[id].mode === 'stay')));
    expect(says(events, 'toast_tapir_here')).toBe(true);
    expect(says(events, 'toast_eagle_here')).toBe(true);
    expect(apart(state.combat.animals[TAPIR_1.id], body)).toBeLessThan(5);
    expect(apart(state.combat.animals[EAGLE_1.id], body)).toBeLessThan(CALLED.lands + 1);
    play(world, 5);
    expect(state.combat.animals[EAGLE_1.id].mode).toBe('stay');
  });

  it('brings the tapir under someone who is flying', () => {
    const world = newWorld();
    const { state } = world;
    tame(world, TAPIR_1);
    aloft(world, 15);
    play(world, 0.1, () => ({ ...IDLE_INTENT, whistle: true }));
    play(world, 40, undefined, () => tapirBelow(state, state.agents.yara) !== null);
    expect(tapirBelow(state, state.agents.yara)).toBe(TAPIR_1.id);
  });
});

describe('getting off', () => {
  // A tap of the button on a phone holds the jump for about a quarter of a second.
  const tapOff = (world: World, held = 0.27): WorldEvent[] => play(world, held, () => ({ ...IDLE_INTENT, jump: true }));

  it('leaves them standing beside a tapir, however long the press', () => {
    for (const held of [0.05, 0.27, 1.5]) {
      const world = newWorld();
      const { body } = world.state.agents.yara;
      tame(world, TAPIR_1);
      beside(world, TAPIR_1, { x: 120, z: 5 });
      getOn(world, TAPIR_1);
      play(world, 1);
      const from = standingHeight(body.x, body.z);
      let highest = 0;
      const events = tapOff(world, held);
      events.push(...play(world, 1.5, undefined, () => { highest = Math.max(highest, body.y - from); return false; }));
      expect(body.mode, `${held} s`).toBe('foot');
      expect(body.grounded).toBe(true);
      expect(highest).toBeLessThan(0.3);
      expect(says(events, 'toast_leapt_tame')).toBe(false);
      expect(world.state.combat.animals[TAPIR_1.id].mode).toBe('stay');
      // The next press is a jump like any other, and does not end on its back.
      tapOff(world);
      expect(body.grounded).toBe(false);
      play(world, 1.5);
      expect(body.mode).toBe('foot');
    }
  });

  it('is the same on an eagle that stands on the ground', () => {
    const world = newWorld();
    const { body } = world.state.agents.yara;
    tame(world, EAGLE_1, TAPIR_1);
    beside(world, TAPIR_1, { x: EAGLE_1.x + 1.5, z: EAGLE_1.z });
    beside(world, EAGLE_1);
    getOn(world, EAGLE_1);
    ask(world, EAGLE_1.id, 'dismount');
    stepWorld(world, STEP);
    tapOff(world);
    play(world, 1.5);
    expect(body.mode).toBe('foot');
    expect(body.grounded).toBe(true);
  });
});

describe('an animal that is tame already', () => {
  const call = (world: World): WorldEvent[] => play(world, 0.1, () => ({ ...IDLE_INTENT, whistle: true }));

  it('answers from under its rider', () => {
    for (const steed of [TAPIR_1, EAGLE_1]) {
      const world = newWorld();
      tame(world, steed);
      beside(world, steed);
      getOn(world, steed);
      const events = call(world);
      expect(says(events, 'toast_whistle_nobody'), steed.id).toBe(false);
      expect(says(events, 'toast_whistle_under'), steed.id).toBe(true);
      expect(world.state.agents.yara.body.mode).toBe('ride');
    }
  });

  it('comes to a rider who got off and walked away, and still does after a reload', () => {
    const world = newWorld();
    const { body } = world.state.agents.yara;
    tame(world, TAPIR_1);
    beside(world, TAPIR_1, { x: 120, z: 5 });
    getOn(world, TAPIR_1);
    play(world, 1);
    play(world, 0.27, () => ({ ...IDLE_INTENT, jump: true }));
    play(world, 5, () => push(2.4));
    expect(apart(world.state.combat.animals[TAPIR_1.id], body)).toBeGreaterThan(10);
    const again = createWorld(deserialize(serialize(world.state))!);
    for (const each of [world, again]) {
      const events = call(each);
      events.push(...play(each, 20, undefined, () => each.state.combat.animals[TAPIR_1.id].mode === 'stay'));
      expect(says(events, 'toast_whistle_nobody')).toBe(false);
      expect(says(events, 'toast_tapir_here')).toBe(true);
      expect(apart(each.state.combat.animals[TAPIR_1.id], each.state.agents.yara.body)).toBeLessThan(5);
    }
  });

  it('comes to wherever anyone can stand around its home', () => {
    let [asked, came] = [0, 0];
    const missed: string[] = [];
    for (const steed of TAPIRS) {
      for (let a = 0; a < 6.2; a += 1.57) {
        const world = newWorld();
        const { state } = world;
        const { body } = state.agents.yara;
        const at = nearestPassable(steed.x + Math.cos(a) * 35, steed.z + Math.sin(a) * 35, state.world.waterLevel, 'foot', 10);
        if (!at) continue;
        tame(world, steed);
        Object.assign(body, { ...at, y: standingHeight(at.x, at.z), mode: 'foot', grounded: true });
        asked += 1;
        call(world);
        play(world, 46, undefined, () => state.combat.animals[steed.id]?.mode === 'stay');
        if (state.combat.animals[steed.id]?.mode === 'stay') came += 1;
        else missed.push(`${steed.id} at ${Math.round(at.x)},${Math.round(at.z)}: ${state.combat.animals[steed.id]?.mode}`);
      }
    }
    expect(asked).toBeGreaterThan(8);
    expect(missed, `${came} of ${asked}`).toEqual([]);
  });
});

describe('over the wire, and on disk', () => {
  it('sends a rider, and the way down', () => {
    const world = newWorld();
    aloft(world, 10);
    const { body } = world.state.agents.yara;
    const sent: Snapshot = { seq: 1, at: 1, hours: 7, seconds: 1, speed: 1, ack: 0, ackAge: 0, led: 'free', poses: [{ n: 1, x: body.x, y: body.y, z: body.z, yaw: body.yaw, vx: 0, vy: body.vy, vz: 0, mode: 'ride', grounded: false, anim: 'sit', climb: null, ride: { ...body.ride!, deep: -1.2 } }] };
    const got = decode(encode(sent))!.poses[0];
    expect(got.ride!.mount).toBe(EAGLE_1.id);
    expect(got.ride!.deep).toBeCloseTo(-1.2, 2);
    expect(readIntent({ m: [0, 0, 0, 0, 5] })).toMatchObject({ jump: true, sprint: false, sink: true });
  });

  it('keeps a ride in a save, and reads one from before there were tapirs', () => {
    const world = newWorld();
    aloft(world, 10);
    const text = serialize(world.state);
    expect(deserialize(text)!.agents.yara.body.ride!.mount).toBe(EAGLE_1.id);
    const old = JSON.parse(text);
    old.agents.yara.body.ride = { ...old.agents.yara.body.ride, dolphin: 'boto_2' };
    delete old.agents.yara.body.ride.mount;
    expect(deserialize(JSON.stringify(old))!.agents.yara.body.ride!.mount).toBe('boto_2');
  });
});

describe('how it looks', () => {
  let assets: Assets;
  beforeAll(async () => {
    assets = await loadCharacterAssets();
    initCharacterFactory(assets);
    assets = { ...assets, animals: { models: await loadAnimals(), map: new THREE.Texture(), data: new THREE.Texture() }, steeds: { models: await loadSteeds(), map: new THREE.Texture(), data: new THREE.Texture() } };
  });

  it.each([TAPIR_1, EAGLE_1])('the rider sits on the $kind, with both hands on it', (steed) => {
    const world = newWorld();
    const { state } = world;
    const { body } = state.agents.yara;
    tame(world, steed);
    beside(world, steed);
    getOn(world, steed);
    play(world, 2);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 300);
    camera.position.set(body.x + 6, body.y + 2, body.z);
    camera.lookAt(body.x, body.y + 0.8, body.z);
    camera.updateMatrixWorld(true);
    const fauna = createFauna(scene, assets, createFlora(new THREE.Scene(), assets, null).forest);
    const people = new CharacterLayer(scene, undefined, null, null, null, fauna.steed);
    for (let i = 0; i < 60; i += 1) {
      fauna.update(state, 100 + i / 60, 10, camera.position);
      people.update(state, camera, 1 / 60);
    }
    scene.updateMatrixWorld(true);
    const { root } = fauna.rigs.filter(({ model }) => model === steed.kind).sort((a, b) => apart(a.rig.root.position, body) - apart(b.rig.root.position, body))[0].rig;
    expect(root.visible).toBe(true);
    const mesh = root.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh;
    const points = Array.from({ length: mesh.geometry.attributes.position.count }, (_, i) => mesh.localToWorld(mesh.getVertexPosition(i, new THREE.Vector3())));
    const near = (at: THREE.Vector3): number => Math.min(...points.map((point) => point.distanceTo(at)));
    for (const hand of ['hand_l', 'hand_r'] as const) expect(near(people.partAt('yara', hand)!), hand).toBeLessThan(0.16);
    // Feet on the ground, or as near as makes no difference.
    const lowest = Math.min(...points.map(({ y }) => y));
    expect(Math.abs(lowest - standingHeight(root.position.x, root.position.z))).toBeLessThan(0.16);
    expect(Math.abs(gap(root.position.x - body.x))).toBeLessThan(0.1);
    expect(seatHeight(steed)).toBeLessThan(body.y + 0.6);
  });

  it('the rider of a tapir has their legs along its sides, moves with its steps, and swings off it to the ground', () => {
    const world = newWorld();
    const { state } = world;
    const { body } = state.agents.yara;
    tame(world, TAPIR_1);
    beside(world, TAPIR_1, { x: 120, z: 5 });
    getOn(world, TAPIR_1);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 300);
    const fauna = createFauna(scene, assets, createFlora(new THREE.Scene(), assets, null).forest);
    const people = new CharacterLayer(scene, undefined, null, null, null, fauna.steed);
    let time = 100;
    const frame = (intent: InputIntent): void => {
      submitIntent(world, intent);
      stepWorld(world, STEP);
      time += STEP;
      camera.position.set(body.x + 6, body.y + 2, body.z);
      camera.lookAt(body.x, body.y + 0.8, body.z);
      camera.updateMatrixWorld(true);
      fauna.update(state, time, 10, camera.position);
      people.update(state, camera, STEP);
      scene.updateMatrixWorld(true);
    };
    frame(IDLE_INTENT);
    const person = people.get('yara')!;
    const on = (name: string): THREE.Vector3 => fauna.steed(TAPIR_1.id)!.root.worldToLocal(person.poser.joint(name));
    for (let i = 0; i < 60; i += 1) frame(push(0.5));
    const seen: Record<string, THREE.Vector3[]> = { pelvis: [], Head: [], calf_l: [], calf_r: [], foot_l: [], foot_r: [] };
    for (let i = 0; i < 30; i += 1) {
      frame(push(0.5));
      for (const name of Object.keys(seen)) seen[name].push(on(name));
    }
    const range = (name: string, axis: 'x' | 'y' | 'z'): number => Math.max(...seen[name].map((at) => at[axis])) - Math.min(...seen[name].map((at) => at[axis]));
    for (const name of ['calf_l', 'calf_r', 'foot_l', 'foot_r']) {
      // The tapir is about 0.6 m wide there.
      for (const at of seen[name]) expect(Math.abs(at.x), name).toBeLessThan(0.45);
      expect(range(name, 'y') + range(name, 'z'), name).toBeGreaterThan(0.015);
    }
    for (const at of seen.foot_l) expect(at.y).toBeLessThan(seen.calf_l[0].y - 0.2);
    expect(range('pelvis', 'x') + range('pelvis', 'y') + range('pelvis', 'z')).toBeGreaterThan(0.03);
    expect(range('Head', 'y')).toBeLessThan(0.12);

    // Off it, upright, with no jump from one place to another.
    for (let i = 0; i < 40; i += 1) frame(IDLE_INTENT);
    let last = person.poser.joint('pelvis');
    for (let i = 0; i < 40; i += 1) {
      frame({ ...IDLE_INTENT, jump: i < 8 });
      const now = person.poser.joint('pelvis');
      expect(now.distanceTo(last), `frame ${i}`).toBeLessThan(0.3);
      last = now;
    }
    expect(body.mode).toBe('foot');
    expect(new THREE.Vector3(0, 1, 0).applyQuaternion(person.root.quaternion).y).toBeGreaterThan(0.99);
  });
});

describe('what running and riding take', () => {
  const stats = (world: World) => world.state.characters.yara.stats;
  const round = (world: World, more: Partial<InputIntent>) => () => push(world.state.clock.seconds * 0.8, more);

  it('running with Run on empties the bar, and then nobody runs until some is back', () => {
    const world = newWorld('yara');
    teleport(world.state, 'yara', 'bluff');
    const { body } = world.state.agents.yara;
    const pace = (): number => Math.hypot(body.vx, body.vz);
    stats(world).endurance = 2;
    play(world, 9, round(world, { sprint: true }));
    expect(stats(world).endurance).toBeCloseTo(2 - 9 / RULES.sprintEnduranceSec, 0);
    expect(says(play(world, 20, round(world, { sprint: true }), () => stats(world).endurance <= 0.05), 'toast_winded')).toBe(true);
    play(world, 3, round(world, { sprint: true }));
    expect(pace()).toBeLessThan(MOTOR.runSpeed + 0.2);
    stats(world).endurance = RULES.windBack + 0.1;
    play(world, 1.5, round(world, { sprint: true }));
    expect(pace()).toBeGreaterThan(MOTOR.runSpeed + 0.5);
  });

  it('going about without Run takes nothing', () => {
    const world = newWorld('yara');
    teleport(world.state, 'yara', 'bluff');
    stats(world).endurance = 4;
    play(world, 5, round(world, {}));
    expect(stats(world).endurance).toBeGreaterThan(4);
  });

  it('holding on to a wild one tires, and a tame one costs nothing, fast or in the rain', () => {
    for (const steed of [TAPIR_1, EAGLE_1]) {
      const wild = newWorld('yara');
      beside(wild, steed);
      getOn(wild, steed);
      stats(wild).endurance = 6;
      play(wild, 2);
      expect(stats(wild).endurance, steed.id).toBeLessThan(6);
      const world = newWorld('yara');
      tame(world, steed);
      beside(world, steed);
      getOn(world, steed);
      stats(world).endurance = 5;
      play(world, 4, () => push(0.5, { sprint: true }));
      expect(world.state.agents.yara.body.mode).toBe('ride');
      const dry = stats(world).endurance;
      expect(dry, steed.id).toBeGreaterThan(5);
      world.state.flags.rain_until = world.state.clock.hours + 5;
      play(world, 4, () => push(0.5, { sprint: true }));
      expect(stats(world).endurance, steed.id).toBeGreaterThanOrEqual(dry);
    }
  });
});
