import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { BOUGHS_FROM, CROWNS, PERCH, TRUNKS } from '../src/data/trunks';
import { QUARRY, type WeaponId } from '../src/data/weapons';
import { decode, encode, type Pose } from '../src/net/snapshot';
import { affordancesFor } from '../src/sim/affordances';
import { boughAt, boughLines, clumpsOf, perchesOf } from '../src/sim/boughs';
import { takeHold, targetIdOf, trunkOf, trunksNear, type Trunk } from '../src/sim/climb';
import { markFromPerch, noteAnimals } from '../src/sim/combat';
import { getLayout } from '../src/sim/layout';
import { angleDelta } from '../src/sim/math';
import { isPerched, seatUnder, turnToAim } from '../src/sim/perching';
import { deserialize, serialize } from '../src/sim/save';
import { playerAgent } from '../src/sim/state';
import { groundHeight } from '../src/sim/terrain';
import { IDLE_INTENT, stepWorld, submitIntent, targetOf, type World } from '../src/sim/world';
import type { AgentState, InputIntent, Variant, WorldEvent } from '../src/sim/types';
import { createCharacter, initCharacterFactory } from '../src/view/character';
import { posePerched } from '../src/view/perchPose';
import { TREES } from '../src/view/trees';
import { newWorld } from './helpers';
import { loadCharacterAssets } from './viewHelpers';

beforeAll(async () => initCharacterFactory(await loadCharacterAssets()));

const KINDS = Object.keys(CROWNS) as Array<keyof typeof CROWNS>;
/** Trees of a kind on dry ground, each with somewhere to sit, standing clear of others. */
function trees(kind: keyof typeof CROWNS, count: number, dry = true): Trunk[] {
  const found: Trunk[] = [];
  for (let i = 0; i < getLayout().trees.length && found.length < count; i += 1) {
    const trunk = trunkOf(i);
    if (trunk?.form === TRUNKS[kind] && (!dry || trunk.y > 4) && perchesOf(i).length > 1 && trunksNear(trunk.x, trunk.z, 5).length === 1) found.push(trunk);
  }
  return found;
}

const me = (world: World): AgentState => playerAgent(world.state)!;
function hold(world: World, seconds: number, intent: Partial<InputIntent> = {}): WorldEvent[] {
  const events: WorldEvent[] = [];
  for (let t = 0; t < seconds; t += 1 / 60) {
    submitIntent(world, { ...IDLE_INTENT, look: { yaw: me(world).body.yaw, pitch: 0 }, ...intent });
    events.push(...stepWorld(world, 1 / 60));
  }
  return events;
}
const choose = (world: World, trunk: Trunk, affordanceId: string): WorldEvent[] => hold(world, 1 / 60, { affordance: { targetId: targetIdOf(trunk), affordanceId } });
const offers = (world: World, trunk: Trunk): string[] => affordancesFor(world.state, me(world), targetOf(world, targetIdOf(trunk), me(world))!).map(({ id }) => id);
const chars = (world: World) => world.state.characters[world.state.playerChar!];

/** Up the tree and onto a bough. */
function sitIn(trunk: Trunk): World {
  const world = newWorld('kaue');
  const { body } = me(world);
  Object.assign(body, { x: trunk.x + trunk.girth + 0.4, z: trunk.z, y: groundHeight(trunk.x, trunk.z) });
  takeHold(body, trunk);
  Object.assign(body, { y: trunk.y + trunk.top });
  body.climb!.height = trunk.top;
  hold(world, 0.3);
  choose(world, trunk, 'perch');
  for (let i = 0; i < 600 && !isPerched(body); i += 1) hold(world, 1 / 60);
  expect(isPerched(body)).toBe(true);
  hold(world, 0.3);
  return world;
}

