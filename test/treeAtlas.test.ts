import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CELLS, CELL_HEIGHT, CELL_WIDTH, buildTreeAtlas } from '../src/world/treeAtlas';

describe('tree picture atlas', () => {
  const atlas = buildTreeAtlas();
  const alpha = (cell: number, c: number, r: number) => atlas.data[(r * atlas.width + cell * CELL_WIDTH + c) * 4 + 3];

  it('fills every cell with a plausible tree that touches the ground', () => {
    for (let cell = 0; cell < CELLS; cell++) {
      let covered = 0;
      let ground = 0;
      for (let r = 0; r < CELL_HEIGHT; r++) for (let c = 0; c < CELL_WIDTH; c++) if (alpha(cell, c, r)) covered++;
      for (let c = 0; c < CELL_WIDTH; c++) if (alpha(cell, c, 1)) ground++;
      const share = covered / (CELL_WIDTH * CELL_HEIGHT);
      expect(share).toBeGreaterThan(0.2);
      expect(share).toBeLessThan(0.85);
      expect(ground).toBeGreaterThan(5);
    }
  });

  it('is what public/textures/trees.bin holds (npm run build:trees)', () => {
    expect(Buffer.compare(readFileSync('public/textures/trees.bin'), Buffer.from(atlas.data))).toBe(0);
  });

  it('keeps the cell borders empty, so neighbours do not bleed in', () => {
    let border = 0;
    for (let cell = 0; cell < CELLS; cell++) for (let r = 0; r < CELL_HEIGHT; r++) border += alpha(cell, 0, r) + alpha(cell, CELL_WIDTH - 1, r);
    expect(border).toBe(0);
  });
});
