import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { hullGeometry } from '../src/view/canoe';
import { createSettlements, seatGeometry } from '../src/view/buildings';
import { chance } from '../src/view/geo';
import { propKit, stone } from '../src/view/props';
import { SHELTER } from '../src/view/finds';
import { MALOCA_POSTS, kitFor } from '../src/view/houses';
import { CameraRig } from '../src/view/cameraRig';
import { headroom, inDoorway, roofHeight, toLocal, underRoof } from '../src/view/roofShape';
import { CAMERA } from '../src/data/rules';
import { buildingAt, getLayout, toWorld } from '../src/sim/layout';
import type { DecorKind } from '../src/sim/decor';
import { findPath } from '../src/sim/nav';
import { createInitialState } from '../src/sim/state';
import { blankSurfaces } from './viewHelpers';
import type { Assets } from '../src/view/assets';

const SOLID = new Set(['timber', 'bark', 'rock', 'rope']);

/** Merged parts share a buffer. Each draws its own stretch of it, and one of them draws it all into the shadow. */
function triangles(mesh: THREE.Mesh, shadow = false): number {
  const { index, attributes, drawRange } = mesh.geometry;
  const all = index ? index.count : attributes.position.count;
  // Just before its shadow is drawn, a mesh may choose another stretch of its buffer.
  const args = [] as unknown as Parameters<typeof mesh.onBeforeShadow>;
  if (shadow) mesh.onBeforeShadow(...args);
  const drawn = Math.min(all, drawRange.count);
  if (shadow) mesh.onAfterShadow(...args);
  return (drawn / 3) * ((mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh).count : 1);
}

/** Share of triangles whose corners run the wrong way round for their normals. Those are invisible on one-sided materials. */
function insideOut(geometry: THREE.BufferGeometry): number {
  const [p, n, index] = [geometry.attributes.position, geometry.attributes.normal, geometry.index];
  const corner = (k: number) => (index ? index.getX(k) : k);
  const [a, b, c, na] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let wrong = 0;
  let all = 0;
  for (let k = 0; k < (index ? index.count : p.count); k += 3) {
    a.fromBufferAttribute(p, corner(k));
    b.fromBufferAttribute(p, corner(k + 1)).sub(a);
    c.fromBufferAttribute(p, corner(k + 2)).sub(a);
    b.cross(c);
    if (b.lengthSq() < 1e-14) continue;
    all += 1;
    if (b.dot(na.fromBufferAttribute(n, corner(k))) < 0) wrong += 1;
  }
  return wrong / Math.max(1, all);
}

/** Looks at a thing from all round and returns the share of looks that meet the back of a triangle first. */
function hiddenShare(geometry: THREE.BufferGeometry): number {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  geometry.computeBoundingBox();
  const box = geometry.boundingBox as THREE.Box3;
  const size = box.getSize(new THREE.Vector3());
  let hits = 0;
  let backs = 0;
  for (let i = 0; i < 400; i += 1) {
    const aim = new THREE.Vector3(box.min.x + size.x * chance(i), box.min.y + size.y * chance(i + 0.3), box.min.z + size.z * chance(i + 0.6));
    const from = new THREE.Vector3().setFromSphericalCoords(6, Math.acos(1 - 1.7 * chance(i * 1.7)), chance(i * 2.9) * Math.PI * 2).add(aim);
    const direction = aim.clone().sub(from).normalize();
    const hit = new THREE.Raycaster(from, direction).intersectObject(mesh)[0];
    if (!hit?.face) continue;
    hits += 1;
    if (hit.face.normal.dot(direction) > 0) backs += 1;
  }
  return backs / Math.max(1, hits);
}

