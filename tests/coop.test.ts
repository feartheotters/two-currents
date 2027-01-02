import { describe, expect, it } from 'vitest';
import '../src/sim/content';
import { GuestSession } from '../src/net/guest';
import { nextFrom } from '../src/sim/swing';
import { vinesNear } from '../src/sim/vines';
import { HostSession } from '../src/net/host';
import { Joiner, pieces, pretendLine, type Weather } from '../src/net/link';
import { readFromGuest, readFromHost } from '../src/net/messages';
import { applyOps, shareOf, Sharer } from '../src/net/patch';
import { decode, encode } from '../src/net/snapshot';
import { DOLPHINS } from '../src/data/dolphins';
import { mountOf } from '../src/sim/riding';
import { placeClue } from '../src/sim/clues';
import { teleport } from '../src/sim/debug';
import { findObject } from '../src/sim/layout';
import { asPlayer, fromOtherSide, IDLE_INTENT, players } from '../src/sim/players';
import { deserialize, serialize } from '../src/sim/save';
import { createInitialState } from '../src/sim/state';
import { flagKey } from '../src/sim/stats';
import { startTogether, takeOver } from '../src/sim/together';
import type { GameState, InputIntent, WorldEvent } from '../src/sim/types';
import { createWorld, stepWorld, submitIntent, type World } from '../src/sim/world';

const north: InputIntent = { ...IDLE_INTENT, move: { x: 0, y: 1 } };

function together(seed = 1300): World {
  return createWorld(startTogether(createInitialState(seed), 'yara', seed));
}

function steps(world: World, seconds: number, each: () => void = () => undefined): WorldEvent[] {
  const events: WorldEvent[] = [];
  for (let t = 0; t < seconds; t += 1 / 60) {
    each();
    events.push(...stepWorld(world, 1 / 60));
  }
  return events;
}

function dice(seed: number): () => number {
  let value = seed;
  return () => (value = (value * 16807) % 2147483647) / 2147483647;
}

/** Two games and a line between them, each with its own clock, stepped together. */
function table(weather: Weather = { delay: 40, jitter: 15, loss: 0.02 }) {
  const world = together();
  const random = dice(11);
  const seen: { events: WorldEvent[]; refused: string[]; lost: boolean[]; statuses: string[]; fulls: boolean[] } = { events: [], refused: [], lost: [], statuses: [], fulls: [] };
  let now = 1000;
  const host = new HostSession(world, { onStatus: (status) => seen.statuses.push(status), offstage: (state) => state }, { now, begun: false });
  let line = pretendLine(weather, random);
  const call = (token = 'mine'): GuestSession => {
    line = pretendLine(weather, random);
    host.accept(line.near, now);
    // The guest's clock is somewhere else altogether.
    return new GuestSession(
      line.far,
      token,
      {
        onWorld: (state, fresh) => {
          seen.fulls.push(fresh);
          return createWorld(state);
        },
        onEvents: (events) => seen.events.push(...events),
        onChange: () => undefined,
        onRefused: (why) => seen.refused.push(why),
        onLost: (goodbye) => seen.lost.push(goodbye),
      },
      () => now + 54321,
    );
  };
  const room = {
    world,
    host,
    seen,
    call,
    guest: null as GuestSession | null,
    bytes: () => line.bytes,
    cut: () => line.near.close(),
    now: () => now,
    run(seconds: number, options: { mine?: InputIntent; theirs?: InputIntent | null; still?: boolean; each?: () => void } = {}) {
      for (let t = 0; t < seconds; t += 1 / 60) {
        now += 1000 / 60;
        host.before(now);
        submitIntent(world, options.mine ?? IDLE_INTENT);
        if (!options.still) {
          stepWorld(world, 1 / 60);
          host.stepped(1000 / 60);
        }
        host.after(now, now, options.still ?? false);
        line.tick(1000 / 60);
        room.guest?.frame(options.theirs === undefined ? IDLE_INTENT : options.theirs, 1 / 60, now + 54321);
        options.each?.();
      }
    },
  };
  return room;
}

