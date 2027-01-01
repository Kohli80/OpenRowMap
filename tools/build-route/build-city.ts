// Builds a city route: like build.ts, but with detailed 3D building parts, embankment walls and hand-placed
// bridges, from OpenStreetMap and elevation tiles only (add-london-test-route).
//   node tools/build-route/build-city.ts london-thames
// Downloads are cached in tools/build-route/cache/, so re-runs work offline.
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBridges } from './build-bridges.ts';
import { minAreaRect, ringArea } from '../../src/route/footprint.ts';
import {
  PATH_STRIDE,
  ROUTE_FORMAT_VERSION,
  detailFile,
  encodeBuildings,
  encodeParts,
  encodeTreeChunk,
  treeFile,
  type BridgeStyle,
  type Building,
  type BuildingPart,
  type Crossing,
  type OrthoMeta,
  type RouteMeta,
  type Sign,
  type Wheel,
  type TreeRecord,
  type TreesMeta,
} from '../../src/route/routeFormat.ts';
import { checkBudget, formatMB, type AssetFile } from './lib/budget.ts';
import { buildingKind, chooseRoof, parseMetres, storeyCount } from './lib/buildings.ts';
import { loadAustralianHeights } from './lib/australianHeights.ts';
import { drawGround, type GroundShape } from './lib/cityGround.ts';
import { fetchCyclePaths, selectPaths } from './lib/cyclePaths.ts';
import { loadTerrarium } from './lib/dem.ts';
import { dist, makeProjection, pointInRing, type LonLat, type Vec2 } from './lib/geo.ts';
import { chunksNear, encodeAvif } from './lib/ortho.ts';
import { assembleRings, overpass, toPolygons, type BBox, type OsmRelation, type OsmWay } from './lib/osm.ts';
import { afloat, cityColour, floating, makePart, movePlates, taggedHeight, type Plates } from './lib/parts.ts';
import { resample } from './lib/path.ts';
import { clipRing, openRing, rasterise, subdivide, triangulate, type LocalPolygon } from './lib/water.ts';

interface CityBridge {
  name: string;
  from: [number, number];
  to: [number, number];
  width: number;
  /** Deck height at the start, the middle and the end, metres above sea level. */
  deck: [number, number, number];
  style: BridgeStyle;
  params: Record<string, number>;
  /** OSM buildings standing on the bridge as its towers, and the gates at its ends. */
  towers?: string[];
  gates?: string[];
  /** Ground height for the OSM buildings on and beside the bridge. */
  ground?: number;
  /** What runs over it, where its width and name do not tell. */
  traffic?: Crossing['traffic'];
}

/** A side of a building's smallest rectangle: u along it, v across. */
type Side = 'u+' | 'u-' | 'v+' | 'v-';

/** A block or round body placed in metres from the middle of a building's smallest rectangle. */
interface Piece {
  at: [u: number, v: number];
  size: [along: number, across: number];
  from: number;
  to: number;
  /** 4 (default) for a block, more for a round one of diameter `size[0]`. */
  sides?: number;
  roof?: string;
  roofHeight?: number;
  /** Direction of the ridge. */
  ridge?: 'u' | 'v';
  color: string;
  roofColor?: string;
  look?: 'plain' | 'windows' | 'palace' | 'glass';
}

interface CityDefinition {
  id: string;
  name: string;
  start: string;
  end: string;
  origin: LonLat;
  margin?: number;
  cellSize: number;
  demZoom?: number;
  /** The river is tidal: one fixed level for the whole route, metres above sea level. */
  waterLevel: number;
  quayTop: number;
  /** OSM relations that make up the river surface; edges they share are dropped. */
  thames: number[];
  expectedLength: [number, number];
  startBefore?: number;
  endAfter?: number;
  /** In rowing order. The path runs through the middle of every bridge. */
  bridges: CityBridge[];
  /** Extra path points after a bridge. */
  waypoints?: Record<string, Array<[number, number]>>;
  /**
   * The whole path as points on the local plane, metres, for a harbour, where it does not follow a river from bridge to
   * bridge. `startBefore`, `endAfter` and `waypoints` are not used then.
   */
  course?: Array<[x: number, z: number]>;
  /** Edges of the ground on the local plane, instead of `margin` around the path. */
  ground?: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Terrain model: elevation tiles (default), or the laser scans of Geoscience Australia. */
  dem?: 'tiles' | 'australia';
  /** Terrain this near to the water is levelled to the quay, metres; less where rock stands at the shore. */
  shoreBand?: number;
  /** Draws the mapped piers with their deck at this height above sea level; buildings over the water stand on them. */
  pierTop?: number;
  /** Wall colours of plain houses, instead of London's. */
  palette?: string[];
  /** Whole buildings that a model of the app replaces. */
  models?: RouteMeta['models'];
  /** Compass direction of the sun, for places where it does not stand in the south. */
  sunAzimuth?: number;
  vehicles?: RouteMeta['vehicles'];
  moored?: RouteMeta['moored'];
  attribution?: string[];
  /** What the checks at the end expect, where it differs from London. */
  expected?: { parts?: number; highest?: number; clear?: number };
  /** Look of whole buildings; 'windows' only makes sure that a building is drawn in detail. */
  surfaces: { gothic: string[]; plain: string[]; classic: string[]; palace?: string[]; strata?: string[]; windows?: string[] };
  /** Ground height for buildings that do not stand on the terrain. */
  grounds: Record<string, number>;
  /** OSM elements to leave out. */
  drop: string[];
  /** OSM ways of streets that are left out (build-bridges.ts). */
  dropStreets?: string[];
  /** Tags that replace the mapped ones, by OSM element. */
  tags?: Record<string, Record<string, string>>;
  /** Tags that replace those of all parts of a building, by the building. */
  partTags?: Record<string, Record<string, string>>;
  /** Draw buildings tagged as a roof as one on posts instead of a closed block. */
  canopies?: boolean;
  /** Mapped colours that are far from the real ones, and what to use instead. */
  colours?: Record<string, string>;
  /** Domes, turrets, chimneys and roofs that are not mapped. */
  pieces?: Array<{ on: string; parts: Piece[] }>;
  /** Thin parts on the walls of towers that are mapped in nearly one plane and would flicker. */
  plates?: Plates[];
  /** Clocks and letters in the middle of one side of a building or part, `y` metres above its ground. */
  signs?: Array<{ on: string; sides: Side[]; shift?: number; y: number; radius: number; kind: Sign['kind'] }>;
  /** Id ranges of OSM ways to leave out, both ends included. */
  dropRanges?: Array<[number, number]>;
  /** Observation wheels: the middle, a second point in the plane, and the measures of `Wheel`. */
  wheels?: Array<{ at: [number, number]; along: [number, number] } & Omit<Wheel, 'x' | 'z' | 'ux' | 'uz'>>;
  /** Water colours, deep and shallow. */
  waterColors?: [number, number];
  ships?: RouteMeta['ships'];
  shipMargin?: number;
  shipsLeave?: RouteMeta['shipsLeave'];
}

