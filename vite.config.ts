/// <reference types="vitest/config" />
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { publishAssets } from './tools/build-assets/plugin.ts';

/** What git says, or nothing where there is none. */
function git(command: string): string {
  try {
    return execSync(`git ${command}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return '';
  }
}

/** Shown on the page about the app; a plus marks a build with changes that are in no commit. */
const build = {
  version: (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version,
  commit: git('rev-parse --short HEAD') + (git('status --porcelain --untracked-files=no') ? '+' : ''),
  date: new Date().toISOString().slice(0, 10),
};

export default defineConfig(({ mode }) => ({
  // Relative base so the build works under a GitHub Pages sub-path.
  base: './',
  define: { __BUILD__: JSON.stringify(build) },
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
    setupFiles: ['test/setup.ts'],
    // The check of the 3D models takes long and is needed only after changes to them: `npm run test:models`.
    include: mode === 'models' ? ['test/models/*.test.ts'] : ['test/**/*.test.ts'],
    exclude: ['**/node_modules/**', ...(mode === 'models' ? [] : ['test/models/**'])],
  },
}));
