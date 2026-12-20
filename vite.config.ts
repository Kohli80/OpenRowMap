/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so the build works under a GitHub Pages sub-path.
  base: './',
  server: {
    port: 5173,
    strictPort: true, // `adb reverse tcp:5173 tcp:5173` expects this exact port
  },
  test: {
    include: ['test/**/*.test.ts'],
  },
});
