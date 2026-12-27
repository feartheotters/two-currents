/* ================================================================== */
/*  Keeps one character model in step with every agent in the sim:     */
/*  position, facing, animation, face and appearance. Models far from  */
/*  the camera or outside its view are hidden and animate less often.  */
/* ================================================================== */

import * as THREE from 'three';
import { appearanceKey } from '../sim/appearance';
import { horizontalSpeed } from '../sim/controller';
import { angleDelta } from '../sim/math';
import type { BodyMetrics } from '../data/bodies';
import type { AgentState, GameState, Variant } from '../sim/types';
import { createCharacter, type Character } from './character';
import { FaceMotion } from './faceMotion';

interface Avatar {
  character: Character;
  look: string;
  yaw: number;
  sinceUpdate: number;
  near: boolean;
  face: FaceMotion;
}

const SEATED_DROP: Partial<Record<AgentState['anim'], number>> = { paddle: 0.2 };
const FAR = 70;
/** People are drawn in full detail within this distance, the nearest few only. The rest are the crowd version. */
const NEAR = 15;
const MOST_NEAR = 5;
/** Someone already in full detail counts as this much closer, so nobody flickers at the edge. */
const STICKY = 1.5;

export class CharacterLayer {
  private readonly avatars = new Map<string, Avatar>();
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(), 1.6);
  /** How many character models were drawn last frame. */
  visibleCount = 0;

  private readonly metrics = new Map<Variant, BodyMetrics>();
  private fullDetail = true;

  constructor(private readonly scene: THREE.Scene) {}

  /** Tries out proportions on everyone with this body. Null goes back to data/bodies.ts. Not saved. */
  setMetrics(variant: Variant, metrics: BodyMetrics | null): void {
    if (metrics) this.metrics.set(variant, metrics);
    else this.metrics.delete(variant);
    for (const [id, avatar] of this.avatars) if (avatar.character.variant === variant) this.remove(id);
  }

  get isFullDetail(): boolean {
    return this.fullDetail;
  }

  /** Off: everyone is the crowd version, even up close. For comparing speed. Not saved. */
  setFullDetail(on: boolean): void {
    this.fullDetail = on;
  }

  /** The nearest few people, who get full detail this frame. */
  private nearest(state: GameState, camera: THREE.Camera): Set<string> {
    if (!this.fullDetail) return new Set();
    const point = new THREE.Vector3();
    const near: Array<{ id: string; distance: number }> = [];
    for (const { id, body } of Object.values(state.agents)) {
      const distance = camera.position.distanceTo(point.set(body.x, body.y + 0.9, body.z)) - (this.avatars.get(id)?.near ? STICKY : 0);
      if (distance < NEAR) near.push({ id, distance });
    }
    return new Set(near.sort((a, b) => a.distance - b.distance).slice(0, MOST_NEAR).map(({ id }) => id));
  }

  get(agentId: string): Character | undefined {
    return this.avatars.get(agentId)?.character;
  }

  private ensure(agent: AgentState): Avatar {
    let avatar = this.avatars.get(agent.id);
    if (!avatar) {
      const character = createCharacter(agent.variant, { id: agent.id, appearance: agent.appearance, metrics: this.metrics.get(agent.variant) });
      this.scene.add(character.root);
      avatar = { character, look: appearanceKey(agent.appearance), yaw: agent.body.yaw, sinceUpdate: 0, near: true, face: new FaceMotion(agent.id) };
      this.avatars.set(agent.id, avatar);
    }
    return avatar;
  }

  private remove(agentId: string): void {
    this.avatars.get(agentId)?.character.dispose();
    this.avatars.delete(agentId);
  }

  update(state: GameState, camera: THREE.Camera, dt: number): void {
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.matrix);
    this.visibleCount = 0;
    for (const id of this.avatars.keys()) if (!state.agents[id]) this.remove(id);
    const nearest = this.nearest(state, camera);

    for (const agent of Object.values(state.agents)) {
      const avatar = this.ensure(agent);
      const { character } = avatar;
      const look = appearanceKey(agent.appearance);
      if (look !== avatar.look) {
        character.applyAppearance(agent.appearance);
        avatar.look = look;
      }
      const body = agent.body;
      avatar.yaw += angleDelta(avatar.yaw, body.yaw) * (1 - Math.exp(-14 * dt));
      character.root.position.set(body.x, body.y - (SEATED_DROP[agent.anim] ?? 0), body.z);
      character.root.rotation.y = avatar.yaw;
      character.setAnim(agent.anim, horizontalSpeed(body));

      this.sphere.center.set(body.x, body.y + 0.9, body.z);
      const distance = camera.position.distanceTo(this.sphere.center);
      const visible = distance < 190 && this.frustum.intersectsSphere(this.sphere);
      character.root.visible = visible;
      const near = nearest.has(agent.id);
      if (near !== avatar.near) {
        avatar.near = near;
        character.setNear(near);
      }
      avatar.sinceUpdate += dt;
      const due = visible ? (distance > FAR ? avatar.sinceUpdate > 0.1 : true) : avatar.sinceUpdate > 0.5;
      if (due) {
        character.update(avatar.sinceUpdate);
        avatar.sinceUpdate = 0;
      }
      if (visible && near) character.express(avatar.face.update(agent, state, dt));
      if (visible) this.visibleCount += 1;
    }
  }
}
