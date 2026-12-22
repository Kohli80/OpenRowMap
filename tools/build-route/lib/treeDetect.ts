// Trees and shrubs from the canopy height model (add-realistic-vegetation V4).
import type { CanopyGrid } from './canopy.ts';

export interface DetectedTree {
  /** Apex position in local metres. */
  x: number;
  z: number;
  height: number;
  crownRadius: number;
  conifer: boolean;
  /** Mean photo colour over the inner half of the crown, 0-255. */
  rgb: [number, number, number];
}

export interface DetectedShrub {
  x: number;
  z: number;
  height: number;
  radius: number;
  /** Photo luma under the shrub, 0-255. */
  shade: number;
}

/** Minimum apex height of a tree; lower canopy counts as shrubs. */
export const TREE_MIN_HEIGHT = 3;
export const SHRUB_MIN_HEIGHT = 0.8;
/** Shrubs are grouped on this grid, one per occupied cell. */
export const SHRUB_CELL = 3;
/**
 * A maximum whose connected top (cells less than 0.2 m below it) covers more than 20 m² is a flat top
 * (an unmapped roof, a wall top), not a crown: even broad crowns fall off by more within about 1.6 m.
 */
const FLAT_TOLERANCE = 0.2;
const FLAT_CELLS = 20;

/** Variable window radius for the local maximum test (m). */
export function windowRadius(h: number): number {
  return Math.min(5, Math.max(1, 0.6 + 0.045 * h + 0.0008 * h * h));
}

/**
 * Detects trees and shrubs in a canopy grid whose apex lies inside the inner square
 * [margin, size - 1 - margin) of cells. `colourAt` gives the photo colour at local coordinates.
 */
export function detectVegetation(
  chm: Float32Array,
  grid: CanopyGrid,
  margin: number,
  colourAt: (x: number, z: number) => [number, number, number],
): { trees: DetectedTree[]; shrubs: DetectedShrub[] } {
  const { size } = grid;
  const at = (c: number, r: number) => (c < 0 || r < 0 || c >= size || r >= size ? NaN : chm[r * size + c]);
  const inner0 = margin;
  const inner1 = size - 1 - margin;
  const trees: DetectedTree[] = [];
  const crown = new Uint8Array(size * size);

  for (let r = inner0; r < inner1; r++) {
    for (let c = inner0; c < inner1; c++) {
      const k = r * size + c;
      const h = chm[k];
      if (!(h >= TREE_MIN_HEIGHT)) continue;
      // Cheap 3 x 3 test first; ties go to the lower index so a plateau yields at most one candidate.
      if (!isMax(chm, size, c, r, 1)) continue;
      const w = windowRadius(h);
      if (!isMax(chm, size, c, r, w)) continue;
      if (flatTop(chm, size, c, r, h)) continue;
      const radius = crownRadius(at, c, r, h);
      const rgb = meanColour(colourAt, grid.minX + c, grid.minZ + r, radius / 2);
      const luma = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
      trees.push({ x: grid.minX + c, z: grid.minZ + r, height: h, crownRadius: radius, conifer: radius / h < 0.17 && luma < 0.28, rgb });
      const rr = Math.ceil(radius);
      for (let dr = -rr; dr <= rr; dr++) {
        for (let dc = -rr; dc <= rr; dc++) {
          if (dr * dr + dc * dc > radius * radius) continue;
          const cc = c + dc;
          const r2 = r + dr;
          if (cc >= 0 && r2 >= 0 && cc < size && r2 < size) crown[r2 * size + cc] = 1;
        }
      }
    }
  }

  // Shrubs: low canopy outside crowns, one per occupied 3 m cell of the inner square.
  const shrubs: DetectedShrub[] = [];
  for (let r0 = inner0; r0 < inner1; r0 += SHRUB_CELL) {
    for (let c0 = inner0; c0 < inner1; c0 += SHRUB_CELL) {
      let n = 0;
      let sx = 0;
      let sz = 0;
      let top = 0;
      for (let r = r0; r < Math.min(r0 + SHRUB_CELL, inner1); r++) {
        for (let c = c0; c < Math.min(c0 + SHRUB_CELL, inner1); c++) {
          const k = r * size + c;
          const h = chm[k];
          if (crown[k] || !(h >= SHRUB_MIN_HEIGHT && h < TREE_MIN_HEIGHT)) continue;
          n++;
          sx += c;
          sz += r;
          top = Math.max(top, h);
        }
      }
      if (n === 0) continue;
      const x = grid.minX + sx / n;
      const z = grid.minZ + sz / n;
      const [R, G, B] = colourAt(x, z);
      shrubs.push({ x, z, height: top, radius: 1.2 + 0.8 * (n / (SHRUB_CELL * SHRUB_CELL)), shade: Math.round(0.299 * R + 0.587 * G + 0.114 * B) });
    }
  }
  return { trees, shrubs };
}

