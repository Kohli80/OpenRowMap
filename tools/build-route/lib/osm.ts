import { fetchCached } from './fetchCached.ts';
import type { LonLat } from './geo.ts';

/** Public Overpass instances, tried in order (see wiki.openstreetmap.org/wiki/Overpass_API). */
const OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

/** [south, west, north, east] */
export type BBox = [number, number, number, number];

export interface OsmWay {
  type: 'way';
  id: number;
  nodes: number[];
  geometry: Array<{ lat: number; lon: number }>;
  tags?: Record<string, string>;
}

export interface OsmRelation {
  type: 'relation';
  id: number;
  members: Array<{ type: string; role: string; geometry?: Array<{ lat: number; lon: number }> }>;
  tags?: Record<string, string>;
}

export async function overpass(cacheDir: string, query: string): Promise<Array<OsmWay | OsmRelation>> {
  // A JSON answer starts with '{'; mirrors with a broken database send an HTML error page with status 200.
  const bytes = await fetchCached(cacheDir, OVERPASS_URLS, { data: query }, (b) => b.subarray(0, 64).toString('utf8').trimStart().startsWith('{'));
  return JSON.parse(bytes.toString('utf8')).elements;
}

const bboxString = (b: BBox) => b.join(',');

export async function fetchRiverLines(cacheDir: string, name: string, bbox: BBox): Promise<OsmWay[]> {
  const q = `[out:json][timeout:120];way["waterway"="river"]["name"="${name}"](${bboxString(bbox)});out body geom;`;
  return (await overpass(cacheDir, q)).filter((e): e is OsmWay => e.type === 'way');
}

export async function fetchRiverAreas(cacheDir: string, bbox: BBox): Promise<Array<OsmWay | OsmRelation>> {
  const b = bboxString(bbox);
  const q = `[out:json][timeout:180];(way["natural"="water"]["water"="river"](${b});relation["natural"="water"]["water"="river"](${b}););out body geom;`;
  return overpass(cacheDir, q);
}

export interface Polygon {
  outer: LonLat[];
  holes: LonLat[][];
}

const key = (p: LonLat) => `${p.lon.toFixed(7)},${p.lat.toFixed(7)}`;

/** Joins open way segments into closed rings by matching end points. Unclosable chains are dropped. */
export function assembleRings(segments: LonLat[][]): LonLat[][] {
  const pending = segments.map((s) => s.slice());
  const rings: LonLat[][] = [];
  while (pending.length > 0) {
    let ring = pending.pop()!;
    let grew = true;
    while (key(ring[0]) !== key(ring[ring.length - 1]) && grew) {
      grew = false;
      const end = key(ring[ring.length - 1]);
      for (let i = 0; i < pending.length; i++) {
        const s = pending[i];
        if (key(s[0]) === end) ring = ring.concat(s.slice(1));
        else if (key(s[s.length - 1]) === end) ring = ring.concat(s.slice(0, -1).reverse());
        else continue;
        pending.splice(i, 1);
        grew = true;
        break;
      }
    }
    if (ring.length >= 4 && key(ring[0]) === key(ring[ring.length - 1])) rings.push(ring);
  }
  return rings;
}

/** Converts OSM water areas (closed ways and multipolygon relations) into polygons with holes. */
export function toPolygons(elements: Array<OsmWay | OsmRelation>, inside: (p: LonLat, ring: LonLat[]) => boolean): Polygon[] {
  const polygons: Polygon[] = [];
  for (const e of elements) {
    if (e.type === 'way') {
      const ring = e.geometry.map((g) => ({ lon: g.lon, lat: g.lat }));
      if (ring.length >= 4 && key(ring[0]) === key(ring[ring.length - 1])) polygons.push({ outer: ring, holes: [] });
      continue;
    }
    const segs = (role: string) =>
      e.members
        .filter((m) => m.type === 'way' && m.role === role && m.geometry && m.geometry.length > 1)
        .map((m) => m.geometry!.map((g) => ({ lon: g.lon, lat: g.lat })));
    const outers = assembleRings(segs('outer'));
    const inners = assembleRings(segs('inner'));
    for (const outer of outers) {
      polygons.push({ outer, holes: inners.filter((inner) => inside(inner[0], outer)) });
    }
  }
  return polygons;
}
