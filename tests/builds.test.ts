import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { featuresOf } from '../src/data/features';
import { LOVERS, RESIDENTS } from '../src/data/residents';
import { standingHeight } from '../src/sim/state';
import type { AnimKey } from '../src/sim/types';
import { createCharacter, initCharacterFactory, skinnedMeshes, type Character } from '../src/view/character';
import { CharacterLayer } from '../src/view/characters';
import { Batch } from '../src/view/geo';
import { BROWS } from '../src/view/hairStrands';
import { HairSway } from '../src/view/hairSway';
import { newWorld } from './helpers';
import { loadCharacterAssets } from './viewHelpers';

const PLACE = { x: -150, z: -160 };
const STEP = 1 / 60;

const bone = (character: Character, name: string) => character.root.getObjectByName(name) as THREE.Object3D;
const where = (character: Character, name: string) => bone(character, name).getWorldPosition(new THREE.Vector3());
const made = (id: string) => {
  const person = [...Object.values(LOVERS), ...RESIDENTS].find((one) => one.id === id);
  if (!person) throw new Error(id);
  return createCharacter(person.variant, { id, appearance: person.look });
};

beforeAll(async () => initCharacterFactory(await loadCharacterAssets()));

describe('builds', () => {
  it('differ between residents, and cost no mesh of their own', () => {
    const builds = RESIDENTS.map(({ id }) => featuresOf(id)).map(({ frame, weight }) => `${frame}:${weight}`);
    expect(new Set(builds).size).toBeGreaterThan(RESIDENTS.length / 2);
    const men = RESIDENTS.filter(({ variant }) => variant === 'masc').map(({ id }) => made(id));
    const bodies = new Set(men.map((man) => skinnedMeshes(man.root)[0].geometry.attributes.position));
    expect(bodies.size).toBe(1);
  });
});

