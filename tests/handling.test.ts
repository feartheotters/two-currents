import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { AFFORDANCE_TABLE } from '../src/data/affordances';
import { HANDLING, type HandlingDef } from '../src/data/handling';
import { ITEMS, TOOLS } from '../src/data/items';
import { teleport } from '../src/sim/debug';
import { handlingOf, notYet } from '../src/sim/handling';
import { getLayout } from '../src/sim/layout';
import type { AgentState, Handling, Variant } from '../src/sim/types';
import { IDLE_INTENT, stepWorld, submitIntent, type World } from '../src/sim/world';
import { createCharacter, initCharacterFactory } from '../src/view/character';
import { Floats } from '../src/view/afloat';
import { buildDecor } from '../src/view/furnish';
import { HandlingPose } from '../src/view/handling';
import { createMaterials, type Materials } from '../src/view/materials';
import { Pieces } from '../src/view/pieces';
import { hasModel } from '../src/view/things';
import { newWorld, run } from './helpers';
import { loadCharacterAssets } from './viewHelpers';

const STEP = 1 / 30;
let materials: Materials;

beforeAll(async () => {
  const assets = await loadCharacterAssets();
  initCharacterFactory(assets);
  materials = createMaterials(assets);
});

const objectOf = (type: string, tag?: string): string => getLayout().objects.find((entry) => entry.type === type && (!tag || entry.tag === tag))?.id ?? '';

/** Asks for one thing to be done, and steps until the hands begin on it. */
function begin(world: World, targetId: string, affordanceId: string, arg?: string): Handling | null {
  const player = world.state.agents[world.state.playerChar ?? ''];
  submitIntent(world, { ...IDLE_INTENT, affordance: { targetId, affordanceId, arg } });
  for (let t = 0; t < 12 && !player.task.using; t += STEP) stepWorld(world, STEP);
  return player.task.using ?? null;
}

function ready(objectId: string, items: string[] = [], tools: string[] = []): { world: World; player: AgentState } {
  const world = newWorld('kaue');
  const pack = world.state.characters.kaue;
  pack.inventory = [...items];
  pack.tools = [...tools];
  pack.stats.endurance = 5;
  teleport(world.state, 'kaue', objectId);
  return { world, player: world.state.agents.kaue };
}

describe('who is handling what', () => {
  const uses: ReadonlyArray<readonly [type: string, action: string, move: string, items?: string[], arg?: string, tag?: string]> = [
    ['basket', 'take_from_basket', 'take', [], undefined, 'stack'],
    ['basket', 'take_from_basket', 'take', [], undefined, 'fruit'],
    ['firewood', 'take_firewood', 'take'],
    ['jar', 'drink', 'drink'],
    ['mortar', 'pound', 'pound', ['manioc_root'], 'manioc_root'],
    ['cook_set', 'cook', 'cook', ['piaba', 'firewood'], 'piaba'],
    ['hearth', 'feed_fire', 'drop', ['firewood']],
    ['drying', 'hang_fish', 'put', ['piaba'], 'piaba'],
    ['loom', 'weave', 'weave', ['palm_fibre', 'palm_fibre']],
    ['kiln', 'shape_pot', 'shape', ['clay', 'clay']],
    ['kiln', 'fire_pot', 'cook', ['unfired_pot', 'firewood']],
    ['aruma', 'cut_cane', 'cut'],
    ['hull', 'help_hull', 'chop'],
    ['trade_mat', 'trade', 'swap', ['painted_pot'], 'painted_pot*1>woven_band*1'],
    ['clay_bank', 'dig_clay', 'dig'],
    ['copaiba', 'tap_copaiba', 'tap'],
    ['acai', 'cut_fibre', 'cut'],
    ['acai', 'forage', 'take'],
    ['carved_post', 'read_carving', 'touch'],
    ['drum_root', 'drum', 'drum'],
  ];
  for (const [type, action, move, items, arg, tag] of uses) {
    it(`${action} at a ${tag ?? ''} ${type} has the hands ${move}`, () => {
      const id = objectOf(type, tag);
      const { world, player } = ready(id, items);
      const using = begin(world, id, action, arg);
      expect(using?.move).toBe(move);
      // Within a step and an arm of where they stand.
      expect(Math.hypot((using?.x ?? 99) - player.body.x, (using?.z ?? 99) - player.body.z)).toBeLessThan(1.7);
    });
  }

  it('puts one hand to another when something is given', () => {
    const { world, player } = ready('plaza_fire', ['cacao_pods']);
    const other = Object.values(world.state.agents).find(({ kind, body }) => kind === 'resident' && body.mode === 'foot') as AgentState;
    teleport(world.state, 'kaue', other.id);
    const using = begin(world, other.id, 'give', 'cacao_pods');
    expect(using?.move).toBe('give');
    expect(other.task.using).toMatchObject({ move: 'receive', thing: 'cacao_pods', at: using?.at });
    expect(player.task.using?.x).toBe(other.task.using?.x);
  });

  it('ends when they walk off, and by itself', () => {
    const id = objectOf('basket', 'stack');
    const { world, player } = ready(id);
    begin(world, id, 'take_from_basket');
    submitIntent(world, { ...IDLE_INTENT, move: { x: 0, y: 1 } });
    run(world, 0.2);
    expect(handlingOf(world.state, player)).toBeNull();
    const second = ready(id);
    begin(second.world, id, 'take_from_basket');
    run(second.world, HANDLING.take.seconds + 0.1);
    expect(handlingOf(second.world.state, second.player)).toBeNull();
  });

  it('holds back what is seen until the hand gets there', () => {
    const id = objectOf('basket', 'stack');
    const { world } = ready(id);
    begin(world, id, 'take_from_basket');
    expect(notYet(world.state, id, 'taken')).toBe(true);
    run(world, HANDLING.take.seconds * HANDLING.take.taken + 0.05);
    expect(notYet(world.state, id, 'taken')).toBe(false);
  });

  it('keeps every moment inside its move, and every hand-done action close', () => {
    for (const def of Object.values(HANDLING) as HandlingDef[]) for (const share of [def.taken ?? 0.5, def.placed ?? 0.5]) expect(share > 0 && share < 1).toBe(true);
    expect(AFFORDANCE_TABLE.filter(({ close }) => close).length).toBeGreaterThan(40);
  });

  it('has a model for every item and tool', () => {
    expect([...ITEMS, ...TOOLS].map(({ id }) => id).filter((id) => !hasModel(id))).toEqual([]);
  });
});

