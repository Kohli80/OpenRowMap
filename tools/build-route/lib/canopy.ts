// Canopy height model from the BEV laser scan (add-realistic-vegetation V2, V3).
import type { CogRaster } from './cog.ts';
import type { LonLat, Vec2 } from './geo.ts';
import { toLaea } from './laea.ts';
import { rasteriseUnion } from './vegetation.ts';

/** A square 1 m grid of vertices: value i belongs to (minX + i % size, minZ + floor(i / size)). */
export interface CanopyGrid {
  minX: number;
  minZ: number;
  size: number;
}

export interface CanopyMasks {
  /** Water areas (outer ring plus holes). */
  water: Array<{ outer: Vec2[]; holes: Vec2[][] }>;
  /** Building and landmark footprints; grown by `FOOTPRINT_GROWTH` cells. */
  footprints: Array<{ outer: Vec2[]; holes: Vec2[][] }>;
  /** Bridge decks, weir and dam lines with their width; closed dams as areas. */
  decks: Array<{ points: Vec2[]; width: number; area?: boolean }>;
}

/** Cells are 1 m; a footprint is grown by this many cells in every direction (~1.5-2 m). */
export const FOOTPRINT_GROWTH = 2;
/** Spacing of the lattice on which the exact EPSG:3035 transform is computed; cells in between interpolate. */
const LATTICE = 40;

/**
 * Samples DSM - DTM onto the grid. Returns the raw canopy height (NaN where either raster has no data).
 * Blocks are fetched for the grid's footprint in EPSG:3035 and released afterwards.
 */
export async function sampleCanopy(
  dsm: CogRaster,
  dtm: CogRaster,
  toLonLat: (p: Vec2) => LonLat,
  grid: CanopyGrid,
): Promise<Float32Array> {
  const { size } = grid;
  const steps = Math.ceil((size - 1) / LATTICE);
  const n = steps + 1;
  const le = new Float64Array(n * n);
  const ln = new Float64Array(n * n);
  let minE = Infinity;
  let maxE = -Infinity;
  let minN = Infinity;
  let maxN = -Infinity;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const g = toLonLat({ x: grid.minX + i * LATTICE, z: grid.minZ + j * LATTICE });
      const p = toLaea(g.lat, g.lon);
      le[j * n + i] = p.e;
      ln[j * n + i] = p.n;
      minE = Math.min(minE, p.e);
      maxE = Math.max(maxE, p.e);
      minN = Math.min(minN, p.n);
      maxN = Math.max(maxN, p.n);
    }
  }
  await Promise.all([dsm.preload(minE - 2, minN - 2, maxE + 2, maxN + 2), dtm.preload(minE - 2, minN - 2, maxE + 2, maxN + 2)]);
  const top = dsm.sampler(await dsm.snapshot());
  const ground = dtm.sampler(await dtm.snapshot());
  const out = new Float32Array(size * size);
  for (let r = 0; r < size; r++) {
    const fj = r / LATTICE;
    const j = Math.min(steps - 1, Math.floor(fj));
    const ty = fj - j;
    for (let c = 0; c < size; c++) {
      const fi = c / LATTICE;
      const i = Math.min(steps - 1, Math.floor(fi));
      const tx = fi - i;
      const k = j * n + i;
      const e = (le[k] * (1 - tx) + le[k + 1] * tx) * (1 - ty) + (le[k + n] * (1 - tx) + le[k + n + 1] * tx) * ty;
      const no = (ln[k] * (1 - tx) + ln[k + 1] * tx) * (1 - ty) + (ln[k + n] * (1 - tx) + ln[k + n + 1] * tx) * ty;
      out[r * size + c] = top(e, no) - ground(e, no);
    }
  }
  dsm.release();
  dtm.release();
  return out;
}

/** 3 x 3 median; NaN neighbours are ignored, a cell that is NaN stays NaN. Edges use the cells that exist. */
export function median3(src: Float32Array, size: number): Float32Array {
  const out = new Float32Array(src.length);
  const v: number[] = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const self = src[r * size + c];
      if (Number.isNaN(self)) {
        out[r * size + c] = NaN;
        continue;
      }
      v.length = 0;
      for (let dr = -1; dr <= 1; dr++) {
        const rr = r + dr;
        if (rr < 0 || rr >= size) continue;
        for (let dc = -1; dc <= 1; dc++) {
          const cc = c + dc;
          if (cc < 0 || cc >= size) continue;
          const x = src[rr * size + cc];
          if (!Number.isNaN(x)) v.push(x);
        }
      }
      v.sort((a, b) => a - b);
      const m = v.length >> 1;
      out[r * size + c] = v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
    }
  }
  return out;
}

