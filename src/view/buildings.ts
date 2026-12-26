/* ================================================================== */
/*  Settlement meshes, built from the sim's layout: malocas, stilt     */
/*  houses, decks, palisade, posts, hearths, hammocks, racks, canoes   */
/*  and the clue objects left on posts and doorframes.                 */
/*  Buildings use THREE.LOD; repeated props are instanced.             */
/* ================================================================== */

import * as THREE from 'three';
import { CLUE_TYPES } from '../data/clues';
import { BLUFF, PORT } from '../data/places';
import { buildingAt, findBuilding, findObject, getLayout, type BuildingDef } from '../sim/layout';
import { standingHeight } from '../sim/state';
import { groundHeight } from '../sim/terrain';
import type { Clue, GameState } from '../sim/types';
import { surfaceMaterial, type Assets } from './assets';
import { Surface3, instanced, merge, placement, pole, tint, v3 } from './geo';

const LOD_FAR = 95;

export interface Settlements {
  update(state: GameState, camera: THREE.Camera, daylight: number, time: number): void;
}

interface Materials {
  thatch: THREE.MeshStandardMaterial;
  thatchGhost: THREE.MeshStandardMaterial;
  wall: THREE.MeshStandardMaterial;
  bark: THREE.MeshStandardMaterial;
  planks: THREE.MeshStandardMaterial;
  earth: THREE.MeshStandardMaterial;
  plain: THREE.MeshStandardMaterial;
}

function createMaterials(assets: Assets): Materials {
  const thatch = surfaceMaterial(assets.surfaces.thatch, { vertexColors: true, side: THREE.DoubleSide });
  const thatchGhost = surfaceMaterial(assets.surfaces.thatch, { vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.22, depthWrite: false });
  const wall = surfaceMaterial(assets.surfaces.thatch, { vertexColors: true, side: THREE.DoubleSide, color: '#c8b48a' });
  return {
    thatch,
    thatchGhost,
    wall,
    // The bark scan is very dark; lift it so posts and frames read in shade.
    bark: surfaceMaterial(assets.surfaces.bark, { vertexColors: true, color: new THREE.Color(1.9, 1.8, 1.7) }),
    planks: surfaceMaterial(assets.surfaces.planks, { vertexColors: true }),
    earth: surfaceMaterial(assets.surfaces.earth, { vertexColors: true }),
    plain: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 }),
  };
}

/* ------------------------------ Maloca ----------------------------- */

const MALOCA_RIDGE = 6.4;
const EAVE = 1.3;
const DOOR_HEIGHT = 2.1;

/** Eave height round the oval: low thatch everywhere, lifted over the two doors. */
function eaveHeight(angle: number, halfLength: number): number {
  const along = Math.abs(Math.cos(angle)) * halfLength;
  const lift = 1 - THREE.MathUtils.smoothstep(along, 1.2, 2.6);
  return EAVE + (DOOR_HEIGHT - EAVE + 0.15) * lift;
}

/** Thatched roof: a skin lofted from the oval eave, through a bulged middle ring, to the ridge. */
function malocaRoof(b: BuildingDef, segments: number): THREE.BufferGeometry {
  const surface = new Surface3();
  const rings = 4;
  for (let s = 0; s <= segments; s += 1) {
    const angle = (s / segments) * Math.PI * 2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const eaveY = eaveHeight(angle, b.halfLength);
    for (let r = 0; r <= rings; r += 1) {
      const t = r / rings;
      const bulge = Math.sin(t * Math.PI) * 0.55;
      const radiusX = THREE.MathUtils.lerp(b.halfLength + 0.7, b.halfLength * 0.5, t) + bulge;
      const radiusZ = THREE.MathUtils.lerp(b.halfWidth + 0.7, 0.04, t) + bulge;
      const y = THREE.MathUtils.lerp(eaveY, MALOCA_RIDGE, Math.pow(t, 0.8));
      surface.vertex(cos * radiusX, y, sin * radiusZ, (s / segments) * 14, t * 3.2, 0.62 + 0.38 * t);
    }
  }
  for (let s = 0; s < segments; s += 1) {
    for (let r = 0; r < rings; r += 1) {
      const a = s * (rings + 1) + r;
      const b2 = (s + 1) * (rings + 1) + r;
      surface.quad(a, b2, b2 + 1, a + 1);
    }
  }
  return surface.build();
}