/* ------------------------------ What is seen ----------------------- */

/** Everything to see one person use one thing. */
function watch(world: World, player: AgentState) {
  const scene = new THREE.Scene();
  const pieces = new Pieces();
  buildDecor(scene, materials, pieces, new Floats(scene));
  const character = createCharacter(player.variant as Variant, { id: player.id, appearance: player.appearance });
  scene.add(character.root);
  const pose = new HandlingPose(scene, character.root, character.poser, materials, pieces);
  const foot = (side: string) => character.root.getObjectByName(`foot_${side}`)?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3();
  const frame = (): void => {
    stepWorld(world, STEP);
    character.root.position.set(player.body.x, player.body.y, player.body.z);
    character.root.rotation.y = player.body.yaw;
    character.setAnim('idle');
    character.update(STEP);
    pieces.update(world.state, character.root.position);
    pose.update(world.state, player, STEP, character.root.position);
    character.root.updateMatrixWorld(true);
  };
  return { character, pieces, pose, foot, frame };
}

describe('what is seen of it', () => {
  it('lifts the basket itself out of the stack, in both hands, and puts it away', () => {
    const id = objectOf('basket', 'stack');
    const { world, player } = ready(id);
    const using = begin(world, id, 'take_from_basket') as Handling;
    const { character, pieces, pose, frame } = watch(world, player);
    const stack = pieces.of(id, 'carry_basket').length;
    const heights: number[] = [];
    let worst = 0;
    while (handlingOf(world.state, player)) {
      frame();
      const [basket] = pose.things;
      if (!basket) continue;
      heights.push(basket.position.y - player.body.y);
      const t = (world.state.clock.seconds - using.at) / using.seconds;
      if (t < 0.45 || t > 0.85) continue;
      const middle = character.poser.partAt('hand_l').add(character.poser.partAt('hand_r')).multiplyScalar(0.5);
      worst = Math.max(worst, middle.distanceTo(basket.position));
    }
    expect(stack).toBeGreaterThan(0);
    expect(heights.length).toBeGreaterThan(20);
    expect(heights[0]).toBeLessThan(0.6);
    expect(Math.max(...heights)).toBeGreaterThan(0.95);
    expect(worst).toBeLessThan(0.14);
    frame();
    expect(pose.things).toHaveLength(0);
  });

  it('never sinks a foot into the ground or leaves one in the air', () => {
    for (const [type, action, tag] of [['basket', 'take_from_basket', 'stack'], ['gourds', 'take_gourd'], ['paddles', 'take_paddle']] as const) {
      const id = objectOf(type, tag);
      const { world, player } = ready(id);
      begin(world, id, action);
      const { foot, frame } = watch(world, player);
      while (handlingOf(world.state, player)) {
        frame();
        for (const side of ['l', 'r']) {
          const up = foot(side).y - player.body.y;
          expect(up, `${action} ${side}`).toBeGreaterThan(0.02);
          expect(up, `${action} ${side}`).toBeLessThan(0.24);
        }
      }
    }
  });

  it('lets go at once when they walk off', () => {
    const id = objectOf('firewood');
    const { world, player } = ready(id);
    begin(world, id, 'take_firewood');
    const { pose, frame } = watch(world, player);
    for (let i = 0; i < 30; i += 1) frame();
    expect(pose.busy).toBe(true);
    submitIntent(world, { ...IDLE_INTENT, move: { x: 0, y: 1 } });
    for (let i = 0; i < 10; i += 1) frame();
    expect(pose.busy).toBe(false);
    expect(pose.things).toHaveLength(0);
  });
});
