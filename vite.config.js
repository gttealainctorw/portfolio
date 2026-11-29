import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { capturePlugin } from './tools/vite-plugin-capture.js';

// Multi-page static site. Base defaults to '/' (a user site such as
// gttealainctorw.github.io). For a project site set BASE, e.g. BASE=/portfolio/ npm run build.
export default defineConfig({
  base: process.env.BASE || '/',
  plugins: [capturePlugin()],
  build: {
    target: 'es2022',
    assetsInlineLimit: 2048,
    // three.js (~150 kB gzip) is one lazily loaded chunk shared by the hero and the viewers
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      input: {
        home: resolve(import.meta.dirname, 'index.html'),
        balance: resolve(import.meta.dirname, 'robots/balance/index.html'),
        perpetro: resolve(import.meta.dirname, 'robots/perpetro/index.html'),
        typography: resolve(import.meta.dirname, 'typography/index.html'),
      },
    },
  },
});
