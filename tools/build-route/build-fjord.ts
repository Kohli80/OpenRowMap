// Builds a fjord route: like build.ts, but with mountains around it, from the Norwegian laser scan, a satellite picture
// and OpenStreetMap (add-geirangerfjord-route).
//   node tools/build-route/build-fjord.ts geirangerfjord [--fast]
// --fast leaves the detail pictures, trees and measured heights as they are and rebuilds the rest in some seconds.
// Downloads are cached in tools/build-route/cache/, so re-runs work offline.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import sharp from 'sharp';
import {
  PATH_STRIDE,
  ROUTE_FORMAT_VERSION,
  detailFile,
  encodeBuildings,
  encodeParts,
  encodeTreeChunk,
  treeFile,
  type Building,
  type Fall,
  type OrthoMeta,
  type RouteMeta,
  type Street,
  type TreesMeta,
} from '../../src/route/routeFormat.ts';
import { checkBudget, formatMB, type AssetFile } from './lib/budget.ts';
import { buildRoads } from './build-roads.ts';
import { footprintSamples, measureHeight } from './lib/buildingHeights.ts';
import { canopyModel, maskGrid } from './lib/canopy.ts';
import { fineGround, overWater, satelliteLight, toScreen, unlit } from './lib/fjordGround.ts';
import { findFalls, type Stream } from './lib/falls.ts';
import { dist, makeProjection, pointInRing, type LonLat, type Vec2 } from './lib/geo.ts';
import { heightWindow, toLocalGrid } from './lib/heightService.ts';
import { parseColour } from './lib/buildings.ts';
import { fjordBuilding, fjordParts, type FjordSights } from './lib/norwegianHouses.ts';
import { gridSample } from './lib/occlusion.ts';
import { chunksNear, encodeAvif } from './lib/ortho.ts';
import { assembleRings, overpass, toPolygons, type BBox, type OsmRelation, type OsmWay } from './lib/osm.ts';
import { chaikin, resample } from './lib/path.ts';
import { loadSatellite, type SatelliteScene } from './lib/satellite.ts';
import { cutStreet, joinStreets, simplify } from './lib/streets.ts';
import { detectVegetation, thinToBudget, type DetectedShrub, type DetectedTree } from './lib/treeDetect.ts';
import { clipRing, openRing, rasterise, refine, triangulate, type LocalPolygon } from './lib/water.ts';

interface FjordDefinition extends FjordSights {
  id: string;
  name: string;
  start: string;
  end: string;
  origin: LonLat;
  /** Land and water in the model, and the larger area whose coast line is loaded, as south, west, north, east. */
  box: BBox;
  coastBox: BBox;
  cellSize: number;
  expectedLength: [number, number];
  /** Points of the rowing line as latitude, longitude. */
  path: Array<[number, number]>;
  satellite: SatelliteScene;
  /** Names and widths of waterfalls by OSM way; 0 leaves one out. */
  falls?: Record<string, { name?: string; width: number }>;
  waterColors?: [number, number];
  ships?: RouteMeta['ships'];
  moored?: RouteMeta['moored'];
}

const ATTRIBUTION = [
  '© OpenStreetMap contributors (ODbL)',
  'Height data: © Kartverket (CC BY 4.0)',
  'Contains modified Copernicus Sentinel data 2026',
];
const CHUNK_SIZE = 1280;
const DETAIL_RADIUS = 1000;
const DETAIL_PIXELS = 1600;
const BASE_MPP = 8;
const TREE_RADIUS = 950;
const TREE_KEEP_RADIUS = 600;
/** Budget of the tree files, bytes. */
const TREE_BYTES = 5 * 1024 * 1024;
const BUILDING_RADIUS = 1900;
const STREET_RADIUS = 1500;
const MARGIN = 20;
/** Nothing grows on walls steeper than this (rise per metre); there the two height models only disagree. */
const TREE_SLOPE = 2.1;
const TREE_HIGHEST = 34;
const CONIFER_LUMA = 0.2;

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

interface Footprint {
  id: number;
  tags: Record<string, string>;
  rings: Vec2[][];
}

interface Overlay {
  /** Lines and areas painted over the ground: an SVG colour, a width for lines. */
  points: Array<[number, number]>[];
  color: string;
  width?: number;
  opacity: number;
}

interface Shared {
  id: string;
  minX: number;
  minZ: number;
  width: number;
  height: number;
  cellSize: number;
  /** Satellite colour on the terrain grid, linear, without the light of its hour. */
  colour: SharedArrayBuffer;
  coarsePath: Vec2[];
  water: LocalPolygon[];
  footprints: Footprint[];
  overlays: Overlay[];
}

interface ChunkResult {
  row: number;
  col: number;
  heights: Float32Array;
  trees: DetectedTree[];
  shrubs: DetectedShrub[];
  measured: Array<[number, number]>;
}