/** Low woven wall under the eave, open at the plaza door and the back door. */
function malocaWall(b: BuildingDef): THREE.BufferGeometry {
  const surface = new Surface3();
  const segments = 40;
  for (let s = 0; s < segments; s += 1) {
    const a0 = (s / segments) * Math.PI * 2;
    const a1 = ((s + 1) / segments) * Math.PI * 2;
    const mid = Math.cos((a0 + a1) / 2) * b.halfLength;
    if (Math.abs(mid) < 1.25) continue;
    const top0 = eaveHeight(a0, b.halfLength) + 0.1;
    const top1 = eaveHeight(a1, b.halfLength) + 0.1;
    const p0 = [Math.cos(a0) * b.halfLength, Math.sin(a0) * b.halfWidth];
    const p1 = [Math.cos(a1) * b.halfLength, Math.sin(a1) * b.halfWidth];
    const i0 = surface.vertex(p0[0], 0, p0[1], s * 0.6, 0, 0.55);
    const i1 = surface.vertex(p1[0], 0, p1[1], (s + 1) * 0.6, 0, 0.55);
    const i2 = surface.vertex(p1[0], top1, p1[1], (s + 1) * 0.6, 0.8, 0.9);
    const i3 = surface.vertex(p0[0], top0, p0[1], s * 0.6, 0.8, 0.9);
    surface.quad(i0, i1, i2, i3);
  }
  return surface.build();
}

function malocaFrame(b: BuildingDef): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const z = side * b.halfWidth;
    parts.push(pole(v3(-1.2, 0, z), v3(-1.2, DOOR_HEIGHT + 0.2, z), 0.11), pole(v3(1.2, 0, z), v3(1.2, DOOR_HEIGHT + 0.2, z), 0.11), pole(v3(-1.45, DOOR_HEIGHT + 0.1, z), v3(1.45, DOOR_HEIGHT + 0.1, z), 0.09));
  }
  for (const x of [-b.halfLength * 0.45, 0, b.halfLength * 0.45]) parts.push(pole(v3(x, 0, 0.6), v3(x, MALOCA_RIDGE - 0.15, 0), 0.17, 7, 0.8));
  parts.push(pole(v3(-b.halfLength * 0.5, MALOCA_RIDGE - 0.25, 0), v3(b.halfLength * 0.5, MALOCA_RIDGE - 0.25, 0), 0.1));
  return tint(merge(parts), '#ffffff', 0.7);
}

/* ---------------------------- Stilt house -------------------------- */

const HOUSE_WALL = 2.05;
const HOUSE_RIDGE = 3.7;

function houseRoof(b: BuildingDef): THREE.BufferGeometry {
  const surface = new Surface3();
  const l = b.halfLength + 0.6;
  const w = b.halfWidth + 0.7;
  for (const side of [-1, 1]) {
    const a = surface.vertex(-l, HOUSE_WALL - 0.25, side * w, 0, 0, 0.62);
    const b2 = surface.vertex(l, HOUSE_WALL - 0.25, side * w, 5, 0, 0.62);
    const c = surface.vertex(l, HOUSE_RIDGE, 0, 5, 2, 1);
    const d = surface.vertex(-l, HOUSE_RIDGE, 0, 0, 2, 1);
    surface.quad(a, b2, c, d);
  }
  for (const end of [-1, 1]) {
    const a = surface.vertex(end * b.halfLength, HOUSE_WALL, -b.halfWidth, 0, 0, 0.7);
    const b2 = surface.vertex(end * b.halfLength, HOUSE_WALL, b.halfWidth, 2, 0, 0.7);
    const c = surface.vertex(end * b.halfLength, HOUSE_RIDGE - 0.1, 0, 1, 1.2, 0.95);
    surface.indices.push(a, b2, c);
  }
  return surface.build();
}

