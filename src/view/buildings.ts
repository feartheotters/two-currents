/* ================================================================== */
/*  Settlements: puts the houses, decks, palisade, carved posts,       */
/*  seats, hammocks, fires and canoes in the world from the sim's      */
/*  layout, and draws the clue objects left on posts and doorframes.   */
/*  Shapes come from houses.ts, decks.ts, props.ts, fires.ts and       */
/*  canoe.ts. Houses use THREE.LOD; repeated things are instanced.     */
/* ================================================================== */

import * as THREE from 'three';
import { CLUE_TYPES } from '../data/clues';
import { BLUFF, PORT } from '../data/places';
import { buildingAt, findBuilding, findObject, getLayout, toWorld, type BuildingDef } from '../sim/layout';
import { getSeats } from '../sim/repose';
import { standingHeight } from '../sim/state';
import { groundHeight } from '../sim/terrain';
import type { Clue, GameState } from '../sim/types';
import type { Assets } from './assets';
import { buildBoulders } from './boulders';
import { buildCanoes, type Canoes } from './canoe';
import { buildDecks } from './decks';
import { Floats, floatTag } from './afloat';
import { getFloating } from '../sim/afloat';
import { buildFires, patch, type Fires } from './fires';
import { buildDecor } from './furnish';
import { Pieces } from './pieces';
import { notYet } from '../sim/handling';
import { Batch, Surface3, chance, instanced, lashing, log, mergeIndexed, placement, rgb, tint, tube, turned, v3, type Rgb } from './geo';
import { HOUSE_BEAMS, MALOCA_BEAMS, kitFor, type HouseKit } from './houses';
import { createMaterials, type Materials, type Stuff } from './materials';
import type { Quality } from './quality';
import { HAMMOCK_HALF, hammockSag } from './reposePose';
import { settle } from './thrift';
import { underRoof } from './roofShape';
import { byZone, Zones } from './zones';

/** Full detail up to here, then leaves and walls only, then a plain shape. */
const LOD_MIDDLE = 24;
const LOD_FAR = 95;

export interface Settlements {
  /** True while the camera is under a roof. */
  readonly indoors: boolean;
  update(state: GameState, camera: THREE.Camera, time: number): void;
  /** A camp fire for a staged scene. */
  camp: Fires['camp'];
  fires: Fires;
  /** One canoe as it is drawn, for whoever sits in it. */
  boat: Canoes['get'];
  /** The materials everything here is made of, for other things that stand in the world. */
  materials: Materials;
  /** The loose things in every pile, for hands to take. */
  pieces: Pieces;
  setQuality(quality: Quality): void;
}

/* ------------------------------ Houses ----------------------------- */

/** At most this much further for things inside houses and for the grain of things in the open, whatever the setting says of houses. */
const CLOSE = 1.25;

interface BuiltHouse {
  def: BuildingDef;
  skins: THREE.Mesh[];
  leaves: THREE.Object3D[];
}

function buildHouse(scene: THREE.Scene, b: BuildingDef, m: Materials, zones: Zones): BuiltHouse {
  const kit = kitFor(b, b.x > PORT.pierX ? 1 : -1);
  const built: BuiltHouse = { def: b, skins: [], leaves: [] };
  const lod = new THREE.LOD();
  for (const [batch, distance, solid] of [[kit.near, 0, true], [kit.middle, LOD_MIDDLE, true], [kit.far, LOD_FAR, false]] as const) {
    // The solid roof and the walls throw the shadow, so the leaves and the frame under them need not.
    const group = (batch as HouseKit['near']).build({ ...m, skin: m.thatch }, (stuff) => solid && (stuff === 'skin' || stuff === 'cane' || stuff === 'mat'));
    for (const child of group.children) if ((child as THREE.Mesh).material === m.fringe) built.leaves.push(child);
    const skin = group.getObjectByName('skin');
    if (skin) built.skins.push(skin as THREE.Mesh);
    lod.addLevel(group, distance);
  }
  lod.position.set(b.x, b.floorY, b.z);
  lod.rotation.y = -b.theta;
  scene.add(settle(zones.add(lod, [b])));
  return built;
}

/** Swept earth inside each maloca, spilling out through its doors, and a dark line where walls meet ground. */
function buildFloors(scene: THREE.Scene, m: Materials, zones: Zones): void {
  for (const houses of byZone(getLayout().buildings.filter(({ kind }) => kind === 'maloca'))) scene.add(settle(zones.add(floorsOf(houses, m), houses)));
}

