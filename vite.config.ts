/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { publishAssets } from './tools/build-assets/plugin.ts';

export default defineConfig({
  // Relative base so the build works under a GitHub Pages sub-path.
  base: './',
  plugins: [publishAssets()],
  build: {
    // three.js apart: it changes rarely, so browsers keep it when only the app is updated.
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'three', test: /node_modules[\\/]three/ }] } } },
    chunkSizeWarningLimit: 800,
  },
  server: {
    port: 5173,
    strictPort: true, // `adb reverse tcp:5173 tcp:5173` expects this exact port
  },
  test: {
    include: ['test/**/*.test.ts'],
  },
});