const ATTRIBUTION = [
  '© OpenStreetMap contributors (ODbL)',
  'Elevation: © Environment Agency copyright and/or database right 2015. All rights reserved. (Open Government Licence v3.0), via Terrain Tiles on AWS (Mapzen)',
];
const CHUNK_SIZE = 1280;
/** Roofs on posts are drawn as such up to this distance from the path, m. */
const CANOPY_RANGE = 200;
const CORRIDOR = 1500;
/** Buildings at least this high are kept anywhere on the map, for the skyline. */
const SKYLINE_HEIGHT = 55;
const TREE_RADIUS = 900;
const DETAIL_RADIUS = 700;
const DETAIL_PIXELS = 1600;
const BASE_MPP = 8;
const RIVERBED = 3;
/** Islands in the river up to this size, m2, are bridge piers. */
const MAX_PIER_AREA = 1500;
const WATER_MAX_EDGE = 50;
/** Terrain within this distance of the river is at least at quay level. */
const SHORE_BAND = 60;
/** A building outline is replaced by its parts if they cover at least this share of it. */
const PARTS_COVER = 0.6;

type Element = OsmWay | OsmRelation;
interface Shape {
  osm: string;
  id: number;
  tags: Record<string, string>;
  rings: Vec2[][];
}

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
const hash = (id: number, salt = 0) => ((Math.imul(id + salt * 7919, 2654435761) >>> 0) % 1000) / 1000;

/** London walls: stock brick, red brick, Portland stone, render, concrete. */
const PALETTE = [0xb8a27c, 0xa98a66, 0x9c6a50, 0xd8d2c4, 0xcfc8b6, 0xe2ddd2, 0xb5b0a6, 0xa5765a, 0xc9bfa8, 0xdad5ca];

