/* ================================================================== */
/*  Things put down out of the pack, lying on the ground. A pile shows */
/*  a few of what is in it. What is drawn waits for the hand that puts */
/*  it down or takes it away.                                          */
/* ================================================================== */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TALONS } from '../data/flight';
import { restsAt } from '../sim/drops';
import { notYet } from '../sim/handling';
import type { Dropped, GameState } from '../sim/types';
import type { Materials } from './materials';
import { thingModel } from './things';

/** The most that is drawn of one pile, and how far off a pile is still drawn. */
const MOST = 5;
const FAR = 45;
/** Where the things in a pile lie, as shares of how big one is: three on the ground and two on top. */
const PLACES = [[0, 0, 0, 0.2], [0.05, 0, 1, -0.15], [-0.05, 0, -1, 0.45], [0.02, 1, 0.5, 0.05], [-0.03, 1, -0.45, 0.35]] as const;

/** One mesh for each material, so that a pile costs no more to draw than a single thing. */
function merged(pile: THREE.Group): THREE.Group {
  pile.updateMatrixWorld(true);
  const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  pile.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const shapes = parts.get(node.material) ?? [];
    shapes.push(node.geometry.clone().applyMatrix4(node.matrixWorld));
    parts.set(node.material, shapes);
  });
  const whole = new THREE.Group();
  for (const [material, shapes] of parts) {
    const mesh = new THREE.Mesh(mergeGeometries(shapes), material);
    mesh.castShadow = mesh.receiveShadow = true;
    whole.add(mesh);
  }
  return whole;
}

function pileModel({ item, count }: Dropped, materials: Materials): THREE.Group {
  const pile = new THREE.Group();
  for (const [across, up, along, turn] of PLACES.slice(0, Math.min(count, MOST))) {
    const model = thingModel(item, materials);
    if (!model) break;
    // Held upright, a fish or a feather is laid on its side on the ground.
    const held = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
    if (held.y > held.z * 1.5) model.rotation[held.y > held.x ? 'z' : 'x'] = Math.PI / 2;
    const one = new THREE.Group().add(model);
    const box = new THREE.Box3().setFromObject(one);
    const [tall, deep] = [box.max.y - box.min.y, box.max.z - box.min.z];
    one.position.set(across, up * tall * 0.85 - box.min.y, along * deep * 1.02);
    one.rotation.y = turn;
    pile.add(one);
  }
  return merged(pile);
}

export class Drops {
  private readonly drawn = new Map<string, { pile: Dropped; model: THREE.Group }>();

  constructor(private readonly scene: THREE.Object3D, private readonly materials: Materials) {}

  /** What lies there now, for tests. */
  get piles(): ReadonlyMap<string, { model: THREE.Object3D }> {
    return this.drawn;
  }

  update(state: GameState, eye: THREE.Vector3): void {
    // What an eagle has in its feet is drawn the same way, under it.
    const all: Record<string, Dropped> = { ...state.dropped };
    for (const [mount, { holds }] of Object.entries(state.talons)) {
      const eagle = state.combat.animals[mount];
      if (holds?.kind === 'thing' && eagle) all[`held_${mount}`] = { item: holds.item, count: holds.count, x: eagle.x, z: eagle.z, fall: { vx: 0, vy: 0, vz: 0, top: eagle.y - TALONS.reach - 0.12, y: eagle.y - TALONS.reach - 0.12 } };
    }
    for (const [id, { pile, model }] of this.drawn) {
      const now = all[id];
      const same = now?.item === pile.item && now.count === pile.count && Math.hypot(now.x - pile.x, now.z - pile.z) < 3;
      if (same || notYet(state, id, now ? 'placed' : 'taken')) continue;
      model.removeFromParent();
      for (const mesh of model.children) (mesh as THREE.Mesh).geometry.dispose();
      this.drawn.delete(id);
    }
    for (const [id, pile] of Object.entries(all)) {
      let shown = this.drawn.get(id);
      if (!shown) {
        if (notYet(state, id, 'placed')) continue;
        shown = { pile: { ...pile }, model: pileModel(pile, this.materials) };
        shown.model.rotation.y = (pile.x * 7 + pile.z * 3) % 6.283;
        this.scene.add(shown.model);
        this.drawn.set(id, shown);
      }
      Object.assign(shown.pile, { x: pile.x, z: pile.z });
      shown.model.position.set(pile.x, pile.fall?.y ?? restsAt(state, pile), pile.z);
      // It turns over on the way down.
      const over = pile.fall ? (pile.fall.top - pile.fall.y) * 0.35 : 0;
      shown.model.rotation.x = over * Math.min(1, pile.fall ? (pile.fall.y - restsAt(state, pile)) / 2 : 0);
      shown.model.visible = Math.hypot(pile.x - eye.x, pile.z - eye.z) < FAR;
    }
  }
}
