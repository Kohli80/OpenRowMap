import { describe, expect, it } from 'vitest';
import { detectVegetation, windowRadius } from '../tools/build-route/lib/treeDetect';
import { canopyModel, maskGrid, median3 } from '../tools/build-route/lib/canopy';

const SIZE = 101;
const grid = { minX: -50, minZ: -50, size: SIZE };
const green: (x: number, z: number) => [number, number, number] = () => [70, 110, 50];

function canopy(f: (x: number, z: number) => number): Float32Array {
  const out = new Float32Array(SIZE * SIZE);
  for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) out[r * SIZE + c] = f(grid.minX + c, grid.minZ + r);
  return out;
}

/** Broadleaf crown: a half ellipsoid of depth 0.6 h on a stem. */
function dome(cx: number, cz: number, h: number, R: number) {
  return (x: number, z: number) => {
    const u = Math.hypot(x - cx, z - cz) / R;
    return u < 1 ? h * 0.4 + h * 0.6 * Math.sqrt(1 - u * u) : 0;
  };
}

/** Conifer: a cone from h at the top to 0.3 h at the crown edge. */
function cone(cx: number, cz: number, h: number, R: number) {
  return (x: number, z: number) => {
    const u = Math.hypot(x - cx, z - cz) / R;
    return u < 1 ? h * (1 - 0.7 * u) : 0;
  };
}

describe('tree detection', () => {
  it('finds two crowns with their heights and radii', () => {
    const a = dome(-15, 0, 22, 6);
    const b = dome(10, 5, 14, 4);
    const { trees } = detectVegetation(canopy((x, z) => Math.max(a(x, z), b(x, z))), grid, 10, green);
    expect(trees).toHaveLength(2);
    const [big, small] = [...trees].sort((p, q) => q.height - p.height);
    expect(big.x).toBe(-15);
    expect(big.z).toBe(0);
    expect(big.height).toBeCloseTo(22, 1);
    expect(Math.abs(big.crownRadius - 6)).toBeLessThan(1);
    expect(small.height).toBeCloseTo(14, 1);
    expect(Math.abs(small.crownRadius - 4)).toBeLessThan(1);
    expect(big.conifer).toBe(false);
    expect(big.rgb).toEqual([70, 110, 50]);
  });

  it('tells a narrow dark crown as a conifer', () => {
    const { trees } = detectVegetation(canopy(cone(0, 0, 24, 3.5)), grid, 10, () => [30, 50, 30]);
    expect(trees).toHaveLength(1);
    expect(trees[0].conifer).toBe(true);
    // The same shape under a bright photo stays broadleaf.
    expect(detectVegetation(canopy(cone(0, 0, 24, 3.5)), grid, 10, green).trees[0].conifer).toBe(false);
  });

  it('finds no tree on a box-shaped building', () => {
    const box = (x: number, z: number) => (Math.abs(x) <= 6 && Math.abs(z) <= 8 ? 10 : 0);
    const { trees, shrubs } = detectVegetation(canopy(box), grid, 10, green);
    expect(trees).toHaveLength(0);
    expect(shrubs).toHaveLength(0);
  });

  it('turns a low hedge into shrubs', () => {
    const hedge = (x: number, z: number) => (Math.abs(z) <= 0.5 && x >= -20 && x <= 19 ? 1.6 : 0);
    const { trees, shrubs } = detectVegetation(canopy(hedge), grid, 10, green);
    expect(trees).toHaveLength(0);
    expect(shrubs.length).toBeGreaterThanOrEqual(12);
    for (const s of shrubs) {
      expect(s.height).toBeCloseTo(1.6, 3);
      expect(Math.abs(s.z)).toBeLessThanOrEqual(0.5);
      expect(s.radius).toBeGreaterThanOrEqual(1.2);
      expect(s.radius).toBeLessThanOrEqual(2);
    }
  });

  it('keeps only apexes inside the inner square', () => {
    const { trees } = detectVegetation(canopy(dome(46, 0, 18, 5)), grid, 10, green);
    expect(trees).toHaveLength(0);
  });

  it('grows the window with height', () => {
    expect(windowRadius(3)).toBe(1);
    expect(windowRadius(20)).toBeCloseTo(1.82, 2);
    expect(windowRadius(60)).toBe(5);
  });
});

describe('canopy model', () => {
  it('removes single-cell noise with the median', () => {
    const src = new Float32Array(25);
    src[12] = 30;
    expect(median3(src, 5)[12]).toBe(0);
  });

  it('is 0 on water, footprints, decks and beyond the radius', () => {
    const raw = canopy(() => 15);
    const masks = {
      water: [{ outer: [{ x: -50, z: -50 }, { x: -30, z: -50 }, { x: -30, z: 50 }, { x: -50, z: 50 }], holes: [] }],
      footprints: [{ outer: [{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 10 }, { x: 0, z: 10 }], holes: [] }],
      decks: [{ points: [{ x: 20, z: -40 }, { x: 20, z: 40 }], width: 6 }],
    };
    const mask = maskGrid(masks, grid);
    const chm = canopyModel(raw, mask, grid, (p) => Math.abs(p.z - 0), 45);
    const v = (x: number, z: number) => chm[(z - grid.minZ) * SIZE + (x - grid.minX)];
    expect(v(-40, 0)).toBe(0); // water
    expect(v(5, 5)).toBe(0); // footprint
    expect(v(-2, 5)).toBe(0); // footprint grown by 2 m
    expect(v(-4, 5)).toBe(15);
    expect(v(23, 0)).toBe(0); // deck, 3 m half width + 1 m
    expect(v(26, 0)).toBe(15);
    expect(v(-10, 48)).toBe(0); // beyond 45 m of the path
  });
});
