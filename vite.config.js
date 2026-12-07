import { defineConfig } from 'vite';
import { resolve } from 'node:path';

const disabledPromo = resolve(import.meta.dirname, 'src/cinematics/promo-disabled.js');

export default defineConfig(({ command }) => ({
  // Relative URLs also let the same build run from a local static server.
  base: './',
  resolve: {
    alias: command === 'build' ? [
      { find: './cinematics/promo-replay.js', replacement: disabledPromo },
      { find: './cinematics/promo-teaser.js', replacement: disabledPromo },
    ] : [],
  },
  build: {
    rollupOptions: {
      input: {
        game: resolve(import.meta.dirname, 'index.html'),
        credits: resolve(import.meta.dirname, 'credits.html'),
        leaderboard: resolve(import.meta.dirname, 'leaderboard.html'),
      },
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/three/')) return 'three';
        },
      },
    },
  },
}));