describe('settlement meshes', () => {
  const scene = new THREE.Scene();
  beforeAll(() => {
    createSettlements(scene, blankSurfaces() as unknown as Assets);
  });

  it('leaves room in the draw-call budget from the busiest spots', () => {
    const camera = new THREE.PerspectiveCamera(68, 0.55, 0.15, 900);
    const frustum = new THREE.Frustum();
    let most = { calls: 0, tris: 0 };
    for (const [x, y, z] of [[-150, 15.8, -160], [-137, 15.8, -196], [-165, 5.4, 190], [-158, 5.4, 179], [-165, 5.4, 228], [-160, 3.4, 134]]) {
      for (let turn = 0; turn < 8; turn += 1) {
        camera.position.set(x, y, z);
        camera.lookAt(x + Math.sin((turn / 8) * 6.283), y - 0.1, z + Math.cos((turn / 8) * 6.283));
        camera.updateMatrixWorld();
        scene.updateMatrixWorld();
        scene.traverse((node) => (node as THREE.LOD).isLOD && (node as THREE.LOD).update(camera));
        frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        const seen = { calls: 0, tris: 0 };
        scene.traverseVisible((node) => {
          const mesh = node as THREE.Mesh;
          if (!mesh.isMesh) return;
          // Shadow casters behind the camera still cost a call each.
          const seenHere = !mesh.frustumCulled || frustum.intersectsObject(mesh);
          const shades = mesh.castShadow && mesh.getWorldPosition(new THREE.Vector3()).distanceTo(camera.position) < 80;
          seen.calls += Number(seenHere) + Number(shades);
          seen.tris += (seenHere ? triangles(mesh) : 0) + (shades ? triangles(mesh, true) : 0);
        });
        most = { calls: Math.max(most.calls, seen.calls), tris: Math.max(most.tris, seen.tris) };
      }
    }
    // The world's limit is 400. People, trees, water and sky need about 120 of them.
    expect(most.calls, JSON.stringify(most)).toBeLessThanOrEqual(240);
    // A site that is one mesh from far off is drawn whole when any of it is in view: 5,000 triangles more, for 21 draws less.
    expect(most.tris, JSON.stringify(most)).toBeLessThanOrEqual(265000);
  });

  it('lays the shelter roof over its posts and rafters, thatched on top', () => {
    const [posts, rafters, roof] = SHELTER.map((parts) => (stuffs: string[]) => parts.filter(([stuff]) => stuffs.includes(stuff)).map(([, geometry]) => new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))));
    const skin = roof(['thatch']);
    const leaves = roof(['fringe']);
    const over = (x: number, z: number, meshes: THREE.Mesh[]) => new THREE.Raycaster(new THREE.Vector3(x, 5, z), new THREE.Vector3(0, -1, 0)).intersectObjects(meshes)[0]?.point.y ?? -Infinity;
    for (const x of [-1.3, -0.84, 0, 0.84, 1.3]) {
      for (const z of [-1.1, -0.95, -0.5, 0, 0.5, 0.95, 1.1]) {
        const top = over(x, z, skin);
        expect(top, `frame through the roof at ${x}, ${z}`).toBeGreaterThan(over(x, z, [...posts(['timber']), ...rafters(['timber', 'rope'])]));
        expect(over(x, z, leaves), `bare roof at ${x}, ${z}`).toBeGreaterThan(top);
      }
    }
    // The open side is the high one.
    expect(over(0, 1.1, skin)).toBeGreaterThan(over(0, -1.1, skin) + 0.6);
  });

  it('turns no solid part inside out', () => {
    const bad: string[] = [];
    scene.traverse((node) => {
      const mesh = node as THREE.Mesh;
      const material = mesh.material as THREE.MeshStandardMaterial | undefined;
      if (!mesh.isMesh || !material || material.side !== THREE.FrontSide || !mesh.geometry.attributes.normal) return;
      const share = insideOut(mesh.geometry);
      if (share > 0.02) bad.push(`${mesh.parent?.type}:${mesh.id} ${(share * 100).toFixed(0)}% of ${triangles(mesh)} ${JSON.stringify(mesh.geometry.boundingBox ?? (mesh.geometry.computeBoundingBox(), mesh.geometry.boundingBox))}`);
    });
    expect(bad).toEqual([]);
  });

  it('shows the outside of every solid thing from every side', () => {
    const kinds: DecorKind[] = ['stool', 'mortar', 'stock_canoe', 'firewood', 'platform', 'paddles', 'bow', 'cook_set', 'loom', 'herb_rack', 'net_frame', 'basket_roots', 'kiln'];
    const things: Array<[string, THREE.BufferGeometry]> = [['hull', hullGeometry('#ffffff')], ['seat', seatGeometry()], ['stone', stone(3, 0.2)]];
    for (const kind of kinds) {
      const kit = propKit(kind, 0);
      for (const stuff of kit?.stuff() ?? []) {
        // Lashings are open sleeves round a pole, so their ends do not count.
      if (kit && stuff !== 'rope' && SOLID.has(stuff)) things.push([`${kind} ${stuff}`, kit.merged(stuff)]);
      }
    }
    expect(things.map(([name, geometry]) => [name, hiddenShare(geometry)]).filter(([, share]) => (share as number) > 0.03)).toEqual([]);
  });
});