/** Four woven walls, with a doorway cut in the wall that faces the pier. */
function houseWalls(b: BuildingDef, doorSide: number): THREE.BufferGeometry {
  const surface = new Surface3();
  const panel = (x0: number, z0: number, x1: number, z1: number) => {
    const length = Math.hypot(x1 - x0, z1 - z0);
    const i0 = surface.vertex(x0, 0, z0, 0, 0, 0.6);
    const i1 = surface.vertex(x1, 0, z1, length * 0.5, 0, 0.6);
    const i2 = surface.vertex(x1, HOUSE_WALL, z1, length * 0.5, 0.9, 0.95);
    const i3 = surface.vertex(x0, HOUSE_WALL, z0, 0, 0.9, 0.95);
    surface.quad(i0, i1, i2, i3);
  };
  const l = b.halfLength;
  const w = b.halfWidth;
  panel(-l, -doorSide * w, l, -doorSide * w);
  panel(-l, -w, -l, w);
  panel(l, -w, l, w);
  panel(-l, doorSide * w, -0.85, doorSide * w);
  panel(0.85, doorSide * w, l, doorSide * w);
  return surface.build();
}

/* ----------------------------- Buildings --------------------------- */

interface BuiltHouse {
  def: BuildingDef;
  roof: THREE.Mesh;
}

function placeBuilding(object: THREE.Object3D, b: BuildingDef): void {
  object.position.set(b.x, b.floorY, b.z);
  object.rotation.y = -b.theta;
}

function shadowed<T extends THREE.Mesh>(mesh: T): T {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function buildHouse(scene: THREE.Scene, b: BuildingDef, m: Materials): BuiltHouse {
  const isMaloca = b.kind === 'maloca';
  const roof = shadowed(new THREE.Mesh(isMaloca ? malocaRoof(b, 36) : houseRoof(b), m.thatch));
  const walls = shadowed(new THREE.Mesh(isMaloca ? malocaWall(b) : houseWalls(b, b.x > PORT.pierX ? 1 : -1), m.wall));
  const near = new THREE.Group().add(roof, walls);
  if (isMaloca) near.add(shadowed(new THREE.Mesh(malocaFrame(b), m.bark)));
  const far = new THREE.Group().add(new THREE.Mesh(isMaloca ? malocaRoof(b, 12) : houseRoof(b), m.thatch));
  const lod = new THREE.LOD();
  lod.addLevel(near, 0);
  lod.addLevel(far, LOD_FAR);
  placeBuilding(lod, b);
  scene.add(lod);
  return { def: b, roof };
}

/* ------------------------------- Decks ----------------------------- */

function buildDecks(scene: THREE.Scene, m: Materials): void {
  const slabs: THREE.BufferGeometry[] = [];
  const stilts: THREE.BufferGeometry[] = [];
  for (const deck of getLayout().decks) {
    const width = deck.x1 - deck.x0;
    const depth = deck.z1 - deck.z0;
    const slab = new THREE.BoxGeometry(width, 0.16, depth, 1, 1, 1);
    const uv = slab.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * (width / 2.2), uv.getY(i) * (depth / 2.2));
    const rise = deck.y1 - deck.y0;
    slab.rotateX(-Math.atan2(rise, depth));
    slab.translate((deck.x0 + deck.x1) / 2, (deck.y0 + deck.y1) / 2 - 0.08, (deck.z0 + deck.z1) / 2);
    slabs.push(tint(slab, '#ffffff'));
    for (let x = deck.x0 + 0.25; x <= deck.x1 - 0.2; x += Math.max(2.4, (width - 0.5) / Math.max(1, Math.round(width / 4)))) {
      for (let z = deck.z0 + 0.25; z <= deck.z1 - 0.2; z += Math.max(2.4, (depth - 0.5) / Math.max(1, Math.round(depth / 4)))) {
        const top = deck.y0 + (rise * (z - deck.z0)) / depth - 0.1;
        const ground = groundHeight(x, z) - 0.5;
        if (top - ground > 0.4) stilts.push(pole(v3(x, ground, z), v3(x, top, z), 0.13, 6, 0.85));
      }
    }
  }
  scene.add(shadowed(new THREE.Mesh(merge(slabs), m.planks)), shadowed(new THREE.Mesh(tint(merge(stilts), '#ffffff', 0.45), m.bark)));
}

