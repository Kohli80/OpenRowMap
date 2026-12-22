// Terrain heights from the BEV laser scan terrain model (improve-visual-realism G3).
import type { LonLat, Vec2 } from './geo.ts';
import { toLaea } from './laea.ts';

/** What the sampling needs from a raster (`CogRaster` in the build, a stub in tests). */
export interface Raster {
  preload(minX: number, minY: number, maxX: number, maxY: number): Promise<void>;
  snapshot(): Promise<Map<number, Float32Array | null>>;
  sampler(loaded: Map<number, Float32Array | null>): (x: number, y: number) => number;
  release(): void;
}

/** Each vertex is the mean of a 3 x 3 pattern of samples this far apart (metres), against noise. */
export const DTM_SPREAD = 3;
/** Full DTM weight up to this distance from the path; falls to 0 at `DTM_END`. */
export const DTM_FULL = 1300;
export const DTM_END = 1500;

/** Weight of the DTM against the elevation tiles at a distance from the path. */
export function dtmWeight(distance: number): number {
  if (distance <= DTM_FULL) return 1;
  if (distance >= DTM_END) return 0;
  return (DTM_END - distance) / (DTM_END - DTM_FULL);
}

/**
 * Samples the DTM at the vertices (minX + c * step, minZ + r * step), c < cols, r < rows: the mean of the
 * 3 x 3 samples ±`DTM_SPREAD` m around each vertex that have data, or NaN if none has.
 * Loads the blocks for the area and releases them afterwards.
 */
export async function sampleDtm(
  dtm: Raster,
  toLonLat: (p: Vec2) => LonLat,
  area: { minX: number; minZ: number; cols: number; rows: number; step: number },
): Promise<Float32Array> {
  const { cols, rows, step } = area;
  const e = new Float64Array(cols * rows);
  const n = new Float64Array(cols * rows);
  let minE = Infinity;
  let maxE = -Infinity;
  let minN = Infinity;
  let maxN = -Infinity;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const g = toLonLat({ x: area.minX + c * step, z: area.minZ + r * step });
      const p = toLaea(g.lat, g.lon);
      const i = r * cols + c;
      e[i] = p.e;
      n[i] = p.n;
      minE = Math.min(minE, p.e);
      maxE = Math.max(maxE, p.e);
      minN = Math.min(minN, p.n);
      maxN = Math.max(maxN, p.n);
    }
  }
  const pad = DTM_SPREAD + 2;
  await dtm.preload(minE - pad, minN - pad, maxE + pad, maxN + pad);
  const sample = dtm.sampler(await dtm.snapshot());
  const out = new Float32Array(cols * rows);
  for (let i = 0; i < out.length; i++) {
    let sum = 0;
    let count = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const v = sample(e[i] + dx * DTM_SPREAD, n[i] + dy * DTM_SPREAD);
        if (Number.isNaN(v)) continue;
        sum += v;
        count++;
      }
    }
    out[i] = count ? sum / count : NaN;
  }
  dtm.release();
  return out;
}
