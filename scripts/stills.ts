/* ================================================================== */
/*  Takes the pictures in src/assets/slots from the game itself.       */
/*  Run `npm run dev`, then open /scripts/stills.html?still=<slot id>  */
/*  in a window of the picture's shape. HANDOFF.md says how to save it.*/
/* ================================================================== */

import * as THREE from 'three';
import { ISLAND } from '../src/data/places';
import { newBoating } from '../src/sim/boating';
import type { Hold } from '../src/sim/scenes';
import { createInitialState, idleTask, standingHeight, startGame } from '../src/sim/state';
import { CHAR_IDS, type CharId } from '../src/sim/types';
import { createView } from '../src/view/engine';

type Spot = [x: number, y: number, z: number];

interface Still {
  hour: number;
  /** How high the river stands, in metres. */
  water: number;
  rain?: boolean;
  /** Where the camera is and what it looks at. Heights are above the ground there, or above the water where that is higher. */
  from: Spot;
  to: Spot;
  /** How much of the world it takes in from top to bottom, in degrees. */
  lens: number;
  cast?: Partial<Record<CharId, { x: number; z: number; yaw: number; hold?: Hold }>>;
  /** A canoe with one of them paddling and the other in the bow. */
  canoe?: { x: number; z: number; yaw: number; stern: CharId; bow: CharId };
  /** Half of the greenstone frog, set down on whatever stands here. */
  token?: { x: number; z: number };
}

const { x: IX, z: IZ } = ISLAND;
const HANDS: Hold = { gaze: 'partner', smile: 0.45, hands: { l: 'held', r: 'held' } };

const STILLS: Record<string, Still> = {
  portrait_yara: { hour: 16.4, water: 2.6, from: [-166.05, 1.52, 171.1], to: [-165.2, 1.44, 170.2], lens: 26, cast: { yara: { x: -165.2, z: 170.2, yaw: -0.65, hold: { smile: 0.35 } } } },
  portrait_kaue: { hour: 8.4, water: 2.6, from: [-148.9, 1.6, -151.15], to: [-149.78, 1.52, -152.02], lens: 27, cast: { kaue: { x: -149.8, z: -152, yaw: 0.9, hold: { smile: 0.3 } } } },
  scene_island: { hour: 16.4, water: 4.1, from: [IX - 46, 2.4, IZ + 52], to: [IX, 13, IZ], lens: 58 },
  scene_ending_a: { hour: 6.7, water: 4.4, from: [IX + 13.5, 1.5, IZ + 5.6], to: [IX + 9.93, 1.2, IZ + 2.55], lens: 32, cast: { yara: { x: IX + 9.75, z: IZ + 2.75, yaw: 2.4, hold: HANDS }, kaue: { x: IX + 10.12, z: IZ + 2.35, yaw: -0.75, hold: HANDS } } },
  scene_ending_b: { hour: 7.2, water: 4.6, rain: true, from: [IX + 59.5, 1.3, IZ + 38], to: [IX + 54, 0.7, IZ + 34], lens: 40, canoe: { x: IX + 54, z: IZ + 34, yaw: 2.2, stern: 'yara', bow: 'kaue' } },
  scene_ending_c: { hour: 6.9, water: 4.9, from: [IX + 8.95, 1.0, IZ + 2.95], to: [IX + 7.3, 0.6, IZ + 1.75], lens: 32, token: { x: IX + 7.5, z: IZ + 1.95 } },
};

const FAR = { x: 400, z: 400 };

/** The highest thing within a hand's width of a place. */
function topOf(scene: THREE.Scene, { x, z }: { x: number; z: number }): THREE.Vector3 {
  const things: THREE.Mesh[] = [];
  scene.traverse((thing) => {
    if (thing instanceof THREE.Mesh && thing.visible && !(thing instanceof THREE.InstancedMesh) && !(thing instanceof THREE.SkinnedMesh)) things.push(thing);
  });
  const ray = new THREE.Raycaster();
  const hits = Array.from({ length: 21 }, (_, i) => {
    ray.set(new THREE.Vector3(x, 12, z + (i - 10) * 0.015), new THREE.Vector3(0, -1, 0));
    return ray.intersectObjects(things, false)[0];
  });
  return hits.reduce((best, hit) => (hit && hit.point.y > best.y ? hit.point : best), new THREE.Vector3(x, 0, z));
}

