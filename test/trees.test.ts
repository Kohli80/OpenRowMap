import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { atOnce } from '../src/breathe';
import { parseRoute } from '../src/route/route';
import { encodeTreeChunk, isVegetation, type RouteMeta, type ShrubRecord, type TreeRecord, type VegetationMeta } from '../src/route/routeFormat';
import { buildTerrain } from '../src/world/terrain';
import { TreeChunkLoader, crownColour, placeTrees, selectVegetation } from '../src/world/trees';
import { packBits, rasteriseUnion } from '../tools/build-route/lib/vegetation';

describe('vegetation mask (6.1)', () => {
  const grid = { width: 11, height: 11, minX: 0, minZ: 0, cellSize: 10 };
  const square = (x0: number, z0: number, s: number) => [
    { x: x0, z: z0 },
    { x: x0 + s, z: z0 },
    { x: x0 + s, z: z0 + s },
    { x: x0, z: z0 + s },
  ];

  it('marks the grid points inside a polygon and leaves its hole out', () => {
    const mask = rasteriseUnion([{ outer: square(15, 15, 70), holes: [square(35, 35, 30)] }], grid);
    const at = (x: number, z: number) => mask[(z / 10) * grid.width + x / 10];
    expect(at(20, 20)).toBe(1);
    expect(at(80, 80)).toBe(1);
    expect(at(50, 50)).toBe(0); // in the hole
    expect(at(10, 10)).toBe(0); // outside
    expect(at(90, 50)).toBe(0);
  });

  it('keeps overlapping polygons instead of cancelling them out', () => {
    const mask = rasteriseUnion([{ outer: square(15, 15, 40), holes: [] }, { outer: square(35, 35, 40), holes: [] }], grid);
    expect(mask[4 * grid.width + 4]).toBe(1); // (40, 40) lies in both
  });

  it('packs the mask into bits that isVegetation reads back', () => {
    const mask = rasteriseUnion([{ outer: square(15, 15, 30), holes: [] }], grid);
    const meta: VegetationMeta = { file: 'v.bin', ...grid };
    const bits = packBits(mask);
    expect(bits.length).toBe(Math.ceil(121 / 8));
    expect(isVegetation(meta, bits, 30, 30)).toBe(true);
    expect(isVegetation(meta, bits, 70, 70)).toBe(false);
  });
});

describe('Linz-Ottensheim trees (6.2)', () => {
  const dir = 'public/routes/linz-ottensheim';
  const file = (name: string) => {
    const b = readFileSync(`${dir}/${name}`);
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  };
  const meta: RouteMeta = JSON.parse(readFileSync(`${dir}/route.json`, 'utf8'));
  // Buildings are not needed here.
  const route = parseRoute({ ...meta, buildings: undefined }, {
    path: file('path.bin'),
    terrain: file('terrain.bin'),
    water: file('water.bin'),
    vegetation: file('vegetation.bin'),
  });
  const terrain = atOnce(buildTerrain(route, null));
  const veg = meta.vegetation!;

  const along = (fn: (d: number, trees: ReturnType<typeof placeTrees>) => void) => {
    for (let d = 0; d <= route.path.length; d += 500) {
      const p = route.path.poseAt(d);
      fn(d, placeTrees(veg, route.vegetation, p.x, p.z, 400, terrain.heightAt, p.y));
    }
  };

  it('places the same trees for the same position', () => {
    const p = route.path.poseAt(5500);
    const a = placeTrees(veg, route.vegetation, p.x, p.z, 400, terrain.heightAt, p.y);
    const b = placeTrees(veg, route.vegetation, p.x, p.z, 400, terrain.heightAt, p.y);
    expect(a.length).toBeGreaterThan(500);
    expect(b).toEqual(a);
  });

  it('puts every tree inside the vegetation mask and within range', () => {
    along((d, trees) => {
      const p = route.path.poseAt(d);
      for (const t of trees) {
        expect(isVegetation(veg, route.vegetation, t.x, t.z)).toBe(true);
        expect(Math.hypot(t.x - p.x, t.z - p.z)).toBeLessThanOrEqual(400);
      }
    });
  });

  it('stands every tree on the drawn ground, above the water', () => {
    let count = 0;
    along((_, trees) => {
      for (const t of trees) {
        count++;
        // heightAt follows the mesh triangles, so the tree base is exactly on the ground.
        expect(Math.abs(t.y - terrain.heightAt(t.x, t.z))).toBeLessThan(1e-6);
        expect(t.y).toBeGreaterThan(route.path.poseAt(0).y - 1);
      }
    });
    expect(count).toBeGreaterThan(10000);
  });

  it('keeps tree heights between 12 and 28 m, shrinking only at the edge of the range', () => {
    const heights: number[] = [];
    along((d, trees) => {
      const p = route.path.poseAt(d);
      for (const t of trees) {
        const dist = Math.hypot(t.x - p.x, t.z - p.z);
        expect(t.height).toBeLessThanOrEqual(28);
        if (dist < 400 * 0.85) {
          expect(t.height).toBeGreaterThanOrEqual(12);
          heights.push(t.height);
        }
      }
    });
    heights.sort((a, b) => a - b);
    const median = heights[Math.floor(heights.length / 2)];
    expect(median).toBeGreaterThan(18);
    expect(median).toBeLessThan(22);
  });
});

