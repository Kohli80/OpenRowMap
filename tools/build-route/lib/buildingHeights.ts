// Building heights measured in the laser scan (improve-visual-realism G8).
import type { Vec2 } from './geo.ts';

/** Lattice spacing of the samples inside a footprint, metres. */
export const SAMPLE_SPACING = 1;
/** Samples keep at least this distance from the outline, so walls and eaves next to it do not count. */
export const SAMPLE_INSET = 1;
/** Fewer samples than this give no measurement. */
export const MIN_SAMPLES = 4;
/** Measured heights outside this range are ignored (demolished, not built yet, or a crane). */
export const MIN_MEASURED = 2;
export const MAX_MEASURED = 200;
/** The height is this percentile of the samples: the roof ridge, not a chimney. */
export const HEIGHT_PERCENTILE = 0.9;

function inRing(p: Vec2, ring: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

function distanceToRing(p: Vec2, ring: Vec2[]): number {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j];
    const b = ring[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2));
    best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz));
  }
  return best;
}

/** Lattice points inside the outer ring, outside the holes, at least `SAMPLE_INSET` from every ring. */
export function footprintSamples(rings: Vec2[][]): Vec2[] {
  const [outer, ...holes] = rings;
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const p of outer) {
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    z0 = Math.min(z0, p.z);
    z1 = Math.max(z1, p.z);
  }
  const out: Vec2[] = [];
  for (let z = Math.ceil(z0 / SAMPLE_SPACING) * SAMPLE_SPACING; z <= z1; z += SAMPLE_SPACING) {
    for (let x = Math.ceil(x0 / SAMPLE_SPACING) * SAMPLE_SPACING; x <= x1; x += SAMPLE_SPACING) {
      const p = { x, z };
      if (!inRing(p, outer) || holes.some((h) => inRing(p, h))) continue;
      if (rings.some((r) => distanceToRing(p, r) < SAMPLE_INSET)) continue;
      out.push(p);
    }
  }
  return out;
}

export type HeightMeasurement =
  | { kind: 'measured'; height: number }
  /** Enough samples, but the height is out of range. */
  | { kind: 'rejected'; height: number }
  /** Too small, or outside the laser scan. */
  | { kind: 'none' };

/** The height above ground from the samples (DSM - DTM, NaN for no data). */
export function measureHeight(values: number[]): HeightMeasurement {
  const v = values.filter((x) => !Number.isNaN(x)).sort((a, b) => a - b);
  if (v.length < MIN_SAMPLES) return { kind: 'none' };
  const height = v[Math.min(v.length - 1, Math.floor(HEIGHT_PERCENTILE * (v.length - 1) + 0.5))];
  if (height < MIN_MEASURED || height > MAX_MEASURED) return { kind: 'rejected', height };
  return { kind: 'measured', height };
}
