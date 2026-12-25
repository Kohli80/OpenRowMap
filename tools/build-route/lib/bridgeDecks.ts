// Bridge decks as measured and the roads beyond them (raise-bridges).
import type { Vec2 } from './geo.ts';
import { dist } from './geo.ts';
import type { OsmWay } from './osm.ts';

/** Spacing of the samples along a line, metres. */
export const DECK_SPACING = 15;
/** A sample this far off the curve of the deck is a vehicle, an arch or a hole in the scan. */
const TOLERANCE = 0.35;

/** The line with a point at least every `spacing` metres; its own points stay. */
export function densify(line: Vec2[], spacing = DECK_SPACING): Vec2[] {
  const out = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const n = Math.max(1, Math.ceil(dist(a, b) / spacing));
    for (let k = 1; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
  }
  return out;
}

export function alongOf(line: Vec2[]): number[] {
  const at = [0];
  for (let i = 1; i < line.length; i++) at.push(at[i - 1] + dist(line[i - 1], line[i]));
  return at;
}

const median = (v: number[]) => [...v].sort((a, b) => a - b)[(v.length - 1) >> 1];

/** Medians of five neighbours, then a mean of three: without vehicles, for lines that are no simple curve. */
export function smooth(h: number[]): number[] {
  const near = (v: number[], i: number, r: number) => v.slice(Math.max(0, i - r), i + r + 1);
  const m = h.map((_, i) => {
    const v = near(h, i, 2).filter((x) => !Number.isNaN(x));
    return v.length ? median(v) : NaN;
  });
  return m.map((_, i) => {
    const v = near(m, i, 1).filter((x) => !Number.isNaN(x));
    return v.reduce((a, b) => a + b, 0) / v.length;
  });
}

/**
 * The surface of a deck from heights scanned along it at distances `at`: the parabola most samples lie on. Arches,
 * cables and vehicles stand above it and are left out. A line that is no parabola, such as a ramp, is smoothed.
 */
export function fitDeck(at: number[], scanned: number[]): number[] {
  const ok = at.map((_, i) => i).filter((i) => !Number.isNaN(scanned[i]));
  if (ok.length < 3) return scanned;
  const L = at[at.length - 1] || 1;
  let best: { count: number; f: (t: number) => number } | undefined;
  for (let a = 0; a < ok.length; a++) for (let b = a + 1; b < ok.length; b++) for (let c = b + 1; c < ok.length; c++) {
    const [t0, t1, t2] = [at[ok[a]], at[ok[b]], at[ok[c]]];
    if (t2 - t0 < L * 0.5 || t1 - t0 < L * 0.15 || t2 - t1 < L * 0.15) continue;
    const [h0, h1, h2] = [scanned[ok[a]], scanned[ok[b]], scanned[ok[c]]];
    const f = (t: number) => (h0 * (t - t1) * (t - t2)) / ((t0 - t1) * (t0 - t2)) + (h1 * (t - t0) * (t - t2)) / ((t1 - t0) * (t1 - t2)) + (h2 * (t - t0) * (t - t1)) / ((t2 - t0) * (t2 - t1));
    // Decks are straight or arched, with a slope of no more than 8 %.
    if ([0, L / 4, L / 2, (3 * L) / 4].some((t) => Math.abs(f(t + L / 4) - f(t)) > 0.08 * (L / 4) + 0.2)) continue;
    const count = ok.filter((i) => Math.abs(scanned[i] - f(at[i])) < TOLERANCE).length;
    if (!best || count > best.count) best = { count, f };
  }
  const below = best ? ok.filter((i) => scanned[i] < best.f(at[i]) - TOLERANCE && scanned[i] > best.f(at[i]) - 5).length : 0;
  if (best && best.count >= ok.length * 0.45 && below <= ok.length * 0.15) return at.map(best.f);
  return smooth(scanned);
}

/** Ways that begin or end at the same point share its height: the mean, reached linearly over each way. */
export function joinHeights(lines: Array<{ points: Vec2[]; heights: number[] }>): void {
  const ends = lines.flatMap((l) => [0, l.points.length - 1].map((i) => ({ l, i, p: l.points[i] })));
  const shift = ends.map((e) => {
    const same = ends.filter((o) => dist(o.p, e.p) < 0.5);
    return same.reduce((s, o) => s + o.l.heights[o.i], 0) / same.length - e.l.heights[e.i];
  });
  lines.forEach((l, k) => {
    const at = alongOf(l.points);
    const L = at[at.length - 1] || 1;
    l.heights = l.heights.map((h, i) => h + shift[2 * k] + ((shift[2 * k + 1] - shift[2 * k]) * at[i]) / L);
  });
}

export interface RoadWay {
  id: number;
  nodes: number[];
  points: Vec2[];
  name?: string;
  /** Traffic only along its points. */
  oneway: boolean;
  /** On a bridge or viaduct. */
  raised: boolean;
  tunnel: boolean;
}

