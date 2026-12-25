import type { BuildingPart } from '../route/routeFormat';
import type { Ring, Vec3 } from './mesher';

// Curved towers are mapped as a pile of slices, each with the outline of its floors. Drawn one by one they look
// like steps; here piles are found and joined to one smooth skin.

/** Fewer slices are more likely real setbacks than a curve. */
const MIN_SLICES = 4;
/** Turns of an outline up to this angle count as a curve, sharper ones as an edge. */
const SMOOTH_TURN = Math.cos((38 * Math.PI) / 180);

/** Outline running clockwise seen from above (x east, z south). */
export function orient(ring: Ring): Ring {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return area > 0 ? ring : [...ring].reverse();
}

/** `ring` started at the point that fits `to` best, and the largest distance between matching points. */
export function align(ring: Ring, to: Ring): { ring: Ring; gap: number } {
  let best = 0;
  let least = Infinity;
  for (let s = 0; s < ring.length; s++) {
    let sum = 0;
    for (let i = 0; i < to.length && sum < least; i++) {
      const p = ring[(i + s) % ring.length];
      sum += (p[0] - to[i][0]) ** 2 + (p[1] - to[i][1]) ** 2;
    }
    if (sum < least) [least, best] = [sum, s];
  }
  const out = to.map((_, i) => ring[(i + best) % ring.length]);
  return { ring: out, gap: Math.max(...out.map((p, i) => Math.hypot(p[0] - to[i][0], p[1] - to[i][1]))) };
}

/** Points a round outline is compared with, evenly spread by angle; mappers use another number on every floor. */
const ROUND_STEPS = 48;

/** A round outline with ROUND_STEPS points, or undefined if it has corners. */
export function resampleRound(ring: Ring): Ring | undefined {
  const n = ring.length;
  if (n < 20) return undefined;
  for (let i = 0; i < n; i++) {
    const [a, b, c] = [ring[i], ring[(i + 1) % n], ring[(i + 2) % n]];
    const [ux, uz, vx, vz] = [b[0] - a[0], b[1] - a[1], c[0] - b[0], c[1] - b[1]];
    if (ux * vx + uz * vz < Math.cos((45 * Math.PI) / 180) * Math.hypot(ux, uz) * Math.hypot(vx, vz)) return undefined;
  }
  // The middle of the bounding box: unlike the mean of the points it does not depend on how they are spread.
  const xs = ring.map((p) => p[0]);
  const zs = ring.map((p) => p[1]);
  const [cx, cz] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
  return Array.from({ length: ROUND_STEPS }, (_, k): [number, number] => {
    const angle = (k / ROUND_STEPS) * 2 * Math.PI;
    const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
    let far = 0;
    for (let i = 0; i < n; i++) {
      const [ax, az] = [ring[i][0] - cx, ring[i][1] - cz];
      const [ex, ez] = [ring[(i + 1) % n][0] - cx - ax, ring[(i + 1) % n][1] - cz - az];
      const det = ex * dz - ez * dx;
      if (Math.abs(det) < 1e-9) continue;
      const s = (az * dx - ax * dz) / det;
      if (s >= -1e-9 && s <= 1 + 1e-9) far = Math.max(far, (ax + ex * s) * dx + (az + ez * s) * dz);
    }
    return [cx + dx * far, cz + dz * far];
  });
}

export interface Loft {
  /** Slices from bottom to top. */
  parts: BuildingPart[];
  /** Their outlines with matching points. */
  rings: Ring[];
  /** Small sloping pieces that mappers put into the steps; the skin replaces them. */
  fillers: BuildingPart[];
}

const toRing = (flat: Float32Array): Ring => Array.from({ length: flat.length / 2 }, (_, i): [number, number] => [flat[i * 2], flat[i * 2 + 1]]);

/** Finds the piles of slices among the parts. */
export function findLofts(parts: readonly BuildingPart[]): Loft[] {
  const starts = new Map<string, BuildingPart[]>();
  const outlines = new Map<BuildingPart, { ring: Ring; round: boolean }>();
  const key = (p: BuildingPart, y: number) => `${Math.round(y * 10)}_${outlines.get(p)!.round ? 'round' : p.rings[0].length}_${p.surface}_${p.wallColor}`;
  const usable = parts.filter((p) => p.roof === 'flat' && p.rings.length === 1 && p.rings[0].length >= 8 && (p.surface === 'glass' || p.surface === 'windows'));
  for (const p of usable) {
    const ring = orient(toRing(p.rings[0]));
    const round = resampleRound(ring);
    outlines.set(p, { ring: round ?? ring, round: round !== undefined });
  }
  for (const p of usable) starts.set(key(p, p.bottom), [...(starts.get(key(p, p.bottom)) ?? []), p]);
  const used = new Set<BuildingPart>();
  const out: Loft[] = [];
  for (const first of [...usable].sort((a, b) => a.bottom - b.bottom)) {
    if (used.has(first)) continue;
    const loft: Loft = { parts: [first], rings: [outlines.get(first)!.ring], fillers: [] };
    // A wider step than it is high would be a terrace; round towers may lean out or in a little more.
    const limit = outlines.get(first)!.round ? 1.3 : 0.9;
    for (;;) {
      const last = loft.parts[loft.parts.length - 1];
      const ring = loft.rings[loft.rings.length - 1];
      let next: { part: BuildingPart; ring: Ring; gap: number } | undefined;
      for (const p of starts.get(key(last, last.top)) ?? []) {
        if (used.has(p) || p === last || p.top <= p.bottom) continue;
        const fit = align(outlines.get(p)!.ring, ring);
        if (fit.gap < (next?.gap ?? Infinity)) next = { part: p, ...fit };
      }
      if (!next || next.gap > limit * Math.min(last.top - last.bottom, next.part.top - next.part.bottom)) break;
      loft.parts.push(next.part);
      loft.rings.push(next.ring);
    }
    const [a, b] = [loft.rings[0], loft.rings[loft.rings.length >> 1]];
    const moved = Math.max(...a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1])));
    if (loft.parts.length < MIN_SLICES || moved < 0.3) continue;
    for (const p of loft.parts) used.add(p);
    loft.fillers = findFillers(loft, parts);
    out.push(loft);
  }
  return out;
}

