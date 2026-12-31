/* ================================================================== */
/*  World-anchored overlay: speech bubbles, the focus label and the    */
/*  touch stick. These move every frame, so they are plain DOM nodes   */
/*  positioned by the game loop rather than React components.          */
/* ================================================================== */

import * as THREE from 'three';
import { apart, curveDrop, nearTo } from '../data/planet';
import { narrate } from '../sim/config';
import type { GameState } from '../sim/types';
import type { StickView } from './input';

const BUBBLE_RANGE = 34;
const BUBBLE_STYLE = 'position:absolute;left:0;top:0;max-width:230px;padding:6px 10px;border-radius:12px;background:rgba(243,233,210,.94);color:#2a2018;font:500 13px/1.3 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.35);will-change:transform;text-align:center;';
const LABEL_STYLE = 'position:absolute;left:0;top:0;padding:3px 9px;border-radius:999px;background:rgba(28,25,23,.78);border:1px solid #d97706;color:#f3e9d2;font:600 12px/1.3 system-ui,sans-serif;white-space:nowrap;will-change:transform;';
const RING_STYLE = 'position:absolute;left:0;top:0;width:112px;height:112px;margin:-56px 0 0 -56px;border-radius:50%;border:2px solid rgba(243,233,210,.45);background:rgba(28,25,23,.25);';
const KNOB_STYLE = 'position:absolute;left:0;top:0;width:48px;height:48px;margin:-24px 0 0 -24px;border-radius:50%;background:rgba(243,233,210,.7);';

export class WorldOverlay {
  private readonly layer = document.createElement('div');
  private readonly bubbles = new Map<string, { node: HTMLDivElement; proseId: string }>();
  private readonly label = document.createElement('div');
  private readonly ring = document.createElement('div');
  private readonly knob = document.createElement('div');
  private readonly point = new THREE.Vector3();

  constructor() {
    this.layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:5;';
    this.label.style.cssText = LABEL_STYLE;
    this.ring.style.cssText = RING_STYLE;
    this.knob.style.cssText = KNOB_STYLE;
    this.layer.append(this.label, this.ring, this.knob);
    document.body.append(this.layer);
    this.hide(this.label);
    this.hide(this.ring);
    this.hide(this.knob);
  }

  private hide(node: HTMLElement): void {
    node.style.display = 'none';
  }

  /**
   * Projects a world point. Returns false when it is behind the camera or off screen.
   * With a margin, the node is kept whole on screen: this far from the sides, and under the top edge.
   */
  private place(node: HTMLElement, camera: THREE.Camera, x: number, y: number, z: number, margin = 0): boolean {
    // Where it looks to be: across the seam of the world, and sunk with the curve of it.
    this.point.set(nearTo(x, camera.position.x), y - curveDrop(apart({ x, z }, camera.position)), nearTo(z, camera.position.z)).project(camera);
    if (this.point.z > 1 || Math.abs(this.point.x) > 1.1 || this.point.y < -1.1 || this.point.y > (margin ? 2.5 : 1.1)) return false;
    const edge = Math.min(margin, window.innerWidth / 2);
    const sx = Math.min(window.innerWidth - edge, Math.max(edge, (this.point.x * 0.5 + 0.5) * window.innerWidth));
    node.style.display = 'block';
    // On a narrow screen the status bar runs across the top, so bubbles stay under it.
    const clear = window.innerWidth < 640 ? 98 : 10;
    const top = margin ? node.offsetHeight + clear : -Infinity;
    const sy = Math.max(top, (-this.point.y * 0.5 + 0.5) * window.innerHeight);
    node.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
    return true;
  }

  private bubbleFor(agentId: string, proseId: string, text: string): HTMLDivElement {
    let entry = this.bubbles.get(agentId);
    if (!entry) {
      const node = document.createElement('div');
      node.style.cssText = BUBBLE_STYLE;
      this.layer.append(node);
      entry = { node, proseId: '' };
      this.bubbles.set(agentId, entry);
    }
    if (entry.proseId !== proseId) {
      entry.node.textContent = text;
      entry.proseId = proseId;
    }
    return entry.node;
  }

  update(state: GameState, camera: THREE.Camera, focus: { x: number; y: number; z: number; text: string } | null, stick: StickView, showWorld: boolean): void {
    for (const [agentId, entry] of this.bubbles) {
      const agent = state.agents[agentId];
      const live = showWorld && agent?.speech && agent.speech.until > state.clock.seconds;
      if (!live) this.hide(entry.node);
    }
    if (showWorld) {
      for (const agent of Object.values(state.agents)) {
        if (!agent.speech || agent.speech.until <= state.clock.seconds) continue;
        if (camera.position.distanceTo(this.point.set(nearTo(agent.body.x, camera.position.x), agent.body.y, nearTo(agent.body.z, camera.position.z))) > BUBBLE_RANGE) continue;
        const node = this.bubbleFor(agent.id, agent.speech.proseId, narrate(agent.speech.proseId, agent.speech.vars));
        if (!this.place(node, camera, agent.body.x, agent.body.y + 2.0, agent.body.z, 122)) this.hide(node);
      }
    }
    if (focus && showWorld) {
      if (this.label.textContent !== focus.text) this.label.textContent = focus.text;
      if (!this.place(this.label, camera, focus.x, focus.y + 0.75, focus.z)) this.hide(this.label);
    } else {
      this.hide(this.label);
    }
    if (stick.active) {
      this.ring.style.display = 'block';
      this.knob.style.display = 'block';
      this.ring.style.transform = `translate(${stick.originX}px, ${stick.originY}px)`;
      this.knob.style.transform = `translate(${stick.originX + stick.x * 46}px, ${stick.originY + stick.y * 46}px)`;
    } else {
      this.hide(this.ring);
      this.hide(this.knob);
    }
  }
}
