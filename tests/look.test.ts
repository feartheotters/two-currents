/* How people look: clothes that hang, bands that fit, and eyes that follow. */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { BODIES } from '../src/data/bodies';
import { GARMENTS, type GarmentDef } from '../src/data/garments';
import { LOVERS } from '../src/data/residents';
import type { LayerId, Variant } from '../src/sim/types';
import { createCharacter, initCharacterFactory } from '../src/view/character';
import { hangSkirt, outlineAt } from '../src/view/drape';
import { GazeMotion, TURNS, turnTo, watched } from '../src/view/gaze';
import { newWorld } from './helpers';
import { loadCharacterAssets } from './viewHelpers';

const VARIANTS: Variant[] = ['masc', 'fem'];
const BARE = { head: null, face: null, torso: null, legs: null, feet: null, adornment: null };
const LEADS = { masc: LOVERS.kaue, fem: LOVERS.yara };

beforeAll(async () => initCharacterFactory(await loadCharacterAssets()));

function wear(variant: Variant, garment: GarmentDef): THREE.Mesh[] {
  const look = LEADS[variant].look;
  return createCharacter(variant, { id: 'test', appearance: { ...look, scale: 1, layers: { ...BARE, [garment.layer]: garment.id } } }).garments.get(garment.layer as LayerId) as THREE.Mesh[];
}

describe('clothes', () => {
  it('stay light enough for a phone, and give every point a place on the cloth and a shade', () => {
    for (const variant of VARIANTS) {
      for (const garment of GARMENTS) {
        const meshes = wear(variant, garment);
        const triangles = meshes.reduce((sum, { geometry }) => sum + (geometry.index ?? geometry.attributes.position).count / 3, 0);
        expect(triangles, garment.id).toBeLessThan(6000);
        for (const { geometry } of meshes) {
          // A material that reads a colour the mesh does not have draws it black.
          for (const name of ['uv', 'color', 'normal']) expect(geometry.attributes[name]?.count, `${garment.id} ${name}`).toBe(geometry.attributes.position.count);
        }
      }
    }
  });

  it('hang in folds that are deepest at the hem, and wrap past a full turn', () => {
    const { corners, indices } = hangSkirt({ top: 1, length: 0.4, halfX: 0.18, halfZ: 0.13, centreZ: 0, flare: 1.3, fibre: false });
    const swing = (from: number, to: number) => {
      const out = corners.filter(({ t }) => t >= from && t <= to).map(({ x, z }) => Math.hypot(x / 0.18, z / 0.13));
      return Math.max(...out) - Math.min(...out);
    };
    expect(swing(1, 1)).toBeGreaterThan(swing(0, 0) * 3);
    expect(Math.max(...indices)).toBe(corners.length - 1);
    expect(corners.every(({ light }) => light > 0.3 && light <= 1)).toBe(true);
  });

  it('put a headband within a finger of the brow, not round it like a ring', () => {
    const band = GARMENTS.find(({ id }) => id === 'palm_fibre_band') as GarmentDef;
    for (const variant of VARIANTS) {
      const [mesh] = wear(variant, band);
      const { metrics } = BODIES[variant];
      const own = outlineAt(mesh.geometry, 0.001, 0, 40);
      const body = createCharacter(variant, { id: 'test', appearance: LEADS[variant].look }).root.getObjectsByProperty('isSkinnedMesh', true)[0] as THREE.SkinnedMesh;
      mesh.updateWorldMatrix(true, false);
      const { y, z } = new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld);
      const head = outlineAt(body.geometry, y, z, 40);
      const gaps = own.slice(0, 5).map((out, i) => (out ?? NaN) - (head[i] ?? NaN));
      gaps.forEach((gap) => {
        expect(gap / metrics.height, variant).toBeGreaterThan(0);
        // At the temples there is hair under it.
        expect(gap / metrics.height, variant).toBeLessThan(0.0125);
      });
    }
  });
});