/* ------------------------------- Props ----------------------------- */

function buildPalisade(scene: THREE.Scene, m: Materials): void {
  const post = merge([new THREE.CylinderGeometry(0.15, 0.19, 3.1, 6).translate(0, 1.55, 0), new THREE.ConeGeometry(0.15, 0.45, 6).translate(0, 3.3, 0)]);
  tint(post, '#ffffff', 0.55);
  const matrices = getLayout().palisade.map((p, i) => placement(p.x, groundHeight(p.x, p.z) - 0.2, p.z, i * 1.7, 0.9 + ((i * 37) % 10) * 0.022, Math.sin(i * 2.1) * 0.03, Math.cos(i * 1.3) * 0.03));
  scene.add(instanced(post, m.bark, matrices));
}

function buildPosts(scene: THREE.Scene, m: Materials): void {
  const post = merge([new THREE.CylinderGeometry(0.11, 0.14, 2.0, 7).translate(0, 1.0, 0), new THREE.SphereGeometry(0.16, 7, 5).translate(0, 2.05, 0)]);
  tint(post, '#ffffff', 0.6);
  const anchors = getLayout().objects.filter((object) => object.type === 'post' || object.type === 'flood_marker');
  scene.add(instanced(post, m.bark, anchors.map((object) => placement(object.x, standingHeight(object.x, object.z) - 0.1, object.z, object.x))));
  const marker = findObject('flood_marker');
  if (!marker) return;
  const bands: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i += 1) bands.push(tint(new THREE.TorusGeometry(0.14, 0.018, 4, 10).rotateX(Math.PI / 2).translate(0, 0.3 + i * 0.3, 0), i % 2 ? '#e8dcc0' : '#b23a1f'));
  const rings = new THREE.Mesh(merge(bands), m.plain);
  rings.position.set(marker.x, groundHeight(marker.x, marker.z), marker.z);
  scene.add(rings);
}

interface Fires {
  flames: THREE.InstancedMesh;
  light: THREE.PointLight;
  spots: THREE.Vector3[];
}

function buildHearths(scene: THREE.Scene, m: Materials): Fires {
  const hearths = getLayout().objects.filter((object) => object.type === 'hearth');
  const stone = tint(new THREE.DodecahedronGeometry(0.17, 0), '#8a8178', 0.7);
  const stones: THREE.Matrix4[] = [];
  const seats: THREE.Matrix4[] = [];
  const spots: THREE.Vector3[] = [];
  for (const hearth of hearths) {
    const y = standingHeight(hearth.x, hearth.z);
    spots.push(new THREE.Vector3(hearth.x, y + 0.25, hearth.z));
    for (let i = 0; i < 8; i += 1) stones.push(placement(hearth.x + Math.cos(i * 0.785) * 0.5, y + 0.05, hearth.z + Math.sin(i * 0.785) * 0.5, i, 0.8 + (i % 3) * 0.2));
    const seatYaw = Math.atan2(hearth.standX - hearth.x, hearth.standZ - hearth.z);
    seats.push(placement(hearth.standX, standingHeight(hearth.standX, hearth.standZ) + 0.2, hearth.standZ, seatYaw, 1));
  }
  for (const spot of getLayout().objects.filter((object) => object.type === 'workspot' && object.tag === 'sit')) {
    seats.push(placement(spot.standX, standingHeight(spot.standX, spot.standZ) + 0.2, spot.standZ, spot.x, 1));
  }
  const log = tint(new THREE.CylinderGeometry(0.22, 0.24, 1.3, 8).rotateZ(Math.PI / 2), '#ffffff', 0.7);
  scene.add(instanced(stone, m.plain, stones), instanced(log, m.bark, seats));
  const flame = new THREE.ConeGeometry(0.2, 0.55, 5).translate(0, 0.28, 0);
  const flames = new THREE.InstancedMesh(flame, new THREE.MeshBasicMaterial({ color: '#ff9a3c', transparent: true, opacity: 0.85 }), spots.length);
  flames.frustumCulled = false;
  const light = new THREE.PointLight('#ff9a4a', 0, 16, 1.6);
  scene.add(flames, light);
  return { flames, light, spots };
}