/** Mask kinds, as written by `maskGrid`: 0 free, 1 water, 2 footprint, 3 deck. */
export const MASK_WATER = 1;
export const MASK_FOOTPRINT = 2;
export const MASK_DECK = 3;

/** Rasterises the masks onto the grid (later kinds win where they overlap). */
export function maskGrid(masks: CanopyMasks, grid: CanopyGrid): Uint8Array {
  const { size } = grid;
  const g = { width: size, height: size, minX: grid.minX, minZ: grid.minZ, cellSize: 1 };
  const maxX = grid.minX + size - 1;
  const maxZ = grid.minZ + size - 1;
  const touches = (ring: Vec2[], margin: number) => {
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (const p of ring) {
      x0 = Math.min(x0, p.x);
      x1 = Math.max(x1, p.x);
      z0 = Math.min(z0, p.z);
      z1 = Math.max(z1, p.z);
    }
    return x1 >= grid.minX - margin && x0 <= maxX + margin && z1 >= grid.minZ - margin && z0 <= maxZ + margin;
  };
  const out = new Uint8Array(size * size);

  const water = rasteriseUnion(masks.water.filter((p) => touches(p.outer, 0)), g);
  for (let i = 0; i < out.length; i++) if (water[i]) out[i] = MASK_WATER;

  const feet = rasteriseUnion(masks.footprints.filter((p) => touches(p.outer, FOOTPRINT_GROWTH)), g);
  const R = FOOTPRINT_GROWTH;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!feet[r * size + c]) continue;
      for (let dr = -R; dr <= R; dr++) {
        for (let dc = -R; dc <= R; dc++) {
          if (dr * dr + dc * dc > R * R) continue;
          const rr = r + dr;
          const cc = c + dc;
          if (rr >= 0 && cc >= 0 && rr < size && cc < size) out[rr * size + cc] = MASK_FOOTPRINT;
        }
      }
    }
  }

  const areas = masks.decks.filter((d) => d.area && touches(d.points, 0)).map((d) => ({ outer: d.points, holes: [] }));
  const dams = rasteriseUnion(areas, g);
  for (let i = 0; i < out.length; i++) if (dams[i]) out[i] = MASK_DECK;
  for (const d of masks.decks) {
    if (d.area) continue;
    const half = d.width / 2 + 1;
    if (!touches(d.points, half)) continue;
    for (let s = 1; s < d.points.length; s++) {
      const a = d.points[s - 1];
      const b = d.points[s];
      const c0 = Math.max(0, Math.floor(Math.min(a.x, b.x) - half - grid.minX));
      const c1 = Math.min(size - 1, Math.ceil(Math.max(a.x, b.x) + half - grid.minX));
      const r0 = Math.max(0, Math.floor(Math.min(a.z, b.z) - half - grid.minZ));
      const r1 = Math.min(size - 1, Math.ceil(Math.max(a.z, b.z) + half - grid.minZ));
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len2 = dx * dx + dz * dz || 1;
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const px = grid.minX + c - a.x;
          const pz = grid.minZ + r - a.z;
          const t = Math.max(0, Math.min(1, (px * dx + pz * dz) / len2));
          if (Math.hypot(px - t * dx, pz - t * dz) <= half) out[r * size + c] = MASK_DECK;
        }
      }
    }
  }
  return out;
}

/**
 * The canopy height model: median-filtered DSM - DTM, 0 under masks, beyond `maxDistance` from the path
 * and where it is negative; NaN where there is no data.
 */
export function canopyModel(
  raw: Float32Array,
  mask: Uint8Array,
  grid: CanopyGrid,
  distanceToPath: (p: Vec2) => number,
  maxDistance: number,
): Float32Array {
  const { size } = grid;
  const chm = median3(raw, size);
  // Distance on a coarse lattice, interpolated: the exact distance per cell would dominate the build time.
  const step = 20;
  const n = Math.ceil((size - 1) / step) + 1;
  const d = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) d[j * n + i] = distanceToPath({ x: grid.minX + i * step, z: grid.minZ + j * step });
  for (let r = 0; r < size; r++) {
    const fj = r / step;
    const j = Math.min(n - 2, Math.floor(fj));
    const ty = fj - j;
    for (let c = 0; c < size; c++) {
      const k = r * size + c;
      if (Number.isNaN(chm[k])) continue;
      const fi = c / step;
      const i = Math.min(n - 2, Math.floor(fi));
      const tx = fi - i;
      const q = j * n + i;
      const dist = (d[q] * (1 - tx) + d[q + 1] * tx) * (1 - ty) + (d[q + n] * (1 - tx) + d[q + n + 1] * tx) * ty;
      if (mask[k] || dist > maxDistance || chm[k] < 0) chm[k] = 0;
    }
  }
  return chm;
}