function floorsOf(houses: readonly BuildingDef[], m: Materials): THREE.Group {
  const kit = new Batch<Stuff>();
  for (const b of houses) {
    // The ground is not quite level, so each patch is laid over it like cloth.
    const lay = (rx: number, rz: number, fade: number, strength: number, z: number, lift: number) => {
      const over = (x: number, dz: number) => {
        const at = toWorld(b, x, z + dz);
        return groundHeight(at.x, at.z) - b.floorY + lift;
      };
      kit.add('floor', patch(rx, rz, 1.5, fade, [0.72, 0.5, 0.38], strength, over).translate(0, 0, z).rotateY(-b.theta).translate(b.x, b.floorY, b.z));
    };
    lay(b.halfLength + 0.5, b.halfWidth + 0.5, 0.9, 1, 0, 0.02);
    for (const side of [-1, 1]) lay(1.7, 1.9, 0.35, 0.85, side * (b.halfWidth + 0.6), 0.022);
  }
  return kit.build(m, () => false);
}

/* ------------------------------- Posts ----------------------------- */

/** Sharpened stakes set close together, tied to two rails. The whole ring is one draw: a stake is 24 triangles, and skipping the far side saved less than its extra draws cost. */
function buildPalisade(scene: THREE.Scene, m: Materials): void {
  const posts = getLayout().palisade;
  // Each is turned its own way, so one shape is enough.
  const stake = mergeIndexed([log(v3(0, -0.4, 0), v3(0, 2.95, 0), 0.125, { sides: 6, taper: 0.88, seed: 1, color: '#c4b6a2', foot: 0.45 }), tint(new THREE.ConeGeometry(0.115, 0.42, 6).translate(0, 3.15, 0), '#d9b98c', 0.75)]);
  const stakes: THREE.Matrix4[] = [];
  const rails = new Batch<Stuff>();
  posts.forEach((p, i) => {
    const next = posts[i + 1];
    const joined = next !== undefined && Math.hypot(next.x - p.x, next.z - p.z) < 1.6;
    const between = joined ? 4 : 1;
    for (let k = 0; k < between; k += 1) {
      const t = k / between;
      const x = p.x + (joined ? (next.x - p.x) * t : 0);
      const z = p.z + (joined ? (next.z - p.z) * t : 0);
      const n = i * 4 + k;
      stakes.push(placement(x + (chance(n) - 0.5) * 0.05, groundHeight(x, z) - 0.15, z + (chance(n + 0.5) - 0.5) * 0.05, n * 1.7, 0.86 + chance(n * 1.3) * 0.2, (chance(n * 2) - 0.5) * 0.05, (chance(n * 3) - 0.5) * 0.05));
    }
    if (!joined) return;
    // Rails run along the inner face.
    const inward = (q: { x: number; z: number }, height: number) => {
      const d = Math.hypot(q.x - BLUFF.x, q.z - BLUFF.z);
      return v3(BLUFF.x + (q.x - BLUFF.x) * (1 - 0.16 / d), groundHeight(q.x, q.z) + height, BLUFF.z + (q.z - BLUFF.z) * (1 - 0.16 / d));
    };
    for (const height of [0.85, 2.05]) {
      rails.add('bark', log(inward(p, height), inward(next, height), 0.055, { sides: 5, seed: i, color: '#a08f7c' }));
      if (i % 3 === 0) rails.add('bark', tint(lashing(inward(p, height), v3(next.x - p.x, 0, next.z - p.z), 0.066, 0.12), '#8f7a56'));
    }
  });
  scene.add(settle(instanced(stake, m.bark, stakes)), settle(rails.build(m, () => false)));
}