function updateFires(fires: Fires, camera: THREE.Camera, daylight: number, time: number): void {
  const matrix = new THREE.Matrix4();
  let nearest = fires.spots[0];
  fires.spots.forEach((spot, index) => {
    const flicker = 0.75 + 0.3 * Math.sin(time * 9 + index * 2.3) + 0.12 * Math.sin(time * 23 + index);
    matrix.compose(spot, new THREE.Quaternion(), new THREE.Vector3(0.9, flicker, 0.9));
    fires.flames.setMatrixAt(index, matrix);
    if (spot.distanceToSquared(camera.position) < nearest.distanceToSquared(camera.position)) nearest = spot;
  });
  fires.flames.instanceMatrix.needsUpdate = true;
  fires.light.position.copy(nearest).setY(nearest.y + 0.6);
  fires.light.intensity = (1 - daylight) * 26 * (0.9 + 0.1 * Math.sin(time * 11));
}

function buildHammocks(scene: THREE.Scene): void {
  const surface = new Surface3();
  const spans = 10;
  for (let i = 0; i <= spans; i += 1) {
    const t = i / spans;
    const x = (t - 0.5) * 2.3;
    const sag = 0.82 - Math.sin(t * Math.PI) * 0.34;
    const half = 0.12 + Math.sin(t * Math.PI) * 0.34;
    surface.vertex(x, sag + 0.1, -half, t * 2, 0, 0.8);
    surface.vertex(x, sag, 0, t * 2, 0.5, 0.65);
    surface.vertex(x, sag + 0.1, half, t * 2, 1, 0.8);
  }
  for (let i = 0; i < spans; i += 1) {
    const a = i * 3;
    surface.quad(a, a + 3, a + 4, a + 1);
    surface.quad(a + 1, a + 4, a + 5, a + 2);
  }
  const cloth = tint(surface.build(), '#c9b78f');
  const matrices = getLayout()
    .objects.filter((object) => object.type === 'hammock')
    .map((object) => placement(object.x, standingHeight(object.x, object.z), object.z, -(findBuilding(object.tag)?.theta ?? 0)));
  scene.add(instanced(cloth, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }), matrices));
}

