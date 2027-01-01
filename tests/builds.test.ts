import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { featuresOf } from '../src/data/features';
import { LOVERS, RESIDENTS } from '../src/data/residents';
import { standingHeight } from '../src/sim/state';
import type { AnimKey } from '../src/sim/types';
import { createCharacter, initCharacterFactory, skinnedMeshes, type Character, setFineHair } from '../src/view/character';
import { CharacterLayer } from '../src/view/characters';
import { Batch } from '../src/view/geo';
import { BROWS } from '../src/view/hairStrands';
import { GUIDES, LINKS } from '../src/view/hairFlow';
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

  /** Where every weight of someone's long hair is, seen from their own feet: to the left, up and ahead. */
  const hanging = (character: Character) => {
    let lag: Float32Array | null = null;
    let held: THREE.Vector4[] = [];
    let nature = new THREE.Vector2();
    let guides: { rest: Float32Array } | null = null;
    for (const { material, geometry } of skinnedMeshes(character.root)) {
      if (!geometry.userData.guides) continue;
      const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
      (material as THREE.Material).onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer);
      [lag, held, guides, nature] = [shader.uniforms.lag.value, shader.uniforms.held.value, geometry.userData.guides, shader.uniforms.nature.value];
    }
    if (!lag || !guides) throw new Error('no long hair');
    return { lag, held, guides, nature };
  };
  const tip = (lag: Float32Array, guide: number) => new THREE.Vector3().fromArray(lag, (guide * (LINKS + 1) + LINKS) * 3);
  const BACK = (GUIDES - 1) / 2;
  const standing = () => {
    const yara = made('yara');
    yara.update(STEP);
    for (let i = 0; i < 120; i += 1) yara.flowHair(STEP, -10);
    return yara;
  };

  it('hangs still on someone who stands, and lies on the body, not in it', () => {
    const yara = standing();
    const { lag, held, guides } = hanging(yara);
    const before = tip(lag, BACK);
    yara.flowHair(STEP, -10);
    expect(tip(lag, BACK).distanceTo(before)).toBeLessThan(0.004);
    const mesh = skinnedMeshes(yara.root).find(({ geometry }) => geometry.userData.guides) as THREE.SkinnedMesh;
    const head = mesh.skeleton.bones.findIndex(({ name }) => name === 'Head');
    const carried = new THREE.Matrix4().multiplyMatrices(mesh.skeleton.bones[head].matrixWorld, mesh.skeleton.boneInverses[head]).multiply(mesh.bindMatrix).premultiply(mesh.matrixWorld.clone().invert());
    const [at, near] = [new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < guides.rest.length; i += 3) {
      if ((i / 3) % (LINKS + 1) === 0) continue;
      at.fromArray(guides.rest, i).applyMatrix4(carried).add(near.fromArray(lag, i));
      for (let c = 0; c < held.length; c += 2) {
        const [a, b] = [held[c], held[c + 1]].map(({ x, y, z }) => new THREE.Vector3(x, y, z));
        new THREE.Line3(a, b).closestPointToPoint(at, true, near);
        expect(near.distanceTo(at), `guide ${Math.floor(i / 27)}, capsule ${c / 2}`).toBeGreaterThan(held[c].w * 0.97);
      }
    }
  });

  it('trails behind someone who runs, and comes back when they stop', () => {
    const yara = standing();
    const { lag } = hanging(yara);
    const before = tip(lag, BACK).z;
    for (let i = 0; i < 60; i += 1) {
      yara.root.position.z += 4 * STEP;
      yara.flowHair(STEP, -10);
    }
    expect(tip(lag, BACK).z).toBeLessThan(before - 0.05);
    for (let i = 0; i < 240; i += 1) yara.flowHair(STEP, -10);
    expect(Math.abs(tip(lag, BACK).z - before)).toBeLessThan(0.03);
  });

  it('comes after a head that turns, and never flies to pieces', () => {
    for (const dt of [1 / 144, 1 / 60, 1 / 20]) {
      const yara = standing();
      const { lag } = hanging(yara);
      let most = 0;
      for (let t = 0; t < 3; t += dt) {
        yara.root.rotation.y = Math.sin(t * 5) * 1.5;
        yara.root.position.x += Math.sin(t * 3) * 5 * dt;
        yara.flowHair(dt, -10);
        for (let g = 0; g < GUIDES; g += 1) most = Math.max(most, tip(lag, g).length());
      }
      expect(most).toBeGreaterThan(0.05);
      // No longer than twice the hair itself.
      expect(most).toBeLessThan(1.4);
    }
  });

  it('floats in water', () => {
    const yara = standing();
    const { lag } = hanging(yara);
    const before = tip(lag, BACK).y;
    for (let i = 0; i < 180; i += 1) yara.flowHair(STEP, 10);
    expect(tip(lag, BACK).y).toBeGreaterThan(before + 0.05);
  });

  it('gets wet in water, and dries slowly once out of it', () => {
    const yara = standing();
    const { nature } = hanging(yara);
    expect(nature.y).toBe(0);
    yara.flowHair(STEP, 10);
    expect(nature.y).toBe(1);
    for (let i = 0; i < 300; i += 1) yara.flowHair(STEP, -10);
    expect(nature.y).toBeGreaterThan(0.8);
    for (let i = 0; i < 180 / STEP; i += 1) yara.flowHair(STEP, -10);
    expect(nature.y).toBeLessThan(0.05);
  });

  it('waves more on some people than on others', () => {
    const waves = ['yara', 'kaya', 'potira', 'ubirata'].map((id) => hanging(made(id)).nature.x);
    expect(new Set(waves).size).toBe(4);
  });

  it('has fine strands that Low leaves out', () => {
    const { geometry } = skinnedMeshes(made('yara').root).find((mesh) => mesh.geometry.userData.guides) as THREE.SkinnedMesh;
    setFineHair(false);
    expect(geometry.drawRange.count).toBeLessThan((geometry.index as THREE.BufferAttribute).count * 0.9);
    setFineHair(true);
    expect(geometry.drawRange.count).toBe(Infinity);
    setFineHair(false);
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
    for (const id of ['yara', 'kaue']) {
      const { index, drawRange } = hairOf(id);
      const all = (index?.count ?? 0) / 3;
      expect(Math.min(all, drawRange.count / 3), `${id} on Low`).toBeLessThan(11000);
      expect(all, `${id} on High`).toBeLessThan(12500);
    }
  });
});
