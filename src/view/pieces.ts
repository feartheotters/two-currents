/* ================================================================== */
/*  Loose things in a pile: the top basket of a stack, a log, a club   */
/*  on the rack. Each is part of a bigger mesh, so it costs nothing to */
/*  draw, but its triangles can be taken out of that mesh and given    */
/*  to a hand. What you pick up is the very thing that was lying       */
/*  there, and the pile is one short afterwards.                       */
/* ================================================================== */

import * as THREE from 'three';
import { findItem, findTool } from '../data/items';
import type { GameState } from '../sim/types';
import type { PieceTag } from './geo';

/** Nobody sees a pile fill up again from farther off than this. */
const UNSEEN = 32;
/** Frames between looks at the state. Nothing here is in a hurry. */
const EVERY = 12;

interface Part {
  mesh: THREE.Mesh;
  start: number;
  count: number;
  /** The triangles, kept while they are out of the mesh. */
  kept: number[] | null;
}

export class Piece {
  readonly parts: Part[] = [];
  /** A hand has it, or has just had it. The state has no say until this is over. */
  claimed: 'waiting' | 'gone' | null = null;

  constructor(readonly tag: PieceTag) {}

  /** Which way its long side runs, in the world. The river may have turned it. */
  get axis(): THREE.Vector3 | null {
    const { axis, turned } = this.tag;
    return axis ? (turned ? axis.clone().applyQuaternion(turned) : axis.clone()) : null;
  }

  add(mesh: THREE.Mesh, start: number, count: number): void {
    this.parts.push({ mesh, start, count, kept: null });
  }

  /** Where it is now. */
  get box(): THREE.Box3 {
    const box = new THREE.Box3();
    const point = new THREE.Vector3();
    for (const { mesh, start, count, kept } of this.parts) {
      const position = mesh.geometry.attributes.position as THREE.BufferAttribute;
      const index = mesh.geometry.index as THREE.BufferAttribute;
      for (let i = 0; i < count; i += 1) box.expandByPoint(point.fromBufferAttribute(position, kept?.[i] ?? index.getX(start + i)).applyMatrix4(mesh.matrixWorld));
    }
    return box;
  }

  get centre(): THREE.Vector3 {
    return this.box.getCenter(new THREE.Vector3());
  }

  show(on: boolean): void {
    for (const part of this.parts) {
      if (on === (part.kept === null)) continue;
      const index = part.mesh.geometry.index as THREE.BufferAttribute;
      if (on) part.kept?.forEach((corner, i) => index.setX(part.start + i, corner));
      else {
        part.kept = Array.from({ length: part.count }, (_, i) => index.getX(part.start + i));
        // Three corners in one place draw nothing.
        for (let i = 0; i < part.count; i += 1) index.setX(part.start + i, part.kept[0]);
      }
      if (on) part.kept = null;
      index.addUpdateRange(part.start, part.count);
      index.needsUpdate = true;
    }
  }

  /** A copy to hold, with its middle at the origin and turned as it lay. */
  copy(): THREE.Group {
    const group = new THREE.Group();
    const middle = this.centre;
    const point = new THREE.Vector3();
    for (const { mesh, start, count, kept } of this.parts) {
      const from = mesh.geometry;
      const index = from.index as THREE.BufferAttribute;
      const corners = kept ?? Array.from({ length: count }, (_, i) => index.getX(start + i));
      const known = new Map<number, number>();
      const order = corners.map((corner) => known.get(corner) ?? (known.set(corner, known.size), known.size - 1));
      const geometry = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'uv', 'color']) {
        const source = from.attributes[name] as THREE.BufferAttribute;
        const values = new Float32Array(known.size * source.itemSize);
        known.forEach((to, corner) => {
          for (let k = 0; k < source.itemSize; k += 1) values[to * source.itemSize + k] = source.getComponent(corner, k);
        });
        geometry.setAttribute(name, new THREE.BufferAttribute(values, source.itemSize));
      }
      const position = geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < position.count; i += 1) {
        point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).sub(middle);
        position.setXYZ(i, point.x, point.y, point.z);
      }
      geometry.setIndex(order);
      const held = new THREE.Mesh(geometry, mesh.material);
      held.userData.cut = true;
      held.castShadow = true;
      held.receiveShadow = true;
      group.add(held);
    }
    return group;
  }
}

export class Pieces {
  private readonly piles = new Map<string, Piece[]>();
  private frame = 0;

  /** Finds the loose things in a group of merged meshes. Call once it is where it will stay. */
  register(root: THREE.Object3D): void {
    root.updateMatrixWorld(true);
    const known = new Map<number, Piece>();
    root.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const { tag, start, count } of (mesh.geometry.userData.pieces ?? []) as Array<{ tag: PieceTag; start: number; count: number }>) {
        if (!tag.owner) continue;
        // A thing of two materials is one piece. Its number says which parts belong together.
        const key = this.key(tag.owner, tag.n);
        let piece = known.get(key);
        if (!piece) {
          piece = new Piece(tag);
          known.set(key, piece);
          const pile = this.piles.get(tag.owner);
          if (pile) pile.push(piece);
          else this.piles.set(tag.owner, [piece]);
        }
        piece.add(mesh, start, count);
      }
    });
    this.frame = 0;
  }

  private readonly owners = new Map<string, number>();
  private key(owner: string, n: number): number {
    let base = this.owners.get(owner);
    if (base === undefined) this.owners.set(owner, (base = this.owners.size));
    return base * 100000 + n;
  }

  /** All of one kind of thing at an object, in the order they go. */
  of(owner: string, thing: string): Piece[] {
    return this.piles.get(owner)?.filter(({ tag }) => tag.thing === thing) ?? [];
  }

  /** The one a hand should go to: the one the state says has just gone, or the next in the pile. */
  next(state: GameState, owner: string, thing: string): Piece | null {
    const pile = this.of(owner, thing);
    const gone = state.flags[`took_${thing}_${owner}`] ?? 0;
    if (gone > 0) return pile[gone - 1] ?? null;
    return pile.find(({ claimed }) => claimed === null) ?? null;
  }

  /** What the state says about a thing nobody has in their hand. */
  private there(state: GameState, piece: Piece, order: number): boolean {
    const { owner = '', thing } = piece.tag;
    const { hours } = state.clock;
    if (thing === 'raw' || thing === 'dried') {
      const up = (state.flags[`drying_${owner}`] ?? 0) > 0;
      return up && (state.flags[`ready_dry_${owner}`] ?? 0) <= hours === (thing === 'dried');
    }
    // Tools, and the baskets of a stack, stay gone. The rest grows back.
    if (findTool(thing) || findItem(thing)?.kind === 'carrier') return order >= (state.flags[`took_${thing}_${owner}`] ?? 0);
    return order > 0 || (state.flags[`ready_${owner}`] ?? 0) <= hours;
  }

  /** Makes the piles show what has been taken from them and what has been put there. */
  update(state: GameState, eye: THREE.Vector3): void {
    if (this.frame++ % EVERY !== 0) return;
    for (const pile of this.piles.values()) {
      const order = new Map<string, number>();
      for (const piece of pile) {
        const { thing } = piece.tag;
        const place = order.get(thing) ?? 0;
        order.set(thing, place + 1);
        if (piece.claimed === 'gone' && eye.distanceTo(piece.box.min) > UNSEEN) piece.claimed = null;
        piece.show(piece.claimed ? piece.claimed === 'waiting' : this.there(state, piece, place));
      }
    }
  }
}