async function take(still: Still, level: 'low' | 'high'): Promise<void> {
  const canvas = document.getElementById('still') as HTMLCanvasElement;
  const view = await createView(canvas, () => level);
  const state = startGame(createInitialState(7), 'yara', 7);
  state.clock.hours = 24 + still.hour;
  state.world.waterLevel = still.water;
  if (still.rain) state.flags.rain_until = 1e9;
  for (const agent of Object.values(state.agents)) Object.assign(agent.body, FAR);
  const holds: Record<CharId, Hold | null> = { yara: null, kaue: null };
  for (const id of CHAR_IDS) {
    const mark = still.cast?.[id];
    if (!mark) continue;
    const { x, z, yaw } = mark;
    Object.assign(state.agents[id].body, { x, z, yaw, y: standingHeight(x, z), mode: 'foot', grounded: true, canoeId: null });
    Object.assign(state.agents[id], { anim: 'idle', speech: null, task: idleTask(x, z) });
    holds[id] = mark.hold ?? null;
  }
  if (still.cast) view.characters.pose(holds);
  if (still.canoe) {
    const { x, z, yaw, stern, bow } = still.canoe;
    const [boatId, boat] = Object.entries(state.canoes)[0];
    Object.assign(boat, { x, z, yaw, riderId: stern });
    for (const [id, seat] of [[stern, 'stern'], [bow, 'bow']] as const) {
      Object.assign(state.agents[id].body, { x, z, yaw, y: still.water, mode: 'canoe', canoeId: boatId, boat: { ...newBoating(), seat, ...(seat === 'stern' && { stroke: 'drive', phase: 0.2 }) } });
      Object.assign(state.agents[id], { anim: 'paddle', speech: null });
    }
  }
  const above = ([x, y, z]: Spot) => new THREE.Vector3(x, Math.max(standingHeight(x, z), still.water) + y, z);
  const { camera } = view.rig;
  view.resize();
  camera.position.copy(above(still.from));
  camera.lookAt(above(still.to));
  camera.updateMatrixWorld();
  view.rig.focus.copy(above(still.to));
  view.cut();
  // Nothing can be found until the world has been drawn once.
  view.render(state, 0.1, 0);
  if (still.token) {
    const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.055, 0).scale(1.25, 0.6, 1), new THREE.MeshStandardMaterial({ color: '#10B981', roughness: 0.25 }));
    stone.position.copy(topOf(view.scene, still.token)).setY(topOf(view.scene, still.token).y + 0.025);
    stone.castShadow = true;
    view.scene.add(stone);
    stone.updateMatrixWorld();
  }
  // Rain takes a few seconds to come on, and eyes a moment to settle. Drawn small, that is quick.
  const settling = still.rain ? 40 : 12;
  view.setSharpness(0.1);
  for (let i = 1; i <= settling; i += 1) view.render(state, 0.1, i * 0.1);
  view.setSharpness(1);
  // Changing the size puts the lens back to the player's own.
  camera.fov = still.lens;
  camera.updateProjectionMatrix();
  for (let i = 1; i <= 3; i += 1) view.render(state, 0.02, settling * 0.1 + i * 0.02);
  document.title = 'ready';
}

const asked = new URLSearchParams(location.search);
const still = STILLS[asked.get('still') ?? ''];
if (still) take(still, asked.get('level') === 'low' ? 'low' : 'high').catch((error) => {
  document.title = `failed: ${String(error)}`;
});
else document.body.textContent = `Add ?still= and one of: ${Object.keys(STILLS).join(', ')}`;
