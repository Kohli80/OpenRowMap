import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Guards the module layout agreed in design.md (D2).
const folders = ['src/rower', 'src/session', 'src/route', 'src/world', 'src/hud', 'tools/build-route', 'public/routes'];

describe('project layout', () => {
  it.each(folders)('%s exists', (folder) => {
    expect(existsSync(folder)).toBe(true);
  });
});
