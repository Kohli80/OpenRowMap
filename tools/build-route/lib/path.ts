import { dist, type Vec2 } from './geo.ts';

export interface GraphNode extends Vec2 {
  id: number;
}

/**
 * Shortest path through a graph of OSM nodes (ways share node ids).
 * `edges` are consecutive node pairs of every way; the graph is undirected.
 */
export function shortestPath(
  nodes: Map<number, Vec2>,
  edges: Array<[number, number]>,
  from: number,
  to: number,
): number[] {
  const adj = new Map<number, Array<[number, number]>>();
  for (const [a, b] of edges) {
    const w = dist(nodes.get(a)!, nodes.get(b)!);
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a)!.push([b, w]);
    adj.get(b)!.push([a, w]);
  }

  const best = new Map<number, number>([[from, 0]]);
  const prev = new Map<number, number>();
  const open = new Set<number>([from]);
  const done = new Set<number>();
  while (open.size > 0) {
    let current = -1;
    let currentCost = Infinity;
    for (const id of open) {
      const c = best.get(id)!;
      if (c < currentCost) {
        currentCost = c;
        current = id;
      }
    }
    open.delete(current);
    if (current === to) break;
    done.add(current);
    for (const [next, w] of adj.get(current) ?? []) {
      if (done.has(next)) continue;
      const cost = currentCost + w;
      if (cost < (best.get(next) ?? Infinity)) {
        best.set(next, cost);
        prev.set(next, current);
        open.add(next);
      }
    }
  }
  if (!best.has(to)) throw new Error(`No path from node ${from} to node ${to}`);

  const result = [to];
  while (result[0] !== from) result.unshift(prev.get(result[0])!);
  return result;
}

/** Id of the node closest to `p`. */
export function nearestNode(nodes: Map<number, Vec2>, p: Vec2): number {
  let bestId = -1;
  let bestD = Infinity;
  for (const [id, n] of nodes) {
    const d = dist(n, p);
    if (d < bestD) {
      bestD = d;
      bestId = id;
    }
  }
  return bestId;
}

/** Chaikin corner cutting; keeps both end points. */
export function chaikin(points: Vec2[], iterations: number): Vec2[] {
  let pts = points;
  for (let it = 0; it < iterations; it++) {
    const out: Vec2[] = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      out.push({ x: 0.75 * a.x + 0.25 * b.x, z: 0.75 * a.z + 0.25 * b.z });
      out.push({ x: 0.25 * a.x + 0.75 * b.x, z: 0.25 * a.z + 0.75 * b.z });
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  return pts;
}

/** Cuts `metres` off the end of a polyline, interpolating the new end point. */
export function trimEnd(points: Vec2[], metres: number): Vec2[] {
  if (metres <= 0) return points;
  let total = 0;
  for (let i = 1; i < points.length; i++) total += dist(points[i - 1], points[i]);
  const keep = total - metres;
  if (keep <= 0) throw new Error(`Cannot trim ${metres} m from a ${total.toFixed(0)} m path`);
  const out: Vec2[] = [points[0]];
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    const seg = dist(points[i - 1], points[i]);
    if (walked + seg >= keep) {
      const t = (keep - walked) / seg;
      out.push({ x: points[i - 1].x + (points[i].x - points[i - 1].x) * t, z: points[i - 1].z + (points[i].z - points[i - 1].z) * t });
      return out;
    }
    walked += seg;
    out.push(points[i]);
  }
  return out;
}

export interface PathSample extends Vec2 {
  /** Cumulative distance from the start in metres. */
  d: number;
}

/**
 * Resamples a polyline at equal arc-length steps close to `step` metres.
 * The spacing is adjusted so the last sample lands exactly on the end point.
 */
export function resample(points: Vec2[], step: number): { samples: PathSample[]; spacing: number } {
  const cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + dist(points[i - 1], points[i]));
  const length = cum[cum.length - 1];
  const count = Math.max(1, Math.round(length / step));
  const spacing = length / count;

  const samples: PathSample[] = [];
  let seg = 0;
  for (let k = 0; k <= count; k++) {
    const d = k === count ? length : k * spacing;
    while (seg < points.length - 2 && cum[seg + 1] < d) seg++;
    const segLen = cum[seg + 1] - cum[seg];
    const t = segLen > 0 ? (d - cum[seg]) / segLen : 0;
    const a = points[seg];
    const b = points[seg + 1];
    samples.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, d });
  }
  return { samples, spacing };
}

/** Running median over a window, then forced non-decreasing (water rises going upstream). */
export function smoothWaterLevel(raw: number[], window: number): number[] {
  const half = Math.floor(window / 2);
  const median = raw.map((_, i) => {
    const slice = raw.slice(Math.max(0, i - half), Math.min(raw.length, i + half + 1)).sort((a, b) => a - b);
    return slice[Math.floor(slice.length / 2)];
  });
  for (let i = 1; i < median.length; i++) median[i] = Math.max(median[i], median[i - 1]);
  return median;
}