describe('the camera indoors', () => {
  it('stays under the roof and the beams, whichever way you look', () => {
    for (const kind of ['maloca', 'stilt_house']) {
      const b = getLayout().buildings.find((entry) => entry.kind === kind);
      if (!b) throw new Error(kind);
      for (const [lx, lz] of [[0, 0], [1.5, 1], [-1.6, -0.8], [0.4, 1.8]]) {
        const at = toWorld(b, lx, lz);
        for (let turn = 0; turn < 16; turn += 1) {
          const rig = new CameraRig(0.5);
          for (let frame = 0; frame < 90; frame += 1) rig.update(1 / 60, new THREE.Vector3(at.x, b.floorY, at.z), (turn / 16) * Math.PI * 2, CAMERA.pitch, CAMERA.distance, 0);
          const eye = rig.camera.position;
          const label = `${kind} ${lx},${lz} turn ${turn}`;
          expect(eye.y, label).toBeLessThanOrEqual(headroom(b) + 0.001);
          const home = buildingAt(eye.x, eye.z);
          // Either in the room and under the thatch, or looking in through the door.
          if (home === b) expect(underRoof(b, eye.x, eye.y, eye.z), label).toBe(true);
          else expect(Math.abs(toLocal(b, eye.x, eye.z).x), label).toBeLessThan(2.4);
        }
      }
    }
  });
});

describe('houses you can walk into', () => {
  const state = createInitialState(7);

  it('keeps every doorway, hearth and hammock reachable past the pots and posts', () => {
    const layout = getLayout();
    for (const door of layout.doors) {
      expect(layout.colliders.clearance((door.ax + door.bx) / 2, (door.az + door.bz) / 2), JSON.stringify(door)).toBeGreaterThan(0.6);
    }
    for (const object of layout.objects.filter((entry) => entry.tag.startsWith('maloca') || entry.tag.startsWith('stilt'))) {
      expect(layout.colliders.clearance(object.standX, object.standZ), object.id).toBeGreaterThan(0.35);
      const home = layout.buildings.find((b) => b.id === object.tag);
      const door = layout.doors.find((d) => home && Math.hypot(d.bx - home.x, d.bz - home.z) < 6);
      if (!home || !door) throw new Error(object.id);
      expect(findPath({ x: door.ax, z: door.az }, { x: object.standX, z: object.standZ }, { level: state.world.waterLevel }), object.id).not.toBeNull();
    }
  });

  it('puts a collider under every main post', () => {
    for (const b of getLayout().buildings.filter((entry) => entry.kind === 'maloca')) {
      for (const [x, z] of MALOCA_POSTS) {
        const at = toWorld(b, x, z);
        expect(getLayout().colliders.clearance(at.x, at.z)).toBeLessThan(0);
      }
    }
  });

  it('knows where the roof is', () => {
    const [maloca, stilt] = ['maloca', 'stilt_house'].map((kind) => getLayout().buildings.find((b) => b.kind === kind));
    if (!maloca || !stilt) throw new Error('layout');
    for (const b of [maloca, stilt]) {
      const kit = kitFor(b, 1);
      const roof = new THREE.Mesh(kit.skin, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      for (const [x, z] of [[0, 0.4], [1.8, 1.1], [-2.4, -1.6], [2.9, 2.1]]) {
        const hit = new THREE.Raycaster(new THREE.Vector3(x, 0, z), new THREE.Vector3(0, 1, 0)).intersectObject(roof)[0];
        expect(Math.abs((hit?.point.y ?? 0) - roofHeight(b, x, z)), `${b.kind} ${x} ${z}`).toBeLessThan(0.2);
      }
      const middle = toWorld(b, 1, 0);
      expect(underRoof(b, middle.x, b.floorY + 1.6, middle.z)).toBe(true);
      expect(underRoof(b, middle.x, b.floorY + 9, middle.z)).toBe(false);
      const local = toLocal(b, middle.x, middle.z);
      expect(local.x).toBeCloseTo(1);
      const sill = toWorld(b, 0, b.halfWidth + 0.3);
      expect(inDoorway(b, sill.x, b.floorY + 1.4, sill.z)).toBe(true);
      expect(inDoorway(b, sill.x, b.floorY + 3, sill.z)).toBe(false);
    }
  });
});