/** A point on the way beyond a bridge, with the kind of the piece that leads to it. */
export type LeadPoint = Vec2 & { raised: boolean; tunnel: boolean };
/** Metres into a tunnel after which traffic is out of sight. */
const INTO_TUNNEL = 45;

export function toRoadWays(ways: OsmWay[], toLocal: (p: { lat: number; lon: number }) => Vec2): RoadWay[] {
  return ways
    .filter((w) => w.geometry?.length > 1 && w.nodes.length === w.geometry.length)
    .map((w) => ({ id: w.id, nodes: w.nodes, points: w.geometry.map(toLocal), name: w.tags?.name, oneway: w.tags?.oneway === 'yes' || w.tags?.highway === 'motorway', raised: !!w.tags?.bridge && w.tags.bridge !== 'no', tunnel: !!w.tags?.tunnel && w.tags.tunnel !== 'no' }));
}

/**
 * The road or track leading on from the end of a bridge at `end`, whose last piece runs along `dir`: straight ahead
 * at every junction, up to `reach` metres. Empty if none starts within `snap` metres.
 */
export function leadOn(end: Vec2, dir: Vec2, ways: RoadWay[], reach: number, snap: number): LeadPoint[] {
  const unit = (a: Vec2, b: Vec2): Vec2 => {
    const d = dist(a, b) || 1;
    return { x: (b.x - a.x) / d, z: (b.z - a.z) / d };
  };
  const dot = (a: Vec2, b: Vec2) => a.x * b.x + a.z * b.z;
  // Where to get on: the point ahead that is nearest to the line of the bridge.
  let start: { w: RoadWay; i: number; step: 1 | -1; score: number } | undefined;
  for (const w of ways) w.points.forEach((p, i) => {
    const off = dist(end, p);
    if (off > snap) return;
    const ahead = (p.x - end.x) * dir.x + (p.z - end.z) * dir.z;
    if (ahead < -0.5) return;
    for (const step of [1, -1] as const) {
      const q = w.points[i + step];
      if (!q) continue;
      const turn = dot(unit(p, q), dir);
      if (turn < 0.75) continue;
      const score = off + 25 * (1 - turn);
      if (!start || score < start.score) start = { w, i, step, score };
    }
  });
  if (!start) return [];
  const at = new Map<number, Array<{ w: RoadWay; i: number }>>();
  for (const w of ways) w.nodes.forEach((n, i) => at.set(n, [...(at.get(n) ?? []), { w, i }]));
  const out: LeadPoint[] = [];
  let { w, i, step } = start;
  let length = dist(end, w.points[i]);
  if (length > 0.5) out.push({ ...w.points[i], raised: false, tunnel: false });
  let last = end;
  let heading = dir;
  let limit = reach;
  const seen = new Set<number>([w.nodes[i]]);
  while (length < limit) {
    const here = w.points[i];
    // Every way through this node, both directions; the straightest wins, the same name a little ahead.
    let next: { w: RoadWay; i: number; step: 1 | -1; score: number } | undefined;
    for (const o of at.get(w.nodes[i]) ?? []) for (const s of [1, -1] as const) {
      const q = o.w.points[o.i + s];
      if (!q || seen.has(o.w.nodes[o.i + s])) continue;
      const turn = dot(unit(here, q), heading);
      if (turn < 0.6) continue;
      const score = turn + (o.w.name && o.w.name === w.name ? 0.08 : 0);
      if (!next || score > next.score) next = { w: o.w, i: o.i, step: s, score };
    }
    if (!next) break;
    ({ w, step } = next);
    i = next.i + step;
    seen.add(w.nodes[i]);
    last = here;
    const p = w.points[i];
    const piece = dist(last, p);
    if (w.tunnel) limit = Math.min(limit, length + INTO_TUNNEL);
    if (length + piece > limit) {
      const f = (limit - length) / piece;
      out.push({ x: last.x + (p.x - last.x) * f, z: last.z + (p.z - last.z) * f, raised: w.raised, tunnel: w.tunnel });
      break;
    }
    out.push({ ...p, raised: w.raised, tunnel: w.tunnel });
    length += piece;
    if (piece > 0.5) heading = unit(last, p);
  }
  return out;
}

/**
 * Heights along a road that leaves a deck of height `deck`: on the ground, or as given where it runs on a bridge, and
 * never steeper than `slope`. Falls too steep for that become ramps.
 */
export function rampHeights(at: number[], deck: number, wanted: number[], slope: number): number[] {
  const h = [...wanted];
  h[0] = deck;
  for (let i = 1; i < h.length; i++) h[i] = Math.max(h[i], h[i - 1] - slope * (at[i] - at[i - 1]));
  for (let i = h.length - 2; i > 0; i--) h[i] = Math.max(h[i], h[i + 1] - slope * (at[i + 1] - at[i]));
  return h;
}
