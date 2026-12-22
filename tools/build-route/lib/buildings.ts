// OSM buildings for the route asset (design R4).
import { assembleRings, overpass, type BBox, type OsmRelation, type OsmWay } from './osm.ts';
import type { LonLat, Vec2 } from './geo.ts';
import { minAreaRect, ringArea } from '../../../src/route/footprint.ts';
import type { BuildingKind, RoofShape } from '../../../src/route/routeFormat.ts';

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
  /** OSM way or relation id, for a stable palette colour. */
  id: number;
  /** OSM element as "w<id>" or "r<id>", for the landmark list. */
  osm: string;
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
      if (ring.length >= 4) out.push({ id: e.id, osm: `w${e.id}`, tags, rings: [ring] });
      continue;
    }
    const segs = (role: string) =>
      (e.members ?? [])
        .filter((m) => m.type === 'way' && m.role === role && m.geometry && m.geometry.length > 1)
        .map((m) => m.geometry!.map((g) => ({ lon: g.lon, lat: g.lat })));
    const outers = assembleRings(segs('outer'));
    const inners = assembleRings(segs('inner'));
    // Inner rings go with the first outer ring; multipolygon buildings with several outers are rare.
    outers.forEach((outer, i) => out.push({ id: e.id, osm: `r${e.id}`, tags, rings: i === 0 ? [outer, ...inners] : [outer] }));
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
// ---- Appearance (add-realistic-buildings D1, D2, D6) ----

const KIND_BY_TYPE: Record<string, BuildingKind> = {};
const kindList: Array<[BuildingKind, string[]]> = [
  ['house', ['house', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'farm', 'cabin']],
  ['residential', ['residential', 'apartments', 'dormitory']],
  ['commercial', ['commercial', 'office', 'retail', 'school', 'hospital', 'hotel', 'public', 'civic', 'government', 'university', 'college', 'kindergarten', 'train_station', 'supermarket', 'sports_hall']],
  ['industrial', ['industrial', 'warehouse', 'manufacture', 'factory', 'hangar', 'service', 'storage_tank', 'silo']],
  ['small', ['garage', 'garages', 'carport', 'shed', 'hut', 'roof', 'boathouse', 'farm_auxiliary', 'barn', 'stable', 'greenhouse', 'kiosk', 'toilets']],
  ['religious', ['church', 'cathedral', 'chapel', 'mosque', 'synagogue', 'temple', 'religious', 'monastery', 'shrine']],
];
for (const [kind, types] of kindList) for (const t of types) KIND_BY_TYPE[t] = kind;

export function buildingKind(tags: Record<string, string>): BuildingKind {
  return KIND_BY_TYPE[tags.building] ?? 'other';
}

/** Building types that get a pitched roof without a `roof:shape` tag, if small and near-rectangular (D2). */
const PITCHED_TYPES = new Set(['house', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'farm', 'barn', 'cabin']);
const MAX_PITCHED_AREA = 400;
const MAX_PITCHED_LEVELS = 4;
const MIN_RECT_FILL = 0.8;
/** Gabled when the rectangle is at least this much longer than wide, else hipped. */
const GABLE_RATIO = 1.6;
const PITCH = (38 * Math.PI) / 180;
const MIN_WALL = 2.5;

const ROOF_TAGS: Record<string, RoofShape> = {
  gabled: 'gabled',
  gambrel: 'gabled',
  saltbox: 'gabled',
  hipped: 'hipped',
  'half-hipped': 'hipped',
  pyramidal: 'hipped',
  mansard: 'hipped',
};

export interface RoofChoice {
  roof: RoofShape;
  roofHeight: number;
  /** Total height, eaves plus roof. */
  height: number;
}

/**
 * Roof shape and height (D2). `outer` is the outline in metres as flat x, z pairs, `height` the
 * height from `buildingHeight`. The total height stays, except for houses known only by their
 * levels, where the roof is added on top of the storeys.
 */