describe('boughs', () => {
  it('are where the view draws them', () => {
    for (const kind of KINDS) {
      const wood = TREES[kind].build(true).wood.attributes.position as THREE.BufferAttribute;
      const points = Array.from({ length: wood.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(wood, i));
      for (const { middle, t } of boughLines(TRUNKS[kind], clumpsOf(TRUNKS[kind], CROWNS[kind]), BOUGHS_FROM)) {
        const thick = CROWNS[kind].branch * (1 - 0.3 * t) * 0.7;
        const rim = points.filter((point) => Math.abs(point.distanceTo(middle as THREE.Vector3) - thick) < thick * 0.16);
        expect(rim.length, kind).toBeGreaterThanOrEqual(5);
      }
    }
  });

  it('give nearly every broadleaf tree somewhere to sit, and palms nowhere', () => {
    const near = getLayout().trees.slice(0, 2000).flatMap((_, i) => trunkOf(i) ?? []);
    const leafy = near.filter(({ form }) => form !== TRUNKS.acai);
    expect(leafy.filter(({ index }) => perchesOf(index).length > 0).length / leafy.length).toBeGreaterThan(0.9);
    for (const { index, form } of near) if (form === TRUNKS.acai) expect(perchesOf(index)).toEqual([]);
  });
});

describe('sitting on a bough', () => {
  it('is offered near the crown, not low on the trunk', () => {
    const [trunk] = trees('canopy_tall', 1);
    const world = newWorld('kaue');
    const { body } = me(world);
    Object.assign(body, { x: trunk.x + trunk.girth + 0.4, z: trunk.z, y: groundHeight(trunk.x, trunk.z) });
    takeHold(body, trunk);
    hold(world, 0.5, { move: { x: 0, y: 1 } });
    expect(offers(world, trunk)).toEqual(['climb_down']);
    hold(world, trunk.top, { move: { x: 0, y: 1 } });
    expect(offers(world, trunk)).toContain('perch');
  });

  it('works in every kind of tree, without a jolt, and costs no health to come down from', () => {
    for (const kind of KINDS) {
      const [trunk] = trees(kind, 1, kind !== 'igapo');
      const world = sitIn(trunk);
      const { body } = me(world);
      const seat = seatUnder(body)!;
      const wood = boughAt(seat.bough, seat.along);
      expect(body.y + PERCH.hips).toBeCloseTo(wood.y + wood.radius, 4);
      choose(world, trunk, 'climb_down');
      let last = { ...body };
      for (let i = 0; i < 1500 && body.mode === 'climb'; i += 1) {
        hold(world, 1 / 60);
        expect(Math.hypot(body.x - last.x, body.y - last.y, body.z - last.z), `${kind} ${i}`).toBeLessThan(0.13);
        last = { ...body };
      }
      expect(body.mode).not.toBe('climb');
      expect(chars(world).stats.health).toBe(100);
    }
  });

  it('goes along the bough, over to the other side, to the next bough, and back to the trunk', () => {
    const trunk = trees('canopy_round', 12).find(({ index }) => perchesOf(index).every(({ from, to }) => to - from > 0.3))!;
    const world = sitIn(trunk);
    const { body } = me(world);
    const { heading, bough } = seatUnder(body)!;
    const room = perchesOf(trunk.index).find((one) => one.bough === bough)!;
    hold(world, 5, { look: { yaw: heading, pitch: 0 }, move: { x: 0, y: 1 } });
    expect(seatUnder(body)!.along).toBeCloseTo(room.to, 3);
    for (const side of [1, -1]) {
      hold(world, 1.2, { look: { yaw: heading + (side * Math.PI) / 2, pitch: 0 }, move: { x: 0, y: 1 } });
      expect(Math.abs(angleDelta(body.yaw, heading + (side * Math.PI) / 2))).toBeLessThan(0.05);
    }
    choose(world, trunk, 'next_perch');
    hold(world, 12);
    expect(isPerched(body)).toBe(true);
    const second = seatUnder(body)!;
    expect(second.bough.nth).not.toBe(bough.nth);
    hold(world, 2, { look: { yaw: second.heading + Math.PI, pitch: 0 }, move: { x: 0, y: 1 } });
    hold(world, 2);
    expect(body.mode).toBe('climb');
    expect(body.climb?.perch ?? null).toBe(null);
  });

  it('can be leapt from, and is kept in a save and sent to the other player', () => {
    const [trunk] = trees('canopy_tall', 1);
    const world = sitIn(trunk);
    const { body } = me(world);
    expect(deserialize(serialize(world.state))?.agents.kaue.body.climb).toEqual(body.climb);
    const pose: Pose = { n: 1, x: body.x, y: body.y, z: body.z, yaw: body.yaw, vx: 0, vy: 0, vz: 0, mode: 'climb', grounded: false, anim: 'idle', climb: { ...body.climb!, perch: { ...body.climb!.perch!, side: -1, turn: -0.4, then: 'down', stage: 'off', t: 0.3 } } };
    const got = decode(encode({ seq: 1, at: 0, hours: 0, seconds: 0, speed: 1, ack: 0, ackAge: 0, led: 'free', poses: [pose, { ...pose, n: 2, climb: null, mode: 'foot' }] }));
    expect(got?.poses[0].climb?.perch).toMatchObject({ bough: body.climb!.perch!.bough, side: -1, turn: -0.4, then: 'down', stage: 'off', t: 0.3 });
    expect(got?.poses[1].n).toBe(2);
    hold(world, 0.1, { jump: true });
    expect(body.mode).toBe('foot');
    expect(Math.hypot(body.vx, body.vz)).toBeGreaterThan(2);
  });
});

/** Something to hunt, this far off in this direction, on the ground or up in the air. */
function quarry(world: World, species: 'howler' | 'macaw' | 'tapir', yaw: number, away: number, up?: number): string {
  const { body } = me(world);
  const [x, z] = [body.x + Math.sin(yaw) * away, body.z + Math.cos(yaw) * away];
  noteAnimals(world.state, [{ id: `${species}_77`, species, x, y: up === undefined ? groundHeight(x, z) : body.y + up, z, yaw: 0 }]);
  return `${species}_77`;
}

function armed(world: World, weapon: WeaponId): void {
  chars(world).tools.push(weapon);
  world.state.combat.wielding.kaue = weapon;
}

describe('hunting from a bough', () => {
  it('brings down birds and animals with each weapon that carries, on every side', () => {
    const [trunk] = trees('canopy_tall', 1);
    for (const weapon of ['bow', 'spear_thrower', 'blowgun'] as const) {
      for (const [turn, species, away, up] of [[0, 'macaw', 14, 3], [1.5, 'howler', 16, 1], [-1.5, 'howler', 12, undefined], [3.1, 'macaw', 16, -2]] as const) {
        const world = sitIn(trunk);
        armed(world, weapon);
        const yaw = seatUnder(me(world).body)!.heading + turn;
        const id = quarry(world, species, yaw, away, up);
        const isDown = (): boolean => world.state.combat.animals[id].mode === 'down';
        expect(markFromPerch(world.state, me(world), yaw)).toBe(id);
        for (let shots = 0; shots < 9 && !isDown(); shots += 1) {
          const { x, y, z } = world.state.combat.animals[id];
          // The bird flies at the first hit. It is put back, as the view would show another.
          hold(world, 1 / 60, { attack: true, look: { yaw, pitch: 0 } });
          for (let t = 0; t < 150; t += 1) {
            if (!isDown()) Object.assign(world.state.combat.animals[id], { x, y, z, mode: 'calm' });
            hold(world, 1 / 60, { look: { yaw, pitch: 0 } });
          }
        }
        expect(world.state.combat.animals[id].mode, `${weapon} ${species} ${turn}`).toBe('down');
        expect(isPerched(me(world).body)).toBe(true);
        hold(world, 2);
        const fell = world.state.combat.animals[id];
        expect(fell.y).toBeCloseTo(groundHeight(fell.x, fell.z), 0);
      }
    }
  });

  it('says so when what they hold does not reach, and still strikes what is right beside them', () => {
    const [trunk] = trees('canopy_tall', 1);
    const world = sitIn(trunk);
    armed(world, 'spear');
    const yaw = seatUnder(me(world).body)!.heading;
    const far = quarry(world, 'howler', yaw, 9);
    expect(hold(world, 1, { attack: true, look: { yaw, pitch: 0 } }).some(({ proseId }) => proseId === 'toast_perch_reach')).toBe(true);
    expect(isPerched(me(world).body)).toBe(true);
    expect(world.state.combat.animals[far].health).toBe(QUARRY.howler.health);
    delete world.state.combat.animals[far];
    const near = quarry(world, 'howler', yaw, 1.6, 0.6);
    hold(world, 1 / 60, { attack: true, look: { yaw, pitch: 0 } });
    hold(world, 2);
    expect(world.state.combat.animals[near].health).toBeLessThan(QUARRY.howler.health);
  });

  it('never has to turn the back further than a back turns', () => {
    const world = sitIn(trees('canopy_tall', 1)[0]);
    const { body } = me(world);
    const { heading } = seatUnder(body)!;
    for (const weapon of ['bow', 'spear_thrower', 'blowgun', 'club']) {
      for (let yaw = 0; yaw < 6.28; yaw += 0.2) {
        expect(turnToAim(body, yaw, weapon)).toBeLessThan(1);
        expect(Math.abs(angleDelta(heading + (body.climb!.perch!.side * Math.PI) / 2, yaw))).toBeLessThan(1.75);
      }
    }
  });
});

describe('the pose on a bough', () => {
  for (const id of ['yara', 'kaue'] as const) {
    it(`sets ${id} on the wood, with hands on the bark and legs clear of it`, () => {
      const agent = newWorld(id).state.agents[id];
      const character = createCharacter(agent.variant as Variant, { id, appearance: agent.appearance });
      const world = sitIn(trees('canopy_round', 1)[0]);
      const { body } = me(world);
      const { bough, along } = seatUnder(body)!;
      const outside = (point: THREE.Vector3): number => {
        let least = Infinity;
        for (let s = Math.max(0, along - 1); s < along + 1; s += 0.01) {
          const wood = boughAt(bough, s);
          least = Math.min(least, point.distanceTo(wood as unknown as THREE.Vector3) - wood.radius);
        }
        return least;
      };
      for (const turn of [-1, 0, 1]) {
        body.climb!.perch!.turn = turn;
        character.setAnim('idle', 0);
        character.update(1);
        character.root.position.set(body.x, body.y, body.z);
        character.root.rotation.y = seatUnder(body)!.heading + (turn * Math.PI) / 2;
        posePerched(character.root, character.poser, body, agent.appearance.scale, 0, null);
        const at = (name: string) => character.root.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
        const report = Object.fromEntries(['pelvis', 'calf_l', 'calf_r', 'foot_l', 'foot_r'].map((name) => [name, outside(at(name))]));
        const palms = (['hand_l', 'hand_r'] as const).map((hand) => outside(character.poser.partAt(hand)));
        if (process.env.SHOW) console.log(id, turn, report, palms);
        expect(report.pelvis).toBeGreaterThan(0.05);
        expect(report.pelvis).toBeLessThan(0.14);
        for (const name of ['calf_l', 'calf_r', 'foot_l', 'foot_r']) expect(report[name], `${turn} ${name}`).toBeGreaterThan(0.06);
        for (const palm of palms) {
          expect(palm).toBeGreaterThan(-0.01);
          expect(palm).toBeLessThan(0.095);
        }
      }
    });
  }
});