const gap = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

describe('two players in one simulation', () => {
  it('each moves by their own intents', () => {
    const world = together();
    const { yara, kaue } = world.state.agents;
    const [a, b] = [{ ...yara.body }, { ...kaue.body }];
    steps(world, 2, () => submitIntent(world, north, 'kaue'));
    expect(gap(yara.body, a)).toBeLessThan(0.2);
    expect(gap(kaue.body, b)).toBeGreaterThan(2);
    expect(players(world.state)).toHaveLength(2);
  });

  it('changes nothing in a game for one', () => {
    const world = together();
    const alone = { ...world, state: { ...world.state, other: null } };
    expect(asPlayer(alone, 'kaue', () => alone.state.playerChar)).toBe('yara');
  });

  it('puts everything back after seeing it from the other side', () => {
    const world = together();
    const before = JSON.stringify(world.state);
    expect(asPlayer(world, 'kaue', () => world.state.playerChar)).toBe('kaue');
    expect(JSON.stringify(world.state)).toBe(before);
    expect(JSON.stringify(fromOtherSide(fromOtherSide(world.state)))).toBe(before);
  });

  it('lets time run fast only when both want it', () => {
    const world = together();
    const { state } = world;
    state.flags[flagKey('yara', 'resting')] = 1;
    steps(world, 0.5);
    expect(state.clock.speed).toBe(1);
    steps(world, 0.1, () => submitIntent(world, { ...IDLE_INTENT, agree: true }, 'kaue'));
    expect(state.clock.speed).toBeGreaterThan(1);
    steps(world, 0.1, () => submitIntent(world, north, 'kaue'));
    expect(state.clock.speed).toBe(1);
  });

  it('keeps an absent player still, and sends them on alone when their player has gone', () => {
    const world = together();
    const { kaue } = world.state.agents;
    world.absent.add('kaue');
    const before = { ...kaue.body };
    steps(world, 2, () => submitIntent(world, north, 'kaue'));
    expect(gap(kaue.body, before)).toBeLessThan(0.2);
    takeOver(world, 'kaue');
    expect(players(world.state)).toHaveLength(1);
    steps(world, 60);
    expect(gap(kaue.body, before)).toBeGreaterThan(3);
  });

  it('survives a save', () => {
    const world = together();
    steps(world, 3);
    const back = deserialize(serialize(world.state)) as GameState;
    expect(back.other?.charId).toBe('kaue');
    expect(back.agents.kaue.kind).toBe('player');
  });
});