describe('laser scan trees at runtime (add-realistic-vegetation 3.1)', () => {
  const tree = (x: number, z: number, height: number): TreeRecord => ({ x, z, height, crownRadius: 3, r: 60, g: 90, b: 40, conifer: false });
  const shrub = (x: number, z: number): ShrubRecord => ({ x, z, height: 1.5, radius: 1.5, shade: 80 });

  it('selects trees within the range and shrubs within the shrub range, fading at the edge', () => {
    const chunk = { trees: [tree(0, 0, 20), tree(500, 0, 20), tree(950, 0, 20)], shrubs: [shrub(100, 0), shrub(400, 0)] };
    const { trees, shrubs } = selectVegetation([chunk], 0, 0, 900, 300);
    expect(trees.map((t) => t.item.x)).toEqual([0, 500]);
    expect(trees[0].fade).toBe(1);
    expect(shrubs.map((s) => s.item.x)).toEqual([100]);
    const edge = selectVegetation([{ trees: [tree(880, 0, 20)], shrubs: [] }], 0, 0, 900).trees[0];
    expect(edge.fade).toBeGreaterThan(0);
    expect(edge.fade).toBeLessThan(0.2);
  });

  it('keeps the tallest trees when over capacity', () => {
    const chunk = { trees: [tree(0, 0, 10), tree(1, 0, 30), tree(2, 0, 20)], shrubs: [] };
    expect(selectVegetation([chunk], 0, 0, 100, 0, 2).trees.map((t) => t.item.height)).toEqual([30, 20]);
  });

  it('lifts the photo colour towards a mid-green and brightens it', () => {
    const [r, g, b] = crownColour(40, 60, 30);
    expect(g).toBeGreaterThan(60 / 255);
    expect(g).toBeGreaterThan(r);
    expect(g).toBeGreaterThan(b);
    for (const v of crownColour(255, 255, 255)) expect(v).toBeLessThanOrEqual(1);
  });

  it('loads the nearest chunks first, two at a time, and decodes them', async () => {
    const meta = { pattern: 'trees/{row}_{col}.bin', size: 1000, chunks: [[0, 0], [0, 1], [0, 5], [1, 0]] as Array<[number, number]>, count: 0, shrubs: 0 };
    const requested: string[] = [];
    const resolvers: Array<() => void> = [];
    let loads = 0;
    const loader = new TreeChunkLoader(
      meta,
      { minX: 0, minZ: 0 },
      (file) => {
        requested.push(file);
        return new Promise((resolve) => resolvers.push(() => resolve(encodeTreeChunk([tree(100, 100, 12)], [], 0, 0).buffer as ArrayBuffer)));
      },
      () => loads++,
    );
    loader.update(500, 500, 900);
    expect(requested).toEqual(['trees/0_0.bin', 'trees/0_1.bin']);
    resolvers.forEach((r) => r());
    await new Promise((r) => setTimeout(r, 0));
    expect(loads).toBe(2);
    loader.update(500, 500, 900);
    // The chunk 5 columns away is beyond range + one chunk and never requested.
    expect(requested).toEqual(['trees/0_0.bin', 'trees/0_1.bin', 'trees/1_0.bin']);
    expect([...loader.chunks][0].trees[0].height).toBe(12);
  });
});