function buildRacksAndProps(scene: THREE.Scene, m: Materials): void {
  const wood: THREE.BufferGeometry[] = [];
  const fish: THREE.BufferGeometry[] = [];
  for (const rack of getLayout().racks) {
    const at = (dx: number, dy: number, dz: number) => v3(rack.x + dx, rack.y + dy, rack.z + dz);
    for (const end of [-1.6, 1.6]) wood.push(pole(at(end, 0, -0.5), at(end, 2.1, 0), 0.05), pole(at(end, 0, 0.5), at(end, 2.1, 0), 0.05));
    for (const height of [2.05, 1.5]) wood.push(pole(at(-1.7, height, 0), at(1.7, height, 0), 0.04));
    for (let i = 0; i < 7; i += 1) {
      const body = new THREE.SphereGeometry(0.16, 7, 5).scale(0.35, 1.5, 1).translate(rack.x - 1.3 + i * 0.43, rack.y + 1.72 - (i % 2) * 0.5, rack.z);
      fish.push(tint(body, i % 3 ? '#c9a48f' : '#b8826c', 0.8));
    }
  }
  const kiln = findObject('work_kiln');
  if (kiln) {
    const dome = new THREE.SphereGeometry(1.15, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(kiln.x, groundHeight(kiln.x, kiln.z), kiln.z);
    scene.add(shadowed(new THREE.Mesh(tint(dome, '#d9b08f', 0.7), m.earth)));
  }
  for (const spot of getLayout().objects.filter((object) => object.type === 'workspot' && object.tag === 'work' && object.id !== 'work_kiln' && !object.id.startsWith('work_racks'))) {
    const y = standingHeight(spot.x, spot.z);
    wood.push(pole(v3(spot.x - 0.7, y, spot.z), v3(spot.x - 0.7, y + 1.5, spot.z), 0.05), pole(v3(spot.x + 0.7, y, spot.z), v3(spot.x + 0.7, y + 1.5, spot.z), 0.05), pole(v3(spot.x - 0.8, y + 1.4, spot.z), v3(spot.x + 0.8, y + 1.4, spot.z), 0.04), pole(v3(spot.x - 0.8, y + 0.7, spot.z), v3(spot.x + 0.8, y + 0.7, spot.z), 0.04));
  }
  // Council logs round the plaza fire.
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2 + 0.4;
    const x = BLUFF.x + Math.cos(angle) * 5.2;
    const z = BLUFF.z + Math.sin(angle) * 5.2;
    wood.push(new THREE.CylinderGeometry(0.2, 0.22, 2.2, 7).rotateZ(Math.PI / 2).rotateY(-angle + Math.PI / 2).translate(x, groundHeight(x, z) + 0.2, z));
  }
  scene.add(shadowed(new THREE.Mesh(tint(merge(wood), '#ffffff', 0.7), m.bark)), shadowed(new THREE.Mesh(merge(fish), m.plain)));
}

/* ------------------------------ Canoes ----------------------------- */

function canoeGeometry(): THREE.BufferGeometry {
  const surface = new Surface3();
  const stations = 14;
  const ribs = 8;
  for (let i = 0; i <= stations; i += 1) {
    const u = (i / stations) * 2 - 1;
    const beam = 0.4 * Math.pow(1 - Math.pow(Math.abs(u), 2.6), 0.6) + 0.02;
    const sheer = 0.34 + Math.pow(Math.abs(u), 3) * 0.22;
    for (let j = 0; j <= ribs; j += 1) {
      const a = (j / ribs) * Math.PI;
      surface.vertex(-Math.cos(a) * beam, sheer - Math.sin(a) * (sheer - 0.02) * (0.75 + 0.25 * (1 - Math.abs(u))), u * 2.7, i * 0.5, j / ribs, 0.55 + 0.45 * Math.abs(Math.cos(a)));
    }
  }
  for (let i = 0; i < stations; i += 1) {
    for (let j = 0; j < ribs; j += 1) {
      const a = i * (ribs + 1) + j;
      surface.quad(a, a + ribs + 1, a + ribs + 2, a + 1);
    }
  }
  return surface.build();
}

function buildCanoes(scene: THREE.Scene, m: Materials): Map<string, THREE.Mesh> {
  const geometry = canoeGeometry();
  const material = m.planks.clone();
  material.side = THREE.DoubleSide;
  material.color.set('#8a6a4a');
  const canoes = new Map<string, THREE.Mesh>();
  for (const def of getLayout().canoes) {
    const mesh = shadowed(new THREE.Mesh(geometry, material));
    scene.add(mesh);
    canoes.set(def.id, mesh);
  }
  return canoes;
}

