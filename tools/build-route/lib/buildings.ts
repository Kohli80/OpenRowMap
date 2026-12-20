// OSM buildings for the route asset (design R4).
import { assembleRings, overpass, type BBox, type OsmRelation, type OsmWay } from './osm.ts';
import type { LonLat, Vec2 } from './geo.ts';

/** Metres per storey, plus a roof allowance once per building. */
const LEVEL_HEIGHT = 3;
const ROOF_ALLOWANCE = 1;

/** Fallback height by `building` value, when OSM has neither height nor levels. */
const TYPE_HEIGHTS: Record<string, number> = {
  house: 7,
  detached: 7,
  semidetached_house: 7,
  terrace: 8,
  bungalow: 4,
  residential: 12,
  apartments: 12,
  dormitory: 12,
  church: 20,
  cathedral: 30,
  chapel: 8,
  industrial: 10,
  warehouse: 10,
  commercial: 12,
  office: 14,
  retail: 6,
  school: 10,
  hospital: 15,
  garage: 3,
  garages: 3,
  carport: 3,
  shed: 3,
  hut: 3,
  roof: 4,
  farm_auxiliary: 6,
  barn: 7,
  boathouse: 4,
};
const DEFAULT_HEIGHT = 8;

/** Parses OSM length values such as "12", "12.5", "12 m" or "12,5"; undefined if not a plain metre value. */
export function parseMetres(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(m)?\s*$/.exec(value);
  if (!m) return undefined;
  const v = Number(m[1].replace(',', '.'));
  return v > 0 ? v : undefined;
}

/** Height of a building above ground: `height` tag, else levels, else by building type. */
export function buildingHeight(tags: Record<string, string>): number {
  const height = parseMetres(tags.height);
  if (height !== undefined) return height;
  const levels = parseMetres(tags['building:levels']);
  if (levels !== undefined) return levels * LEVEL_HEIGHT + ROOF_ALLOWANCE;
  return TYPE_HEIGHTS[tags.building] ?? DEFAULT_HEIGHT;
}

export interface OsmBuilding {
  tags: Record<string, string>;
  /** Closed rings in lon/lat; the first is the outer ring. */
  rings: LonLat[][];
}

/** Building values that are not solid buildings above ground. */
const SKIPPED = new Set(['no', 'construction', 'bridge', 'ruins', 'collapsed', 'demolished', 'proposed']);

export async function fetchBuildings(cacheDir: string, bbox: BBox): Promise<OsmBuilding[]> {
  const b = bbox.join(',');
  const q = `[out:json][timeout:300];(way["building"](${b});relation["building"]["type"="multipolygon"](${b}););out body geom;`;
  const elements = await overpass(cacheDir, q);
  const out: OsmBuilding[] = [];
  for (const e of elements as Array<OsmWay | OsmRelation>) {
    const tags = e.tags ?? {};
    if (SKIPPED.has(tags.building) || tags.location === 'underground') continue;
    if (e.type === 'way') {
      const ring = e.geometry.map((g) => ({ lon: g.lon, lat: g.lat }));
      if (ring.length >= 4) out.push({ tags, rings: [ring] });
      continue;
    }
    const segs = (role: string) =>
      (e.members ?? [])
        .filter((m) => m.type === 'way' && m.role === role && m.geometry && m.geometry.length > 1)
        .map((m) => m.geometry!.map((g) => ({ lon: g.lon, lat: g.lat })));
    const outers = assembleRings(segs('outer'));
    const inners = assembleRings(segs('inner'));
    // Inner rings go with the first outer ring; multipolygon buildings with several outers are rare.
    outers.forEach((outer, i) => out.push({ tags, rings: i === 0 ? [outer, ...inners] : [outer] }));
  }
  return out;
}

/** True if any corner of the footprint lies within `radius` of the route path (spec: buildings within 1.5 km). */
export function withinCorridor(outer: Vec2[], distanceToPath: (p: Vec2) => number, radius: number): boolean {
  return outer.some((p) => distanceToPath(p) <= radius);
}

/**
 * Base and roof height on the terrain: the base 1 m below the lowest ground point under
 * the outline, so walls reach into slopes; the roof `height` above the highest point.
 */
export function placeOnTerrain(outer: Vec2[], height: number, terrainAt: (p: Vec2) => number): { base: number; top: number } {
  let low = Infinity;
  let high = -Infinity;
  for (const p of outer) {
    const h = terrainAt(p);
    low = Math.min(low, h);
    high = Math.max(high, h);
  }
  return { base: low - 1, top: high + height };
}