describe('a stone on a cord', () => {
  it('goes all the way round the neck, on the skin, however the body moves', () => {
    const point = new THREE.Vector3();
    const normal = new THREE.Vector3();
    for (const { id, variant, look } of Object.values(LOVERS)) {
      const character = createCharacter(variant, { id, appearance: look });
      const [pendant] = character.garments.get('adornment') as THREE.SkinnedMesh[];
      const body = pendant.parent?.children.find((child) => (child as THREE.SkinnedMesh).geometry?.morphAttributes.position) as THREE.SkinnedMesh;
      const rest = body.geometry.attributes.position as THREE.BufferAttribute;
      const rests = Array.from({ length: rest.count }, (_, i) => i).filter((i) => rest.getY(i) > 1.42 && rest.getY(i) < 1.7 && Math.abs(rest.getX(i)) < 0.16);
      for (const [pose, turn] of [['idle', 0], ['idle', 0.4], ['idle', -0.4], ['sprint', 0], ['swim', 0], ['climb', 0]] as const) {
        character.setAnim(pose, 5);
        for (let i = 0; i < 6; i += 1) character.update(0.11);
        for (const name of ['neck_01', 'Head']) character.root.getObjectByName(name)?.rotateY(turn);
        character.root.updateMatrixWorld(true);
        const skin = rests.map((i) => {
          normal.fromBufferAttribute(body.geometry.attributes.normal as THREE.BufferAttribute, i);
          const at = body.getVertexPosition(i, new THREE.Vector3());
          const above = point.fromBufferAttribute(rest, i).addScaledVector(normal, 0.01);
          return { at, out: body.applyBoneTransform(i, above).clone().sub(body.applyBoneTransform(i, new THREE.Vector3().fromBufferAttribute(rest, i))).normalize() };
        });
        // The cord comes before the stone: rings of 5 points, as 56 segments of 5 sides of 2 triangles.
        const rings = Array.from({ length: 56 }, (_, ring) => {
          const middle = new THREE.Vector3();
          for (let k = 0; k < 30; k += 1) middle.add(pendant.getVertexPosition(ring * 30 + k, point));
          return middle.divideScalar(30);
        });
        rings.forEach((at, ring) => {
          const near = skin.reduce((best, next) => (next.at.distanceToSquared(at) < best.at.distanceToSquared(at) ? next : best));
          const off = at.clone().sub(near.at).dot(near.out);
          expect(off, `${id} ${pose} ${turn} at ${ring}`).toBeGreaterThan(-0.002);
          expect(off, `${id} ${pose} ${turn} at ${ring}`).toBeLessThan(0.012);
        });
      }
    }
  }, 30000);
});

describe('eyes', () => {
  const face = new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(3, 1.6, -2); // looks along +X, so their left is -Z

  it('turn toward a point, left and up counted as positive', () => {
    expect(turnTo(face, new THREE.Vector3(5, 1.6, -2)).side).toBeCloseTo(0);
    expect(turnTo(face, new THREE.Vector3(5, 1.6, -3)).side).toBeCloseTo(Math.atan2(1, 2));
    expect(turnTo(face, new THREE.Vector3(5, 2.6, -2)).up).toBeCloseTo(Math.atan2(1, 2));
  });

  it('rest on a face most of the time, glance away, and never roll too far', () => {
    const eyes = new GazeMotion('yara');
    let on = 0;
    for (let i = 0; i < 3000; i += 1) {
      const { side, up } = eyes.update({ side: 0.35, up: -0.05 }, 1 / 60);
      if (Math.abs(side - 0.35) < 0.06) on += 1;
      expect(Math.abs(side)).toBeLessThanOrEqual(TURNS.side);
      expect(Math.abs(up)).toBeLessThanOrEqual(TURNS.tall);
    }
    expect(on / 3000).toBeGreaterThan(0.6);
    expect(on / 3000).toBeLessThan(0.99);
  });

  it('wander when the other person is behind them', () => {
    const eyes = new GazeMotion('yara');
    const seen = Array.from({ length: 1200 }, () => eyes.update({ side: 2.5, up: 0 }, 1 / 60).side);
    expect(Math.min(...seen)).toBeLessThan(-0.05);
    expect(Math.max(...seen)).toBeGreaterThan(0.05);
  });

  it('go to whoever they are with, then to whoever is near', () => {
    const { state } = newWorld('yara');
    const { yara, kaue } = state.agents;
    const other = Object.values(state.agents).find(({ kind }) => kind === 'resident') as typeof yara;
    for (const agent of Object.values(state.agents)) agent.body.x = 5000 + agent.body.x;
    for (const [agent, x] of [[yara, 0], [kaue, 3], [other, 2]] as const) Object.assign(agent.body, { x, y: 0, z: 0 });
    yara.task.targetId = null;
    expect(watched(yara, state)).toBe(other.id);
    yara.task.targetId = 'kaue';
    expect(watched(yara, state)).toBe('kaue');
    kaue.body.x = other.body.x = 90;
    expect(watched(yara, state)).toBeNull();
  });
});