/** Bytes of one tree chunk file: header, 10 per tree, 7 per shrub (route format V5). */
export function treeChunkBytes(trees: number, shrubs: number): number {
  return 8 + trees * 10 + shrubs * 7;
}

/**
 * Thins the chunks in place until their files fit `budget` bytes: first shrubs, furthest from the path first;
 * then trees beyond `keepRadius`, shortest first. Returns how many were removed.
 */
export function thinToBudget(
  chunks: Array<{ trees: DetectedTree[]; shrubs: DetectedShrub[] }>,
  budget: number,
  distanceToPath: (p: { x: number; z: number }) => number,
  keepRadius: number,
): { shrubs: number; trees: number } {
  const size = () => chunks.reduce((s, c) => s + treeChunkBytes(c.trees.length, c.shrubs.length), 0);
  let excess = size() - budget;
  const removed = { shrubs: 0, trees: 0 };
  if (excess <= 0) return removed;
  const shrubs = chunks.flatMap((c) => c.shrubs.map((s) => ({ c, s, d: distanceToPath(s) }))).sort((a, b) => b.d - a.d);
  const dropShrubs = new Set<DetectedShrub>();
  for (const { s } of shrubs) {
    if (excess <= 0) break;
    dropShrubs.add(s);
    excess -= 7;
  }
  const far = chunks
    .flatMap((c) => c.trees.filter((t) => distanceToPath(t) > keepRadius))
    .sort((a, b) => a.height - b.height);
  const dropTrees = new Set<DetectedTree>();
  for (const t of far) {
    if (excess <= 0) break;
    dropTrees.add(t);
    excess -= 10;
  }
  for (const c of chunks) {
    c.shrubs = c.shrubs.filter((s) => !dropShrubs.has(s));
    c.trees = c.trees.filter((t) => !dropTrees.has(t));
  }
  removed.shrubs = dropShrubs.size;
  removed.trees = dropTrees.size;
  return removed;
}

/** True if (c, r) is the highest cell within radius `w`; equal cells before it in scan order win. */
function isMax(chm: Float32Array, size: number, c: number, r: number, w: number): boolean {
  const k = r * size + c;
  const h = chm[k];
  const R = Math.floor(w);
  for (let dr = -R; dr <= R; dr++) {
    const rr = r + dr;
    if (rr < 0 || rr >= size) continue;
    for (let dc = -R; dc <= R; dc++) {
      if (dr * dr + dc * dc > w * w) continue;
      const cc = c + dc;
      if (cc < 0 || cc >= size) continue;
      const j = rr * size + cc;
      const v = chm[j];
      if (v > h || (v === h && j < k)) return false;
    }
  }
  return true;
}

function flatTop(chm: Float32Array, size: number, c: number, r: number, h: number): boolean {
  // Flood fill of the connected top (cells less than the tolerance below the apex), stopping at the limit.
  const seen = new Set<number>([r * size + c]);
  const queue = [r * size + c];
  while (queue.length) {
    const k = queue.pop()!;
    const kc = k % size;
    const kr = (k - kc) / size;
    for (const [dc, dr] of NEIGHBOURS) {
      const cc = kc + dc;
      const rr = kr + dr;
      if (cc < 0 || rr < 0 || cc >= size || rr >= size) continue;
      const j = rr * size + cc;
      if (seen.has(j) || !(chm[j] >= h - FLAT_TOLERANCE)) continue;
      seen.add(j);
      if (seen.size > FLAT_CELLS) return true;
      queue.push(j);
    }
  }
  return false;
}

const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

const DIRECTIONS = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)]);

/**
 * Mean over 8 directions of the distance where the canopy first drops below 55 % of the apex
 * or rises again (the next crown). Clamped to 1-10 m.
 */
export function crownRadius(at: (c: number, r: number) => number, c: number, r: number, h: number): number {
  let sum = 0;
  for (const [dx, dz] of DIRECTIONS) {
    let prev = h;
    let d = 1;
    for (; d <= 10; d++) {
      const v = at(Math.round(c + dx * d), Math.round(r + dz * d));
      if (!(v >= 0.55 * h) || v > prev + 0.3) break;
      prev = Math.min(prev, v);
    }
    sum += d - 0.5;
  }
  return Math.min(10, Math.max(1, sum / 8));
}

function meanColour(colourAt: (x: number, z: number) => [number, number, number], x: number, z: number, radius: number): [number, number, number] {
  let n = 0;
  const s = [0, 0, 0];
  const R = Math.max(0.5, radius);
  for (let dz = -R; dz <= R; dz += 0.5) {
    for (let dx = -R; dx <= R; dx += 0.5) {
      if (dx * dx + dz * dz > R * R) continue;
      const rgb = colourAt(x + dx, z + dz);
      s[0] += rgb[0];
      s[1] += rgb[1];
      s[2] += rgb[2];
      n++;
    }
  }
  return [Math.round(s[0] / n), Math.round(s[1] / n), Math.round(s[2] / n)];
}
