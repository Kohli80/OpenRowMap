// Ground occlusion under crowns and next to buildings, baked into the detail imagery (improve-visual-realism G2).
import type { CanopyGrid } from './canopy.ts';
import type { Vec2 } from './geo.ts';

/** Cells higher than this above the ground (raw DSM - DTM) block sky light: crowns and buildings. */
export const OCCLUDER_HEIGHT = 2.5;
/** Box blur radius in cells (1 m), applied twice: a soft fall-off of about 4 m. */
export const OCCLUSION_BLUR = 2;
/** Light under full cover. */
export const OCCLUSION_STRENGTH = 0.45;
/** The darkening fades out between these distances from the path, where the trees end. */
export const OCCLUSION_FADE_START = 900;
export const OCCLUSION_FADE_END = 1000;

/** One pass of a separable box blur with the given radius; edges use the cells that exist. */
export function boxBlur(src: Float32Array, size: number, radius: number): Float32Array {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      let sum = 0;
      let n = 0;
      for (let k = Math.max(0, c - radius); k <= Math.min(size - 1, c + radius); k++) {
        sum += src[r * size + k];
        n++;
      }
      tmp[r * size + c] = sum / n;
    }
  }
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      let sum = 0;
      let n = 0;
      for (let k = Math.max(0, r - radius); k <= Math.min(size - 1, r + radius); k++) {
        sum += tmp[k * size + c];
        n++;
      }
      out[r * size + c] = sum / n;
    }
  }
  return out;
}

/** 1 near the path, falling to 0 between the fade distances. */
export function occlusionFade(distance: number): number {
  if (distance <= OCCLUSION_FADE_START) return 1;
  if (distance >= OCCLUSION_FADE_END) return 0;
  return (OCCLUSION_FADE_END - distance) / (OCCLUSION_FADE_END - OCCLUSION_FADE_START);
}

/**
 * Light factor per grid vertex: 1 in the open, down to 1 - OCCLUSION_STRENGTH under full cover.
 * `raw` is DSM - DTM on the grid (NaN for no data, which counts as open).
 */
export function groundLight(raw: Float32Array, grid: CanopyGrid, distanceToPath: (p: Vec2) => number): Float32Array {
  const { size } = grid;
  const cover = new Float32Array(size * size);
  for (let i = 0; i < cover.length; i++) cover[i] = raw[i] > OCCLUDER_HEIGHT ? 1 : 0;
  const soft = boxBlur(boxBlur(cover, size, OCCLUSION_BLUR), size, OCCLUSION_BLUR);
  // Distance on a coarse lattice, interpolated.
  const step = 20;
  const n = Math.ceil((size - 1) / step) + 1;
  const f = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) f[j * n + i] = occlusionFade(distanceToPath({ x: grid.minX + i * step, z: grid.minZ + j * step }));
  const out = new Float32Array(size * size);
  for (let r = 0; r < size; r++) {
    const fj = r / step;
    const j = Math.min(n - 2, Math.floor(fj));
    const ty = fj - j;
    for (let c = 0; c < size; c++) {
      const fi = c / step;
      const i = Math.min(n - 2, Math.floor(fi));
      const tx = fi - i;
      const q = j * n + i;
      const fade = (f[q] * (1 - tx) + f[q + 1] * tx) * (1 - ty) + (f[q + n] * (1 - tx) + f[q + n + 1] * tx) * ty;
      out[r * size + c] = 1 - OCCLUSION_STRENGTH * soft[r * size + c] * fade;
    }
  }
  return out;
}

/** Bilinear lookup of a grid value at a point; points outside clamp to the edge. */
export function gridSample(values: Float32Array, grid: CanopyGrid, x: number, z: number): number {
  const { size } = grid;
  const fc = Math.min(size - 1.0001, Math.max(0, x - grid.minX));
  const fr = Math.min(size - 1.0001, Math.max(0, z - grid.minZ));
  const c = Math.floor(fc);
  const r = Math.floor(fr);
  const tx = fc - c;
  const tz = fr - r;
  const k = r * size + c;
  return (values[k] * (1 - tx) + values[k + 1] * tx) * (1 - tz) + (values[k + size] * (1 - tx) + values[k + size + 1] * tx) * tz;
}
