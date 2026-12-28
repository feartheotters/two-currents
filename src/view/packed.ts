/* ================================================================== */
/*  Pictures that stay packed in graphics memory, for Low. They come   */
/*  from scripts/compressTextures.mjs. Each graphics chip has its own  */
/*  way of packing, so they are turned into that one while loading.    */
/* ================================================================== */

import type * as THREE from 'three';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { bytesOf } from './bytes';

const FILES = import.meta.glob<string>('../assets/gpu/*.ktx2', { eager: true, query: '?url', import: 'default' });
const URLS = new Map(Object.entries(FILES).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -'.ktx2'.length), url]));

export interface PackedPictures {
  /** Null if there is no packed copy of it, or it could not be opened. The caller then loads the plain one. */
  load(name: string): Promise<THREE.Texture | null>;
  dispose(): void;
}

/** Ways of packing that every packed picture can be turned into. Without one, they would open to full size and gain nothing. */
const WAYS = ['WEBGL_compressed_texture_etc', 'WEBGL_compressed_texture_astc', 'EXT_texture_compression_bptc', 'WEBGL_compressed_texture_s3tc'];

/** Null on a graphics chip that cannot keep pictures packed. */
export function openPacked(renderer: THREE.WebGLRenderer): PackedPictures | null {
  if (!WAYS.some((way) => renderer.extensions.has(way))) return null;
  const loader = new KTX2Loader().setWorkerLimit(2).detectSupport(renderer);
  // The loader does not listen for its helpers failing. It would wait for ever, and the page would take it for a failed start.
  let fail: (reason: Error) => void = () => undefined;
  const broken = new Promise<never>((_, reject) => (fail = reject));
  broken.catch(() => undefined);
  const { workerPool } = loader;
  const setWorkerCreator = workerPool.setWorkerCreator.bind(workerPool);
  workerPool.setWorkerCreator = (create) =>
    setWorkerCreator(() => {
      const helper = create();
      helper.addEventListener('error', (event) => {
        event.preventDefault();
        fail(new Error(event.message));
      });
      return helper;
    });
  return {
    async load(name) {
      const url = URLS.get(name);
      if (!url) return null;
      try {
        const bytes = await bytesOf(url);
        const opened = new Promise<THREE.Texture>((resolve, reject) => {
          loader.parse(bytes, resolve, reject);
        });
        return await Promise.race([opened, broken]);
      } catch (error) {
        console.info(`The packed picture ${name} did not open. Using the plain one.`, error);
        return null;
      }
    },
    dispose: () => loader.dispose(),
  };
}