describe('what goes over the line', () => {
  it('cuts long messages up and joins them again', () => {
    const joiner = new Joiner();
    const text = JSON.stringify({ long: 'ação '.repeat(20000) });
    const parts = pieces(text);
    expect(parts.length).toBeGreaterThan(2);
    expect(parts.map((part) => joiner.take(part)).pop()).toBe(text);
    expect(joiner.take('{"k":"bye"}')).toBe('{"k":"bye"}');
  });

  it('keeps a snapshot of a full village under two kilobytes', () => {
    const poses = Array.from({ length: 17 }, (_, n) => ({ n: n + 1, x: n * 3.217, y: 2.5, z: -n * 1.1, yaw: 0.4 * n, vx: 1, vy: 0, vz: -2, mode: 'foot' as const, grounded: true, anim: 'walk' as const, climb: null }));
    const bytes = encode({ seq: 9, at: 123456.7, hours: 31.25, seconds: 900.5, speed: 1, ack: 8, ackAge: 16, led: 'free', poses });
    expect(bytes.byteLength).toBeLessThan(2000);
    const back = decode(bytes);
    expect(back?.poses).toHaveLength(17);
    expect(back?.poses[5].x).toBeCloseTo(5 * 3.217, 2);
    expect(back?.hours).toBeCloseTo(31.25, 3);
    expect(decode(bytes.slice(0, 50))).toBeNull();
    expect(decode(new ArrayBuffer(3))).toBeNull();
  });

  it('brings a copy into step by changes alone', () => {
    const world = together();
    const copy = deserialize(serialize(fromOtherSide(world.state))) as GameState;
    const sharer = new Sharer(fromOtherSide(copy));
    for (let i = 0; i < 20; i += 1) {
      steps(world, 1, () => submitIntent(world, north, 'kaue'));
      if (i === 5) world.state.characters.kaue.inventory.push('acai');
      if (i === 8) world.state.characters.kaue.inventory.shift();
      applyOps(copy, JSON.parse(JSON.stringify(sharer.changes(world.state))));
    }
    expect(copy.playerChar).toBe('kaue');
    expect(copy.characters.kaue.inventory).toEqual(world.state.characters.kaue.inventory);
    expect(sharer.changes(world.state)).toEqual([]);
    const tidy = (state: GameState): unknown => JSON.parse(JSON.stringify(shareOf(state), (_, value) => (typeof value === 'number' ? Math.round(value * 1000) / 1000 : value)));
    expect(tidy(fromOtherSide(copy))).toEqual(tidy(world.state));
  });

  it('does not trust what a guest sends', () => {
    for (const text of ['', 'null', '[]', '{"k":"toString"}', '{"k":"order","order":{"do":"wear","layer":"__proto__"}}', '{"k":"order"}']) expect(readFromGuest(text)).toBeNull();
    expect(readFromHost('{"k":"constructor"}')).toBeNull();
    const asked = readFromGuest('{"k":"act","s":1e99,"m":[900,900,"x",null,7],"act":{"travel":{"x":1e9},"attack":"yes","affordance":{"targetId":5}}}');
    if (asked?.k !== 'intent') throw new Error('An intent was expected.');
    expect(Math.hypot(asked.intent.move.x, asked.intent.move.y)).toBeCloseTo(1);
    expect(asked.intent).toMatchObject({ look: { yaw: 0, pitch: 0 }, attack: false, affordance: null, travel: { x: 1100, z: 0 } });
    const state = createInitialState(1);
    applyOps(state, [[['__proto__', 'bad'], 1], [['flags', 'constructor', 'bad'], 1], [['nowhere', 'at', 'all'], 1]]);
    expect(({} as Record<string, unknown>).bad).toBeUndefined();
  });
});

