/* ================================================================== */
/*  The mirrored world, for High. Before each frame the world is drawn */
/*  once more from under the river, looking up, into a smaller         */
/*  picture. The river lays that over what it mirrors by itself, so    */
/*  people, canoes, piers, animals and fires show in it.               */
/* ================================================================== */

import * as THREE from 'three';
import { groundHeight } from '../sim/terrain';
import type { Quality } from './quality';
import type { Water } from './waterMesh';

/** Beyond this many metres houses, people and animals are too small in the water to be worth drawing. */
const FAR = 75;
/** And beyond this many, what people wear round neck, arms and ankles. */
const TRINKETS = 8;
/** Where to look for water in front of the camera: metres ahead, and shares of the view to each side. */
const AHEAD = [3, 7, 13, 22, 36, 55];
const ASIDE = [-1, -0.5, 0, 0.5, 1];
/** How fast it comes and goes, for each second. */
const RATE = 3;

/** Whether the river lies within some 55 metres in front of the camera. */
export function riverAhead(camera: THREE.PerspectiveCamera, level: number): boolean {
  const { x, z } = camera.position;
  const look = camera.getWorldDirection(new THREE.Vector3());
  const heading = Math.atan2(look.x, look.z);
  // Looking down, the sides of the view reach further round.
  const half = Math.min(Math.PI, Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect) / Math.max(0.3, Math.hypot(look.x, look.z)));
  return AHEAD.some((far) => ASIDE.some((side) => {
    const [px, pz] = [x + Math.sin(heading + side * half) * far, z + Math.cos(heading + side * half) * far];
    return groundHeight(px, pz) < level;
  }));
}

export class MirroredWorld {
  private readonly picture: THREE.WebGLRenderTarget;
  private readonly under = new THREE.PerspectiveCamera();
  private readonly toPicture = new THREE.Matrix4();
  private readonly plane = new THREE.Plane();
  private readonly clip = new THREE.Vector4();
  private readonly corner = new THREE.Vector4();
  private readonly turn = new THREE.Matrix4();
  private readonly hidden: THREE.Object3D[] = [];
  private share = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly size: NonNullable<Quality['mirrored']>['size']) {
    this.picture = new THREE.WebGLRenderTarget(1, 1, { samples: 4, colorSpace: THREE.SRGBColorSpace, internalFormat: 'RGBA8', generateMipmaps: false });
    // Drawn just as the screen is, film curve and all, so no material needs a second shader. The river takes the curve off again.
    (this.picture as THREE.WebGLRenderTarget & { isXRRenderTarget: boolean }).isXRRenderTarget = true;
  }

  /** In dots, not CSS pixels. */
  setSize(width: number, height: number): void {
    this.picture.setSize(Math.ceil(width * this.size), Math.ceil(height * this.size));
  }

  /** Puts the second camera under the river, where the first one's reflection is, and cuts away what is under water. */
  aim(camera: THREE.PerspectiveCamera, level: number): THREE.PerspectiveCamera {
    const { under, turn, clip, corner } = this;
    camera.updateMatrixWorld();
    turn.extractRotation(camera.matrixWorld);
    const look = new THREE.Vector3(0, 0, -1).applyMatrix4(turn);
    under.position.copy(camera.position).setY(2 * level - camera.position.y);
    under.up.set(0, 1, 0).applyMatrix4(turn);
    under.up.y *= -1;
    // A camera cannot turn its picture over, so this one is upside down and `toPicture` puts that right.
    under.up.negate();
    under.lookAt(under.position.x + look.x, under.position.y - look.y, under.position.z + look.z);
    under.far = camera.far;
    under.updateMatrixWorld();
    under.projectionMatrix.copy(camera.projectionMatrix);
    this.toPicture.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(under.projectionMatrix).multiply(under.matrixWorldInverse);
    // The near side of the view becomes the river itself (Lengyel, "Oblique View Frustum Depth Projection and Clipping").
    this.plane.set(new THREE.Vector3(0, 1, 0), -level - 0.01).applyMatrix4(under.matrixWorldInverse);
    clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    const e = under.projectionMatrix.elements;
    corner.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(corner));
    [e[2], e[6], e[10], e[14]] = [clip.x, clip.y, clip.z + 1, clip.w];
    under.projectionMatrixInverse.copy(under.projectionMatrix).invert();
    return under;
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, water: Water, level: number, dt: number): void {
    const wanted = camera.position.y > level + 0.05 && riverAhead(camera, level);
    this.share = Math.min(1, Math.max(0, this.share + (wanted ? 1 : -1) * RATE * dt));
    water.mirrorWorld(this.picture.texture, this.toPicture, this.share, this.renderer.toneMappingExposure);
    this.drawn = { calls: 0, triangles: 0 };
    if (this.share === 0) return;
    const under = this.aim(camera, level);
    for (const child of scene.children) {
      if (!child.visible) continue;
      const far = (child instanceof THREE.LOD || child instanceof THREE.Group) && child.position.lengthSq() > 0 && child.position.distanceTo(camera.position) > FAR;
      if (!far && !child.userData.unmirrored) {
        // In moving water the plainest version of a house or a pot is as good as the best. The next draw picks again.
        if (child instanceof THREE.LOD) this.plain(child, false);
        const trinkets = child.userData.trinkets as THREE.Object3D[] | undefined;
        if (trinkets && child.position.distanceTo(camera.position) > TRINKETS) trinkets.forEach((one) => this.hide(one));
        continue;
      }
      this.hide(child);
    }
    const { renderer } = this;
    const shadows = renderer.shadowMap.autoUpdate;
    const clear = renderer.getClearAlpha();
    renderer.shadowMap.autoUpdate = false;
    renderer.setClearAlpha(0);
    // Where nothing is mirrored the picture stays empty, and the river's own sky shows.
    const { background } = scene;
    scene.background = null;
    renderer.setRenderTarget(this.picture);
    renderer.render(scene, under);
    this.drawn = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    // three.js sends bones and the like to the graphics card once for each number of frame. The view that follows is the same frame, so what went out for this picture need not go again.
    renderer.info.render.frame -= 1;
    renderer.setRenderTarget(null);
    scene.background = background;
    renderer.setClearAlpha(clear);
    renderer.shadowMap.autoUpdate = shadows;
    for (const child of scene.children) if (child instanceof THREE.LOD) this.plain(child, true);
    for (const child of this.hidden) child.visible = true;
    this.hidden.length = 0;
  }

  /** Until the picture is drawn. */
  private hide(what: THREE.Object3D): void {
    if (!what.visible) return;
    what.visible = false;
    this.hidden.push(what);
  }

  private plain(lod: THREE.LOD, back: boolean): void {
    lod.autoUpdate = back;
    if (!back) lod.levels.forEach(({ object }, i) => (object.visible = i === lod.levels.length - 1));
  }

  /** What the last picture cost. */
  drawn = { calls: 0, triangles: 0 };

  dispose(): void {
    this.picture.dispose();
  }
}
