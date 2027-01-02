/* ================================================================== */
/*  What stands beyond the first valley: the forest there, and the     */
/*  things, houses and trails of the places in data/regions. It is     */
/*  all added after the valley's own, so nothing in the valley moves   */
/*  or changes its name when the world grows.                          */
/* ================================================================== */

import { VALLEY_HALF, WORLD_HALF, WORLD_SIZE } from '../data/planet';
import { REGIONS } from '../data/regions';
import { WORLD_SEED } from '../data/rules';
import { makeBoulder, registerBoulder } from './boulders';
import { addDecorColliders, furnishHouses } from './decor';
import { addMaloca, addTrailPosts, makeObject, plant, type Layout, type TreeDef } from './layout';
import { roundFbm, smoothstep } from './math';
import { createRng } from './rng';
import { farTrailDistance, forestAt, groundHeight, riverMask } from './terrain';
import { addPropObjects } from './useObjects';

/** Metres between trees, before each is moved about. Goes evenly into the world. */
const CELL = 10;
/** Trees keep this far from the middle of a trail. */
const VERGE = 4.2;
const POSTS_EVERY = 95;

/** Trees that stood in the way of a trail out of the valley. They keep their place in the list, because everything else is counted from it. */
export function clearFarTrails(layout: Layout): void {
  for (const tree of layout.trees) {
    if (farTrailDistance(tree.x, tree.z, VERGE) >= VERGE) continue;
    tree.species = 'felled';
    layout.colliders.clear(tree.x, tree.z);
  }
}

function addForest(layout: Layout): void {
  const random = createRng(WORLD_SEED + 1100);
  for (let gx = -WORLD_HALF; gx < WORLD_HALF; gx += CELL) {
    for (let gz = -WORLD_HALF; gz < WORLD_HALF; gz += CELL) {
      // Every square takes the same draws, so a change in one place moves no tree in another.
      const [x, z, roll, size, yaw] = [gx + random() * CELL, gz + random() * CELL, random(), random(), random() * Math.PI * 2];
      if (Math.max(Math.abs(x), Math.abs(z)) < VALLEY_HALF - 6) continue;
      const h = groundHeight(x, z);
      if (h < -0.35 || riverMask(x, z) > 0.25) continue;
      // It thins out in some parts and closes up in others. Raising the roll leaves a square empty.
      const lot = roll / Math.max(1e-6, forestAt(x, z) * (0.72 + 0.28 * smoothstep(-0.3, 0.15, roundFbm(x, z, 137, 61))));
      if (lot > 0.62 || farTrailDistance(x, z, VERGE) < VERGE || layout.colliders.clearance(x, z) < 1.2) continue;
      const scale = 0.8 + size * 0.5;
      if (h < 1.1) plant(layout, lot < 0.34 ? 'igapo_tree' : 'acai', x, z, scale, yaw);
      else if (h < 2.6) plant(layout, lot < 0.3 ? 'acai' : 'canopy', x, z, scale, yaw);
      else if (lot < 0.012) plant(layout, 'samauma', x, z, 0.9 + size * 0.3, yaw);
      else plant(layout, lot < 0.05 ? 'copaiba' : 'canopy', x, z, scale, yaw);
    }
  }
}

/** Metres between wild cacao trees in the forest, more or less. Goes evenly into the world. */
const CACAO_CELL = 50;

/** Cacao under the tall trees, on dry ground. They are real trees, the same on Low and on High, so two players find the same ones. */
function addWildCacao(layout: Layout): void {
  const random = createRng(WORLD_SEED + 1200);
  for (let gx = -WORLD_HALF; gx < WORLD_HALF; gx += CACAO_CELL) {
    for (let gz = -WORLD_HALF; gz < WORLD_HALF; gz += CACAO_CELL) {
      // Every square takes the same draws, as in addForest.
      const [x, z, roll, size, yaw] = [gx + random() * CACAO_CELL, gz + random() * CACAO_CELL, random(), random(), random() * Math.PI * 2];
      if (Math.max(Math.abs(x), Math.abs(z)) < VALLEY_HALF - 6) continue;
      if (roll > 0.45 * forestAt(x, z) || groundHeight(x, z) < 2.6 || riverMask(x, z) > 0.25) continue;
      if (farTrailDistance(x, z, VERGE) < VERGE || layout.colliders.clearance(x, z) < 1.4) continue;
      plant(layout, 'cacao', x, z, 0.9 + size * 0.5, yaw);
    }
  }
}

