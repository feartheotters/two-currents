/* Takes a picture of every item, tool and garment, from the very models the game uses. Run by scripts/drawIcons.mjs. */

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GARMENTS } from '../../src/data/garments';
import { ITEMS, TOOLS } from '../../src/data/items';
import { createInitialState } from '../../src/sim/state';
import { loadAssets } from '../../src/view/assets';
import { createCharacter, initCharacterFactory } from '../../src/view/character';
import { createMaterials } from '../../src/view/materials';
import { thingModel } from '../../src/view/things';

/** Drawn this large, then made small, which smooths every edge. */
const SIZE = 384;
/** A spear is a hair's width at the size of an icon. Long things are drawn thicker, until they are only this many times as long as wide. */
const LONGEST = 7;

/** The end that tells one long weapon from another: how much of it is shown, measured from the top. */
const HEAD: Record<string, number> = { club: 0.62, stone_axe: 0.55, spear: 0.7, spear_thrower: 0.4, paddle: 0.75 };
/** A small fish is drawn small, next to the big ones. */
const ROOM: Record<string, number> = { piaba: 1.5, grilled_piaba: 1.5, tucunare: 1.15, grilled_tucunare: 1.15 };

async function draw(): Promise<Record<string, string>> {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(SIZE, SIZE);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.75;
  const sun = new THREE.DirectionalLight('#fff1d8', 2.6);
  sun.position.set(-2, 4, 3);
  scene.add(sun);

  const assets = await loadAssets(4, null);
  const materials = createMaterials(assets);
  initCharacterFactory(assets);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 100);
  const pictures: Record<string, string> = {};

  let crop: { up: THREE.Vector3; half: number } | null = null;
  /** Fills the frame with what can be seen of an object. `from` is where the eye is. */
  const take = (id: string, object: THREE.Object3D, from: THREE.Vector3, room = 1.06): void => {
    scene.add(object);
    object.updateMatrixWorld(true);
    const box = new THREE.Box3();
    const point = new THREE.Vector3();
    camera.position.copy(from).normalize().multiplyScalar(10);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    object.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible) return;
      const { position } = mesh.geometry.attributes;
      for (let i = 0; i < position.count; i += 1) box.expandByPoint(mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse));
    });
    const middle = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    if (crop) middle.copy(crop.up).applyMatrix4(camera.matrixWorldInverse);
    const half = crop?.half ?? (Math.max(size.x, size.y) / 2) * room;
    Object.assign(camera, { left: middle.x - half, right: middle.x + half, top: middle.y + half, bottom: middle.y - half });
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    pictures[id] = renderer.domElement.toDataURL('image/png');
    object.removeFromParent();
  };

  for (const { id } of [...ITEMS, ...TOOLS]) {
    const model = thingModel(id, materials);
    if (!model) throw new Error(`No model of ${id}`);
    const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
    const [long, next] = (['x', 'y', 'z'] as const).map((axis) => ({ axis, length: size[axis] })).sort((a, b) => b.length - a.length);
    const holder = new THREE.Group().add(model);
    if (long.length / next.length > 2.2) {
      // Long things lie across the frame from corner to corner.
      const thicker = Math.max(1, long.length / next.length / (id === 'bow' ? 3 : LONGEST));
      for (const axis of ['x', 'y', 'z'] as const) if (axis !== long.axis) model.scale[axis] = thicker;
      const along = new THREE.Vector3();
      along[long.axis] = 1;
      holder.quaternion.setFromUnitVectors(along, new THREE.Vector3(1, 1, 0).normalize());
      const head = HEAD[id];
      if (head) {
        // Only the head end. What is past it is cut off by the frame.
        for (const axis of ['x', 'y', 'z'] as const) model.scale[axis] = axis === long.axis ? 1 : id.startsWith('spear') ? 2.2 : 1.35;
        const top = new THREE.Box3().setFromObject(model, true).max[long.axis] - (id === 'paddle' ? 0.02 : 0);
        crop = { up: along.clone().multiplyScalar(top - head / 2).applyQuaternion(holder.quaternion), half: head * 0.37 };
      }
      take(id, holder, new THREE.Vector3(0, 0.25, 1), ROOM[id]);
      crop = null;
    } else take(id, holder, new THREE.Vector3(0.35, 0.75, 1));
  }

  const { appearance } = createInitialState(1).agents.yara;
  for (const { id, layer, color } of GARMENTS) {
    if (id.endsWith('_paint')) {
      // Paint has no shape of its own. It is shown as it is kept, in a bowl.
      const bowl = thingModel('remedy', materials) as THREE.Group;
      bowl.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (mesh.isMesh && mesh.material === materials.leaf) mesh.material = new THREE.MeshStandardMaterial({ color, roughness: 0.5 });
      });
      take(id, bowl, new THREE.Vector3(0.35, 0.9, 1));
      continue;
    }
    const wearer = createCharacter('fem', { id: 'yara', appearance: { ...appearance, nudity: 'under', layers: { ...appearance.layers, head: null, torso: null, legs: null, feet: null, adornment: null } } });
    wearer.applyAppearance({ ...appearance, nudity: 'clad', layers: { head: null, torso: null, legs: null, feet: null, adornment: null, [layer]: id } as typeof appearance.layers });
    // One armband is enough.
    const pieces = [...wearer.garments.values()].flat();
    const worn = new Set<THREE.Object3D>(id === 'seed_armbands' ? pieces.slice(0, 1) : pieces);
    wearer.root.traverse((node) => {
      if ((node as THREE.Mesh).isMesh) node.visible = worn.has(node);
    });
    if (worn.size > 0) take(id, wearer.root, new THREE.Vector3(0.3, layer === 'feet' ? 1.2 : 0.35, 1));
    wearer.dispose();
  }
  return pictures;
}

declare global {
  interface Window {
    icons: Promise<Record<string, string>>;
  }
}
window.icons = draw();
