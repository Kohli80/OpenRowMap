/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { publishAssets } from './tools/build-assets/plugin.ts';

export default defineConfig(({ mode }) => ({
  // Relative base so the build works under a GitHub Pages sub-path.
  base: './',
  plugins: [publishAssets()],
  build: {
    // three.js apart: it changes rarely, so browsers keep it when only the app is updated.
    // The page that stays, and the app in its frame (src/host.ts).
    rolldownOptions: { input: ['index.html', 'ride.html'], output: { codeSplitting: { groups: [{ name: 'three', test: /node_modules[\\/]three/ }] } } },
    chunkSizeWarningLimit: 800,
  },
  server: {
    port: 5173,
    strictPort: true, // `adb reverse tcp:5173 tcp:5173` expects this exact port
  },
  test: {
    // The check of the 3D models takes long and is needed only after changes to them: `npm run test:models`.
    include: mode === 'models' ? ['test/models/*.test.ts'] : ['test/**/*.test.ts'],
    exclude: ['**/node_modules/**', ...(mode === 'models' ? [] : ['test/models/**'])],
  },
}));