/** Bilinear lookup in the satellite colour on the terrain grid. */
function colourSampler(s: Shared): (x: number, z: number) => [number, number, number] {
  const data = new Float32Array(s.colour);
  return (x, z) => {
    const fc = Math.min(s.width - 1.001, Math.max(0, (x - s.minX) / s.cellSize));
    const fr = Math.min(s.height - 1.001, Math.max(0, (z - s.minZ) / s.cellSize));
    const [c, r] = [Math.floor(fc), Math.floor(fr)];
    const [tx, tz] = [fc - c, fr - r];
    const o = (r * s.width + c) * 3;
    const w = s.width * 3;
    const at = (k: number) => (data[o + k] * (1 - tx) + data[o + 3 + k] * tx) * (1 - tz) + (data[o + w + k] * (1 - tx) + data[o + w + 3 + k] * tx) * tz;
    return [at(0), at(1), at(2)];
  };
}

const greenness = ([r, g, b]: [number, number, number]) => {
  const t = Math.min(1, Math.max(0, ((g - Math.max(r, b)) / Math.max(1e-4, g) + 0.02) / 0.2));
  return t * t * (3 - 2 * t);
};

/** Paints roads, roofs and streams over a picture. */
async function paint(rgb: Buffer, size: { width: number; height: number }, rect: { minX: number; minZ: number; mpp: number }, overlays: Overlay[]): Promise<void> {
  const { width, height } = size;
  const near = overlays.filter((o) => o.points[0].some(([x, z]) => x > rect.minX - 60 && z > rect.minZ - 60 && x < rect.minX + width * rect.mpp + 60 && z < rect.minZ + height * rect.mpp + 60));
  if (!near.length) return;
  const body = near.map((o) => {
    const d = o.points.map((l) => `M${l.map(([x, z]) => `${((x - rect.minX) / rect.mpp).toFixed(1)} ${((z - rect.minZ) / rect.mpp).toFixed(1)}`).join('L')}${o.width ? '' : 'Z'}`).join('');
    return o.width
      ? `<path d="${d}" fill="none" stroke="${o.color}" stroke-opacity="${o.opacity}" stroke-width="${(o.width / rect.mpp).toFixed(2)}" stroke-linejoin="round" stroke-linecap="round"/>`
      : `<path d="${d}" fill="${o.color}" fill-opacity="${o.opacity}" fill-rule="evenodd"/>`;
  });
  const { data } = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body.join('')}</svg>`), { unlimited: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < width * height; i++) {
    const a = data[i * 4 + 3] / 255;
    if (a > 0) for (let k = 0; k < 3; k++) rgb[i * 3 + k] = rgb[i * 3 + k] * (1 - a) + data[i * 4 + k] * a;
  }
}

/** Heights, detail picture, trees and building heights of one square. */
async function buildChunk(s: Shared, row: number, col: number): Promise<ChunkResult> {
  const cache = join(here, 'cache', 'heights');
  const def: FjordDefinition = JSON.parse(readFileSync(join(here, 'routes', `${s.id}.fjord.json`), 'utf8'));
  const proj = makeProjection(def.origin);
  const [x0, z0] = [s.minX + col * CHUNK_SIZE, s.minZ + row * CHUNK_SIZE];
  const grid = { minX: x0 - MARGIN, minZ: z0 - MARGIN, size: CHUNK_SIZE + 2 * MARGIN + 1 };
  const { size } = grid;
  const local = { minX: grid.minX, minZ: grid.minZ, cols: size, rows: size, step: 1 };
  const rect = { minX: grid.minX, minZ: grid.minZ, maxX: grid.minX + size, maxZ: grid.minZ + size };
  const [dtm, dom] = await Promise.all((['dtm', 'dom'] as const).map(async (m) => toLocalGrid(await heightWindow(cache, m, proj.toLonLat, rect, 1), proj.toLonLat, local)));
  for (let i = 0; i < dtm.length; i++) if (!(dtm[i] > -5)) dtm[i] = 0;

  // Terrain vertices: the mean of 5 x 5 m.
  const n = Math.round(CHUNK_SIZE / s.cellSize) + 1;
  const heights = new Float32Array(n * n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      let sum = 0;
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) sum += dtm[(MARGIN + r * s.cellSize + dz) * size + MARGIN + c * s.cellSize + dx];
      heights[r * n + c] = sum / 25;
    }
  }

  const distance = (p: Vec2) => s.coarsePath.reduce((m, q) => Math.min(m, dist(p, q)), Infinity);
  const raw = new Float32Array(size * size);
  for (let i = 0; i < raw.length; i++) raw[i] = Number.isFinite(dom[i]) ? dom[i] - dtm[i] : 0;
  const roads = s.overlays.filter((o) => o.width && o.width >= 4).map((o) => ({ points: o.points[0].map(([x, z]) => ({ x, z })), width: o.width! }));
  const mask = maskGrid({ water: s.water, footprints: s.footprints.map((f) => ({ outer: f.rings[0], holes: f.rings.slice(1) })), decks: roads }, grid);
  const chm = canopyModel(raw, mask, grid, () => 0, 1);

  const colour = colourSampler(s);
  const green = (c: number, r: number) => greenness(colour(grid.minX + c, grid.minZ + r));
  const fine = fineGround(dtm, chm, size, grid.minX, grid.minZ, green);
  for (let i = 0; i < chm.length; i++) if (fine.slope[i] > TREE_SLOPE || chm[i] > TREE_HIGHEST) chm[i] = 0;

  // The picture.
  const mpp = CHUNK_SIZE / DETAIL_PIXELS;
  const rgb = Buffer.alloc(DETAIL_PIXELS * DETAIL_PIXELS * 3);
  for (let j = 0; j < DETAIL_PIXELS; j++) {
    const z = z0 + (j + 0.5) * mpp;
    const fr = z - grid.minZ;
    const r = Math.floor(fr);
    const tz = fr - r;
    for (let i = 0; i < DETAIL_PIXELS; i++) {
      const x = x0 + (i + 0.5) * mpp;
      const fc = x - grid.minX;
      const c = Math.floor(fc);
      const tx = fc - c;
      const k = r * size + c;
      const base = colour(x, z);
      [fine.r, fine.g, fine.b].forEach((f, ch) => {
        const v = (f[k] * (1 - tx) + f[k + 1] * tx) * (1 - tz) + (f[k + size] * (1 - tx) + f[k + size + 1] * tx) * tz;
        rgb[(j * DETAIL_PIXELS + i) * 3 + ch] = Math.min(255, Math.round(255 * toScreen(Math.min(1, base[ch] * v))));
      });
    }
  }
  await paint(rgb, { width: DETAIL_PIXELS, height: DETAIL_PIXELS }, { minX: x0, minZ: z0, mpp }, s.overlays);
  writeFileSync(join(root, 'public', 'routes', s.id, 'ortho', 'detail', `${row}_${col}.avif`), await encodeAvif({ rgb, width: DETAIL_PIXELS, height: DETAIL_PIXELS }));

  // Trees and shrubs, in the colour of the place.
  const seen = detectVegetation(chm, grid, MARGIN, (x, z) => colour(x, z).map((v) => 255 * toScreen(Math.min(1, v))) as [number, number, number]);
  const trees = seen.trees
    .filter((t) => distance(t) < TREE_RADIUS)
    .map((t) => {
      const luma = (0.299 * t.rgb[0] + 0.587 * t.rgb[1] + 0.114 * t.rgb[2]) / 255;
      return { ...t, conifer: t.height > 7 && t.crownRadius / t.height < 0.24 && luma < CONIFER_LUMA };
    });
  const shrubs = seen.shrubs.filter((t) => distance(t) < TREE_KEEP_RADIUS);
  const measured: Array<[number, number]> = [];
  for (const f of s.footprints) {
    const [p] = f.rings[0];
    if (p.x < x0 || p.z < z0 || p.x >= x0 + CHUNK_SIZE || p.z >= z0 + CHUNK_SIZE) continue;
    const m = measureHeight(footprintSamples(f.rings).filter((q) => q.x < rect.maxX - 1 && q.z < rect.maxZ - 1 && q.x > rect.minX && q.z > rect.minZ).map((q) => gridSample(raw, grid, q.x, q.z)));
    if (m.kind === 'measured') measured.push([f.id, round(m.height, 2)]);
  }
  return { row, col, heights, trees, shrubs, measured };
}

/** Works through the squares on several threads. */
async function buildChunks(shared: Shared, chunks: Array<[number, number]>): Promise<ChunkResult[]> {
  const queue = chunks.slice();
  const out: ChunkResult[] = [];
  const threads = Math.min(10, Math.max(1, availableParallelism() - 3), chunks.length);
  await Promise.all(
    Array.from({ length: threads }, () => new Promise<void>((resolve, reject) => {
      const worker = new Worker(fileURLToPath(import.meta.url), { workerData: shared });
      const next = () => {
        const job = queue.shift();
        if (job) worker.postMessage(job);
        else void worker.terminate().then(() => resolve());
      };
      worker.on('message', (r: ChunkResult) => {
        out.push(r);
        process.stdout.write(`\r  squares: ${out.length}/${chunks.length}`);
        next();
      });
      worker.on('error', reject);
      next();
    })),
  );
  process.stdout.write('\n');
  return out.sort((a, b) => a.row - b.row || a.col - b.col);
}

const ROADS: Record<string, { width: number; rank: Street['rank'] }> = {
  primary: { width: 7, rank: 2 }, secondary: { width: 7, rank: 2 }, tertiary: { width: 6, rank: 1 }, unclassified: { width: 5, rank: 1 }, residential: { width: 5, rank: 0 }, living_street: { width: 5, rank: 0 },
  service: { width: 4, rank: 0 }, track: { width: 3, rank: 0 }, path: { width: 1.1, rank: 0 }, footway: { width: 1.6, rank: 0 }, steps: { width: 1.6, rank: 0 },
};

async function main(): Promise<void> {
  const id = process.argv[2] ?? 'geirangerfjord';
  const fast = process.argv.includes('--fast');
  const def: FjordDefinition = JSON.parse(readFileSync(join(here, 'routes', `${id}.fjord.json`), 'utf8'));
  const cache = join(here, 'cache');
  const osm = join(cache, 'osm');
  const outDir = join(root, 'public', 'routes', id);
  mkdirSync(join(outDir, 'ortho', 'detail'), { recursive: true });
  console.log(`Building fjord route ${def.id}: ${def.name}`);
  const proj = makeProjection(def.origin);
  const local = ([lat, lon]: [number, number]) => proj.toLocal({ lat, lon });

  // 1. The rowing line and the grid.
  const { samples, spacing } = resample(chaikin(def.path.map(local), 4), 5);
  const length = samples[samples.length - 1].d;
  const coarsePath = samples.filter((_, i) => i % 10 === 0).map(({ x, z }) => ({ x, z }));
  const distanceToPath = (p: Vec2) => coarsePath.reduce((m, s) => Math.min(m, dist(s, p)), Infinity);
  const cell = def.cellSize;
  const [nw, se] = [local([def.box[2], def.box[1]]), local([def.box[0], def.box[3]])];
  const [minX, minZ] = [Math.floor(nw.x / cell) * cell, Math.floor(nw.z / cell) * cell];
  const grid = { width: Math.ceil((se.x - minX) / cell) + 1, height: Math.ceil((se.z - minZ) / cell) + 1, minX, minZ, cellSize: cell };
  const rect = { minX, minZ, maxX: minX + (grid.width - 1) * cell, maxZ: minZ + (grid.height - 1) * cell };
  const layout = { minX, minZ, rows: Math.ceil((rect.maxZ - minZ) / CHUNK_SIZE), cols: Math.ceil((rect.maxX - minX) / CHUNK_SIZE), size: CHUNK_SIZE };
  console.log(`  path ${length.toFixed(0)} m, terrain ${grid.width} x ${grid.height}`);

  // 2. The water: one coast line that comes in and leaves at the edge of the map.
  const coast = (await overpass(osm, `[out:json][timeout:180];way["natural"="coastline"](${def.coastBox.join(',')});out body geom;`)) as OsmWay[];
  const lines = coast.map((w) => w.geometry.map((g) => ({ lon: g.lon, lat: g.lat })));
  // The open ends lie outside the model and are joined there.
  const ends = new Map<string, { p: LonLat; n: number }>();
  for (const l of lines) for (const p of [l[0], l[l.length - 1]]) {
    const k = `${p.lon},${p.lat}`;
    ends.set(k, { p, n: (ends.get(k)?.n ?? 0) + 1 });
  }
  const open = [...ends.values()].filter((e) => e.n === 1).map((e) => e.p);
  if (open.length !== 2 || open.some((p) => p.lat < def.box[2])) throw new Error(`the coast line has ${open.length} open ends`);
  const rings = assembleRings([...lines, [open[0], open[1]]]).map((r) => openRing(r.map(proj.toLocal)));
  const fjord = rings.sort((a, b) => b.length - a.length)[0];
  const islands = rings.slice(1).filter((r) => pointInRing(r[0], fjord));
  const outer = simplify([...clipRing(fjord, rect)], 1.2);
  const water: LocalPolygon[] = [{ outer, holes: islands }];
  const inWater = (p: Vec2) => pointInRing(p, water[0].outer) && !islands.some((r) => pointInRing(p, r));
  const wet = rasterise([water[0].outer, ...islands], grid);
  // Fine at the shore, where the water changes its colour, coarse in the middle.
  const reach = shoreDistance(wet, grid.width, grid.height, cell);
  const mesh = refine(triangulate(water), (p) => {
    const [c, r] = [Math.round((p.x - minX) / cell), Math.round((p.z - minZ) / cell)];
    return Math.min(500, Math.max(55, 1.0 * reach[Math.min(grid.height - 1, Math.max(0, r)) * grid.width + Math.min(grid.width - 1, Math.max(0, c))]));
  });

  console.log(`  water: ${outer.length} shore points, ${mesh.vertices.length} vertices`);

  // 3. Heights of the whole area, and the satellite colour freed from the light of its hour.
  const area = await heightWindow(join(cache, 'heights'), 'dtm', proj.toLonLat, rect, 5);
  const heights = toLocalGrid(area, proj.toLonLat, { minX, minZ, cols: grid.width, rows: grid.height, step: cell });
  for (let i = 0; i < heights.length; i++) if (wet[i] || !(heights[i] > 0.3)) heights[i] = wet[i] ? 0 : 0.3;
  const colour = new Float32Array(new SharedArrayBuffer(heights.length * 12));
  {
    const light = satelliteLight(heights, grid.width, grid.height, cell, def.satellite.sunAzimuth, def.satellite.sunElevation);
    const corners = [[rect.minX, rect.minZ], [rect.maxX, rect.minZ], [rect.minX, rect.maxZ], [rect.maxX, rect.maxZ]].map(([x, z]) => proj.toLonLat({ x, z }));
    const at = await loadSatellite(join(cache, 'satellite'), def.satellite, corners);
    for (let r = 0; r < grid.height; r++) for (let c = 0; c < grid.width; c++) colour.set(unlit(at(proj.toLonLat({ x: minX + c * cell, z: minZ + r * cell })), light[r * grid.width + c]), (r * grid.width + c) * 3);
    overWater(colour, wet, grid.width, grid.height, 8);
  }

  // 4. Buildings, roads and streams.
  const mapBox = def.box.map((v) => round(v, 4)).join(',');
  const inside = (p: LonLat, ring: LonLat[]) => pointInRing(proj.toLocal(p), ring.map(proj.toLocal));
  const built = (await overpass(osm, `[out:json][timeout:180];(way["building"](${mapBox});relation["building"](${mapBox}););out body geom;`)) as Array<OsmWay | OsmRelation>;
  const footprints: Footprint[] = built.flatMap((e) =>
    toPolygons([e], inside).map((p) => ({ id: e.id, tags: { ...e.tags }, rings: [p.outer, ...p.holes].map((r) => openRing(r.map(proj.toLocal))) })),
  ).filter((f) => f.rings[0].length >= 3 && !['ruins', 'bridge', 'no'].includes(f.tags.building) && f.rings[0].every((p) => p.x > rect.minX + 20 && p.z > rect.minZ + 20 && p.x < rect.maxX - 20 && p.z < rect.maxZ - 20) && distanceToPath(f.rings[0][0]) < BUILDING_RADIUS);
  const roads = ((await overpass(osm, `[out:json][timeout:180];way["highway"](${mapBox});out body geom;`)) as OsmWay[]).filter((w) => ROADS[w.tags?.highway ?? ''] && !w.tags?.tunnel && w.tags?.area !== 'yes');
  const streams = (await overpass(osm, `[out:json][timeout:180];way["waterway"~"^(river|stream)$"](${mapBox});out body geom;`)) as OsmWay[];

  const plan = footprints.map((f) => ({ f, look: fjordBuilding(f.id, f.tags, f.rings, def) }));
  const line = (w: OsmWay) => w.geometry.map(proj.toLocal).map((p): [number, number] => [round(p.x, 1), round(p.z, 1)]);
  const overlays: Overlay[] = [
    ...streams.filter((w) => !w.tags?.tunnel).map((w): Overlay => ({ points: [line(w)], color: '#a9b4b2', width: w.tags?.waterway === 'river' ? 5 : 1.4, opacity: 0.6 })),
    ...roads.map((w): Overlay => {
      const kind = w.tags!.highway;
      const loose = ['track', 'path', 'footway', 'steps'].includes(kind) || w.tags!.surface === 'gravel';
      return { points: [line(w)], color: loose ? '#9a917f' : '#6d6e70', width: ROADS[kind].width, opacity: kind === 'path' ? 0.55 : 1 };
    }),
    ...plan.map(({ f, look }): Overlay => ({ points: f.rings.map((r) => r.map((p): [number, number] => [round(p.x, 2), round(p.z, 2)])), color: look.roofColor, opacity: 1 })),
  ];

  // 5. The squares near the rowing line, from the 1 m scan.
  const chunks = chunksNear(coarsePath, layout, DETAIL_RADIUS);
  const shared: Shared = { id, ...grid, colour: colour.buffer as SharedArrayBuffer, coarsePath, water: [{ outer: water[0].outer, holes: islands }], footprints, overlays };
  const kept = join(cache, `${id}.squares.json`);
  const orthoDir = join(outDir, 'ortho');
  interface Kept { heights: Record<string, number[]>; measured: Array<[number, number]>; trees: TreesMeta }
  let done: Kept;
  if (fast && existsSync(kept)) done = JSON.parse(readFileSync(kept, 'utf8'));
  else {
    rmSync(join(orthoDir, 'detail'), { recursive: true, force: true });
    mkdirSync(join(orthoDir, 'detail'), { recursive: true });
    const started = performance.now();
    const results = await buildChunks(shared, chunks);
    const before = results.reduce((s, c) => [s[0] + c.trees.length, s[1] + c.shrubs.length], [0, 0]);
    const thinned = thinToBudget(results, TREE_BYTES, distanceToPath, TREE_KEEP_RADIUS);
    const treesDir = join(outDir, 'trees');
    rmSync(treesDir, { recursive: true, force: true });
    mkdirSync(treesDir, { recursive: true });
    const trees: TreesMeta = { pattern: 'trees/{row}_{col}.bin', size: CHUNK_SIZE, chunks: [], count: 0, shrubs: 0 };
    for (const c of results) {
      if (!c.trees.length && !c.shrubs.length) continue;
      const records = c.trees.map((t) => ({ x: t.x, z: t.z, height: t.height, crownRadius: t.crownRadius, r: t.rgb[0], g: t.rgb[1], b: t.rgb[2], conifer: t.conifer }));
      writeFileSync(join(outDir, treeFile(trees, c.row, c.col)), encodeTreeChunk(records, c.shrubs, minX + c.col * CHUNK_SIZE, minZ + c.row * CHUNK_SIZE));
      trees.chunks.push([c.row, c.col]);
      trees.count += c.trees.length;
      trees.shrubs += c.shrubs.length;
    }
    const firs = results.reduce((s, c) => s + c.trees.filter((t) => t.conifer).length, 0);
    console.log(`  trees: ${before[0]} and ${before[1]} shrubs found, ${thinned.trees} and ${thinned.shrubs} left out, ${firs} conifers, ${((performance.now() - started) / 1000).toFixed(0)} s`);
    done = { heights: Object.fromEntries(results.map((c) => [`${c.row}_${c.col}`, Array.from(c.heights, (h) => round(h, 2))])), measured: results.flatMap((c) => c.measured), trees };
    writeFileSync(kept, JSON.stringify(done));
  }
  const n = Math.round(CHUNK_SIZE / cell) + 1;
  for (const [key, own] of Object.entries(done.heights)) {
    const [row, col] = key.split('_').map(Number);
    own.forEach((h, k) => {
      const [r, c] = [row * (n - 1) + Math.floor(k / n), col * (n - 1) + (k % n)];
      if (r < grid.height && c < grid.width && !wet[r * grid.width + c]) heights[r * grid.width + c] = Math.max(0.3, h);
    });
  }
  sinkBed(heights, wet, grid, water[0].outer);
  const terrainAt = (p: Vec2): number => {
    const fc = Math.min(grid.width - 1.001, Math.max(0, (p.x - minX) / cell));
    const fr = Math.min(grid.height - 1.001, Math.max(0, (p.z - minZ) / cell));
    const [c, r] = [Math.floor(fc), Math.floor(fr)];
    const [tx, tz] = [fc - c, fr - r];
    const k = r * grid.width + c;
    return (heights[k] * (1 - tx) + heights[k + 1] * tx) * (1 - tz) + (heights[k + grid.width] * (1 - tx) + heights[k + grid.width + 1] * tx) * tz;
  };

  // 6. The picture of the whole area.
  const base = { width: Math.ceil((rect.maxX - minX) / BASE_MPP), height: Math.ceil((rect.maxZ - minZ) / BASE_MPP) };
  {
    const rgb = Buffer.alloc(base.width * base.height * 3);
    const at = colourSampler(shared);
    for (let j = 0; j < base.height; j++) for (let i = 0; i < base.width; i++) at(minX + (i + 0.5) * BASE_MPP, minZ + (j + 0.5) * BASE_MPP).forEach((v, k) => (rgb[(j * base.width + i) * 3 + k] = Math.min(255, Math.round(255 * toScreen(v)))));
    await paint(rgb, base, { minX, minZ, mpp: BASE_MPP }, overlays.filter((o) => (o.width ?? 9) >= 4));
    writeFileSync(join(orthoDir, 'base.avif'), await encodeAvif({ rgb, ...base }));
  }
  const ortho: OrthoMeta = {
    minX, minZ, sizeX: rect.maxX - minX, sizeZ: rect.maxZ - minZ,
    base: { file: 'ortho/base.avif', ...base },
    detail: { pattern: 'ortho/detail/{row}_{col}.avif', size: CHUNK_SIZE, pixels: DETAIL_PIXELS, chunks },
  };
  if (chunks.some(([r, c]) => !existsSync(join(outDir, detailFile(ortho, r, c))))) throw new Error('detail pictures are missing; run without --fast');

  // 7. Houses and sights.
  const measured = new Map(done.measured);
  const buildings: Building[] = [];
  const roofs: number[] = [];
  for (const { f, look } of plan) {
    if (look.part) continue;
    const b = look.building(f.rings, measured.get(f.id), terrainAt);
    if (!b) continue;
    buildings.push(b);
    roofs.push(parseColour(look.roofColor) ?? 0x55585b);
  }
  const parts = fjordParts(def, new Map(plan.map(({ f }) => [f.id, f])), terrainAt, local);

  // 8. Waterfalls and streets.
  const falls: Fall[] = findFalls(
    streams.filter((w) => !w.tags?.tunnel && w.tags?.intermittent !== 'yes').map((w): Stream => ({ id: w.id, river: w.tags?.waterway === 'river', name: w.tags?.name, points: w.geometry.map(proj.toLocal) })),
    terrainAt, distanceToPath, def.falls ?? {},
  );
  const streets: Array<Omit<Street, 'heights'>> = joinStreets(roads.filter((w) => ROADS[w.tags!.highway].rank > 0 || w.tags!.highway === 'residential').map((w) => ({ id: w.id, raised: false, tunnel: false, nodes: w.nodes, points: w.geometry.map(proj.toLocal), rank: ROADS[w.tags!.highway].rank, oneway: w.tags!.oneway === 'yes', width: ROADS[w.tags!.highway].width })))
    .flatMap((l) => cutStreet(l, (p) => distanceToPath(p) < STREET_RADIUS && !inWater(p), 60))
    .map((l) => ({ points: simplify(l.points, 0.6).map((p): [number, number] => [round(p.x, 1), round(p.z, 1)]), rank: l.rank as Street['rank'], ...(l.oneway ? { oneway: true as const } : {}), lanes: 2 }));

  // 9. Write the asset.
  const minH = heights.reduce((a, b) => Math.min(a, b), Infinity);
  const maxH = heights.reduce((a, b) => Math.max(a, b), -Infinity);
  const heightScale = 0.05;
  const heightOffset = Math.floor(minH);
  const write = (file: string, data: ArrayBufferView) => writeFileSync(join(outDir, file), Buffer.from(data.buffer, data.byteOffset, data.byteLength));
  write('terrain.bin', Uint16Array.from(heights, (h) => Math.round((h - heightOffset) / heightScale)));
  const path = new Float32Array(samples.length * PATH_STRIDE);
  samples.forEach((s, i) => path.set([s.x, s.z, s.d, 0], i * PATH_STRIDE));
  write('path.bin', path);
  const surface = new Float32Array(mesh.vertices.length * 3);
  mesh.vertices.forEach((v, i) => surface.set([v.x, 0, v.z], i * 3));
  writeFileSync(join(outDir, 'water.bin'), Buffer.concat([Buffer.from(surface.buffer), Buffer.from(new Uint32Array(mesh.indices).buffer)]));
  write('buildings.bin', encodeBuildings(buildings));
  write('parts.bin', encodeParts(parts));
  writeFileSync(join(outDir, 'streets.json'), JSON.stringify(streets) + '\n');
  writeFileSync(join(outDir, 'falls.json'), JSON.stringify(falls) + '\n');
  const point = (p: Vec2, label: string) => ({ label, lat: round(proj.toLonLat(p).lat, 6), lon: round(proj.toLonLat(p).lon, 6) });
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
    buildings: { file: 'buildings.bin', count: buildings.length, roofs },
    parts: { file: 'parts.bin', count: parts.length },
    streets: { file: 'streets.json', count: streets.length },
    falls: { file: 'falls.json', count: falls.length },
    trees: done.trees,
    banks: { kind: 'rock' },
    ...(def.waterColors ? { waterColors: def.waterColors } : {}),
    ...(def.ships ? { ships: def.ships } : {}),
    ...(def.moored ? { moored: def.moored } : {}),
    attribution: ATTRIBUTION,
  };
  writeFileSync(join(outDir, 'route.json'), JSON.stringify(meta, null, 2) + '\n');
  buildRoads(id);

  // 10. Checks.
  const shore = water[0].outer;
  const room = samples.filter((_, i) => i % 20 === 0).reduce((m, s) => Math.min(m, ...shore.map((p) => dist(p, s))), Infinity);
  const budget = checkBudget(listFiles(outDir));
  const checks: Array<[string, boolean, string]> = [
    ['route length', length >= def.expectedLength[0] && length <= def.expectedLength[1], `${(length / 1000).toFixed(2)} km`],
    ['path on water', samples.every(inWater), `${samples.filter(inWater).length} of ${samples.length} samples, ${room.toFixed(0)} m to the shore`],
    ['heights plausible', maxH > 1300 && maxH < 1900, `${minH.toFixed(1)} .. ${maxH.toFixed(1)} m`],
    ['waterfalls', falls.length > 40, `${falls.length}, ${falls.filter((f) => f.name).length} with a name`],
    ['trees', done.trees.count > 50000, `${done.trees.count} and ${done.trees.shrubs} shrubs`],
    ['buildings', buildings.length > 200, `${buildings.length}, ${measured.size} of ${footprints.length} measured, ${parts.length} parts`],
    ['streets', streets.length > 5, `${streets.length}`],
    ['startup size', budget.startupOk, formatMB(budget.startup)],
    ['total size', budget.totalOk, formatMB(budget.total)],
  ];
  console.log('Checks:');
  for (const [name, ok, detail] of checks) console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${name.padEnd(24)} ${detail}`);
  if (checks.some(([, ok]) => !ok)) process.exitCode = 1;
}