describe('feet', () => {
  /** How far a knee is out to its own side of the line from hip to ankle, in metres. The body faces +z. */
  function bow(character: Character, side: 'l' | 'r'): number {
    const [hip, knee, ankle] = ['thigh', 'calf', 'foot'].map((name) => where(character, `${name}_${side}`));
    const line = ankle.sub(hip).normalize();
    const off = knee.sub(hip);
    return off.addScaledVector(line, -off.dot(line)).x * (side === 'l' ? 1 : -1);
  }

  /**
   * How fast the feet on the ground slide, in metres a second, how far apart they are at the end, and the farthest a knee
   * leaves its line.
   */
  function follow(anim: AnimKey, speed: number): { slide: number; apart: number; bowed: number } {
    const { state } = newWorld();
    const { yara } = state.agents;
    for (const agent of Object.values(state.agents)) Object.assign(agent.body, { x: 400, z: 400 });
    Object.assign(yara.body, { ...PLACE, y: standingHeight(PLACE.x, PLACE.z), yaw: 0, vx: 0, vz: speed, mode: 'foot' });
    yara.anim = anim;
    const layer = new CharacterLayer(new THREE.Scene());
    const camera = new THREE.PerspectiveCamera(50, 1.5, 0.1, 500);
    const slides: number[] = [];
    let last: THREE.Vector3[] | null = null;
    let bowed = 0;
    for (let i = 0; i < 150; i += 1) {
      yara.body.z += speed * STEP;
      yara.body.y = standingHeight(yara.body.x, yara.body.z);
      camera.position.set(yara.body.x + 4, yara.body.y + 1.5, yara.body.z + 3);
      camera.lookAt(yara.body.x, yara.body.y + 1, yara.body.z);
      camera.updateMatrixWorld(true);
      layer.update(state, camera, STEP);
      const character = layer.get('yara') as Character;
      character.root.updateMatrixWorld(true);
      const balls = ['ball_l', 'ball_r'].map((name) => where(character, name));
      if (last && i > 40) balls.forEach((ball, k) => {
        const before = (last as THREE.Vector3[])[k];
        if (ball.y - standingHeight(ball.x, ball.z) < 0.03) slides.push(Math.hypot(ball.x - before.x, ball.z - before.z) / STEP);
      });
      last = balls;
      if (i > 40) bowed = Math.max(bowed, Math.abs(bow(character, 'l')), Math.abs(bow(character, 'r')));
    }
    slides.sort((a, b) => a - b);
    const [left, right] = last as THREE.Vector3[];
    return { slide: slides[Math.floor(slides.length * 0.5)], apart: Math.hypot(left.x - right.x, left.z - right.z), bowed };
  }

  it('stay where they are put down while walking and running', () => {
    for (const [anim, speed] of [['walk', 1.65], ['run', 3.7]] as const) expect(follow(anim, speed).slide, anim).toBeLessThan(0.05);
  });

  it('swing under knees that point ahead, not out to the sides', () => {
    for (const [anim, speed] of [['walk', 1.65], ['run', 3.7], ['sprint', 5.6]] as const) expect(follow(anim, speed).bowed, anim).toBeLessThan(0.03);
  });

  it('leave the ground with the rest of a runner who jumps', () => {
    const { state } = newWorld();
    const { yara } = state.agents;
    for (const agent of Object.values(state.agents)) Object.assign(agent.body, { x: 400, z: 400 });
    Object.assign(yara.body, { ...PLACE, y: standingHeight(PLACE.x, PLACE.z), yaw: 0, vx: 0, vz: 3.7, mode: 'foot' });
    const layer = new CharacterLayer(new THREE.Scene());
    const camera = new THREE.PerspectiveCamera(50, 1.5, 0.1, 500);
    const low: number[] = [];
    for (let i = 0; i < 90; i += 1) {
      const air = Math.max(0, i - 79) * STEP;
      yara.anim = air > 0 ? 'jump' : 'run';
      yara.body.z += 3.7 * STEP;
      yara.body.y = standingHeight(yara.body.x, yara.body.z) + 4.5 * air - 5 * air * air;
      camera.position.set(yara.body.x + 4, yara.body.y + 1.5, yara.body.z + 3);
      camera.lookAt(yara.body.x, yara.body.y + 1, yara.body.z);
      camera.updateMatrixWorld(true);
      layer.update(state, camera, STEP);
      const character = layer.get('yara') as Character;
      character.root.updateMatrixWorld(true);
      if (air > 0) low.push(Math.min(where(character, 'ball_l').y, where(character, 'ball_r').y) - yara.body.y);
    }
    // Never left behind on the ground. The jump's own clip points the toes about 8 cm down.
    expect(Math.min(...low)).toBeGreaterThan(-0.1);
  });

  it('come together when someone stands', () => {
    const { slide, apart } = follow('idle', 0);
    expect(slide).toBeLessThan(0.05);
    expect(apart).toBeLessThan(0.36);
  });
});

describe('hair', () => {
  it('has a strand direction everywhere but in the brows and lashes', () => {
    const { geometry } = skinnedMeshes(made('yara').root).find((mesh) => mesh.geometry.attributes.strand) as THREE.SkinnedMesh;
    const { strand, uv } = geometry.attributes;
    for (let i = 0; i < strand.count; i += 1) {
      const length = Math.hypot(strand.getX(i), strand.getY(i), strand.getZ(i));
      // Shorter where the hair lies in the shade of other hair.
      if (uv.getY(i) >= BROWS) expect(length).toBeCloseTo(0, 3);
      else expect(length > 0.3 && length < 1.001, String(length)).toBe(true);
    }
  });

  it('trails behind someone who runs, and hangs straight again after', () => {
    const sway = new HairSway();
    for (let i = 0; i < 60; i += 1) sway.update(0, 4, 0, STEP);
    expect(sway.front).toBeLessThan(-0.05);
    for (let i = 0; i < 240; i += 1) sway.update(0, 0, 0, STEP);
    expect(Math.abs(sway.front)).toBeLessThan(0.015);
  });
});

