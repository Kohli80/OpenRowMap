// Bridges, weirs and dams across the route's water (design R6).
import type { CrossingKind } from '../../../src/route/routeFormat.ts';
import { pointInRing, type LonLat, type Vec2 } from './geo.ts';
import { overpass, type BBox, type OsmWay } from './osm.ts';
import type { LocalPolygon } from './water.ts';
import { parseMetres } from './buildings.ts';

export interface OsmCrossing {
  kind: CrossingKind;
  name?: string;
  tags: Record<string, string>;
  line: LonLat[];
}

export async function fetchCrossings(cacheDir: string, bbox: BBox): Promise<OsmCrossing[]> {
  const b = bbox.join(',');
  const q =
    `[out:json][timeout:180];(` +
    `way["bridge"]["bridge"!="no"]["highway"](${b});way["bridge"]["bridge"!="no"]["railway"](${b});` +
    `way["waterway"~"^(weir|dam)$"](${b});` +
    `);out body geom;`;
  const out: OsmCrossing[] = [];
  for (const e of await overpass(cacheDir, q)) {
    if (e.type !== 'way') continue;
    const w = e as OsmWay;
    const tags = w.tags ?? {};
    const kind: CrossingKind = tags.waterway === 'weir' ? 'weir' : tags.waterway === 'dam' ? 'dam' : 'bridge';
    const name = tags['bridge:name'] ?? tags.name;
    out.push({ kind, name, tags, line: w.geometry.map((g) => ({ lon: g.lon, lat: g.lat })) });
  }
  return out;
}

function segmentsIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const cross = (o: Vec2, p: Vec2, q: Vec2) => (p.x - o.x) * (q.z - o.z) - (p.z - o.z) * (q.x - o.x);
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/** True if the line runs over the water: a point inside a polygon, or a segment crossing a ring. */
export function crossesWater(line: Vec2[], polygons: LocalPolygon[]): boolean {
  const inside = (p: Vec2) => polygons.some((w) => pointInRing(p, w.outer) && !w.holes.some((h) => pointInRing(p, h)));
  if (line.some(inside)) return true;
  for (const w of polygons) {
    for (const ring of [w.outer, ...w.holes]) {
      for (let i = 1; i < line.length; i++) {
        for (let j = 0, k = ring.length - 1; j < ring.length; k = j++) {
          if (segmentsIntersect(line[i - 1], line[i], ring[k], ring[j])) return true;
        }
      }
    }
  }
  return false;
}

/**
 * Parts of a line that run over water, sampled every `step` metres and extended by `extend`
 * metres onto the banks. Used for weirs and dams, whose OSM lines often continue along embankments.
 */
export function clipToWater(line: Vec2[], polygons: LocalPolygon[], extend = 20, step = 5): Vec2[][] {
  const inside = (p: Vec2) => polygons.some((w) => pointInRing(p, w.outer) && !w.holes.some((h) => pointInRing(p, h)));
  const dense: Vec2[] = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
    for (let k = 1; k <= n; k++) dense.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
  }
  const wet = dense.map(inside);
  const pad = Math.round(extend / step);
  const keep = wet.map((_, i) => wet.slice(Math.max(0, i - pad), i + pad + 1).some(Boolean));
  const runs: Vec2[][] = [];
  let run: Vec2[] = [];
  dense.forEach((p, i) => {
    if (keep[i]) run.push(p);
    else if (run.length) {
      runs.push(run);
      run = [];
    }
  });
  if (run.length) runs.push(run);
  return runs.filter((r) => r.length >= 2);
}

/** Deck or wall width in metres: `width` tag, else by road or rail type. */
export function crossingWidth(c: Pick<OsmCrossing, 'kind' | 'tags'>): number {
  const tagged = parseMetres(c.tags.width);
  if (tagged !== undefined) return tagged;
  if (c.kind === 'dam') return 12;
  if (c.kind === 'weir') return 5;
  const byType: Record<string, number> = {
    motorway: 28,
    trunk: 24,
    primary: 20,
    secondary: 14,
    tertiary: 11,
    residential: 9,
    unclassified: 8,
    service: 6,
    footway: 4,
    cycleway: 4,
    path: 3,
    pedestrian: 6,
  };
  if (c.tags.railway) return 9;
  return byType[c.tags.highway] ?? 8;
}

/** Minimum clearance of a bridge deck above the water, for shipping on the Danube. */
export const BRIDGE_CLEARANCE = 9;

/**
 * Deck or crest height at each point: interpolated between the ground at both ends,
 * and for bridges at least the clearance above the water.
 */
export function crossingHeights(kind: CrossingKind, line: Vec2[], groundAt: (p: Vec2) => number, waterLevel: number): number[] {
  const along = [0];
  for (let i = 1; i < line.length; i++) along.push(along[i - 1] + Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z));
  const total = along[along.length - 1] || 1;
  const h0 = groundAt(line[0]);
  const h1 = groundAt(line[line.length - 1]);
  const minimum = kind === 'bridge' ? waterLevel + BRIDGE_CLEARANCE : waterLevel + 1;
  return along.map((s) => Math.max(minimum, h0 + ((h1 - h0) * s) / total));
}

/**
 * Distance along the path where a crossing line first crosses it, or undefined if it does not.
 * Used for the "bridge order" check (add-linz-landmarks L1).
 */
export function pathDistanceAt(samples: Array<Vec2 & { d: number }>, line: Vec2[]): number | undefined {
  let best: number | undefined;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    for (let j = 1; j < line.length; j++) {
      const c = line[j - 1];
      const d = line[j];
      if (!segmentsIntersect(a, b, c, d)) continue;
      // Parameter t along a-b of the intersection.
      const den = (b.x - a.x) * (d.z - c.z) - (b.z - a.z) * (d.x - c.x);
      const t = ((c.x - a.x) * (d.z - c.z) - (c.z - a.z) * (d.x - c.x)) / den;
      const at = a.d + (b.d - a.d) * t;
      if (best === undefined || at < best) best = at;
    }
  }
  return best;
}