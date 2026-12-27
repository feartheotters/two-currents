import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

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
    plugins: single ? [react(), viteSingleFile()] : [react()],
    assetsInclude: ['**/*.glb'],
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