async function main(): Promise<void> {
  const id = process.argv[2] ?? 'london-thames';
  const def: CityDefinition = JSON.parse(readFileSync(join(here, 'routes', `${id}.city.json`), 'utf8'));
  const cache = join(here, 'cache');
  const osm = join(cache, 'osm');
  const outDir = join(root, 'public', 'routes', id);
  mkdirSync(outDir, { recursive: true });
  console.log(`Building city route ${def.id}: ${def.name}`);
  const proj = makeProjection(def.origin);
  const local = ([lat, lon]: [number, number]) => proj.toLocal({ lat, lon });

  // 1. River surface: the relations joined, without the ways they share.
  const relations = (await overpass(osm, `[out:json][timeout:120];(${def.thames.map((r) => `relation(${r});`).join('')});out body geom;`)) as OsmRelation[];
  // Piece by piece, because the seam between two relations may be mapped as separate ways.
  const pieces = new Map<string, { role: string; line: LonLat[]; uses: number }>();
  const nodeKey = (p: LonLat) => `${p.lon},${p.lat}`;
  for (const m of relations.flatMap((r) => r.members)) {
    if (m.type !== 'way' || !m.geometry) continue;
    for (let i = 1; i < m.geometry.length; i++) {
      const [p, q] = [m.geometry[i - 1], m.geometry[i]];
      const key = [nodeKey(p), nodeKey(q)].sort().join(' ');
      const known = pieces.get(key);
      if (known) known.uses++;
      else pieces.set(key, { role: m.role, line: [p, q].map((g) => ({ lon: g.lon, lat: g.lat })), uses: 1 });
    }
  }
  const ringsOf = (role: string) =>
    assembleRings([...pieces.values()].filter((m) => m.role === role && m.uses === 1).map((m) => m.line)).map((r) => openRing(r.map(proj.toLocal)));
  const outers = ringsOf('outer');
  // Small islands are the bridge piers: they give the true spans, and the bridges draw them.
  const islands = ringsOf('inner');
  const piers = islands.filter((h) => ringArea(flat(h)) < MAX_PIER_AREA);
  const inners = islands.filter((h) => !piers.includes(h));
  const river: LocalPolygon[] = outers.map((outer) => ({ outer, holes: inners.filter((h) => pointInRing(h[0], outer)) }));
  const inRiver = (p: Vec2) => river.some((w) => pointInRing(p, w.outer) && !w.holes.some((h) => pointInRing(p, h)));

  // 2. Bridges: where the water begins and ends along each, and the path through their middles.
  const bridges = def.bridges.map((b) => {
    const a = local(b.from);
    const z = local(b.to);
    const length = dist(a, z);
    const at = (t: number): Vec2 => ({ x: a.x + ((z.x - a.x) * t) / length, z: a.z + ((z.z - a.z) * t) / length });
    let best: [number, number] = [0, 0];
    let since = -1;
    for (let t = 0; t <= length; t += 0.5) {
      const wet = inRiver(at(t));
      if (wet && since < 0) since = t;
      if ((!wet || t + 0.5 > length) && since >= 0) {
        if (t - since > best[1] - best[0]) best = [since, t];
        since = -1;
      }
    }
    if (best[1] - best[0] < 100) throw new Error(`${b.name} does not cross the river (${best.join('..')} of ${length.toFixed(0)} m)`);
    const along = (p: Vec2) => ((p.x - a.x) * (z.x - a.x) + (p.z - a.z) * (z.z - a.z)) / length;
    /** Distances of mapped piers along the bridge; several in a row across it count once. */
    const pierAt = (centres: Vec2[]): number[] =>
      centres
        .filter((p) => along(p) > best[0] && along(p) < best[1] && dist(p, at(along(p))) < b.width / 2 + 6)
        .map(along)
        .sort((x, y) => x - y)
        .filter((t, i, all) => i === 0 || t - all[i - 1] > 12);
    // The boat goes through the middle of the span nearest to the middle of the river.
    const centre = (best[0] + best[1]) / 2;
    const ends = [best[0], ...(b.params.p1 !== undefined ? Object.keys(b.params).filter((k) => /^p[0-9]$/.test(k)).map((k) => b.params[k]) : pierAt(piers.map(centroid))), best[1]];
    const spans = ends.slice(1).map((t, i) => (t + ends[i]) / 2);
    const passage = ends.length > 2 && b.style !== 'ribbon' ? spans.reduce((m, t) => (Math.abs(t - centre) < Math.abs(m - centre) ? t : m)) : centre;
    return { ...b, length, at, along, pierAt, w0: best[0], w1: best[1], middle: at(passage) };
  });
  const guides: Vec2[] = (def.course ?? []).map(([x, z]) => ({ x, z }));
  for (const b of def.course ? [] : bridges) {
    // The columns stand beside Blackfriars Bridge; its middle is close enough.
    if (b.style !== 'columns') guides.push(b.middle);
    guides.push(...(def.waypoints?.[b.name] ?? []).map(local));
  }
  const beyond = (b: (typeof bridges)[number], metres: number, towards: Vec2): Vec2 => {
    const u = b.at(1);
    const o = b.at(0);
    let n = { x: -(u.z - o.z), z: u.x - o.x };
    if ((towards.x - b.middle.x) * n.x + (towards.z - b.middle.z) * n.z < 0) n = { x: -n.x, z: -n.z };
    return { x: b.middle.x - n.x * metres, z: b.middle.z - n.z * metres };
  };
  const [startBefore, endAfter] = [def.startBefore ?? 0, def.endAfter ?? 0];
  if (!def.course) {
    guides.unshift(beyond(bridges[0], startBefore, guides[1]));
    guides.push(beyond(bridges[bridges.length - 1], endAfter, guides[guides.length - 2]));
  }
  const { samples, spacing } = resample(spline(guides), 5);
  const length = samples[samples.length - 1].d;
  const coarse = samples.filter((_, i) => i % 5 === 0);
  // A given course crosses each bridge where it likes.
  if (def.course) for (const b of bridges) b.middle = samples.reduce((m, s) => (dist(s, b.at(b.along(s))) < dist(m, b.at(b.along(m))) && b.along(s) > 0 && b.along(s) < b.length ? s : m));
  const distanceToPath = (p: Vec2) => coarse.reduce((m, s) => Math.min(m, dist(s, p)), Infinity);

  // 3. Terrain grid.
  const snap = (v: number, f: (n: number) => number) => f(v / def.cellSize) * def.cellSize;
  const margin = def.margin ?? 0;
  const minX = def.ground?.minX ?? snap(Math.min(...samples.map((s) => s.x)) - margin, Math.floor);
  const maxX = def.ground?.maxX ?? snap(Math.max(...samples.map((s) => s.x)) + margin, Math.ceil);
  const minZ = def.ground?.minZ ?? snap(Math.min(...samples.map((s) => s.z)) - margin, Math.floor);
  const maxZ = def.ground?.maxZ ?? snap(Math.max(...samples.map((s) => s.z)) + margin, Math.ceil);
  const grid = { width: Math.round((maxX - minX) / def.cellSize) + 1, height: Math.round((maxZ - minZ) / def.cellSize) + 1, minX, minZ, cellSize: def.cellSize };
  const nw = proj.toLonLat({ x: minX, z: minZ });
  const se = proj.toLonLat({ x: maxX, z: maxZ });
  const mapBox: BBox = [se.lat, nw.lon, nw.lat, se.lon].map((v) => round(v, 4)) as BBox;
  const bounds = { west: nw.lon, north: nw.lat, east: se.lon, south: se.lat };
  const dem = def.dem === 'australia' ? await loadAustralianHeights(join(cache, 'dem'), bounds) : await loadTerrarium(join(cache, 'dem'), def.demZoom ?? 14, bounds);
  // The laser scans also show pits of building sites, deep below the sea.
  const lowest = def.dem === 'australia' ? def.quayTop - 0.2 : def.waterLevel + 0.5;
  const rect = { minX, minZ, maxX, maxZ };
  const clipped = river
    .map((p) => ({ outer: clipRing(p.outer, rect), holes: p.holes.map((h) => clipRing(h, rect)).filter((h) => h.length >= 3) }))
    .filter((p) => p.outer.length >= 3);
  const wet = rasterise(clipped.flatMap((p) => [p.outer, ...p.holes]), grid);
  const heights = new Float32Array(grid.width * grid.height);
  const band = Math.round((def.shoreBand ?? SHORE_BAND) / def.cellSize);
  for (let r = 0; r < grid.height; r++) {
    for (let c = 0; c < grid.width; c++) {
      const i = r * grid.width + c;
      if (wet[i]) {
        heights[i] = def.waterLevel - RIVERBED;
        continue;
      }
      let h = Math.max(dem.height(proj.toLonLat({ x: minX + c * def.cellSize, z: minZ + r * def.cellSize })), lowest);
      let near = false;
      for (let dr = -band; dr <= band && !near; dr++) {
        for (let dc = -band; dc <= band && !near; dc++) near = wet[(r + dr) * grid.width + c + dc] === 1 && c + dc >= 0 && c + dc < grid.width;
      }
      if (near) h = Math.max(def.quayTop, Math.min(h, def.quayTop + 3));
      heights[i] = h;
    }
  }
  console.log(`  path ${length.toFixed(0)} m, terrain ${grid.width} x ${grid.height}`);
  const terrainAt = (p: Vec2): number => {
    const c = Math.min(grid.width - 1, Math.max(0, Math.round((p.x - minX) / def.cellSize)));
    const r = Math.min(grid.height - 1, Math.max(0, Math.round((p.z - minZ) / def.cellSize)));
    return heights[r * grid.width + c];
  };
  const mesh = subdivide(triangulate(clipped), WATER_MAX_EDGE);

  // 4. Buildings and their parts.
  const nearBox = lonLatBounds(samples, CORRIDOR, proj.toLonLat);
  const near = await overpass(
    osm,
    `[out:json][timeout:300];(${['building', 'building:part'].flatMap((k) => ['way', 'relation'].map((t) => `${t}["${k}"](${nearBox.join(',')});`)).join('')});out body geom;`,
  );
  const tall = await overpass(
    osm,
    `[out:json][timeout:300];(${['way', 'relation'].flatMap((t) => [`${t}["building"]["height"](${mapBox.join(',')});`, `${t}["building"]["building:levels"~"^[2-9][0-9]"](${mapBox.join(',')});`, `${t}["building:part"]["height"~"^[1-9][0-9][0-9]"](${mapBox.join(',')});`]).join('')});out body geom;`,
  );
  const inside = (p: LonLat, ring: LonLat[]) => pointInRing(proj.toLocal(p), ring.map(proj.toLocal));
  const shapes = new Map<string, Shape>();
  for (const e of [...near, ...tall] as Element[]) {
    const name = `${e.type === 'way' ? 'w' : 'r'}${e.id}`;
    const tags: Record<string, string> = { ...e.tags, ...def.tags?.[name] };
    for (const k of ['building:colour', 'roof:colour']) tags[k] &&= def.colours?.[tags[k]] ?? tags[k];
    for (const k of ['building:colour', 'roof:colour']) if (!tags[k]) delete tags[k];
    if (shapes.has(name) || def.drop.includes(name)) continue;
    if (e.type === 'way' && def.dropRanges?.some(([lo, hi]) => e.id >= lo && e.id <= hi)) continue;
    if (e.type === 'relation' && tags.type !== 'multipolygon') continue;
    if (tags.location === 'underground' || tags.indoor || Number(tags.layer) < 0) continue;
    toPolygons([e], inside).forEach((p, i) => {
      const rings = [p.outer, ...p.holes].map((r) => clean(openRing(r.map(proj.toLocal)))).filter((r) => r.length >= 3);
      if (rings.length && rings[0].length >= 3) shapes.set(i ? `${name}.${i}` : name, { osm: name, id: e.id, tags, rings });
    });
  }
  const SKIP = new Set(['no', 'bridge', 'ruins', 'collapsed', 'demolished', 'proposed', 'demolition']);
  const outlines = [...shapes.values()].filter((s) => s.tags.building && !SKIP.has(s.tags.building) && !(s.tags['bridge:support'] && s.tags.building === 'tower'));
  const parts = [...shapes.values()].filter((s) => s.tags['building:part'] && s.tags['building:part'] !== 'no' && !s.tags.building && (taggedHeight(s.tags) !== undefined || !s.tags.shop));
  const lookup = bucketed(outlines);
  const partsOf = new Map<Shape, Shape[]>();
  const orphans: Shape[] = [];
  for (const p of parts) {
    const c = centroid(p.rings[0]);
    const owners = lookup(c).filter((b) => pointInRing(c, b.rings[0]));
    // The smallest outline around it; a part may also sit in a courtyard or stick out a little.
    const owner = owners.sort((a, b) => ringArea(flat(a.rings[0])) - ringArea(flat(b.rings[0])))[0];
    if (owner) partsOf.set(owner, [...(partsOf.get(owner) ?? []), p]);
    else orphans.push(p);
  }
  const lookOf = (name: string) => (['gothic', 'plain', 'classic', 'palace', 'strata'] as const).find((look) => def.surfaces[look]?.includes(name)) ?? 'auto';
  const detailed = (name: string) => lookOf(name) !== 'auto' || (def.surfaces.windows ?? []).includes(name);
  const groundOf = (s: Shape): number => {
    if (def.grounds[s.osm] !== undefined) return def.grounds[s.osm];
    const middle = centroid(s.rings[0]);
    for (const b of bridges) {
      if (b.ground === undefined) continue;
      const [o, e] = [b.at(0), b.at(1)];
      const t = (middle.x - o.x) * (e.x - o.x) + (middle.z - o.z) * (e.z - o.z);
      if (t > -25 && t < b.length + 25 && dist(middle, b.at(t)) < b.width / 2 + 20) return b.ground;
    }
    if (inRiver(middle)) return def.pierTop ?? def.waterLevel + 0.4;
    const hs = s.rings[0].map(terrainAt).filter((h) => h > def.waterLevel);
    return hs.length ? Math.min(...hs) : def.quayTop;
  };
  const keep = (s: Shape, height: number) => {
    if (!s.rings[0].every((p) => p.x > minX && p.x < maxX && p.z > minZ && p.z < maxZ)) return false;
    return height >= SKYLINE_HEIGHT || distanceToPath(s.rings[0][0]) <= CORRIDOR;
  };
  const outParts: BuildingPart[] = [];
  const outBuildings: Building[] = [];
  const piersOut: Vec2[][] = [];
  if (def.pierTop !== undefined) {
    const top = def.pierTop;
    const mapped = await overpass(osm, `[out:json][timeout:180];(way["man_made"="pier"](${nearBox.join(',')});relation["man_made"="pier"](${nearBox.join(',')}););out body geom;`);
    (mapped as Element[]).filter((e) => !def.drop.includes(`${e.type === 'way' ? 'w' : 'r'}${e.id}`)).forEach((e, i) => {
      // Overlapping decks lie a little below each other, or they would flicker.
      const part = (rings: Vec2[][], down: number) => {
        if (!rings[0].some(inRiver) || !rings[0].every((p) => p.x > minX && p.x < maxX && p.z > minZ && p.z < maxZ)) return;
        const p = makePart({ height: '1', 'building:colour': '#8d8577', 'roof:colour': '#a39a89', window: 'no' }, rings, { parent: {}, ground: top - 1 - down, footing: def.waterLevel - RIVERBED, look: 'plain' });
        if (p) outParts.push(p), piersOut.push(rings[0]);
      };
      if (e.type === 'way' && (e.nodes[0] !== e.nodes[e.nodes.length - 1] || e.tags?.area === 'no')) {
        const half = (parseMetres(e.tags?.width) ?? 3) / 2;
        const line = e.geometry.map(proj.toLocal);
        line.slice(1).forEach((b, k) => {
          const a = line[k];
          const l = dist(a, b);
          if (l < 0.5) return;
          const [vx, vz] = [(-(b.z - a.z) / l) * half, ((b.x - a.x) / l) * half];
          part([[{ x: a.x + vx, z: a.z + vz }, { x: b.x + vx, z: b.z + vz }, { x: b.x - vx, z: b.z - vz }, { x: a.x - vx, z: a.z - vz }]], 0.12 + 0.03 * ((i + k) % 4));
        });
      } else for (const p of toPolygons([e], inside)) part([p.outer, ...p.holes].map((r) => clean(openRing(r.map(proj.toLocal)))), 0.03 * (i % 4));
    });
    console.log(`  ${piersOut.length} pieces of piers`);
  }
  const roofs: GroundShape[] = [];
  const palette = def.palette?.map((c) => parseInt(c.slice(1), 16)) ?? PALETTE;
  let modelled = 0;
  for (const b of outlines) {
    const own = partsOf.get(b) ?? [];
    // Things in the river stand on its bed.
    const onPier = piersOut.some((p) => pointInRing(centroid(b.rings[0]), p));
    const footing = inRiver(centroid(b.rings[0])) && !onPier ? def.waterLevel - RIVERBED : undefined;
    const ground = groundOf(b);
    if (inRiver(centroid(b.rings[0])) && own.length === 0 && def.grounds[b.osm] === undefined && (def.pierTop === undefined || afloat(b.tags))) {
      if (keep(b, 0)) outParts.push(...floating(b.tags, b.rings, def.waterLevel));
      continue;
    }
    const highest = Math.max(taggedHeight(b.tags) ?? 0, ...own.map((p) => taggedHeight(p.tags) ?? 0));
    if (!keep(b, highest)) continue;
    const solid = own.length > 0 && coverage(b, own) >= PARTS_COVER;
    if (own.length) {
      modelled++;
      for (const p of own) {
        const part = makePart({ ...p.tags, ...def.partTags?.[b.osm] }, p.rings, { parent: b.tags, ground, footing, look: lookOf(b.osm) });
        if (part) outParts.push(part);
      }
    }
    if (solid) continue;
    // The outline itself: a detailed part for towers, glass and tagged roofs, else a plain house.
    const area = ringArea(flat(b.rings[0]));
    const height = taggedHeight(b.tags) ?? guessHeight(b, area);
    if (def.canopies && b.tags.building === 'roof' && distanceToPath(b.rings[0][0]) < CANOPY_RANGE) {
      outParts.push(...canopy(b, ground, Math.max(4, height)));
      continue;
    }
    const material = b.tags['building:material'];
    const office = ['office', 'commercial'].includes(b.tags.building);
    if (height >= 40 || material === 'glass' || inRiver(centroid(b.rings[0])) || detailed(b.osm)) {
      const glass = material === undefined && !b.tags['building:colour'] && height >= 40 && (office || hash(b.id) > 0.5);
      const part = makePart({ ...b.tags, height: String(height), ...(glass ? { 'building:material': 'glass' } : {}) }, b.rings, { parent: b.tags, ground, footing, look: lookOf(b.osm) });
      if (part) outParts.push(part);
      continue;
    }
    const tags = { ...b.tags, height: String(height) };
    const choice = chooseRoof({ ...tags, 'building:levels': String(Math.max(1, Math.round(height / CITY_STOREY))) }, flat(b.rings[0]), height);
    const kind = buildingKind(b.tags);
    outBuildings.push({
      base: round(ground - 1, 1),
      top: round(ground + choice.height, 1),
      kind: kind === 'other' && height > 6 ? (hash(b.id, 3) > 0.5 ? 'commercial' : 'residential') : kind,
      levels: storeyCount(b.tags, choice.height - choice.roofHeight),
      roof: choice.roof,
      roofHeight: round(choice.roofHeight, 1),
      color: cityColour(b.tags['building:colour']) ?? (material === 'brick' ? 0x887269 : palette[Math.floor(hash(b.id) * palette.length)]),
      rings: b.rings.map((r) => new Float32Array(r.flatMap((p) => [round(p.x, 2), round(p.z, 2)]))),
    });
    roofs.push({ rings: b.rings, color: choice.roof === 'flat' ? ['#8d8b86', '#7b7a78', '#a19d94', '#6e7276'][Math.floor(hash(b.id, 1) * 4)] : ['#5b6066', '#6b5a50', '#7d5747'][Math.floor(hash(b.id, 2) * 3)], layer: 9 });
  }
  const named = (osm: string): Shape => {
    const s = shapes.get(osm);
    if (!s) throw new Error(`${osm} not found`);
    return s;
  };
  for (const { on, parts: list } of def.pieces ?? []) {
    const b = named(on);
    const r = minAreaRect(flat(b.rings[0]));
    const place = (u: number, v: number): Vec2 => ({ x: r.cx + u * r.ux - v * r.uz, z: r.cz + u * r.uz + v * r.ux });
    for (const p of list) {
      const n = p.sides ?? 4;
      const [hu, hv] = [p.size[0] / 2, p.size[1] / 2];
      const ring = n === 4
        ? [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]].map(([u, v]) => place(p.at[0] + u, p.at[1] + v))
        : Array.from({ length: n }, (_, i) => ((i + 0.5) / n) * 2 * Math.PI).map((a) => place(p.at[0] + Math.cos(a) * hu, p.at[1] + Math.sin(a) * hv));
      // Across the ridge, as a compass direction.
      const [nx, nz] = p.ridge === 'u' ? [-r.uz, r.ux] : [r.ux, r.uz];
      const part = makePart(
        {
          height: String(p.to),
          min_height: String(p.from),
          'building:colour': p.color,
          'roof:colour': p.roofColor ?? p.color,
          ...(p.roof ? { 'roof:shape': p.roof, 'roof:height': String(p.roofHeight ?? 3) } : {}),
          ...(p.ridge ? { 'roof:direction': String((Math.atan2(nx, -nz) * 180) / Math.PI) } : {}),
          ...(p.look === 'glass' ? { 'building:material': 'glass' } : {}),
        },
        [ring],
        { parent: {}, ground: groundOf(b), look: p.look === 'palace' ? 'palace' : p.look === 'windows' || p.look === 'glass' ? 'auto' : 'plain' },
      );
      if (part) outParts.push(part.surface === 'plain' && p.look === 'glass' ? { ...part, surface: 'glass' } : part);
    }
  }
  const signs: Sign[] = (def.signs ?? []).flatMap(({ on, sides, shift = 0, y, radius, kind }) => {
    const b = named(on);
    const r = minAreaRect(flat(b.rings[0]));
    return sides.map((side): Sign => {
      const s = side[1] === '+' ? 1 : -1;
      const [nx, nz] = side[0] === 'u' ? [r.ux * s, r.uz * s] : [-r.uz * s, r.ux * s];
      const out = side[0] === 'u' ? r.halfLength : r.halfWidth;
      return { kind, x: round(r.cx + nx * out - nz * shift, 2), y: round(groundOf(b) + y, 2), z: round(r.cz + nz * out + nx * shift, 2), nx: round(nx, 5), nz: round(nz, 5), radius };
    });
  });
  for (const plates of def.plates ?? []) movePlates(outParts, plates);
  let loose = 0;
  for (const p of orphans) {
    if (!keep(p, taggedHeight(p.tags) ?? 0)) continue;
    const part = makePart(p.tags, p.rings, { parent: {}, ground: groundOf(p), look: 'auto' });
    if (part) outParts.push(part), loose++;
  }
  console.log(`  buildings: ${outBuildings.length} plain, ${modelled} with parts, ${outParts.length} parts (${loose} without an outline)`);

  // 5. Bridges.
  const pierBuildings = [...shapes.values()].filter((s) => s.tags['bridge:support'] && s.tags.building === 'tower').map((s) => centroid(s.rings[0]));
  const crossings: Crossing[] = bridges.map((b) => {
    const n = 16;
    const params: Record<string, number> = { w0: round(b.w0, 1), w1: round(b.w1, 1), ...b.params };
    // Piers mapped as buildings come on top of the islands.
    const mapped = b.params.p1 !== undefined ? [] : b.pierAt(piers.map(centroid).concat(pierBuildings));
    mapped.forEach((t, i) => (params[`p${i + 1}`] = round(t, 1)));
    if (mapped.length) params.spans = mapped.length + 1;
    const place = (letter: string) => (name: string, i: number) => {
      const s = shapes.get(name);
      if (!s) throw new Error(`${b.name}: tower ${name} not found`);
      const c = centroid(s.rings[0]);
      params[`${letter}${i + 1}`] = round(b.along(c), 1);
    };
    (b.towers ?? []).forEach(place('t'));
    (b.gates ?? []).forEach(place('g'));
    const [h0, hm, h1] = b.deck;
    const ts = Array.from({ length: n + 1 }, (_, i) => (i / n) * b.length);
    return {
      kind: 'bridge',
      name: b.name,
      points: ts.map((t) => [round(b.at(t).x, 2), round(b.at(t).z, 2)] as [number, number]),
      width: b.width,
      heights: ts.map((t) => {
        const f = t / b.length;
        return round(h0 + (h1 - h0) * f + 4 * f * (1 - f) * (hm - (h0 + h1) / 2), 2);
      }),
      waterLevel: def.waterLevel,
      style: b.style,
      params,
    };
  });

  // 6. Ground picture.
  const groundBox = lonLatBounds(samples, DETAIL_RADIUS + 300, proj.toLonLat);
  const areas = await overpass(
    osm,
    `[out:json][timeout:300];(` +
      ['way', 'relation'].map((t) => `${t}["leisure"~"^(park|garden|pitch|playground)$"](${mapBox.join(',')});${t}["landuse"~"^(grass|cemetery|railway|recreation_ground|village_green)$"](${mapBox.join(',')});${t}["natural"~"^(water|wood|scrub|grassland)$"](${mapBox.join(',')});`).join('') +
      `);out body geom;`,
  );
  const roads = (await overpass(
    osm,
    `[out:json][timeout:300];(way["highway"~"^(motorway|trunk|primary|secondary|tertiary)(_link)?$"](${mapBox.join(',')});way["highway"~"^(residential|unclassified|service|living_street|pedestrian|footway)$"](${groundBox.join(',')});way["railway"="rail"](${mapBox.join(',')}););out body geom;`,
  )) as OsmWay[];
  const ground: GroundShape[] = [...roofs];
  for (const e of areas as Element[]) {
    const t = e.tags ?? {};
    if (e.type === 'relation' && def.thames.includes(e.id)) continue;
    const water = t.natural === 'water';
    const color = water ? '#4a5f5c' : t.natural === 'wood' || t.natural === 'scrub' ? '#4f6638' : t.landuse === 'railway' ? '#6f675d' : t.leisure === 'playground' ? '#a08a72' : '#6f8a4a';
    for (const p of toPolygons([e], inside)) ground.push({ rings: [p.outer, ...p.holes].map((r) => r.map(proj.toLocal)), color, layer: water ? 2 : 1 });
  }
  const WIDTHS: Record<string, number> = { motorway: 20, trunk: 15, primary: 14, secondary: 12, tertiary: 10, residential: 8, unclassified: 8, living_street: 7, service: 5, pedestrian: 6, footway: 2.5 };
  for (const w of roads) {
    const t = w.tags ?? {};
    if (t.tunnel || Number(t.layer) < 0 || t.indoor) continue;
    const line = w.geometry.map(proj.toLocal);
    if (line.some(inRiver)) continue;
    const foot = t.highway === 'pedestrian' || t.highway === 'footway';
    ground.push({ rings: [line], color: t.railway ? '#5f5850' : foot ? '#aaa59a' : '#55565a', width: t.railway ? 4 : (WIDTHS[(t.highway ?? '').replace('_link', '')] ?? 6), layer: foot ? 3 : t.railway ? 5 : 4 });
  }
  const sizeX = (grid.width - 1) * def.cellSize;
  const sizeZ = (grid.height - 1) * def.cellSize;
  const orthoDir = join(outDir, 'ortho');
  rmSync(orthoDir, { recursive: true, force: true });
  mkdirSync(join(orthoDir, 'detail'), { recursive: true });
  const base = { minX, minZ, width: Math.ceil(sizeX / BASE_MPP), height: Math.ceil(sizeZ / BASE_MPP), metresPerPixel: BASE_MPP };
  writeFileSync(join(orthoDir, 'base.avif'), await encodeAvif(await drawGround(ground, base)));
  const layout = { minX, minZ, rows: Math.ceil(sizeZ / CHUNK_SIZE), cols: Math.ceil(sizeX / CHUNK_SIZE), size: CHUNK_SIZE };
  const ortho: OrthoMeta = {
    minX, minZ, sizeX, sizeZ,
    base: { file: 'ortho/base.avif', width: base.width, height: base.height },
    detail: { pattern: 'ortho/detail/{row}_{col}.avif', size: CHUNK_SIZE, pixels: DETAIL_PIXELS, chunks: chunksNear(coarse, layout, DETAIL_RADIUS) },
  };
  for (const [row, col] of ortho.detail.chunks) {
    const img = await drawGround(ground, { minX: minX + col * CHUNK_SIZE, minZ: minZ + row * CHUNK_SIZE, width: DETAIL_PIXELS, height: DETAIL_PIXELS, metresPerPixel: CHUNK_SIZE / DETAIL_PIXELS });
    writeFileSync(join(outDir, detailFile(ortho, row, col)), await encodeAvif(img));
  }

  // 7. Trees: every mapped tree near the river, rows of trees, and woods.
  const treeBox = lonLatBounds(samples, TREE_RADIUS, proj.toLonLat);
  const treeElements = (await overpass(osm, `[out:json][timeout:180];(node["natural"="tree"](${treeBox.join(',')});way["natural"="tree_row"](${treeBox.join(',')}););out body geom;`)) as unknown as Array<
    { type: 'node'; id: number; lat: number; lon: number; tags?: Record<string, string> } | OsmWay
  >;
  const allOutlines = (p: Vec2) => lookup(p).some((b) => pointInRing(p, b.rings[0]) && !b.rings.slice(1).some((h) => pointInRing(p, h)));
  const trees: TreeRecord[] = [];
  const addTree = (p: Vec2, key: number, tags: Record<string, string>) => {
    if (distanceToPath(p) > TREE_RADIUS || inRiver(p) || allOutlines(p)) return;
    const plane = /platanus|plane/i.test(`${tags.species ?? ''}${tags.genus ?? ''}${tags['species:en'] ?? ''}`);
    const small = /prunus|malus|sorbus|crataegus|pyrus|amelanchier/i.test(`${tags.species ?? ''}${tags.genus ?? ''}`);
    const height = parseMetres(tags.height) ?? (plane ? 15 + 8 * hash(key) : small ? 5 + 3 * hash(key) : 8 + 7 * hash(key));
    const tone = 0.85 + 0.3 * hash(key, 5);
    trees.push({ x: p.x, z: p.z, height, crownRadius: Math.min(9, height * (plane ? 0.36 : 0.32)), r: (plane ? 84 : 74) * tone, g: (plane ? 104 : 98) * tone, b: 50 * tone, conifer: tags.leaf_type === 'needleleaved' });
  };
  for (const e of treeElements) {
    if (e.type === 'node') addTree(proj.toLocal(e), e.id, e.tags ?? {});
    else {
      const { samples: row } = resample(e.geometry.map(proj.toLocal), 9);
      row.forEach((p, i) => addTree(p, e.id + i, e.tags ?? {}));
    }
  }
  const treesDir = join(outDir, 'trees');
  rmSync(treesDir, { recursive: true, force: true });
  mkdirSync(treesDir, { recursive: true });
  const treesMeta: TreesMeta = { pattern: 'trees/{row}_{col}.bin', size: CHUNK_SIZE, chunks: [], count: trees.length, shrubs: 0 };
  for (let row = 0; row < layout.rows; row++) {
    for (let col = 0; col < layout.cols; col++) {
      const x0 = minX + col * CHUNK_SIZE;
      const z0 = minZ + row * CHUNK_SIZE;
      const own = trees.filter((t) => t.x >= x0 && t.x < x0 + CHUNK_SIZE && t.z >= z0 && t.z < z0 + CHUNK_SIZE);
      if (!own.length) continue;
      writeFileSync(join(outDir, treeFile(treesMeta, row, col)), encodeTreeChunk(own, [], x0, z0));
      treesMeta.chunks.push([row, col]);
    }
  }
  const cyclePaths = selectPaths((await fetchCyclePaths(osm, nearBox)).map((l) => l.map(proj.toLocal)), (p) => distanceToPath(p) < 300 && !inRiver(p));

  // 8. Write the asset.
  const minH = heights.reduce((a, b) => Math.min(a, b), Infinity);
  const maxH = heights.reduce((a, b) => Math.max(a, b), -Infinity);
  const heightScale = 0.05;
  const heightOffset = Math.floor(minH);
  const write = (file: string, data: ArrayBufferView) => writeFileSync(join(outDir, file), Buffer.from(data.buffer, data.byteOffset, data.byteLength));
  write('terrain.bin', Uint16Array.from(heights, (h) => Math.round((h - heightOffset) / heightScale)));
  const path = new Float32Array(samples.length * PATH_STRIDE);
  samples.forEach((s, i) => path.set([s.x, s.z, s.d, def.waterLevel], i * PATH_STRIDE));
  write('path.bin', path);
  const water = new Float32Array(mesh.vertices.length * 3);
  mesh.vertices.forEach((v, i) => water.set([v.x, def.waterLevel, v.z], i * 3));
  writeFileSync(join(outDir, 'water.bin'), Buffer.concat([Buffer.from(water.buffer), Buffer.from(new Uint32Array(mesh.indices).buffer)]));
  write('buildings.bin', encodeBuildings(outBuildings));
  write('parts.bin', encodeParts(outParts));
  writeFileSync(join(outDir, 'crossings.json'), JSON.stringify(crossings) + '\n');
  writeFileSync(join(outDir, 'paths.json'), JSON.stringify(cyclePaths.map((l) => l.map((p) => [round(p.x, 1), round(p.z, 1)]))) + '\n');
  const point = (p: Vec2, label: string) => ({ label, lat: round(proj.toLonLat(p).lat, 6), lon: round(proj.toLonLat(p).lon, 6) });
  const placeWheel = ({ at, along, ...rest }: NonNullable<CityDefinition['wheels']>[number]): Wheel => {
    const [o, e] = [at, along].map(([lat, lon]) => proj.toLocal({ lat, lon }));
    const len = dist(o, e);
    return { x: round(o.x, 2), z: round(o.z, 2), ux: round((e.x - o.x) / len, 5), uz: round((e.z - o.z) / len, 5), ...rest };
  };
  const meta: RouteMeta = {
    version: ROUTE_FORMAT_VERSION,
    id: def.id,
    name: def.name,
    length: round(length, 1),
    start: point(samples[0], def.start),
    end: point(samples[samples.length - 1], def.end),
    origin: def.origin,
    path: { file: 'path.bin', samples: samples.length, spacing: round(spacing, 4) },
    terrain: { file: 'terrain.bin', ...grid, heightScale, heightOffset, minHeight: round(minH, 1), maxHeight: round(maxH, 1) },
    water: { file: 'water.bin', vertexCount: mesh.vertices.length, indexCount: mesh.indices.length },
    ortho,
    buildings: { file: 'buildings.bin', count: outBuildings.length },
    parts: { file: 'parts.bin', count: outParts.length },
    crossings: { file: 'crossings.json' },
    ...(cyclePaths.length ? { cyclePaths: { file: 'paths.json', count: cyclePaths.length } } : {}),
    trees: treesMeta,
    banks: { kind: 'quay', top: def.quayTop },
    ...(def.wheels ? { wheels: def.wheels.map(placeWheel) } : {}),
    ...(signs.length ? { signs } : {}),
    ...(def.waterColors ? { waterColors: def.waterColors } : {}),
    ...(def.ships ? { ships: def.ships } : {}),
    ...(def.shipMargin ? { shipMargin: def.shipMargin } : {}),
    ...(def.shipsLeave ? { shipsLeave: def.shipsLeave } : {}),
    ...(def.moored ? { moored: def.moored } : {}),
    ...(def.models ? { models: def.models } : {}),
    ...(def.vehicles ? { vehicles: def.vehicles } : {}),
    ...(def.sunAzimuth !== undefined ? { sunAzimuth: def.sunAzimuth } : {}),
    attribution: def.attribution ?? ATTRIBUTION,
  };
  writeFileSync(join(outDir, 'route.json'), JSON.stringify(meta, null, 2) + '\n');
  await buildBridges(def.id);

  // 9. Checks.
  const obstacles = outlines.filter((b) => !(b.osm in def.grounds) && inRiver(centroid(b.rings[0])));
  const closest = [...obstacles.map((b) => b.rings[0]), ...piersOut].reduce((m, r) => Math.min(m, ...r.map(distanceToPath)), Infinity);
  for (const b of obstacles) {
    const d = Math.min(...b.rings[0].map(distanceToPath));
    if (d < 40) console.log(`    in the river ${d.toFixed(0)} m from the path: ${b.osm} ${b.tags.name ?? b.tags.building}`);
  }
  const bridgeAt = bridges.map((b) => samples.reduce((m, s) => (dist(s, b.middle) < dist(m, b.middle) ? s : m)).d);
  bridges.forEach((b, i) => console.log(`    ${b.name.padEnd(32)} at ${bridgeAt[i].toFixed(0).padStart(5)} m, ${(b.w1 - b.w0).toFixed(0)} m of water`));
  const budget = checkBudget(listFiles(outDir));
  const last = bridges.length - 1;
  const checks: Array<[string, boolean, string]> = [
    ['route length', length >= def.expectedLength[0] && length <= def.expectedLength[1], `${(length / 1000).toFixed(2)} km`],
    ['starts before bridge 1', def.course ? bridgeAt[0] > 0 : Math.abs(bridgeAt[0] - startBefore) < 8, `${bridgeAt[0].toFixed(0)} m`],
    ['ends after last bridge', def.course ? length > bridgeAt[last] : Math.abs(length - bridgeAt[last] - endAfter) < 8, `${(length - bridgeAt[last]).toFixed(0)} m`],
    ['bridges in order', bridgeAt.every((d, i) => i === 0 || d > bridgeAt[i - 1] - 1), `${bridges.length} bridges`],
    ['path on water', samples.every(inRiver), `${samples.filter(inRiver).length} of ${samples.length} samples`],
    ['clear of moored things', closest > (def.expected?.clear ?? 30), `${closest.toFixed(0)} m to the nearest pier or ship`],
    ['landmarks modelled', outParts.length > (def.expected?.parts ?? 3000), `${outParts.length} parts`],
    ['trees', trees.length > 1000, `${trees.length}`],
    ['heights plausible', minH > -5 && maxH < (def.expected?.highest ?? 80), `${minH.toFixed(1)} .. ${maxH.toFixed(1)} m`],
    ['startup size', budget.startupOk, formatMB(budget.startup)],
    ['total size', budget.totalOk, formatMB(budget.total)],
  ];
  console.log('Checks:');
  for (const [name, ok, detail] of checks) console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${name.padEnd(24)} ${detail}`);
  if (checks.some(([, ok]) => !ok)) process.exitCode = 1;
}

const CITY_STOREY = 3.4;
const flat = (r: Vec2[]) => r.flatMap((p) => [p.x, p.z]);
const centroid = (r: Vec2[]): Vec2 => ({ x: r.reduce((s, p) => s + p.x, 0) / r.length, z: r.reduce((s, p) => s + p.z, 0) / r.length });

/** Drops repeated points. */
function clean(r: Vec2[]): Vec2[] {
  return r.filter((p, i) => dist(p, r[(i + 1) % r.length]) > 0.02);
}

/** A roof on posts, open at the sides, such as those of ferry wharves. */
function canopy(b: Shape, ground: number, height: number): BuildingPart[] {
  const context = { parent: {}, ground, look: 'plain' as const };
  const white = { 'building:colour': '#dcdcd8', 'roof:colour': '#e4e4e0', window: 'no' };
  const ring = b.rings[0];
  const c = { x: ring.reduce((s, p) => s + p.x, 0) / ring.length, z: ring.reduce((s, p) => s + p.z, 0) / ring.length };
  const posts: Vec2[] = [];
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length];
    const n = Math.max(1, Math.ceil(dist(p, q) / 9));
    for (let k = 0; k < n; k++) {
      const [x, z] = [p.x + ((q.x - p.x) * k) / n, p.z + ((q.z - p.z) * k) / n];
      // A little inside the edge of the roof.
      const l = Math.hypot(c.x - x, c.z - z) || 1;
      const at = { x: x + ((c.x - x) / l) * 1.2, z: z + ((c.z - z) / l) * 1.2 };
      if (pointInRing(at, ring) && posts.every((o) => dist(o, at) > 4)) posts.push(at);
    }
  });
  const square = ({ x, z }: Vec2): Vec2[] => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => ({ x: x + u * 0.18, z: z + v * 0.18 }));
  return [
    makePart({ height: String(height), min_height: String(height - 0.5), ...white }, b.rings, context),
    ...posts.map((p) => makePart({ height: String(height - 0.4), ...white }, [square(p)], context)),
  ].filter((p) => p !== undefined);
}

/** Height of a building without height or levels: sheds stay low, blocks get the four to six storeys usual here. */
function guessHeight(b: Shape, area: number): number {
  const type = b.tags.building;
  if (['roof', 'kiosk', 'shed', 'garage', 'garages', 'hut', 'toilets', 'carport'].includes(type) || area < 40) return 4;
  if (['house', 'terrace', 'detached', 'semidetached_house'].includes(type)) return 9;
  if (type === 'church' || type === 'chapel') return 15;
  if (type === 'train_station') return 12;
  return CITY_STOREY * (area < 150 ? 3 + Math.floor(hash(b.id) * 2) : area < 900 ? 4 + Math.floor(hash(b.id) * 3) : 5 + Math.floor(hash(b.id) * 4));
}

/** Share of the outline's area covered by its parts, by sampling a 15 x 15 grid of its rectangle. */
function coverage(b: Shape, parts: Shape[]): number {
  const r = minAreaRect(flat(b.rings[0]));
  let total = 0;
  let hit = 0;
  for (let i = 0; i < 15; i++) {
    for (let j = 0; j < 15; j++) {
      const u = ((i + 0.5) / 7.5 - 1) * r.halfLength;
      const v = ((j + 0.5) / 7.5 - 1) * r.halfWidth;
      const p = { x: r.cx + u * r.ux - v * r.uz, z: r.cz + u * r.uz + v * r.ux };
      if (!pointInRing(p, b.rings[0]) || b.rings.slice(1).some((h) => pointInRing(p, h))) continue;
      total++;
      if (parts.some((q) => pointInRing(p, q.rings[0]))) hit++;
    }
  }
  return total ? hit / total : 1;
}

/** Finds shapes whose bounding box is near a point. */
function bucketed(shapes: Shape[]): (p: Vec2) => Shape[] {
  const B = 100;
  const map = new Map<string, Shape[]>();
  for (const s of shapes) {
    const xs = s.rings[0].map((p) => p.x);
    const zs = s.rings[0].map((p) => p.z);
    for (let i = Math.floor(Math.min(...xs) / B); i <= Math.floor(Math.max(...xs) / B); i++) {
      for (let j = Math.floor(Math.min(...zs) / B); j <= Math.floor(Math.max(...zs) / B); j++) {
        const k = `${i},${j}`;
        if (!map.has(k)) map.set(k, []);
        map.get(k)!.push(s);
      }
    }
  }
  return (p) => map.get(`${Math.floor(p.x / B)},${Math.floor(p.z / B)}`) ?? [];
}

/** Centripetal Catmull-Rom curve through all points, about one point per 2 m. */
function spline(points: Vec2[]): Vec2[] {
  const mirror = (a: Vec2, b: Vec2): Vec2 => ({ x: 2 * a.x - b.x, z: 2 * a.z - b.z });
  const p = [mirror(points[0], points[1]), ...points, mirror(points[points.length - 1], points[points.length - 2])];
  const out: Vec2[] = [];
  const mix = (a: Vec2, b: Vec2, ta: number, tb: number, t: number): Vec2 => ({ x: (a.x * (tb - t) + b.x * (t - ta)) / (tb - ta), z: (a.z * (tb - t) + b.z * (t - ta)) / (tb - ta) });
  for (let i = 1; i + 2 < p.length; i++) {
    const [a, b, c, d] = [p[i - 1], p[i], p[i + 1], p[i + 2]];
    const t1 = Math.sqrt(dist(a, b));
    const t2 = t1 + Math.sqrt(dist(b, c));
    const t3 = t2 + Math.sqrt(dist(c, d));
    const n = Math.max(2, Math.round(dist(b, c) / 2));
    for (let k = 0; k < n; k++) {
      const t = t1 + ((t2 - t1) * k) / n;
      const ab = mix(a, b, 0, t1, t);
      const bc = mix(b, c, t1, t2, t);
      const cd = mix(c, d, t2, t3, t);
      out.push(mix(mix(ab, bc, 0, t2, t), mix(bc, cd, t1, t3, t), t1, t2, t));
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

function lonLatBounds(points: Vec2[], margin: number, toLonLat: (p: Vec2) => LonLat): BBox {
  const nw = toLonLat({ x: Math.min(...points.map((s) => s.x)) - margin, z: Math.min(...points.map((s) => s.z)) - margin });
  const se = toLonLat({ x: Math.max(...points.map((s) => s.x)) + margin, z: Math.max(...points.map((s) => s.z)) + margin });
  return [se.lat, nw.lon, nw.lat, se.lon].map((v) => round(v, 4)) as BBox;
}

function listFiles(dir: string, prefix = ''): AssetFile[] {
  return readdirSync(dir).flatMap((name) => {
    const st = statSync(join(dir, name));
    if (st.isDirectory()) return listFiles(join(dir, name), `${prefix}${name}/`);
    const rel = prefix + name;
    return [{ name: rel, bytes: st.size, startup: !rel.startsWith('ortho/detail/') && !rel.startsWith('trees/') }];
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