/** Trail and town posts: a carved head, cut rings, and bands of red and black. */
function buildPosts(scene: THREE.Scene, m: Materials, zones: Zones): void {
  const outline: ReadonlyArray<readonly [number, number]> = [[0.13, -0.3], [0.135, 0.0], [0.122, 0.5], [0.118, 0.94], [0.095, 0.97], [0.095, 1.02], [0.12, 1.05], [0.118, 1.72], [0.092, 1.75], [0.092, 1.8], [0.125, 1.84], [0.15, 1.93], [0.15, 2.03], [0.115, 2.13], [0.05, 2.19], [0.0001, 2.2]];
  const post = turned(outline, 10);
  const uv = post.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * 0.8, uv.getY(i) * 1.7);
  tint(post, '#a98a66', 0.5);
  const position = post.attributes.position as THREE.BufferAttribute;
  const color = post.attributes.color as THREE.BufferAttribute;
  const [red, black]: [Rgb, Rgb] = [rgb('#9c3320'), rgb('#2a201a')];
  for (let i = 0; i < position.count; i += 1) {
    const y = position.getY(i);
    if (y > 0.95 && y < 1.04) color.setXYZ(i, ...black);
    else if (y > 1.74 && y < 1.82) color.setXYZ(i, ...red);
    else if (y > 1.9 && y < 2.06) color.setXYZ(i, ...red);
  }
  const anchors = getLayout().objects.filter((object) => object.type === 'post' || object.type === 'flood_marker');
  for (const near of byZone(anchors)) scene.add(zones.add(instanced(post, m.timber, near.map((object) => placement(object.x, standingHeight(object.x, object.z) - 0.05, object.z, object.x))), near));
  const marker = findObject('flood_marker');
  if (!marker) return;
  const kit = new Batch<Stuff>();
  for (let i = 0; i < 6; i += 1) kit.add('leaf', tint(new THREE.CylinderGeometry(0.133, 0.135, 0.075, 12, 1, true).translate(0, 0.25 + i * 0.12, 0), i % 2 ? '#e8dcc0' : '#a8301a'));
  const rings = kit.build(m);
  rings.position.set(marker.x, standingHeight(marker.x, marker.z), marker.z);
  scene.add(rings);
}

/* ------------------------------ Seats ------------------------------ */

/** A split log, flat side up, worn smooth. */
export function seatGeometry(): THREE.BufferGeometry {
  const half = new Surface3();
  const [bark, top] = [rgb('#8d7c69'), rgb('#c09a6e')];
  const sides = 8;
  const ends = [-0.65, 0.65];
  ends.forEach((x) => {
    for (let j = 0; j <= sides; j += 1) {
      const a = Math.PI + (j / sides) * Math.PI;
      const k = 0.6 + 0.4 * (1 + Math.sin(a));
      half.vertex(x, 0.17 + Math.sin(a) * 0.21, Math.cos(a) * 0.23, j / sides, x * 0.8, [bark[0] * k, bark[1] * k, bark[2] * k]);
    }
  });
  for (let j = 0; j < sides; j += 1) half.quad(j, sides + 1 + j, sides + 2 + j, j + 1);
  const lid = [[-0.65, -0.23], [-0.65, 0.23], [0.65, 0.23], [0.65, -0.23]].map(([x, z]) => half.vertex(x, 0.172 + (Math.abs(x) - 0.65) * 0.02, z, 0.3 + z * 0.8, x * 0.7, top));
  half.quad(lid[0], lid[1], lid[2], lid[3]);
  for (const x of ends) {
    const centre = half.vertex(x, 0.12, 0, 0.5, 0.5, rgb('#c8a67c'));
    const rim = Array.from({ length: sides + 1 }, (_, j) => {
      const a = Math.PI + (j / sides) * Math.PI;
      return half.vertex(x, 0.17 + Math.sin(a) * 0.21, Math.cos(a) * 0.23, 0.5 + Math.cos(a) * 0.1, 0.5 + Math.sin(a) * 0.1, rgb('#b08c62'));
    });
    for (let j = 0; j < sides; j += 1) half.indices.push(centre, x < 0 ? rim[j] : rim[j + 1], x < 0 ? rim[j + 1] : rim[j]);
    half.indices.push(centre, x < 0 ? rim[sides] : rim[0], x < 0 ? rim[0] : rim[sides]);
  }
  return half.build();
}

/** Where people sit by fires, at work and in council. */
function buildSeats(scene: THREE.Scene, m: Materials, floats: Floats, zones: Zones): void {
  const seats: Array<{ x: number; z: number; at: THREE.Matrix4 }> = [];
  const loose = new Batch<Stuff>();
  getSeats().forEach(({ x, z, yaw, log }, index) => {
    if (log === null) return;
    const at = placement(x, standingHeight(x, z) + 0.03, z, yaw, log);
    const one = getFloating().get(`seat_${index}`);
    if (!one) return void seats.push({ x, z, at });
    const tag = floatTag(one.ground, one.start, one.draught, one.toX, one.toZ, 0.7);
    loose.place(new Batch<Stuff>().add('timber', seatGeometry()), at, undefined, undefined, () => tag);
  });
  for (const near of byZone(seats)) scene.add(zones.add(instanced(seatGeometry(), m.timber, near.map(({ at }) => at)), near));
  if (loose.stuff().length === 0) return;
  const group = loose.build(m);
  scene.add(group);
  floats.register(group);
}