/** Distance of every wet vertex from the land in metres, roughly: along the grid and its diagonals. */
function shoreDistance(wet: Uint8Array, width: number, height: number, cell: number): Float32Array {
  const d = Float32Array.from(wet, (w) => (w ? 1e6 : 0));
  const relax = (r: number, c: number, steps: Array<[number, number, number]>) => {
    for (const [dr, dc, l] of steps) if (r + dr >= 0 && r + dr < height && c + dc >= 0 && c + dc < width) d[r * width + c] = Math.min(d[r * width + c], d[(r + dr) * width + c + dc] + l * cell);
  };
  for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) relax(r, c, [[0, -1, 1], [-1, 0, 1], [-1, -1, 1.41], [-1, 1, 1.41]]);
  for (let r = height - 1; r >= 0; r--) for (let c = width - 1; c >= 0; c--) relax(r, c, [[0, 1, 1], [1, 0, 1], [1, 1, 1.41], [1, -1, 1.41]]);
  return d;
}

/**
 * Lowers the vertices under water so that the ground breaks the surface at the coast line and not at the next vertex:
 * beside a wall the bed falls as steeply as the wall rises.
 */
function sinkBed(heights: Float32Array, wet: Uint8Array, grid: { width: number; height: number; minX: number; minZ: number; cellSize: number }, shore: Vec2[]): void {
  const { width, height, cellSize, minX, minZ } = grid;
  const cells = new Map<number, number[]>();
  shore.forEach((a, i) => {
    const b = shore[(i + 1) % shore.length];
    const steps = Math.max(1, Math.ceil(dist(a, b) / cellSize));
    for (let s = 0; s <= steps; s++) {
      const k = Math.floor((a.z + ((b.z - a.z) * s) / steps - minZ) / cellSize) * width + Math.floor((a.x + ((b.x - a.x) * s) / steps - minX) / cellSize);
      if (!cells.has(k)) cells.set(k, []);
      if (cells.get(k)!.at(-1) !== i) cells.get(k)!.push(i);
    }
  });
  const toShore = (r: number, c: number): number => {
    const p = { x: minX + c * cellSize, z: minZ + r * cellSize };
    let best = 2 * cellSize;
    for (let j = r - 2; j <= r + 1; j++) for (let i = c - 2; i <= c + 1; i++) for (const k of cells.get(j * width + i) ?? []) {
      const [a, b] = [shore[k], shore[(k + 1) % shore.length]];
      const [dx, dz] = [b.x - a.x, b.z - a.z];
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz));
    }
    return best;
  };
  const bed = heights.slice();
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      const i = r * width + c;
      if (!wet[i]) continue;
      let sum = 0;
      let count = 0;
      const own = toShore(r, c);
      for (let j = Math.max(0, r - 1); j <= Math.min(height - 1, r + 1); j++) for (let k = Math.max(0, c - 1); k <= Math.min(width - 1, c + 1); k++) {
        if (wet[j * width + k]) continue;
        sum += (heights[j * width + k] * own) / Math.max(1, toShore(j, k));
        count++;
      }
      bed[i] = -(count ? Math.min(30, Math.max(1.2, sum / count)) : 30);
    }
  }
  heights.set(bed);
}

function listFiles(dir: string, prefix = ''): AssetFile[] {
  return readdirSync(dir).flatMap((name) => {
    const st = statSync(join(dir, name));
    if (st.isDirectory()) return listFiles(join(dir, name), `${prefix}${name}/`);
    const rel = prefix + name;
    return [{ name: rel, bytes: st.size, startup: !rel.startsWith('ortho/detail/') && !rel.startsWith('trees/') }];
  });
}

if (isMainThread) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
} else {
  parentPort!.on('message', ([row, col]: [number, number]) => {
    buildChunk(workerData as Shared, row, col).then((r) => parentPort!.postMessage(r), (err) => {
      throw err;
    });
  });
}
