import { execSync } from 'node:child_process';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

/** Two players can only share a world if both have the same version of the game. This is how the game knows. */
function buildName(): string {
  const { WORKERS_CI_COMMIT_SHA: published } = process.env;
  if (published) return published.slice(0, 12);
  try {
    return execSync('git rev-parse --short=12 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'dev';
  }
}

/*
 * Two builds from the same source.
 *
 * vite build                 dist/          Separate files for a web host. Names carry a hash, so browsers keep them.
 * vite build --mode single   dist-single/   One HTML file with everything inside. Opens from disk and in locked-down viewers.
 */
export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  return {
    base: './',
    define: { __BUILD__: JSON.stringify(buildName()) },
    plugins: single ? [react(), viteSingleFile()] : [react()],
    assetsInclude: ['**/*.glb'],
    // It finds its helper files by its own address, which `npm run dev` would change.
    optimizeDeps: { exclude: ['three/examples/jsm/loaders/KTX2Loader.js'] },
    build: {
      target: 'es2020',
      outDir: single ? 'dist-single' : 'dist',
      // public/ holds files for the web host only.
      copyPublicDir: !single,
      assetsInlineLimit: single ? () => true : 4096,
      chunkSizeWarningLimit: single ? 20000 : 800,
      // The libraries change far less often than the game, so they are cached apart from it.
      rollupOptions: single ? {} : { output: { manualChunks: { three: ['three'], react: ['react', 'react-dom', 'zustand'] } } },
    },
    test: { environment: 'node', include: ['tests/**/*.test.ts'] },
  };
});