describe('a guest and a host', () => {
  it('the guest walks at once, and both agree on where', () => {
    const room = table({ delay: 60, jitter: 25, loss: 0.05 });
    room.guest = room.call();
    room.run(1);
    expect(room.seen.fulls).toEqual([true]);
    expect(room.host.status).toBe('here');
    const mirror = (): GameState => room.guest!.world!.state;
    expect(mirror().playerChar).toBe('kaue');
    const start = { ...mirror().agents.kaue.body };
    room.run(0.1, { theirs: north });
    // Long before an answer could have come.
    expect(gap(mirror().agents.kaue.body, start)).toBeGreaterThan(0.05);
    room.guest.worst = 0;
    let turn = 0;
    let jerk = 0;
    let last = { ...mirror().agents.kaue.body };
    room.run(12, {
      get theirs() {
        turn += 1 / 60;
        return { ...north, look: { yaw: Math.floor(turn / 1.5) * 1.4, pitch: 0 } };
      },
      each: () => {
        const at = mirror().agents.kaue.body;
        jerk = Math.max(jerk, gap(at, last));
        last = { ...at };
      },
    });
    expect(room.guest.worst).toBeLessThan(0.5);
    expect(jerk).toBeLessThan(0.25);
    room.run(1.5);
    expect(gap(mirror().agents.kaue.body, room.world.state.agents.kaue.body)).toBeLessThan(0.1);
  });

  it('the guest gets into a canoe and paddles it, and both agree on the boat', () => {
    const room = table({ delay: 60, jitter: 25, loss: 0.05 });
    teleport(room.world.state, 'kaue', { x: -155, z: 228 });
    room.guest = room.call();
    room.run(1);
    const mirror = (): GameState => room.guest!.world!.state;
    const [mine, theirs] = [() => mirror().agents.kaue.body, room.world.state.agents.kaue.body];
    room.run(1 / 60, { theirs: { ...IDLE_INTENT, affordance: { targetId: 'canoe_port_b', affordanceId: 'board' } } });
    let climbed = 0;
    room.run(13, { each: () => (climbed = Math.max(climbed, mine().boat?.step?.t ?? 0)) });
    expect(climbed).toBeGreaterThan(3);
    expect(theirs.mode).toBe('canoe');
    expect(mine()).toMatchObject({ mode: 'canoe', canoeId: 'canoe_port_b' });
    expect(mine().boat?.step).toBeNull();
    let jerk = 0;
    let turned = 0;
    let last = { ...mine() };
    const sides = new Set<number>();
    const each = (): void => {
      const now = mine();
      jerk = Math.max(jerk, gap(now, last));
      turned = Math.max(turned, Math.abs(Math.atan2(Math.sin(now.yaw - last.yaw), Math.cos(now.yaw - last.yaw))));
      if (now.boat?.stroke === 'drive') sides.add(now.boat.side);
      last = { ...now };
    };
    for (const yaw of [2.4, 1.2, 2]) room.run(6, { theirs: { ...north, look: { yaw, pitch: 0 } }, each });
    expect(sides.size).toBe(2);
    expect(jerk).toBeLessThan(0.2);
    expect(turned).toBeLessThan(0.08);
    expect(gap(mine(), theirs)).toBeLessThan(1);
    room.run(12);
    expect(gap(mine(), theirs)).toBeLessThan(0.15);
    expect(gap(mirror().canoes.canoe_port_b, theirs)).toBeLessThan(0.15);
  });

  it('the guest swings from vine to vine, and both agree on where', () => {
    const room = table({ delay: 60, jitter: 25, loss: 0.05 });
    const vines = vinesNear(0, 0, 290).filter(({ ground }) => ground > 5);
    const heading = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.atan2(b.x - a.x, b.z - a.z);
    const [from, to] = vines.flatMap((a) => vines.filter((b) => a !== b && nextFrom(a, heading(a, b), room.world.env) === b.id).map((b) => [a, b]))[0];
    const yaw = heading(from, to);
    teleport(room.world.state, 'kaue', { x: from.x - Math.sin(yaw) * 1.3, z: from.z - Math.cos(yaw) * 1.3 });
    room.guest = room.call();
    room.run(1);
    const mine = () => room.guest!.world!.state.agents.kaue.body;
    const theirs = room.world.state.agents.kaue.body;
    const look = { yaw, pitch: 0 };
    let jerk = 0;
    let last = { ...mine() };
    const held = new Set<number>();
    const each = (): void => {
      jerk = Math.max(jerk, gap(mine(), last));
      last = { ...mine() };
      if (mine().swing?.stage === 'hold') held.add(mine().swing!.vine);
    };
    room.run(0.1, { theirs: { ...IDLE_INTENT, look, jump: true }, each });
    expect(mine().mode).toBe('swing');
    room.run(1.5, { theirs: { ...IDLE_INTENT, look }, each });
    room.run(0.05, { theirs: { ...IDLE_INTENT, look, jump: true }, each });
    room.run(13, { theirs: { ...IDLE_INTENT, look }, each });
    expect([...held]).toEqual([from.id, to.id]);
    expect(theirs.swing).toMatchObject({ vine: to.id, stage: 'hold' });
    expect(jerk).toBeLessThan(0.4);
    room.run(3, { theirs: { ...IDLE_INTENT, look } });
    expect(gap(mine(), theirs)).toBeLessThan(0.4);
  });

  it('draws the host evenly, a moment behind', () => {
    const room = table();
    room.guest = room.call();
    room.run(1);
    room.run(1, { mine: north });
    const at = (): { x: number; z: number } => room.guest!.world!.state.agents.yara.body;
    let last = { ...at() };
    const moves: number[] = [];
    room.run(2, { mine: north, each: () => { moves.push(gap(at(), last)); last = { ...at() }; } });
    const fair = moves.reduce((sum, move) => sum + move, 0) / moves.length;
    expect(fair).toBeGreaterThan(0.02);
    expect(Math.max(...moves)).toBeLessThan(fair * 2.5);
    room.run(1);
    expect(gap(at(), room.world.state.agents.yara.body)).toBeLessThan(0.05);
  });

  it('stays under twenty kilobytes a second', () => {
    const room = table();
    room.guest = room.call();
    room.run(3);
    const before = { ...room.bytes() };
    room.run(10, { mine: north, theirs: north });
    expect((room.bytes().near - before.near) / 10).toBeLessThan(20000);
    expect((room.bytes().far - before.far) / 10).toBeLessThan(6000);
  });

  it('takes orders, and tells each only what is theirs', () => {
    const room = table();
    room.guest = room.call();
    room.run(1);
    room.guest.order({ do: 'pin', at: { x: 10, z: 12 } });
    room.run(0.5);
    expect(room.world.state.other?.map.pin).toMatchObject({ x: 10, z: 12 });
    expect(room.guest.world?.state.map.pin).toMatchObject({ x: 10, z: 12 });
    expect(room.world.state.map.pin).toBeNull();
    expect(room.seen.events.every((event) => !event.for || event.for === 'kaue')).toBe(true);
  });

  it('waits while a staged scene has the world', () => {
    const room = table();
    room.guest = room.call();
    room.run(1);
    room.run(0.5, { still: true, theirs: north });
    expect(room.guest.held).toBe(true);
    const { x, z } = room.guest.world!.state.agents.kaue.body;
    room.run(0.5, { still: true, theirs: north });
    expect(gap(room.guest.world!.state.agents.kaue.body, { x, z })).toBeLessThan(0.05);
    room.run(0.5);
    expect(room.guest.held).toBe(false);
  });

  it('lets the same guest back in, and nobody else until they have been gone a while', () => {
    const room = table();
    room.guest = room.call();
    room.run(1);
    room.cut();
    expect(room.seen.lost).toEqual([false]);
    room.run(1);
    expect(room.host.status).toBe('away');
    const stranger = room.call('someone else');
    room.run(0.5);
    expect(room.seen.refused).toEqual(['full']);
    expect(stranger.world).toBeNull();
    room.guest = room.call();
    room.run(0.5);
    expect(room.host.status).toBe('here');
    expect(room.seen.fulls).toEqual([true, false]);
    room.guest.leave();
    room.guest = null;
    room.run(0.5);
    expect(room.host.status).toBe('alone');
    expect(room.world.state.agents.kaue.kind).toBe('companion');
    room.guest = room.call('a friend');
    room.run(0.5);
    expect(room.world.state.agents.kaue.kind).toBe('player');
  });

  it('notices a guest who has gone silent', () => {
    const room = table();
    room.guest = room.call();
    room.run(1);
    room.guest = null;
    room.run(10);
    expect(room.host.status).toBe('away');
    room.run(61);
    expect(room.host.status).toBe('alone');
  });

  it('gives the guest a world it can go on with when the host leaves', () => {
    const room = table();
    room.guest = room.call();
    room.run(5, { mine: north, theirs: north });
    const mirror = room.guest.world!.state;
    room.host.close();
    room.run(0.5);
    expect(room.seen.lost).toEqual([true]);
    const own = createWorld(deserialize(serialize(mirror)) as GameState);
    const host = new HostSession(own, { onStatus: () => undefined, offstage: (state) => state }, { now: 0, begun: true });
    expect(host.status).toBe('away');
    const before = { ...own.state.agents.kaue.body };
    steps(own, 2, () => submitIntent(own, north));
    expect(gap(own.state.agents.kaue.body, before)).toBeGreaterThan(1);
    expect(own.state.agents.yara.body.x).toBeCloseTo(room.world.state.agents.yara.body.x, 0);
    host.before(70000);
    expect(own.state.agents.yara.kind).toBe('companion');
  });

  it('one leaves a sign, the other reads it, and it counts once for both', () => {
    const room = table();
    room.guest = room.call();
    room.run(1);
    const { state } = room.world;
    teleport(state, 'yara', 'pier_post');
    expect(placeClue(state, 'yara', 'pier_post', 'by_ridge')).not.toBeNull();
    teleport(state, 'kaue', 'pier_post');
    room.run(0.5);
    const mirror = room.guest.world!.state;
    expect(mirror.clues).toHaveLength(1);
    room.run(3, { theirs: { ...IDLE_INTENT, affordance: { targetId: 'pier_post', affordanceId: 'read_sign' } } });
    const scene = room.seen.events.find((event) => event.type === 'scene')?.sceneId;
    expect(scene).toBeDefined();
    for (let i = 0; i < 2; i += 1) room.guest.sceneSeen(scene as string, ['by_ridge']);
    room.run(0.5);
    expect(state.clues[0].discovered).toBe(true);
    expect(state.world.trailResonance).toBeGreaterThan(0);
    expect(mirror.world.trailResonance).toBe(state.world.trailResonance);
    // Watched twice, or never shown at all: nothing more comes of it.
    const once = state.world.trailResonance;
    room.guest.sceneSeen(scene as string, ['by_ridge']);
    room.run(0.5);
    expect(state.world.trailResonance).toBe(once);
  });

  it.each([
    ['ending_a', 6, 1],
    ['ending_b', 6, 0],
    ['ending_c', 2, 0],
  ])('reaches %s together, once, and goes on from it together', (id, resonance, trust) => {
    const room = table();
    room.guest = room.call();
    room.run(1);
    const { state } = room.world;
    Object.assign(state.world, { trailResonance: resonance, communityTrust: trust });
    teleport(state, 'yara', 'island_fire');
    teleport(state, 'kaue', 'island_root');
    room.run(2);
    expect(room.seen.events.filter(({ type }) => type === 'ending').map(({ sceneId }) => sceneId)).toEqual([id]);
    expect(room.guest.world?.state).toMatchObject({ phase: 'ended', ending: { id } });
    room.guest.order({ do: 'goOn' });
    room.run(0.5);
    expect(state.phase).toBe('playing');
    expect(room.guest.world?.state.phase).toBe('playing');
    expect(state.story).not.toBeNull();
    expect(room.guest.world?.state.story?.path).toEqual(state.story?.path);
  });

  it('comes together again after the line has stood still', () => {
    const room = table({ delay: 100, jitter: 30, loss: 0.05 });
    room.guest = room.call();
    room.run(2, { theirs: north });
    // The host's computer stops for a fifth of a second while the guest walks on.
    const { agents } = room.world.state;
    room.guest.worst = 0;
    room.run(0.2, { still: true, theirs: north });
    room.run(2, { theirs: north });
    room.run(1.2);
    expect(gap(room.guest.world!.state.agents.kaue.body, agents.kaue.body)).toBeLessThan(0.1);
  });

  it('costs the host less than half a millisecond a frame', () => {
    const room = table();
    room.guest = room.call();
    room.run(3);
    let spent = 0;
    let frames = 0;
    const { after } = room.host;
    room.host.after = (...args: Parameters<typeof after>) => {
      const from = performance.now();
      after.apply(room.host, args);
      spent += performance.now() - from;
      frames += 1;
    };
    room.run(10, { mine: north, theirs: north });
    expect(spent / frames).toBeLessThan(0.5);
  });
});

