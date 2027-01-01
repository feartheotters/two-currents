/* ================================================================== */
/*  What lies under the river, for High. Just before the river is      */
/*  drawn, everything solid is already in the picture. That much of it */
/*  is copied, with its depths, and the river then draws the bed       */
/*  itself, bent and tinted. It is one copy inside the graphics chip,  */
/*  not a second drawing of the world.                                 */
/* ================================================================== */

import * as THREE from 'three';
import type { Water } from './waterMesh';

/** How three.js keeps the two halves of a picture with soft edges. */
interface Kept {
  __webglFramebuffer?: WebGLFramebuffer;
}

export class SeeThrough {
  private readonly picture = new THREE.WebGLRenderTarget(1, 1, { depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType), internalFormat: 'RGBA8', generateMipmaps: false });

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly water: Water) {
    water.mesh.onBeforeRender = (_, __, camera) => this.copy(camera as THREE.PerspectiveCamera);
  }

  /** In dots, as the picture the world is drawn into (contact.ts). Edges can only be smoothed on the way between pictures of one size. */
  setSize(width: number, height: number): void {
    this.picture.setSize(width, height);
  }

  private copy(camera: THREE.PerspectiveCamera): void {
    const { renderer, picture, water } = this;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    renderer.initRenderTarget(picture);
    const into = (renderer.properties.get(picture) as Kept).__webglFramebuffer;
    const from = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    if (!into || !from) return;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, into);
    gl.blitFramebuffer(0, 0, picture.width, picture.height, 0, 0, picture.width, picture.height, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    // three.js believes this one is still in place, for both, so put it back.
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, from);
    water.seeThrough(picture, camera, renderer.toneMappingExposure);
  }

  dispose(): void {
    this.water.mesh.onBeforeRender = () => {};
    this.picture.depthTexture?.dispose();
    this.picture.dispose();
  }
}