/** Where to stand to pick from a tree: on the side its turn gives, or the nearest side with room. */
function besideTree(layout: Layout, { x, z, yaw }: TreeDef): { x: number; z: number } {
  const spots = [0, 1, -1, 2, -2, 3].map((step) => ({ x: x + Math.sin(yaw + step) * 1.1, z: z + Math.cos(yaw + step) * 1.1 }));
  return spots.find((spot) => layout.colliders.clearance(spot.x, spot.z) > 0.5) ?? spots[0];
}

/** Every cacao tree shows its pods (view/pods.ts), so every one can be picked. */
function addCacaoTargets(layout: Layout): void {
  layout.trees.filter(({ species }) => species === 'cacao').forEach((tree, n) => {
    layout.objects.push(makeObject({ id: `cacao_${n}`, type: 'cacao', label: 'Wild cacao', at: { x: tree.x, z: tree.z }, stand: besideTree(layout, tree), lift: 1.3, tag: 'cacao_pods' }));
  });
}

function addPlaces(layout: Layout): void {
  for (const region of REGIONS) {
    const at = ([dx, dz]: readonly [number, number]) => ({ x: region.x + dx, z: region.z + dz });
    for (const house of region.houses ?? []) addMaloca(layout, { id: house.id, ...at(house.at), theta: house.turn, settlement: null });
    for (const { id, type, label, at: where, stand, lift, tag, solid } of region.things ?? []) {
      // Nobody lives out here, so a fire burns only once someone has lit it.
      layout.objects.push(makeObject({ id, type, label, at: at(where), stand: at(stand ?? [where[0], where[1] + (type === 'hearth' ? 1.6 : 1.2)]), lift, tag: tag ?? (type === 'hearth' ? 'cold' : '') }));
      if (solid) layout.colliders.add({ kind: 'circle', ...at(where), r: solid });
    }
    for (const [dx, dz, size] of region.boulders ?? []) {
      const spot = at([dx, dz]);
      const stone = makeBoulder(spot.x, spot.z, size, groundHeight(spot.x, spot.z));
      registerBoulder(stone);
      layout.boulders.push(stone);
      layout.colliders.add({ kind: 'boulder', ...spot, r: stone.most, stone });
    }
    for (const [i, { species, at: where, scale }] of (region.plants ?? []).entries()) {
      const spot = at(where);
      if (layout.colliders.clearance(spot.x, spot.z) > 0.8 && farTrailDistance(spot.x, spot.z, 3) >= 3) plant(layout, species, spot.x, spot.z, scale ?? 0.9 + ((i * 7) % 10) * 0.035, i * 2.4);
    }
    for (const name of Object.keys(region.trails ?? {})) {
      const before = layout.objects.length;
      addTrailPosts(layout, name, POSTS_EVERY, 'Trail post');
      for (const post of layout.objects.slice(before)) layout.colliders.add({ kind: 'circle', x: post.x, z: post.z, r: 0.18 });
    }
  }
}

export function addWilds(layout: Layout): void {
  if (WORLD_SIZE % CELL) throw new Error(`The world must be a whole number of ${CELL} m squares round.`);
  layout.wildFrom = layout.trees.length;
  const [houses, props] = [layout.buildings.length, layout.decor.length];
  addPlaces(layout);
  const furniture = furnishHouses(layout.buildings.slice(houses), createRng(WORLD_SEED + 1141));
  layout.decor.push(...furniture);
  addDecorColliders(furniture, layout.colliders);
  addPropObjects(layout, props);
  addForest(layout);
  addWildCacao(layout);
  addCacaoTargets(layout);
}