describe('two players and the dolphins', () => {
  /** A calm dolphin beside the guest, which only the guest's own game can see. */
  function byTheLake() {
    const room = table();
    room.guest = room.call();
    room.run(1);
    const dolphin = DOLPHINS[4];
    const { state } = room.world;
    const level = state.world.waterLevel;
    Object.assign(state.agents.kaue.body, { x: dolphin.x + 1.5, z: dolphin.z, y: level - 1.28, mode: 'swim', grounded: false });
    const seen = [{ id: dolphin.id, species: 'boto' as const, x: dolphin.x, y: level - 0.4, z: dolphin.z, yaw: 1 }];
    const look = (): void => {
      room.guest!.animals(seen, room.now());
      room.host.noteAnimals([]);
    };
    room.run(1, { each: look });
    return { room, dolphin, look };
  }

  it('says where people are beyond the first valley', () => {
    const { room, dolphin } = byTheLake();
    const { kaue } = room.guest!.world!.state.agents;
    expect(gap(kaue.body, dolphin)).toBeLessThan(3);
    expect(room.world.state.combat.animals[dolphin.id].x).toBeCloseTo(dolphin.x, 1);
  });

  it('lets the guest ride one, steer it, and whistle for it', () => {
    const { room, dolphin, look } = byTheLake();
    const { state } = room.world;
    state.bonds[dolphin.id] = { kaue: 1 };
    room.run(0.02, { theirs: { ...IDLE_INTENT, affordance: { targetId: dolphin.id, affordanceId: 'hold_fin' } }, each: look });
    room.run(1.5);
    expect(state.agents.kaue.body.mode).toBe('ride');
    room.guest!.worst = 0;
    room.run(5, { theirs: { ...north, look: { yaw: 0.8, pitch: 0 } } });
    const theirs = room.guest!.world!.state;
    expect(theirs.agents.kaue.body.mode).toBe('ride');
    expect(theirs.bonds[dolphin.id].kaue).toBe(1);
    expect(room.guest!.worst).toBeLessThan(0.6);
    expect(gap(theirs.agents.kaue.body, state.agents.kaue.body)).toBeLessThan(1.5);
    // On the guest's screen the dolphin is right under them.
    expect(gap(mountOf(theirs.agents.kaue.body, theirs.world.waterLevel)!, theirs.agents.kaue.body)).toBeLessThan(0.1);
    room.run(0.1, { theirs: { ...IDLE_INTENT, jump: true } });
    room.run(1);
    expect(theirs.agents.kaue.body.mode).toBe('swim');
    room.run(2.5);
    room.run(0.02, { theirs: { ...IDLE_INTENT, whistle: true } });
    room.run(0.5);
    expect(state.combat.animals[dolphin.id].with).toBe('kaue');
    expect(room.seen.events.some(({ sound }) => sound?.voice === 'whistle')).toBe(true);
  });

  it('a wild one throws the guest on both screens', () => {
    const { room, dolphin, look } = byTheLake();
    room.run(0.02, { theirs: { ...IDLE_INTENT, affordance: { targetId: dolphin.id, affordanceId: 'hold_fin' } }, each: look });
    room.run(1);
    expect(room.guest!.world!.state.agents.kaue.body.mode).toBe('ride');
    room.run(14);
    expect(room.world.state.agents.kaue.body.mode).not.toBe('ride');
    expect(room.guest!.world!.state.agents.kaue.body.mode).not.toBe('ride');
    expect(room.guest!.world!.state.bonds[dolphin.id].kaue).toBeGreaterThan(0);
  });

  it('shows a guest the hearth they have gone to, and where they have gone from there', () => {
    const room = table();
    room.guest = room.call();
    room.run(2);
    const { state } = room.world;
    teleport(state, 'kaue', 'cove_fire');
    room.run(1);
    teleport(state, 'kaue', 'landing_hearth');
    room.run(1);
    const seen = () => room.guest!.world!.state;
    expect(seen().map.hearths).toEqual(expect.arrayContaining(['cove_fire', 'landing_hearth']));
    let went = false;
    room.run(0.1, { theirs: { ...IDLE_INTENT, affordance: { targetId: 'landing_hearth', affordanceId: 'journey', arg: 'cove_fire' } } });
    room.run(3, { each: () => void (went ||= Boolean(seen().agents.kaue.task.journey)) });
    // The screen of a guest goes dark by this.
    expect(went).toBe(true);
    expect(seen().agents.kaue.task.journey).toBeUndefined();
    expect(gap(state.agents.kaue.body, findObject('cove_fire')!)).toBeLessThan(4);
    expect(gap(seen().agents.kaue.body, state.agents.kaue.body)).toBeLessThan(0.3);
    room.run(1, { theirs: north });
    expect(gap(seen().agents.kaue.body, state.agents.kaue.body)).toBeLessThan(1.5);
  });
});
