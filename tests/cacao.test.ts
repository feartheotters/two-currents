import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { apart } from '../src/data/planet';
import { RULES } from '../src/data/rules';
import { findDish } from '../src/data/dishes';
import { ingredientsFor } from '../src/sim/meals';
import { inFruit } from '../src/sim/forage';
import { getLayout } from '../src/sim/layout';
import { readStat, setStat } from '../src/sim/stats';
import { teleport } from '../src/sim/debug';
import { groundHeight } from '../src/sim/terrain';
import { CacaoPods } from '../src/view/pods';
import { cacaoPods, POD_HEIGHTS, TREES } from '../src/view/trees';
import type { World } from '../src/sim/world';
import { act, newWorld } from './helpers';

/** Eats from the pack, and gives the lines that were said. */
const nourishFrom = (world: World, item: string): string[] => act(world, 'self', 'eat_here', item, 3).flatMap((event) => ('proseId' in event && event.proseId ? [event.proseId] : []));

const trees = getLayout().trees.filter(({ species }) => species === 'cacao');
const targets = getLayout().objects.filter(({ type }) => type === 'cacao');

describe('cacao', () => {
  it('can be picked from every cacao tree there is, with room to stand', () => {
    expect(targets.map(({ x, z }) => `${x},${z}`).sort()).toEqual(trees.map(({ x, z }) => `${x},${z}`).sort());
    for (const { standX, standZ, id } of targets) expect(getLayout().colliders.clearance(standX, standZ), id).toBeGreaterThan(0.3);
  });

  it('grows wild by the Deep Lake', () => {
    expect(targets.filter((tree) => apart(tree, { x: -640, z: 60 }) < 300).length).toBeGreaterThan(5);
  });

  it('gives its pods once, and has new ones a day later', () => {
    const world = newWorld('yara');
    world.state.characters.yara.inventory = [];
    const tree = targets[targets.length - 1];
    teleport(world.state, 'yara', tree.id);
    const scene = new THREE.Scene();
    const pods = new CacaoPods(scene);
    const shown = () => {
      pods.update(world.state, tree);
      return pods.mesh.count;
    };
    const all = shown();
    expect(all).toBeGreaterThan(0);
    act(world, tree.id, 'forage', undefined, 4);
    expect(world.state.characters.yara.inventory).toEqual(['cacao_pods']);
    expect(shown()).toBe(all - 1);
    const again = act(world, tree.id, 'forage', undefined, 4);
    expect(again.some((event) => 'proseId' in event && event.proseId === 'toast_pods_gone')).toBe(true);
    expect(world.state.characters.yara.inventory).toEqual(['cacao_pods']);
    world.state.clock.hours += RULES.forage.podsHours;
    expect(inFruit(world.state, tree.id)).toBe(true);
    expect(shown()).toBe(all);
  });

  it('feeds a little when eaten fresh, and leaves seeds for the porridge', () => {
    const world = newWorld('yara');
    const own = world.state.characters.yara;
    own.inventory = ['cacao_pods', 'cacao_pods', 'farinha'];
    setStat(world.state, 'yara', 'endurance', 4);
    const told = nourishFrom(world, 'cacao_pods');
    expect(told).toContain('toast_ate_cacao_pods');
    expect(readStat(world.state, 'yara', 'endurance')).toBeGreaterThanOrEqual(6);
    expect(own.inventory).toEqual(['cacao_pods', 'farinha', 'cacao_seeds']);
    expect(ingredientsFor(own.inventory, findDish('cacao_porridge')!)).toEqual(['cacao_seeds', 'farinha']);
  });

  it('leaves the seeds behind when the pack is full', () => {
    const world = newWorld('yara');
    const own = world.state.characters.yara;
    own.inventory = ['cacao_pods', 'cacao_pods', 'farinha', 'clay', 'bait', 'herbs', 'firewood', 'palm_fibre', 'mussels'];
    setStat(world.state, 'yara', 'endurance', 4);
    expect(nourishFrom(world, 'cacao_pods')).toContain('toast_ate_cacao_pods_full');
    expect(own.inventory).not.toContain('cacao_seeds');
  });

  it('hangs every pod against the trunk, near and a little farther off', () => {
    const pods = cacaoPods().attributes.position;
    const each = pods.count / POD_HEIGHTS.length;
    for (const close of [true, false]) {
      const wood = new THREE.Mesh(TREES.cacao.build(close).wood, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      POD_HEIGHTS.forEach((_, i) => {
        const box = new THREE.Box3();
        for (let k = i * each; k < (i + 1) * each; k += 1) box.expandByPoint(new THREE.Vector3().fromBufferAttribute(pods, k));
        const middle = box.getCenter(new THREE.Vector3());
        // The bark is no farther from the middle of the pod than the pod is thick.
        const gaps = Array.from({ length: 32 }, (__, a) => {
          const way = new THREE.Vector3(Math.cos((a / 32) * 6.283), 0, Math.sin((a / 32) * 6.283));
          return new THREE.Raycaster(middle, way).intersectObject(wood)[0]?.distance ?? Infinity;
        });
        expect(Math.min(...gaps), `pod ${i}, ${close ? 'near' : 'far'}`).toBeLessThan(0.08);
      });
    }
  });

  it('stands on dry land', () => {
    for (const { x, z, id } of targets) expect(groundHeight(x, z), id).toBeGreaterThan(0);
  });
});