/** Triangles and quads with a sloping top of the same wall that lie on the outline of a slice. */
function findFillers(loft: Loft, parts: readonly BuildingPart[]): BuildingPart[] {
  const wall = loft.parts[0];
  return parts.filter((p) => {
    if (p.roof !== 'skillion' || p.rings[0].length > 8 || p.surface !== wall.surface || p.wallColor !== wall.wallColor) return false;
    const k = loft.parts.findIndex((s) => Math.abs(s.bottom - p.bottom) < 0.1);
    // Those above the last slice close the gap to its lid.
    const ring = k >= 0 ? loft.rings[k] : Math.abs(loft.parts[loft.parts.length - 1].top - p.bottom) < 0.1 ? loft.rings[loft.rings.length - 1] : undefined;
    if (!ring) return false;
    return toRing(p.rings[0]).every(([x, z]) => ring.some(([a, b]) => Math.hypot(a - x, b - z) < 6));
  });
}

const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const sum = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/**
 * Normals at both ends of every edge of an outline, rounded over gentle turns. `edges` holds one normal per edge.
 */
export function roundedNormals(edges: Vec3[]): Array<[Vec3, Vec3]> {
  const n = edges.length;
  const join = (a: Vec3, b: Vec3): Vec3 => (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] > SMOOTH_TURN ? unit(sum(a, b)) : a);
  return edges.map((e, i) => [join(e, edges[(i + n - 1) % n]), join(e, edges[(i + 1) % n])]);
}

export interface LoftQuad {
  points: [Vec3, Vec3, Vec3, Vec3];
  normals: [Vec3, Vec3, Vec3, Vec3];
  /** Metres along the outline (at the mean width) and height, for the facade pattern. */
  grid: Array<[number, number]>;
}

/** The skin through the middles of the slices. */
export function loftQuads(loft: Loft): LoftQuad[] {
  const { parts, rings } = loft;
  const last = parts.length - 1;
  const levels = [
    { y: parts[0].bottom, ring: rings[0] },
    ...parts.map((p, i) => ({ y: (p.bottom + p.top) / 2, ring: rings[i] })),
    { y: parts[last].top, ring: rings[last] },
  ];
  const n = rings[0].length;
  // Distance along the outline, averaged over all levels so the panes stand above each other.
  const along = [0];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    along.push(along[i] + rings.reduce((s, r) => s + Math.hypot(r[j][0] - r[i][0], r[j][1] - r[i][1]), 0) / rings.length);
  }
  const point = (k: number, i: number): Vec3 => [levels[k].ring[i % n][0], levels[k].y, levels[k].ring[i % n][1]];
  const faceNormal = (k: number, i: number): Vec3 => {
    const [a, b, c, d] = [point(k, i), point(k, i + 1), point(k + 1, i + 1), point(k + 1, i)];
    // Diagonals, which also suit quads that are not flat; outward for a clockwise outline.
    const p: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const q: Vec3 = [d[0] - b[0], d[1] - b[1], d[2] - b[2]];
    return unit([-(p[1] * q[2] - p[2] * q[1]), -(p[2] * q[0] - p[0] * q[2]), -(p[0] * q[1] - p[1] * q[0])]);
  };
  const bands = Array.from({ length: levels.length - 1 }, (_, k) => Array.from({ length: n }, (_, i) => faceNormal(k, i)));
  // Each level takes the mean of the bands above and below, then rounds around the corners.
  const atLevel = levels.map((_, k) => {
    const [lo, hi] = [bands[Math.max(0, k - 1)], bands[Math.min(bands.length - 1, k)]];
    return roundedNormals(lo.map((v, i) => unit(sum(v, hi[i]))));
  });
  const out: LoftQuad[] = [];
  for (let k = 0; k + 1 < levels.length; k++) {
    for (let i = 0; i < n; i++) {
      out.push({
        points: [point(k, i), point(k, i + 1), point(k + 1, i + 1), point(k + 1, i)],
        normals: [atLevel[k][i][0], atLevel[k][i][1], atLevel[k + 1][i][1], atLevel[k + 1][i][0]],
        grid: [[along[i], levels[k].y], [along[i + 1], levels[k].y], [along[i + 1], levels[k + 1].y], [along[i], levels[k + 1].y]],
      });
    }
  }
  return out;
}
