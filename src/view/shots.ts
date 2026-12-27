/* Arrows and darts in the air, and the ones left standing where they struck. */

import * as THREE from 'three';
import { WEAPONS, type ShotKind } from '../data/weapons';
import type { GameState } from '../sim/types';
import { SHAFT_MATERIAL } from './fighting';
import { shaft } from './weaponModels';

const MOST = 40;
const AHEAD = new THREE.Vector3(0, 0, 1);

export class Shots {
  private readonly meshes = new Map<ShotKind, THREE.InstancedMesh>();
  private readonly matrix = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion();
  private readonly place = new THREE.Vector3();
  private readonly way = new THREE.Vector3();
  private readonly size = new THREE.Vector3(1, 1, 1);

  constructor(scene: THREE.Scene) {
    for (const { shot } of Object.values(WEAPONS)) {
      if (!shot) continue;
      const mesh = new THREE.InstancedMesh(shaft(shot.kind), SHAFT_MATERIAL, MOST);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.visible = false;
      mesh.name = `shots_${shot.kind}`;
      this.meshes.set(shot.kind, mesh);
      scene.add(mesh);
    }
  }

  update(state: GameState): void {
    for (const [kind, mesh] of this.meshes) {
      const shots = state.combat.shots.filter((shot) => shot.kind === kind).slice(-MOST);
      mesh.visible = shots.length > 0;
      mesh.count = shots.length;
      if (shots.length === 0) continue;
      shots.forEach((shot, i) => {
        this.way.set(shot.vx, shot.vy, shot.vz).normalize();
        // The point goes in a little way.
        this.place.set(shot.x, shot.y, shot.z).addScaledVector(this.way, shot.stuck ? 0.07 : 0);
        mesh.setMatrixAt(i, this.matrix.compose(this.place, this.turn.setFromUnitVectors(AHEAD, this.way), this.size));
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
