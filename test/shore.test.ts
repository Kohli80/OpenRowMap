import { describe, expect, it } from 'vitest';
import { SHORE_MAX, shoreDistance } from '../src/world/water';

/** A square grid mesh of n x n cells of `cell` metres, as the water mesh stores it. */
function gridMesh(n: number, cell: number) {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let r = 0; r <= n; r++) for (let c = 0; c <= n; c++) positions.push(c * cell, 250, r * cell);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const a = r * (n + 1) + c;
      indices.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
    }
  }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}

describe('shore distance of the water mesh', () => {
  it('is 0 on the boundary and grows inwards, capped far from the shore', () => {
    const { positions, indices } = gridMesh(10, 20); // 200 m square
    const d = shoreDistance(positions, indices);
    const at = (r: number, c: number) => d[r * 11 + c];
    expect(at(0, 0)).toBe(0);
    expect(at(0, 5)).toBe(0);
    expect(at(10, 7)).toBe(0);
    expect(at(1, 5)).toBeCloseTo(20, 5);
    expect(at(2, 3)).toBeCloseTo(40, 5);
    expect(at(5, 5)).toBe(SHORE_MAX);
  });

  it('treats the edges around a hole (an island) as shore', () => {
    const { positions, indices } = gridMesh(10, 20);
    // Remove the two triangles of cell (5, 5).
    const cell = 5 * 10 + 5;
    const kept = [...indices.slice(0, cell * 6), ...indices.slice(cell * 6 + 6)];
    const d = shoreDistance(positions, new Uint32Array(kept));
    expect(d[5 * 11 + 5]).toBe(0);
    expect(d[4 * 11 + 5]).toBeCloseTo(20, 5);
  });
});
