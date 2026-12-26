import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

/* Single-file build: scripts, styles, models and textures are all inlined into dist/index.html. */
export default defineConfig({
  base: './',
  plugins: [react(), viteSingleFile()],
  assetsInclude: ['**/*.glb'],
  // public/ holds the spike's test bodies. They stay out of the shipped file.
  build: { copyPublicDir: false, target: 'es2020', outDir: 'dist', assetsInlineLimit: () => true, chunkSizeWarningLimit: 20000 },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