export function chooseRoof(tags: Record<string, string>, outer: ArrayLike<number>, height: number): RoofChoice {
  const tagged = tags['roof:shape'];
  const levels = parseMetres(tags['building:levels']);
  let roof: RoofShape = 'flat';
  const rect = minAreaRect(outer);
  if (tagged !== undefined) {
    roof = ROOF_TAGS[tagged] ?? 'flat';
  } else {
    const area = ringArea(outer);
    const rectArea = 4 * rect.halfLength * rect.halfWidth;
    const estLevels = levels ?? Math.max(1, Math.round((height - 1) / LEVEL_HEIGHT));
    const pitched =
      PITCHED_TYPES.has(tags.building) || (tags.building === 'yes' && estLevels <= 3);
    if (pitched && area <= MAX_PITCHED_AREA && estLevels <= MAX_PITCHED_LEVELS && rectArea > 0 && area / rectArea >= MIN_RECT_FILL) {
      roof = rect.halfLength >= GABLE_RATIO * rect.halfWidth ? 'gabled' : 'hipped';
    }
  }
  if (roof === 'flat') return { roof, roofHeight: 0, height };

  let roofHeight =
    parseMetres(tags['roof:height']) ??
    (parseMetres(tags['roof:levels']) !== undefined ? parseMetres(tags['roof:levels'])! * 2.5 : undefined) ??
    Math.min(6, Math.max(1.5, rect.halfWidth * Math.tan(PITCH)));
  // Known only by levels: the storeys stand to the eaves and the roof sits on top.
  if (parseMetres(tags.height) === undefined && levels !== undefined) height = levels * LEVEL_HEIGHT + roofHeight;
  if (height - roofHeight < MIN_WALL) roofHeight = Math.max(0, height - MIN_WALL);
  if (roofHeight < 1) return { roof: 'flat', roofHeight: 0, height };
  return { roof, roofHeight, height };
}

/** Storeys up to the eaves: the levels tag, else from the wall height (D1). */
export function storeyCount(tags: Record<string, string>, wallHeight: number): number {
  const levels = parseMetres(tags['building:levels']);
  if (levels !== undefined) return Math.max(1, Math.round(levels));
  return Math.max(1, Math.round((wallHeight - 0.5) / LEVEL_HEIGHT));
}

/** Colour names that occur in OSM `building:colour` values. */
const COLOUR_NAMES: Record<string, number> = {
  white: 0xffffff,
  ivory: 0xfffff0,
  cream: 0xfffdd0,
  beige: 0xf5f5dc,
  wheat: 0xf5deb3,
  tan: 0xd2b48c,
  yellow: 0xffff00,
  lightyellow: 0xffffe0,
  orange: 0xffa500,
  red: 0xff0000,
  darkred: 0x8b0000,
  brown: 0xa52a2a,
  maroon: 0x800000,
  pink: 0xffc0cb,
  salmon: 0xfa8072,
  grey: 0x808080,
  gray: 0x808080,
  lightgrey: 0xd3d3d3,
  lightgray: 0xd3d3d3,
  silver: 0xc0c0c0,
  darkgrey: 0xa9a9a9,
  darkgray: 0xa9a9a9,
  black: 0x000000,
  green: 0x008000,
  lightgreen: 0x90ee90,
  blue: 0x0000ff,
  lightblue: 0xadd8e6,
};

/** Parses `#rgb`, `#rrggbb` or a colour name; undefined for anything else. */
export function parseColour(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const v = value.trim().toLowerCase().replace(/[\s_-]/g, '');
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v);
  if (short) return parseInt(short[1] + short[1] + short[2] + short[2] + short[3] + short[3], 16);
  const long = /^#([0-9a-f]{6})$/.exec(v);
  if (long) return parseInt(long[1], 16);
  return COLOUR_NAMES[v];
}

/** Mixes strongly saturated colours 20 % towards grey, so they sit with the photo-lit roofs (D6). */
export function softenColour(c: number): number {
  const r = (c >> 16) & 255;
  const g = (c >> 8) & 255;
  const b = c & 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === 0 || (max - min) / max <= 0.5) return c;
  const grey = 0.299 * r + 0.587 * g + 0.114 * b;
  const mix = (x: number) => Math.round(x * 0.8 + grey * 0.2);
  return (mix(r) << 16) | (mix(g) << 8) | mix(b);
}

const PLASTER = [0xe8e0d0, 0xd9cdb5, 0xf0ebe0, 0xcfc6b8, 0xe3d3a8, 0xc9b9a0, 0xdcdcd6, 0xb8b0a4, 0xe6d6c0, 0xeadcc4];
const METAL = [0xa8adb0, 0xc4c8c8, 0xd8dcdc, 0x9aa5ae, 0xb7c3cc, 0x8f9496];

/** Wall colour: the tagged colour, else a palette colour by kind, fixed by the OSM id (D6). */
export function wallColour(tags: Record<string, string>, kind: BuildingKind, osmId: number): number {
  const tagged = parseColour(tags['building:colour']);
  if (tagged !== undefined) return softenColour(tagged);
  const palette = kind === 'industrial' || kind === 'small' ? METAL : PLASTER;
  return palette[(Math.imul(osmId, 2654435761) >>> 0) % palette.length];
}