/* ----------------------------- Hammocks ---------------------------- */

const STRIPES = ['#e4d6b4', '#e4d6b4', '#93331f', '#e4d6b4', '#c9a25e', '#e4d6b4', '#3d2c22', '#e4d6b4', '#e4d6b4', '#93331f', '#e4d6b4', '#e4d6b4'] as const;
const DYED = ['#ffffff', '#f3cfa6', '#e8b49a', '#d9d6c0'] as const;

/** Woven cotton that sags between two rings, with a fringe down each side and cords up to the beams. */
function hammock(kit: Batch<Stuff>, seed: number, left: THREE.Vector3, right: THREE.Vector3): void {
  const surface = new Surface3();
  const along = 20;
  const across = 12;
  const half = HAMMOCK_HALF;
  const dye = rgb(DYED[seed % DYED.length]);
  const cloth = (i: number, j: number): THREE.Vector3 => {
    const t = i / along;
    const w = (j / across) * 2 - 1;
    const open = Math.pow(Math.sin(t * Math.PI), 0.7);
    const sag = hammockSag((t - 0.5) * half * 2);
    const chord = 0.03 + 0.4 * Math.sqrt(open);
    const side = w * chord * (1 - 0.1 * w * w);
    const lift = Math.pow(Math.abs(w), 1.8) * 0.38 * open;
    const wave = Math.sin(t * 17 + w * 4 + seed) * 0.012 * open + Math.sin(w * 13 + seed) * 0.012 * (1.1 - open);
    return v3((t - 0.5) * half * 2, sag + lift + wave, side + wave);
  };
  for (let i = 0; i <= along; i += 1) {
    for (let j = 0; j <= across; j += 1) {
      const p = cloth(i, j);
      const stripe = rgb(STRIPES[j % STRIPES.length]);
      const shade = 0.72 + 0.28 * Math.abs((j / across) * 2 - 1);
      surface.vertex(p.x, p.y, p.z, (i / along) * 3.2, (j / across) * 1.4, [stripe[0] * dye[0] * shade, stripe[1] * dye[1] * shade, stripe[2] * dye[2] * shade]);
    }
  }
  for (let i = 0; i < along; i += 1) for (let j = 0; j < across; j += 1) surface.quad(i * (across + 1) + j, i * (across + 1) + j + 1, (i + 1) * (across + 1) + j + 1, (i + 1) * (across + 1) + j);
  const pale = rgb('#d9c8a2');
  for (const j of [0, across]) {
    for (let k = 0; k < 54; k += 1) {
      const p = cloth(1.4 + (k / 53) * (along - 2.8), j);
      const out = j === 0 ? -1 : 1;
      const drop = 0.13 + chance(seed + k + j) * 0.05;
      const a = surface.vertex(p.x - 0.008, p.y, p.z, 0, 0, pale);
      const b = surface.vertex(p.x + 0.008, p.y, p.z, 0.05, 0, pale);
      const c = surface.vertex(p.x + (chance(k + seed) - 0.5) * 0.03, p.y - drop, p.z + out * 0.03, 0.02, 0.4, pale);
      surface.indices.push(a, b, c);
    }
  }
  kit.add('cloth', surface.build());
  for (const [end, anchor] of [[0, left], [along, right]] as const) {
    const ring = v3((end === 0 ? -1 : 1) * (half + 0.36), 1.42, 0);
    for (let j = 0; j <= across; j += 2) kit.add('rope', tube([cloth(end, j), ring], 0.005, { sides: 3, tile: 0.2, color: '#e0d0aa' }));
    kit.add('rope', tube([ring, anchor], 0.01, { sides: 5, tile: 0.25 }), lashing(anchor, v3(0, 0, 1), 0.085, 0.09));
  }
}

