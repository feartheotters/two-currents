import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { BODIES } from '../src/data/bodies';
import { type Features, featuresOf } from '../src/data/features';
import type { Variant } from '../src/sim/types';
import type { Assets } from '../src/view/assets';
import { buildTemplate } from '../src/view/character';
import { halfWay } from '../src/view/eyelids';
import { LASH, PER_LASH } from '../src/view/lashes';
import { loadCharacterAssets } from './viewHelpers';

const VARIANTS: Variant[] = ['masc', 'fem'];
const PEOPLE = [{ id: 'yara', variant: 'fem' }, { id: 'kaue', variant: 'masc' }, { id: 'jurema', variant: 'fem' }] as const;
let assets: Pick<Assets, 'bodies'>;

beforeAll(async () => {
  assets = await loadCharacterAssets();
});

const templateOf = (variant: Variant) => buildTemplate(assets.bodies[variant].scene, BODIES[variant].metrics, BODIES[variant].eyeLine);

/** A mesh with its lids this far shut, on someone's own face. */
function at(geometry: THREE.BufferGeometry, shut: number, face: Partial<Features> = {}): THREE.Vector3[] {
  const shape = (name: string) => geometry.morphAttributes.position!.find((each) => each.name === name) as THREE.BufferAttribute;
  const [blink, half] = [shape('blink'), shape('blinkHalf')];
  const one = new THREE.Vector3();
  const own = (['broad', 'narrow', 'old'] as const).map((name) => [shape(name), face[name] ?? 0] as const);
  return Array.from({ length: geometry.attributes.position.count }, (_, i) =>
    [...own, [blink, shut] as const, [half, halfWay(shut)] as const].reduce((sum, [moved, much]) => sum.addScaledVector(one.fromBufferAttribute(moved, i), much), new THREE.Vector3().fromBufferAttribute(geometry.attributes.position, i)),
  );
}

/** The share of the front of both eyes that can be seen from `around` degrees to the side, with the lids this far shut. */
function inSight(geometry: THREE.BufferGeometry, shut: number, around: number, face: Partial<Features> = {}, above = 0): number {
  const points = at(geometry, shut, face);
  const patch = geometry.attributes.lidPatch;
  const isEye = (i: number) => patch.getZ(i) < -0.5;
  const eye = points.filter((_, i) => isEye(i));
  const box = new THREE.Box3().setFromPoints(eye).expandByScalar(0.05);
  const index = geometry.index as THREE.BufferAttribute;
  const near: Array<{ corners: THREE.Vector3[]; eye: boolean }> = [];
  for (let t = 0; t < index.count; t += 3) {
    const ids = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
    if (ids.some((i) => box.containsPoint(points[i]))) near.push({ corners: ids.map((i) => points[i]), eye: isEye(ids[0]) });
  }
  const turn = THREE.MathUtils.degToRad(around);
  const toward = new THREE.Vector3(Math.sin(turn), above, Math.cos(turn)).normalize();
  const ray = new THREE.Ray();
  const hit = new THREE.Vector3();
  let [seen, tried] = [0, 0];
  for (const side of [1, -1]) {
    const own = eye.filter((p) => p.x * side > 0);
    const middle = new THREE.Box3().setFromPoints(own).getCenter(new THREE.Vector3());
    for (let x = -14; x <= 14; x += 2) {
      for (let y = -12; y <= 8; y += 1) {
        ray.set(new THREE.Vector3(middle.x, middle.y + y / 1000, middle.z).addScaledVector(new THREE.Vector3(toward.z, 0, -toward.x), x / 1000).addScaledVector(toward, 0.2), toward.clone().negate());
        let first = { far: Infinity, eye: false };
        for (const { corners: [a, b, c], eye: white } of near) {
          if (!ray.intersectTriangle(a, b, c, true, hit)) continue;
          const far = hit.distanceTo(ray.origin);
          if (far < first.far) first = { far, eye: white };
        }
        tried += 1;
        if (first.eye) seen += 1;
      }
    }
  }
  return seen / tried;
}

describe('eyelids', () => {
  it('cover the eye fully when shut, from the front and from both sides', () => {
    for (const variant of VARIANTS) {
      const { geometry } = templateOf(variant);
      expect(inSight(geometry, 0, 0), variant).toBeGreaterThan(0.18);
      for (const around of [0, 35, -35, 60, -60]) expect(inSight(geometry, 1, around), `${variant} from ${around}`).toBe(0);
      const half = inSight(geometry, 0.5, 0);
      expect(half).toBeGreaterThan(0.02);
      expect(half).toBeLessThan(inSight(geometry, 0, 0) * 0.75);
    }
  });

  it('cover it on faces of every shape', () => {
    for (const { id, variant } of PEOPLE) {
      const { geometry } = templateOf(variant);
      for (const around of [0, 60, -60]) for (const above of [-0.3, 0, 0.3]) expect.soft(inSight(geometry, 1, around, featuresOf(id), above), `${id} from ${around}, ${above}`).toBe(0);
    }
  });

  it('roll over the eyeball, neither through it nor well clear of it', () => {
    for (const variant of VARIANTS) {
      const { geometry } = templateOf(variant);
      const patch = geometry.attributes.lidPatch;
      const open = at(geometry, 0);
      const eyes = [1, -1].map((side) => open.filter((p, i) => patch.getZ(i) < -0.5 && p.x * side > 0));
      const middles = eyes.map((points) => new THREE.Box3().setFromPoints(points).getCenter(new THREE.Vector3()));
      const lid = open.flatMap((_, i) => (patch.getZ(i) > 0.9 ? [i] : []));
      expect(lid.length).toBeGreaterThan(40);
      for (const shut of [0.25, 0.5, 0.75, 1]) {
        const now = at(geometry, shut);
        for (const i of lid) {
          const k = open[i].x > 0 ? 0 : 1;
          const reach = (p: THREE.Vector3) => p.distanceTo(middles[k]);
          expect(Math.abs(reach(now[i]) - reach(open[i])), `${variant} ${shut}`).toBeLessThan(0.0025);
        }
      }
    }
  });
});

describe('lashes', () => {
  it('are single hairs that point up on an open eye and hang on a shut one', () => {
    for (const variant of VARIANTS) {
      for (const { near } of templateOf(variant).hair.values()) {
        const uv = near.attributes.uv;
        const first = Array.from({ length: uv.count }, (_, i) => i).find((i) => uv.getY(i) === LASH) as number;
        expect(uv.count - first).toBeGreaterThan(1200);
        const [open, shut] = [at(near, 0), at(near, 1)];
        // Root first, tip last.
        const rises = { open: 0, shut: 0, count: 0 };
        for (let i = first; i < uv.count; i += PER_LASH) {
          expect(open[i].distanceTo(open[i + PER_LASH - 1])).toBeLessThan(0.013);
          if (open[i].distanceTo(shut[i]) < 0.005) continue;
          rises.count += 1;
          rises.open += open[i + PER_LASH - 1].y - open[i].y;
          rises.shut += shut[i + PER_LASH - 1].y - shut[i].y;
        }
        expect(rises.count).toBeGreaterThan(80);
        expect(rises.open / rises.count).toBeGreaterThan(0.001);
        expect(rises.shut / rises.count).toBeLessThan(-0.001);
      }
    }
  });
});
