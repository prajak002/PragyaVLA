import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  // The G1's meshes are STL. Vite has no built-in type for them, and they are
  // imported with ?url from src/assets/g1/index.js, so they must be treated as
  // assets rather than parsed as modules.
  assetsInclude: ['**/*.STL', '**/*.stl', '**/*.urdf'],
  build: {
    target: 'esnext',
    chunkSizeWarningLimit: 2400,
    assetsInlineLimit: 0,
  },
  server: { port: 5173 },
});