function buildHammocks(scene: THREE.Scene, m: Materials): void {
  const sites = new Map<string, Batch<Stuff>>();
  getLayout()
    .objects.filter((object) => object.type === 'hammock')
    .forEach((object, index) => {
      const b = findBuilding(object.tag);
      if (!b) return;
      // Along the house, from the hammock's middle to the nearest beam on each side.
      const c = Math.cos(b.theta);
      const s = Math.sin(b.theta);
      const lx = (object.x - b.x) * c + (object.z - b.z) * s;
      const lz = -(object.x - b.x) * s + (object.z - b.z) * c;
      const { xs, y } = b.kind === 'maloca' ? MALOCA_BEAMS : HOUSE_BEAMS;
      const before = [...xs].reverse().find((x) => x < lx - 1.2) ?? lx - 1.7;
      const after = xs.find((x) => x > lx + 1.2);
      // Past the last beam the cord goes to a rafter instead, which is lower.
      const far = after === undefined ? v3(1.72, b.kind === 'maloca' ? 2.25 : 1.9, 0) : v3(after - lx, y - 0.02, 0);
      const kit = new Batch<Stuff>();
      hammock(kit, index, v3(before - lx, y - 0.02, 0), far);
      const site = sites.get(b.id) ?? new Batch<Stuff>();
      sites.set(b.id, site.place(kit, placement(lx, 0, lz)));
    });
  sites.forEach((kit, id) => {
    const b = findBuilding(id);
    if (!b) return;
    const lod = new THREE.LOD();
    lod.addLevel(kit.build(m, () => false), 0);
    lod.addLevel(new THREE.Object3D(), 34);
    lod.userData.indoors = true;
    lod.position.set(b.x, b.floorY, b.z);
    lod.rotation.y = -b.theta;
    scene.add(settle(lod));
  });
}

/* ------------------------------- Clues ----------------------------- */

export const CLUE_GEOMETRY: Record<Clue['type'], THREE.BufferGeometry> = {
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
      // The newest one is still in someone's hand.
      if (mesh) mesh.visible = clue !== state.clues[state.clues.length - 1] || !notYet(state, clue.anchorId, 'placed');
      if (mesh) (mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = unread ? 0.55 + 0.35 * Math.sin(time * 3) : 0;
    }
  }
}

/* ------------------------------ Create ----------------------------- */

export function createSettlements(scene: THREE.Scene, assets: Assets): Settlements {
  const m = createMaterials(assets);
  const zones = new Zones();
  const houses = getLayout().buildings.map((b) => buildHouse(scene, b, m, zones));
  buildFloors(scene, m, zones);
  buildDecks(scene, m);
  buildPalisade(scene, m);
  buildPosts(scene, m, zones);
  buildBoulders(scene, m, zones);
  const floats = new Floats(scene);
  buildSeats(scene, m, floats, zones);
  buildHammocks(scene, m);
  const pieces = new Pieces();
  buildDecor(scene, m, pieces, floats);
  const fires = buildFires(scene, m, floats, assets.flames);
  const canoes = buildCanoes(scene, m);
  const clues = new ClueLayer(scene);
  /** Everything that loses detail with distance, and the distances for Low. */
  const fading: Array<{ lod: THREE.LOD; distances: number[] }> = [];
  scene.traverse((node) => {
    if (node instanceof THREE.LOD) fading.push({ lod: node, distances: node.levels.map((level) => level.distance) });
  });
  let indoors = false;
  return {
    get indoors() {
      return indoors;
    },
    camp: fires.camp,
    fires,
    boat: canoes.get,
    materials: m,
    pieces,
    setQuality({ houses: further }) {
      for (const { lod, distances } of fading) {
        // From outside, little shows of a room but what stands in the doorway, and the grain of a pot is soon lost. So High keeps those only a little longer.
        const close = Math.min(further, CLOSE);
        lod.levels.forEach((level, i) => (level.distance = distances[i] * (lod.userData.indoors || level.object.getObjectByName('distant') ? close : further)));
      }
    },
    update(state, camera, time) {
      const player = state.playerChar ? state.agents[state.playerChar] : null;
      const inside = player ? buildingAt(player.body.x, player.body.z, player.body.y) : null;
      // The camera normally stays under the roof with the player. If it cannot, the roof turns see-through.
      const eye = camera.position;
      zones.update(eye);
      const over = buildingAt(eye.x, eye.z);
      indoors = over !== null && underRoof(over, eye.x, eye.y, eye.z);
      const open = inside !== null && !(indoors && over === inside) && eye.y > inside.floorY + 2;
      for (const house of houses) {
        const ghost = open && house.def === inside;
        for (const skin of house.skins) skin.material = ghost ? m.thatchGhost : m.thatch;
        for (const leaves of house.leaves) leaves.visible = !ghost;
      }
      floats.update(state, eye, time);
      canoes.update(state, time);
      clues.update(state, time);
    },
  };
}
