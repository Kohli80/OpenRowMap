import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import type { Vec2 } from './geo.ts';

interface Grid {
  width: number;
  height: number;
  minX: number;
  minZ: number;
  cellSize: number;
}

/** Writes a top-down debug image: hillshaded terrain, water mask in blue, path in red. */
export function writePreview(
  file: string,
  grid: Grid,
  heights: Float32Array,
  water: Uint8Array,
  path: Vec2[],
  marks: Array<{ p: Vec2; rgb: [number, number, number] }>,
): void {
  const png = new PNG({ width: grid.width, height: grid.height });
  let min = Infinity;
  let max = -Infinity;
  for (const h of heights) {
    min = Math.min(min, h);
    max = Math.max(max, h);
  }
  const at = (c: number, r: number) => heights[Math.min(grid.height - 1, r) * grid.width + Math.min(grid.width - 1, c)];
  for (let r = 0; r < grid.height; r++) {
    for (let c = 0; c < grid.width; c++) {
      const i = r * grid.width + c;
      const shade = Math.max(0, Math.min(1, 0.6 + ((at(c, r) - at(c + 1, r + 1)) / grid.cellSize) * 1.5));
      const level = (heights[i] - min) / (max - min);
      const v = Math.round(255 * (0.25 + 0.5 * level) * shade);
      const [R, G, B] = water[i] ? [40, 90, 200] : [v, Math.round(v * 1.05), Math.round(v * 0.85)];
      png.data.set([R, G, Math.min(255, B), 255], i * 4);
    }
  }
  const plot = (p: Vec2, rgb: [number, number, number], radius: number) => {
    const c0 = Math.round((p.x - grid.minX) / grid.cellSize);
    const r0 = Math.round((p.z - grid.minZ) / grid.cellSize);
    for (let r = r0 - radius; r <= r0 + radius; r++) {
      for (let c = c0 - radius; c <= c0 + radius; c++) {
        if (r >= 0 && c >= 0 && r < grid.height && c < grid.width) png.data.set([...rgb, 255], (r * grid.width + c) * 4);
      }
    }
  };
  for (const p of path) plot(p, [230, 40, 40], 0);
  for (const m of marks) plot(m.p, m.rgb, 4);
  writeFileSync(file, PNG.sync.write(png));
}