function updateCanoes(canoes: Map<string, THREE.Mesh>, state: GameState, time: number): void {
  for (const [id, mesh] of canoes) {
    const canoe = state.canoes[id];
    if (!canoe) continue;
    const ground = groundHeight(canoe.x, canoe.z);
    const afloat = state.world.waterLevel - ground > 0.3;
    mesh.position.set(canoe.x, afloat ? state.world.waterLevel - 0.14 + Math.sin(time * 1.3 + canoe.x) * 0.025 : ground - 0.02, canoe.z);
    mesh.rotation.set(0, canoe.yaw, afloat ? Math.sin(time * 0.9 + canoe.z) * 0.03 : 0.22);
  }
}

/* ------------------------------- Clues ----------------------------- */

const CLUE_GEOMETRY: Record<Clue['type'], THREE.BufferGeometry> = {
  buriti_knot: new THREE.TorusKnotGeometry(0.075, 0.022, 48, 6, 2, 3),
  painted_potsherd: new THREE.CylinderGeometry(0.11, 0.11, 0.018, 7).rotateX(Math.PI / 2),
  bark_spiral: new THREE.TorusGeometry(0.09, 0.016, 5, 20, Math.PI * 3.4),
};

class ClueLayer {
  private readonly meshes = new Map<string, THREE.Mesh>();

  constructor(private readonly scene: THREE.Scene) {}

  private add(clue: Clue): void {
    const anchor = findObject(clue.anchorId);
    const type = CLUE_TYPES.find((entry) => entry.id === clue.type);
    if (!anchor || !type) return;
    const material = new THREE.MeshStandardMaterial({ color: type.color, roughness: 0.6, emissive: type.color, emissiveIntensity: 0 });
    const mesh = new THREE.Mesh(CLUE_GEOMETRY[clue.type], material);
    const toward = new THREE.Vector2(anchor.standX - anchor.x, anchor.standZ - anchor.z).normalize();
    const slot = clue.author === 'yara' ? 0.16 : -0.16;
    mesh.position.set(anchor.x + toward.x * 0.17, standingHeight(anchor.x, anchor.z) + anchor.lift + slot, anchor.z + toward.y * 0.17);
    mesh.rotation.y = Math.atan2(toward.x, toward.y);
    mesh.castShadow = true;
    this.scene.add(mesh);
    this.meshes.set(clue.id, mesh);
  }

  /** Adds new clues, drops removed ones, and makes unread signs glow so they can be found. */
  update(state: GameState, time: number): void {
    const live = new Set(state.clues.map((clue) => clue.id));
    for (const [id, mesh] of this.meshes) {
      if (live.has(id)) continue;
      mesh.removeFromParent();
      this.meshes.delete(id);
    }
    for (const clue of state.clues) {
      if (!this.meshes.has(clue.id)) this.add(clue);
      const mesh = this.meshes.get(clue.id);
      const unread = !clue.discovered && clue.author !== state.playerChar;
      if (mesh) (mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = unread ? 0.55 + 0.35 * Math.sin(time * 3) : 0;
    }
  }
}

/* ------------------------------ Create ----------------------------- */

export function createSettlements(scene: THREE.Scene, assets: Assets): Settlements {
  const m = createMaterials(assets);
  const houses = getLayout().buildings.map((b) => buildHouse(scene, b, m));
  buildDecks(scene, m);
  buildPalisade(scene, m);
  buildPosts(scene, m);
  buildHammocks(scene);
  buildRacksAndProps(scene, m);
  const fires = buildHearths(scene, m);
  const canoes = buildCanoes(scene, m);
  const clues = new ClueLayer(scene);
  return {
    update(state, camera, daylight, time) {
      const player = state.playerChar ? state.agents[state.playerChar] : null;
      const inside = player ? buildingAt(player.body.x, player.body.z) : null;
      for (const house of houses) house.roof.material = house.def === inside ? m.thatchGhost : m.thatch;
      updateFires(fires, camera, daylight, time);
      updateCanoes(canoes, state, time);
      clues.update(state, time);
    },
  };
}