describe('merged parts', () => {
  it('throw their shadows in one draw, and each still draws only itself', () => {
    const material = (alphaMap: THREE.Texture | null = null) => new THREE.MeshStandardMaterial({ alphaMap });
    const batch = new Batch<'wood' | 'clay' | 'net' | 'rope'>();
    for (const stuff of ['wood', 'clay', 'net', 'rope'] as const) batch.add(stuff, new THREE.BoxGeometry());
    const group = batch.build({ wood: material(), clay: material(), net: material(new THREE.Texture()), rope: material() }, (stuff) => stuff !== 'rope');
    const casters = group.children.filter((mesh) => mesh.castShadow) as THREE.Mesh[];
    // The net is cut out by its picture, so it keeps its own.
    expect(casters.map(({ name }) => name)).toEqual(['wood', 'net']);
    const [{ geometry }] = casters;
    expect(geometry.drawRange).toEqual({ start: 0, count: 36 });
    const call = casters[0].onBeforeShadow as unknown as () => void;
    call();
    expect(geometry.drawRange.count).toBe(Infinity);
    (casters[0].onAfterShadow as unknown as () => void)();
    expect(geometry.drawRange).toEqual({ start: 0, count: 36 });
    expect((group.getObjectByName('clay') as THREE.Mesh).geometry.drawRange).toEqual({ start: 36, count: 36 });
  });
});

describe('hair in strips', () => {
  /** A person's hair up close: its corners as rows of numbers. */
  const hairOf = (id: string) => skinnedMeshes(made(id).root).map(({ geometry }) => geometry).filter(({ attributes }) => attributes.strand).sort((a, b) => b.attributes.position.count - a.attributes.position.count)[0];

  it('is laid over the head in strips that stay on it, off the face and in one mesh', () => {
    const { position, uv, normal, skinWeight } = hairOf('yara').attributes;
    const body = skinnedMeshes(made('yara').root)[0].geometry.attributes.position;
    const tall = Array.from({ length: body.count }, (_, i) => body.getY(i)).reduce((a, b) => Math.max(a, b));
    let strips = 0;
    for (let i = 0; i < position.count; i += 1) {
      for (const value of [position.getX(i), position.getY(i), position.getZ(i), normal.getY(i)]) expect(Number.isFinite(value)).toBe(true);
      expect(skinWeight.getX(i) + skinWeight.getY(i) + skinWeight.getZ(i) + skinWeight.getW(i)).toBeCloseTo(1, 1);
      if (uv.getY(i) >= BROWS || uv.getX(i) < 0.15) continue;
      strips += 1;
      expect(position.getY(i)).toBeLessThan(tall + 0.03);
      expect(position.getY(i)).toBeGreaterThan(tall * 0.5);
      // Eyes, nose and mouth: the front of the face between the brows and the chin.
      const face = position.getZ(i) > 0.09 && Math.abs(position.getX(i)) < 0.045 && position.getY(i) < tall - 0.09 && position.getY(i) > tall - 0.24;
      expect(face, [position.getX(i), position.getY(i), position.getZ(i)].join()).toBe(false);
    }
    expect(strips).toBeGreaterThan(3000);
  });

  it('covers a short-haired head from the crown to the hem and leaves the face free', () => {
    const { position, uv } = hairOf('kaue').attributes;
    const body = skinnedMeshes(made('kaue').root)[0].geometry.attributes.position;
    const tall = Array.from({ length: body.count }, (_, i) => body.getY(i)).reduce((a, b) => Math.max(a, b));
    let [strips, low, high] = [0, Infinity, -Infinity];
    for (let i = 0; i < position.count; i += 1) {
      const y = position.getY(i);
      expect(Number.isFinite(position.getX(i) + y + position.getZ(i))).toBe(true);
      // The short strips are in the corner of the sheet between the long ones and the shell's own picture.
      if (uv.getX(i) > 0.115 || uv.getY(i) < 0.4 || uv.getY(i) > 0.49) continue;
      strips += 1;
      [low, high] = [Math.min(low, y), Math.max(high, y)];
      expect(position.getZ(i) > 0.09 && Math.abs(position.getX(i)) < 0.045 && y < tall - 0.11, [position.getX(i), y, position.getZ(i)].join()).toBe(false);
    }
    expect(strips).toBeGreaterThan(1500);
    expect(high).toBeGreaterThan(tall - 0.01);
    expect(low).toBeLessThan(tall - 0.16);
  });

  it('stays within its share of a person', () => {
    for (const id of ['yara', 'kaue']) expect((hairOf(id).index?.count ?? 0) / 3, id).toBeLessThan(11000);
  });
});
