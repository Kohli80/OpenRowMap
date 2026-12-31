// Builds a static route asset from OpenStreetMap and elevation data.
//   node tools/build-route/build.ts linz-ottensheim
// Downloads are cached in tools/build-route/cache/, so re-runs work offline.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PATH_STRIDE, ROUTE_FORMAT_VERSION, detailFile, encodeBuildings, encodeTreeChunk, treeFile, type TreesMeta, type Building, type Crossing, type Landmark, type OrthoMeta, type RouteMeta, type RoutePoint } from '../../src/route/routeFormat.ts';
import { PNG } from 'pngjs';
import { buildBridges } from './build-bridges.ts';
import { TOTAL_BUDGET, checkBudget, formatMB, type AssetFile } from './lib/budget.ts';
import { MASK_FOOTPRINT, MASK_WATER, canopyModel, maskGrid, sampleCanopy, type CanopyGrid, type CanopyMasks } from './lib/canopy.ts';
import { DTM_END, dtmWeight, sampleDtm } from './lib/alsTerrain.ts';
import { MIN_SAMPLES, footprintSamples, measureHeight } from './lib/buildingHeights.ts';
import { CogRaster } from './lib/cog.ts';
import { toLaea } from './lib/laea.ts';
import { gridSample, groundLight } from './lib/occlusion.ts';
import { detectVegetation, thinToBudget, type DetectedShrub, type DetectedTree } from './lib/treeDetect.ts';
import { buildingHeight, buildingKind, chooseRoof, fetchBuildings, parseColour, parseMetres, placeOnTerrain, storeyCount, wallColour, withinCorridor } from './lib/buildings.ts';
import { fetchCyclePaths, selectPaths } from './lib/cyclePaths.ts';
import { clipToWater, crossesWater, crossingHeights, crossingWidth, fetchCrossings, pathDistanceAt } from './lib/crossings.ts';
import { loadTerrarium } from './lib/dem.ts';
import { CHURCH_BUILDINGS, churchWallHeight, hexColour, placeListedTowers, placeTower, styleCrossings, validateLandmarkList, type LandmarkList } from './lib/landmarks.ts';
import { minAreaRect } from '../../src/route/footprint.ts';
import { dist, makeProjection, pointInRing, type LonLat, type Vec2 } from './lib/geo.ts';
import { fetchRiverAreas, fetchRiverLines, toPolygons, type BBox } from './lib/osm.ts';
import { chaikin, nearestNode, resample, shortestPath, smoothWaterLevel, trimEnd, type PathSample } from './lib/path.ts';
import { chunksNear, drawPolyline, encodeAvif, encodeJpeg, orthoImage } from './lib/ortho.ts';
import { writePreview } from './lib/preview.ts';
import { fetchVegetation, packBits, rasteriseUnion } from './lib/vegetation.ts';
import { clipRing, openRing, rasterise, subdivide, triangulate, type LocalPolygon } from './lib/water.ts';

interface RouteDefinition {
  id: string;
  name: string;
  river: string;
  start: RoutePoint;
  end: RoutePoint;
  searchBox: BBox;
  corridorMargin: number;
  cellSize: number;
  pathStep: number;
  demZoom: number;
  expectedLength: [number, number];
  /** Metres to cut off before the end target (e.g. a dam that is not water). */
  trimEnd?: number;
  /** BEV laser scan surface and terrain models (Cloud Optimized GeoTIFF, EPSG:3035) for the trees. */
  als?: { dsm: string; dtm: string };
}

const ATTRIBUTION = [
  '© OpenStreetMap contributors (ODbL)',
  'Datenquelle: basemap.at (CC BY 4.0)',
  'Elevation: © offene Daten Österreichs – Digitales Geländemodell (DGM) Österreich (CC BY 3.0 AT), via Terrain Tiles on AWS (Mapzen)',
];

/** Added when the route uses the laser scan (trees, terrain, building heights). */
const ALS_ATTRIBUTION = 'Laserscan (Gelände, Bäume, Gebäudehöhen): © BEV – Bundesamt für Eich- und Vermessungswesen, ALS DSM/DTM (CC BY 4.0)';
/** Water surface sits this far below the bank-free terrain under it, so banks never poke through. */
const RIVERBED_DEPTH = 2;
/** Water further than this beyond the first/last path sample takes its level from the DEM. */
const BEYOND_END = 150;
/** Longest allowed water triangle edge, so the surface follows the per-sample water level. */
const WATER_MAX_EDGE = 50;
/** Terrain and imagery chunk edge in metres; the app derives its chunk cells from it (G3). */
const CHUNK_SIZE = 1280;
/** Lattice spacing (m) of the path distance interpolated per terrain vertex. */
const DISTANCE_LATTICE = 40;
/** Imagery (design R1): base for the whole terrain, detail for chunks within DETAIL_RADIUS of the path. */
const ORTHO_BASE_MPP = 8;
const ORTHO_BASE_ZOOM = 14;
const ORTHO_DETAIL_ZOOM = 17;
const ORTHO_DETAIL_PIXELS = 1600;
const DETAIL_RADIUS = 1500;
/** Buildings, trees and crossings are kept within this distance of the path (spec route-data). */
const CORRIDOR = 1500;
/** Listed landmarks may stand further from the river (add-linz-landmarks L2). */
const LANDMARK_CORRIDOR = 2500;
/** Vegetation mask resolution in metres. */
const VEGETATION_CELL = 10;
/** Trees and shrubs from the laser scan within this distance of the path (add-realistic-vegetation V3). */
const CANOPY_RADIUS = 1000;
/** Metres of canopy sampled around each chunk, so crowns at the chunk edge are measured whole. */
const CANOPY_MARGIN = 12;
/** Metres per pixel of the debug image `canopy.png`. */
const CANOPY_DEBUG_MPP = 2;
/** Metres per pixel of the photo the crown colours are taken from (as the detail imagery). */
const CANOPY_PHOTO_MPP = 0.8;
/** Taller canopy maxima are structures (pylons, chimneys, cranes), not trees. */
const TREE_MAX_HEIGHT = 45;
/** Budget thinning keeps every tree within this distance of the path (V5). */
const THIN_KEEP_RADIUS = 600;
/** Cycle paths up to this far from the rowing path are kept, metres. */
const CYCLE_PATH_RANGE = 300;

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');

async function main(): Promise<void> {
  const id = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'linz-ottensheim';
  /** Writes only buildings.bin and landmarks.json, after a change of the landmark list; the rest does not depend on them. */
  const buildingsOnly = process.argv.includes('--buildings');
  const def: RouteDefinition = JSON.parse(readFileSync(join(here, 'routes', `${id}.json`), 'utf8'));
  const cache = join(here, 'cache');
  const debugDir = join(cache, id);
  const outDir = join(root, 'public', 'routes', id);
  mkdirSync(debugDir, { recursive: true });
  mkdirSync(outDir, { recursive: true });
  console.log(`Building route ${def.id}: ${def.name}`);
  const landmarkFile = join(here, 'routes', `${id}.landmarks.json`);
  const landmarkList: LandmarkList = existsSync(landmarkFile)
    ? JSON.parse(readFileSync(landmarkFile, 'utf8'))
    : { buildings: [], churches: {}, bridges: [] };
  validateLandmarkList(landmarkList);

  const proj = makeProjection(def.start);
  const startLocal = proj.toLocal(def.start);
  const endLocal = proj.toLocal(def.end);

  // 1. River centreline: shortest path through the OSM node graph, start -> end (upstream).
  const ways = await fetchRiverLines(join(cache, 'osm'), def.river, def.searchBox);
  const nodes = new Map<number, Vec2>();
  const edges: Array<[number, number]> = [];
  for (const w of ways) {
    w.nodes.forEach((n, i) => nodes.set(n, proj.toLocal(w.geometry[i])));
    for (let i = 1; i < w.nodes.length; i++) edges.push([w.nodes[i - 1], w.nodes[i]]);
  }
  const from = nearestNode(nodes, startLocal);
  const to = nearestNode(nodes, endLocal);
  const raw = shortestPath(nodes, edges, from, to).map((n) => nodes.get(n)!);
  console.log(`  centreline: ${ways.length} ways, ${raw.length} nodes on route`);

  // 2. Smooth and resample.
  // The OSM end point lies on the dam; stop `trimEnd` metres before it, in open water.
  const { samples, spacing } = resample(trimEnd(chaikin(raw, 3), def.trimEnd ?? 0), def.pathStep);
  const length = samples[samples.length - 1].d;

  // 3. Terrain grid around the path.
  const xs = samples.map((s) => s.x);
  const zs = samples.map((s) => s.z);
  const snap = (v: number, f: (n: number) => number) => f(v / def.cellSize) * def.cellSize;
  const minX = snap(Math.min(...xs) - def.corridorMargin, Math.floor);
  const maxX = snap(Math.max(...xs) + def.corridorMargin, Math.ceil);
  const minZ = snap(Math.min(...zs) - def.corridorMargin, Math.floor);
  const maxZ = snap(Math.max(...zs) + def.corridorMargin, Math.ceil);
  const grid = {
    width: Math.round((maxX - minX) / def.cellSize) + 1,
    height: Math.round((maxZ - minZ) / def.cellSize) + 1,
    minX,
    minZ,
    cellSize: def.cellSize,
  };
  const nw = proj.toLonLat({ x: minX, z: minZ });
  const se = proj.toLonLat({ x: maxX, z: maxZ });
  const lonLatBox = { west: nw.lon, north: nw.lat, east: se.lon, south: se.lat };
  console.log(`  terrain grid: ${grid.width} x ${grid.height} at ${def.cellSize} m`);

  const dem = await loadTerrarium(join(cache, 'dem'), def.demZoom, lonLatBox);
  const heights = new Float32Array(grid.width * grid.height);
  for (let r = 0; r < grid.height; r++) {
    for (let c = 0; c < grid.width; c++) {
      heights[r * grid.width + c] = dem.height(proj.toLonLat({ x: minX + c * def.cellSize, z: minZ + r * def.cellSize }));
    }
  }
  const chunkSize = CHUNK_SIZE;
  const chunkCells = CHUNK_SIZE / def.cellSize;
  if (!Number.isInteger(chunkCells)) throw new Error(`cellSize ${def.cellSize} does not divide the chunk size ${CHUNK_SIZE}`);
  const chunkLayout = { minX, minZ, rows: Math.ceil((grid.height - 1) / chunkCells), cols: Math.ceil((grid.width - 1) / chunkCells), size: chunkSize };
  const nearest = makeNearestSample(samples);
  const distanceToPath = (p: Vec2) => dist(samples[nearest(p)], p);

  // 3b. Within 1.5 km of the path, heights from the laser scan terrain model (improve-visual-realism G3).
  const als = def.als
    ? { dsm: await CogRaster.open(join(cache, 'als', 'dsm'), def.als.dsm), dtm: await CogRaster.open(join(cache, 'als', 'dtm'), def.als.dtm) }
    : undefined;
  if (als) {
    const started = performance.now();
    const tiles = heights.slice();
    const terrainChunks = chunksNear(samples.filter((_, i) => i % 10 === 0), chunkLayout, DTM_END);
    let replaced = 0;
    let diffSum = 0;
    for (const [n, [row, col]] of terrainChunks.entries()) {
      const c0 = col * chunkCells;
      const r0 = row * chunkCells;
      const cols = Math.min(chunkCells + 1, grid.width - c0);
      const rows = Math.min(chunkCells + 1, grid.height - r0);
      const x0 = minX + c0 * def.cellSize;
      const z0 = minZ + r0 * def.cellSize;
      const values = await sampleDtm(als.dtm, proj.toLonLat, { minX: x0, minZ: z0, cols, rows, step: def.cellSize });
      // Distance to the path on a coarse lattice, interpolated per vertex.
      const L = Math.max(1, Math.round(DISTANCE_LATTICE / def.cellSize));
      const ln = Math.ceil((Math.max(cols, rows) - 1) / L) + 1;
      const d = new Float32Array(ln * ln);
      for (let j = 0; j < ln; j++) for (let i = 0; i < ln; i++) d[j * ln + i] = distanceToPath({ x: x0 + i * L * def.cellSize, z: z0 + j * L * def.cellSize });
      for (let r = 0; r < rows; r++) {
        const fj = r / L;
        const j = Math.min(ln - 2, Math.floor(fj));
        const ty = fj - j;
        for (let c = 0; c < cols; c++) {
          const v = values[r * cols + c];
          if (Number.isNaN(v)) continue;
          const fi = c / L;
          const i = Math.min(ln - 2, Math.floor(fi));
          const tx = fi - i;
          const q = j * ln + i;
          const w = dtmWeight((d[q] * (1 - tx) + d[q + 1] * tx) * (1 - ty) + (d[q + ln] * (1 - tx) + d[q + ln + 1] * tx) * ty);
          if (w <= 0) continue;
          const k = (r0 + r) * grid.width + c0 + c;
          heights[k] = tiles[k] + w * (v - tiles[k]);
          if (w === 1) {
            replaced++;
            diffSum += Math.abs(v - tiles[k]);
          }
        }
      }
      process.stdout.write(`\r  terrain from laser scan: chunk ${n + 1}/${terrainChunks.length}`);
    }
    process.stdout.write('\n');
    console.log(`  terrain from laser scan: ${terrainChunks.length} chunks, ${replaced} vertices, mean change ${(diffSum / Math.max(1, replaced)).toFixed(2)} m, ${((performance.now() - started) / 1000).toFixed(0)} s`);
  }

  // 4. Water level along the path: DEM at the centreline, median-smoothed, rising upstream.
  const waterLevel = smoothWaterLevel(
    samples.map((s) => dem.height(proj.toLonLat(s))),
    Math.round(500 / spacing),
  );
  {
    // How the terrain at the centreline (laser scan: the water surface) compares to the water level.
    const d: number[] = [];
    for (let i = 0; i < samples.length; i += 20) {
      const c = Math.round((samples[i].x - minX) / def.cellSize);
      const r = Math.round((samples[i].z - minZ) / def.cellSize);
      d.push(heights[r * grid.width + c] - waterLevel[i]);
    }
    d.sort((a, b) => a - b);
    console.log(`  terrain at the centreline minus water level: median ${d[d.length >> 1].toFixed(2)} m, 10 % ${d[Math.floor(d.length * 0.1)].toFixed(2)} m, 90 % ${d[Math.floor(d.length * 0.9)].toFixed(2)} m`);
  }

  // 5. Water areas: keep the polygons the route runs through (drops harbours and side arms).
  const areas = await fetchRiverAreas(join(cache, 'osm'), [lonLatBox.south, lonLatBox.west, lonLatBox.north, lonLatBox.east]);
  const lonLatInside = (p: LonLat, ring: LonLat[]) => pointInRing(proj.toLocal(p), ring.map(proj.toLocal));
  const local: LocalPolygon[] = toPolygons(areas, lonLatInside).map((p) => ({
    outer: openRing(p.outer.map(proj.toLocal)),
    holes: p.holes.map((h) => openRing(h.map(proj.toLocal))),
  }));
  const inPolygon = (s: Vec2, p: LocalPolygon) => pointInRing(s, p.outer) && !p.holes.some((h) => pointInRing(s, h));
  const probe = samples.filter((_, i) => i % 20 === 0);
  const channel = local.filter((p) => probe.some((s) => inPolygon(s, p)));
  console.log(`  water: ${local.length} OSM polygons, ${channel.length} on the route`);

  const mask = rasterise(channel.flatMap((p) => [p.outer, ...p.holes]), grid);

  // 6. Lower terrain under water below the local water level.
  // Beyond the route ends (e.g. the reservoir above the dam) the river has its own level:
  // there the DEM, which models the water surface, gives it.
  const last = samples.length - 1;
  const levelAt = (p: Vec2): number => {
    const i = nearest(p);
    if ((i === 0 || i === last) && dist(samples[i], p) > BEYOND_END) return dem.height(proj.toLonLat(p));
    return waterLevel[i];
  };
  const demHeights = heights.slice();
  for (let r = 0; r < grid.height; r++) {
    for (let c = 0; c < grid.width; c++) {
      const i = r * grid.width + c;
      if (!mask[i]) continue;
      const level = levelAt({ x: minX + c * def.cellSize, z: minZ + r * def.cellSize });
      heights[i] = Math.min(demHeights[i], level - RIVERBED_DEPTH);
    }
  }

  // 7. Water mesh: polygons clipped to the grid, triangulated, at the local water level.
  const rect = { minX, minZ, maxX, maxZ };
  const clipped = channel
    .map((p) => ({ outer: clipRing(p.outer, rect), holes: p.holes.map((h) => clipRing(h, rect)).filter((h) => h.length >= 3) }))
    .filter((p) => p.outer.length >= 3);
  const mesh = subdivide(triangulate(clipped), WATER_MAX_EDGE);

  // 8. Orthophoto: one base image for the whole terrain, detail images for chunks near the path.
  const sizeX = (grid.width - 1) * def.cellSize;
  const sizeZ = (grid.height - 1) * def.cellSize;
  const orthoDir = join(outDir, 'ortho');
  if (!buildingsOnly) rmSync(orthoDir, { recursive: true, force: true });
  mkdirSync(join(orthoDir, 'detail'), { recursive: true });
  const orthoCache = join(cache, 'ortho');
  const base = { minX, minZ, width: Math.ceil(sizeX / ORTHO_BASE_MPP), height: Math.ceil(sizeZ / ORTHO_BASE_MPP), metresPerPixel: ORTHO_BASE_MPP };
  const baseImage = await orthoImage(orthoCache, proj, base, ORTHO_BASE_ZOOM);

  const detailChunks = chunksNear(
    samples.filter((_, i) => i % 10 === 0),
    chunkLayout,
    DETAIL_RADIUS,
  );
  const ortho: OrthoMeta = {
    minX,
    minZ,
    sizeX,
    sizeZ,
    base: { file: 'ortho/base.avif', width: base.width, height: base.height },
    detail: { pattern: 'ortho/detail/{row}_{col}.avif', size: chunkSize, pixels: ORTHO_DETAIL_PIXELS, chunks: detailChunks },
  };
  const startChunk = [Math.floor((startLocal.z - minZ) / chunkSize), Math.floor((startLocal.x - minX) / chunkSize)];
  for (const [row, col] of buildingsOnly ? [] : detailChunks) {
    const rect = { minX: minX + col * chunkSize, minZ: minZ + row * chunkSize, width: ORTHO_DETAIL_PIXELS, height: ORTHO_DETAIL_PIXELS, metresPerPixel: chunkSize / ORTHO_DETAIL_PIXELS };
    const img = await orthoImage(orthoCache, proj, rect, ORTHO_DETAIL_ZOOM);
    writeFileSync(join(outDir, detailFile(ortho, row, col)), await encodeAvif(img));
    if (row === startChunk[0] && col === startChunk[1]) {
      // Check image: OSM water outline over the photo, to judge the alignment (task 2.2).
      for (const p of clipped) for (const ring of [p.outer, ...p.holes]) drawPolyline(img, rect, [...ring, ring[0]], [255, 0, 0]);
      writeFileSync(join(debugDir, 'ortho-check.jpg'), await encodeJpeg(img, 90));
    }
  }
  if (!buildingsOnly) {
    writeFileSync(join(orthoDir, 'base.avif'), await encodeAvif(baseImage));
    for (const p of clipped) for (const ring of [p.outer, ...p.holes]) drawPolyline(baseImage, base, [...ring, ring[0]], [255, 0, 0]);
    drawPolyline(baseImage, base, samples.filter((_, i) => i % 4 === 0), [255, 255, 0]);
    writeFileSync(join(debugDir, 'ortho-base.jpg'), await encodeJpeg(baseImage, 85));
  }
  console.log(`  imagery: base ${base.width} x ${base.height} px, ${detailChunks.length} detail chunks of ${ORTHO_DETAIL_PIXELS} px`);

  // 9. Buildings within the corridor (design R4).
  const terrainAt = (p: Vec2): number => {
    const fc = Math.min(grid.width - 1.0001, Math.max(0, (p.x - minX) / def.cellSize));
    const fr = Math.min(grid.height - 1.0001, Math.max(0, (p.z - minZ) / def.cellSize));
    const c = Math.floor(fc);
    const r = Math.floor(fr);
    const i = r * grid.width + c;
    const tx = fc - c;
    const tz = fr - r;
    const top = heights[i] * (1 - tx) + heights[i + 1] * tx;
    const bottom = heights[i + grid.width] * (1 - tx) + heights[i + grid.width + 1] * tx;
    return top * (1 - tz) + bottom * tz;
  };
  const corridorBox = lonLatBounds(samples, CORRIDOR, proj.toLonLat);
  const insideGrid = (p: Vec2) => p.x >= minX && p.x <= maxX && p.z >= minZ && p.z <= maxZ;
  const buildings: Building[] = [];
  const roofCounts = { flat: 0, gabled: 0, hipped: 0 };
  let taggedColours = 0;
  const landmarks: Landmark[] = [];
  const landmarkEntries = new Map(landmarkList.buildings.map((e) => [e.osm, e]));
  const foundLandmarks = new Set<string>();
  const toPairs = (r: Vec2[]): Array<[number, number]> => r.map((p) => [round(p.x, 2), round(p.z, 2)]);
  const osmBuildings = (await fetchBuildings(join(cache, 'osm'), corridorBox)).filter((b) => !landmarkList.drop?.includes(b.osm));
  // Heights measured in the laser scan for buildings without a height tag (G8), grouped by chunk.
  const measuredHeights = new Map<number, number>();
  const heightCounts = { candidates: 0, measured: 0, rejected: 0 };
  if (als) {
    const started = performance.now();
    const byChunk = new Map<string, Array<{ index: number; points: Vec2[] }>>();
    osmBuildings.forEach((b, index) => {
      if (parseMetres(b.tags.height) !== undefined || landmarkEntries.has(b.osm) || CHURCH_BUILDINGS.has(b.tags.building)) return;
      const rings = b.rings.map((r) => openRing(r.map(proj.toLocal))).filter((r) => r.length >= 3);
      if (!rings.length || distanceToPath(rings[0][0]) > CORRIDOR + 200) return;
      const points = footprintSamples(rings);
      if (points.length < MIN_SAMPLES) return;
      const key = `${Math.floor((rings[0][0].z - minZ) / chunkSize)}_${Math.floor((rings[0][0].x - minX) / chunkSize)}`;
      if (!byChunk.has(key)) byChunk.set(key, []);
      byChunk.get(key)!.push({ index, points });
    });
    for (const list of byChunk.values()) {
      const laea = list.map((b) => b.points.map((p) => {
        const g = proj.toLonLat(p);
        return toLaea(g.lat, g.lon);
      }));
      let e0 = Infinity;
      let e1 = -Infinity;
      let n0 = Infinity;
      let n1 = -Infinity;
      for (const pts of laea) for (const q of pts) {
        e0 = Math.min(e0, q.e);
        e1 = Math.max(e1, q.e);
        n0 = Math.min(n0, q.n);
        n1 = Math.max(n1, q.n);
      }
      await Promise.all([als.dsm.preload(e0 - 2, n0 - 2, e1 + 2, n1 + 2), als.dtm.preload(e0 - 2, n0 - 2, e1 + 2, n1 + 2)]);
      const top = als.dsm.sampler(await als.dsm.snapshot());
      const ground = als.dtm.sampler(await als.dtm.snapshot());
      list.forEach((b, k) => {
        const m = measureHeight(laea[k].map((q) => top(q.e, q.n) - ground(q.e, q.n)));
        if (m.kind === 'none') return;
        heightCounts.candidates++;
        if (m.kind === 'rejected') heightCounts.rejected++;
        else {
          heightCounts.measured++;
          measuredHeights.set(b.index, m.height);
        }
      });
      als.dsm.release();
      als.dtm.release();
    }
    console.log(`  building heights: ${heightCounts.measured} of ${heightCounts.candidates} untagged buildings in the laser scan measured, ${heightCounts.rejected} out of range, ${((performance.now() - started) / 1000).toFixed(0)} s`);
  }
  for (const [index, b] of osmBuildings.entries()) {
    const rings = b.rings.map((r) => openRing(r.map(proj.toLocal)));
    const outer = rings[0];
    // Listed landmarks are seen from further away (e.g. the Pöstlingbergkirche on its hill).
    const listed = landmarkEntries.has(b.osm) || b.osm in landmarkList.churches;
    if (outer.length < 3 || !outer.every(insideGrid) || !withinCorridor(outer, distanceToPath, listed ? LANDMARK_CORRIDOR : CORRIDOR)) continue;
    // Landmarks and churches get their own model instead of the generic extrusion (add-linz-landmarks L2, L3).
    const entry = landmarkEntries.get(b.osm);
    const flat = outer.flatMap((p) => [p.x, p.z]);
    const keptRings = rings.filter((r) => r.length >= 3).map(toPairs);
    if (entry) {
      foundLandmarks.add(b.osm);
      const height = entry.height ?? buildingHeight(b.tags);
      const { base, top } = placeOnTerrain(outer, height, terrainAt);
      landmarks.push({
        kind: entry.kind,
        ...(b.tags.name ? { name: b.tags.name } : {}),
        rings: keptRings,
        base: round(base, 1),
        top: round(top, 1),
        roofHeight: entry.roofHeight ?? 0,
        color: entry.color ? hexColour(entry.color) : wallColour(b.tags, buildingKind(b.tags), b.id),
        ...(entry.roofColor ? { roofColor: hexColour(entry.roofColor) } : {}),
        ...(entry.towers ? { towers: placeListedTowers(entry.towers, flat, round(base, 1), proj.toLocal, terrainAt) } : {}),
        ...(entry.main ? { main: toPairs(entry.main.map(([lat, lon]) => proj.toLocal({ lat, lon }))) } : {}),
        ...(entry.params ? { params: entry.params } : {}),
      });
      continue;
    }
    const override = landmarkList.churches[b.osm];
    if (CHURCH_BUILDINGS.has(b.tags.building) || override) {
      if (override) foundLandmarks.add(b.osm);
      const rect = minAreaRect(flat);
      const tagged = parseMetres(b.tags.height);
      const roofHeight = override?.roofHeight ?? Math.min(rect.halfWidth * Math.tan((50 * Math.PI) / 180), 16);
      const wall = override?.height ?? (tagged !== undefined ? Math.max(4, tagged - roofHeight) : churchWallHeight(b.tags.building, rect.halfLength * 2));
      const { base, top } = placeOnTerrain(outer, wall, terrainAt);
      const tower = override?.towers ? undefined : placeTower(flat, b.tags.building, b.id, override);
      landmarks.push({
        kind: 'church',
        ...(b.tags.name ? { name: b.tags.name } : {}),
        rings: keptRings,
        base: round(base, 1),
        top: round(top, 1),
        roofHeight: round(roofHeight, 1),
        color: override?.color ? hexColour(override.color) : wallColour(b.tags, 'religious', b.id),
        ...(override?.roofColor ? { roofColor: hexColour(override.roofColor) } : {}),
        ...(override?.towers?.length ? { towers: placeListedTowers(override.towers, flat, round(base, 1), proj.toLocal, terrainAt) } : {}),
        ...(override?.model ? { model: override.model } : {}),
        ...(override?.light ? { params: { light: override.light } } : {}),
        ...(tower ? { tower } : {}),
      });
      continue;
    }
    // A measured height counts like a tagged one: the total height, roof included.
    const measured = measuredHeights.get(index);
    const tags = measured !== undefined ? { ...b.tags, height: measured.toFixed(1) } : b.tags;
    const kind = buildingKind(b.tags);
    const choice = chooseRoof(tags, outer.flatMap((p) => [p.x, p.z]), buildingHeight(tags));
    const { base, top } = placeOnTerrain(outer, choice.height, terrainAt);
    roofCounts[choice.roof]++;
    if (parseColour(b.tags['building:colour']) !== undefined) taggedColours++;
    buildings.push({
      base: round(base, 1),
      // Rounded up, so a low measured building still clears its highest corner.
      top: Math.ceil(top * 10) / 10,
      kind,
      levels: storeyCount(tags, choice.height - choice.roofHeight),
      roof: choice.roof,
      roofHeight: round(choice.roofHeight, 1),
      color: wallColour(b.tags, kind, b.id),
      rings: rings.filter((r) => r.length >= 3).map((r) => new Float32Array(r.flatMap((p) => [round(p.x, 2), round(p.z, 2)]))),
    });
  }
  writeFileSync(join(outDir, 'buildings.bin'), Buffer.from(encodeBuildings(buildings).buffer));
  writeFileSync(join(outDir, 'landmarks.json'), JSON.stringify(landmarks) + '\n');
  const missingLandmarks = [...landmarkEntries.keys(), ...Object.keys(landmarkList.churches)].filter((osm) => !foundLandmarks.has(osm));
  for (const osm of missingLandmarks) console.warn(`  WARNING: landmark ${osm} not found among the buildings in the corridor`);
  const churches = landmarks.filter((l) => l.kind === 'church');
  console.log(`  landmarks: ${landmarks.length - churches.length} named, ${churches.length} churches (${churches.filter((c) => c.tower || c.towers).length} with towers)`);
  const pitchedShare = buildings.length ? (roofCounts.gabled + roofCounts.hipped) / buildings.length : 0;
  console.log(`  buildings: ${buildings.length} within ${CORRIDOR} m of the path; roofs ${roofCounts.gabled} gabled, ${roofCounts.hipped} hipped, ${roofCounts.flat} flat; ${taggedColours} with a tagged colour`);

  if (buildingsOnly) {
    const file = join(outDir, 'route.json');
    const meta: RouteMeta = JSON.parse(readFileSync(file, 'utf8'));
    meta.buildings!.count = buildings.length;
    meta.landmarks!.count = landmarks.length;
    writeFileSync(file, JSON.stringify(meta, null, 2) + '\n');
    als?.dsm.release();
    return;
  }

  // 10. Vegetation: OSM forest, wood and scrub on a 10 m grid, without water, within the corridor (design R5).
  const vegGrid = {
    width: Math.floor(sizeX / VEGETATION_CELL) + 1,
    height: Math.floor(sizeZ / VEGETATION_CELL) + 1,
    minX,
    minZ,
    cellSize: VEGETATION_CELL,
  };
  const vegPolygons = (await fetchVegetation(join(cache, 'osm'), corridorBox, lonLatInside)).map((p) => ({
    outer: openRing(p.outer.map(proj.toLocal)),
    holes: p.holes.map((h) => openRing(h.map(proj.toLocal))),
  }));
  const vegMask = rasteriseUnion(vegPolygons, vegGrid);
  const waterAt = (p: Vec2) => {
    const c = Math.round((p.x - minX) / def.cellSize);
    const r = Math.round((p.z - minZ) / def.cellSize);
    return mask[r * grid.width + c] === 1;
  };
  let vegCells = 0;
  for (let r = 0; r < vegGrid.height; r++) {
    for (let c = 0; c < vegGrid.width; c++) {
      const i = r * vegGrid.width + c;
      if (!vegMask[i]) continue;
      const p = { x: minX + c * VEGETATION_CELL, z: minZ + r * VEGETATION_CELL };
      if (waterAt(p) || distanceToPath(p) > CORRIDOR) vegMask[i] = 0;
      else vegCells++;
    }
  }
  writeFileSync(join(outDir, 'vegetation.bin'), packBits(vegMask));
  // Debug: the mask tinted green over the base image.
  const vegImage = { ...baseImage, rgb: Buffer.from(baseImage.rgb) };
  for (let j = 0; j < vegImage.height; j++) {
    for (let i = 0; i < vegImage.width; i++) {
      const c = Math.round((i + 0.5) * ORTHO_BASE_MPP / VEGETATION_CELL);
      const r = Math.round((j + 0.5) * ORTHO_BASE_MPP / VEGETATION_CELL);
      if (c >= vegGrid.width || r >= vegGrid.height || !vegMask[r * vegGrid.width + c]) continue;
      const o = (j * vegImage.width + i) * 3;
      vegImage.rgb[o] = vegImage.rgb[o] >> 1;
      vegImage.rgb[o + 1] = Math.min(255, (vegImage.rgb[o + 1] >> 1) + 110);
      vegImage.rgb[o + 2] = vegImage.rgb[o + 2] >> 1;
    }
  }
  writeFileSync(join(debugDir, 'vegetation.jpg'), await encodeJpeg(vegImage, 85));
  console.log(`  vegetation: ${vegPolygons.length} OSM areas, ${((vegCells * VEGETATION_CELL ** 2) / 1e6).toFixed(1)} km² in the corridor`);

  // 11. Bridges, weirs and dams across the route water (design R6).
  const crossings: Crossing[] = [];
  for (const c of await fetchCrossings(join(cache, 'osm'), corridorBox)) {
    const full = c.line.map(proj.toLocal);
    if (full.length < 2 || !full.every(insideGrid) || !crossesWater(full, channel)) continue;
    // Dams mapped as closed areas become solids up to 2 m above the highest water level along the outline.
    const closed = full.length > 3 && dist(full[0], full[full.length - 1]) < 0.01;
    if (c.kind !== 'bridge' && closed) {
      const ring = openRing(full);
      const crest = Math.max(...ring.map(levelAt)) + 2;
      crossings.push({
        kind: c.kind,
        ...(c.name ? { name: c.name } : {}),
        points: ring.map((p) => [round(p.x, 2), round(p.z, 2)]),
        width: 0,
        heights: ring.map(() => round(crest, 2)),
        waterLevel: round(Math.min(...ring.map(levelAt)), 2),
        area: true,
      });
      continue;
    }
    // Bridges keep their whole way (it ends at the abutments); weir and dam lines only the part over water.
    const lines = c.kind === 'bridge' ? [full] : clipToWater(full, channel);
    for (const line of lines) {
      const level = levelAt(line[Math.floor(line.length / 2)]);
      const heights = crossingHeights(c.kind, line, terrainAt, level);
      crossings.push({
        kind: c.kind,
        ...(c.name ? { name: c.name } : {}),
        points: line.map((p) => [round(p.x, 2), round(p.z, 2)]),
        width: crossingWidth(c),
        heights: heights.map((h) => round(h, 2)),
        waterLevel: round(level, 2),
      });
    }
  }
  const styledCrossings = styleCrossings(crossings, landmarkList, proj.toLocal);
  for (const b of landmarkList.bridges) {
    if (!crossings.some((c) => c.style === b.style && (b.name ? c.name === b.name : true))) console.warn(`  WARNING: bridge ${b.name ?? b.near?.join(',')} matched no crossing`);
  }
  console.log(`  bridge styles: ${styledCrossings} crossings styled`);
  writeFileSync(join(outDir, 'crossings.json'), JSON.stringify(crossings) + '\n');
  const crossingNames = [...new Set(crossings.map((c) => `${c.kind} ${c.name ?? '(unnamed)'}`))];
  console.log(`  crossings: ${crossings.length} ways: ${crossingNames.join(', ')}`);

  // 11a. Cycle paths on land near the river, for the cyclists (improve-water-sky-and-life).
  const cyclePaths = selectPaths(
    (await fetchCyclePaths(join(cache, 'osm'), corridorBox)).map((l) => l.map(proj.toLocal)),
    (p) => insideGrid(p) && distanceToPath(p) <= CYCLE_PATH_RANGE && !local.some((w) => inPolygon(p, w)),
  );
  writeFileSync(join(outDir, 'paths.json'), JSON.stringify(cyclePaths.map((l) => l.map((p) => [round(p.x, 1), round(p.z, 1)]))) + '\n');
  console.log(`  cycle paths: ${cyclePaths.length} lines`);

  // 11b. Canopy height model from the laser scan, per detail chunk near the path (add-realistic-vegetation V2, V3),
  // and the trees and shrubs in it (V4).
  const treeChunks: Array<{ row: number; col: number; trees: DetectedTree[]; shrubs: DetectedShrub[] }> = [];
  const underCanopy = new Uint8Array(vegGrid.width * vegGrid.height);
  if (als) {
    const { dsm, dtm } = als;
    const masks: CanopyMasks = {
      water: local,
      footprints: [
        ...buildings.map((b) => ({ outer: pairsToRing(b.rings[0]), holes: b.rings.slice(1).map(pairsToRing) })),
        ...landmarks.map((l) => ({ outer: l.rings[0].map(([x, z]) => ({ x, z })), holes: l.rings.slice(1).map((r) => r.map(([x, z]) => ({ x, z }))) })),
        ...(landmarkList.bare ?? []).map((ring) => ({ outer: ring.map(([lat, lon]) => proj.toLocal({ lat, lon })), holes: [] })),
      ],
      decks: crossings.map((c) => ({ points: c.points.map(([x, z]) => ({ x, z })), width: c.width, area: c.area })),
    };
    const canopyChunks = chunksNear(
      samples.filter((_, i) => i % 10 === 0),
      chunkLayout,
      CANOPY_RADIUS,
    );
    const rows = canopyChunks.map(([r]) => r);
    const cols = canopyChunks.map(([, c]) => c);
    const row0 = Math.min(...rows);
    const col0 = Math.min(...cols);
    const pxPerChunk = chunkSize / CANOPY_DEBUG_MPP;
    const debug = new PNG({ width: (Math.max(...cols) - col0 + 1) * pxPerChunk, height: (Math.max(...rows) - row0 + 1) * pxPerChunk });
    debug.data.fill(255); // outside the processed chunks: white
    const started = performance.now();
    let canopyCells = 0;
    let structures = 0;
    let occludedChunks = 0;
    const detailKeys = new Set(detailChunks.map(([r, c]) => `${r}_${c}`));
    if (Math.abs(CANOPY_PHOTO_MPP - chunkSize / ORTHO_DETAIL_PIXELS) > 1e-9 || !Number.isInteger(CANOPY_MARGIN / CANOPY_PHOTO_MPP)) {
      throw new Error('the canopy photo must have the detail imagery pixel grid');
    }
    for (const [n, [row, col]] of canopyChunks.entries()) {
      const chunkGrid = { minX: minX + col * chunkSize - CANOPY_MARGIN, minZ: minZ + row * chunkSize - CANOPY_MARGIN, size: chunkSize + 2 * CANOPY_MARGIN + 1 };
      const raw = await sampleCanopy(dsm, dtm, proj.toLonLat, chunkGrid);
      const chunkMask = maskGrid(masks, chunkGrid);
      const chm = canopyModel(raw, chunkMask, chunkGrid, distanceToPath, CANOPY_RADIUS);
      for (let i = 0; i < chm.length; i++) if (chm[i] >= 3) canopyCells++;
      // Which forest-mask vertices of this chunk stand under canopy, for the density check.
      for (let z = minZ + row * chunkSize; z < minZ + (row + 1) * chunkSize; z += VEGETATION_CELL) {
        for (let x = minX + col * chunkSize; x < minX + (col + 1) * chunkSize; x += VEGETATION_CELL) {
          const vc = Math.round((x - minX) / VEGETATION_CELL);
          const vr = Math.round((z - minZ) / VEGETATION_CELL);
          if (vc >= vegGrid.width || vr >= vegGrid.height) continue;
          const k = Math.round(z - chunkGrid.minZ) * chunkGrid.size + Math.round(x - chunkGrid.minX);
          if (chm[k] >= 3) underCanopy[vr * vegGrid.width + vc] = 1;
        }
      }
      drawCanopyDebug(debug, chm, chunkMask, chunkGrid, CANOPY_MARGIN, (col - col0) * pxPerChunk, (row - row0) * pxPerChunk, CANOPY_DEBUG_MPP);
      // Crown colours from the detail photo (V4).
      const photoRect = { minX: chunkGrid.minX, minZ: chunkGrid.minZ, width: Math.ceil(chunkGrid.size / CANOPY_PHOTO_MPP), height: Math.ceil(chunkGrid.size / CANOPY_PHOTO_MPP), metresPerPixel: CANOPY_PHOTO_MPP };
      const photo = await orthoImage(orthoCache, proj, photoRect, ORTHO_DETAIL_ZOOM);
      const colourAt = (x: number, z: number): [number, number, number] => {
        const i = Math.min(photo.width - 1, Math.max(0, Math.floor((x - photoRect.minX) / CANOPY_PHOTO_MPP)));
        const j = Math.min(photo.height - 1, Math.max(0, Math.floor((z - photoRect.minZ) / CANOPY_PHOTO_MPP)));
        const o = (j * photo.width + i) * 3;
        return [photo.rgb[o], photo.rgb[o + 1], photo.rgb[o + 2]];
      };
      // Ground occlusion (G2): the detail image is the photo without the margin, darkened under crowns and
      // next to buildings. Same pixel size and pixel centres as step 8, so no second download.
      if (detailKeys.has(`${row}_${col}`)) {
        const light = groundLight(raw, chunkGrid, distanceToPath);
        const off = Math.round(CANOPY_MARGIN / CANOPY_PHOTO_MPP);
        const img = { width: ORTHO_DETAIL_PIXELS, height: ORTHO_DETAIL_PIXELS, rgb: Buffer.alloc(ORTHO_DETAIL_PIXELS * ORTHO_DETAIL_PIXELS * 3) };
        const x0 = minX + col * chunkSize;
        const z0 = minZ + row * chunkSize;
        for (let j = 0; j < img.height; j++) {
          for (let i = 0; i < img.width; i++) {
            const l = gridSample(light, chunkGrid, x0 + (i + 0.5) * CANOPY_PHOTO_MPP, z0 + (j + 0.5) * CANOPY_PHOTO_MPP);
            const s = ((j + off) * photo.width + i + off) * 3;
            const o = (j * img.width + i) * 3;
            img.rgb[o] = photo.rgb[s] * l;
            img.rgb[o + 1] = photo.rgb[s + 1] * l;
            img.rgb[o + 2] = photo.rgb[s + 2] * l;
          }
        }
        writeFileSync(join(outDir, detailFile(ortho, row, col)), await encodeAvif(img));
        occludedChunks++;
      }
      const found = detectVegetation(chm, chunkGrid, CANOPY_MARGIN, colourAt);
      // Taller "trees" are pylons, chimneys and cranes missing from OSM.
      const trees = found.trees.filter((t) => t.height <= TREE_MAX_HEIGHT);
      structures += found.trees.length - trees.length;
      treeChunks.push({ row, col, trees, shrubs: found.shrubs });
      process.stdout.write(`\r  canopy: chunk ${n + 1}/${canopyChunks.length}, ${dsm.loaded + dtm.loaded} blocks read`);
    }
    process.stdout.write('\n');
    writeFileSync(join(debugDir, 'canopy.png'), PNG.sync.write(debug));
    const treeCount = treeChunks.reduce((s, c) => s + c.trees.length, 0);
    const shrubCount = treeChunks.reduce((s, c) => s + c.shrubs.length, 0);
    console.log(`  canopy: ${canopyChunks.length} chunks, ${(canopyCells / 1e6).toFixed(1)} km² of canopy >= 3 m, ${treeCount} trees, ${shrubCount} shrubs, ${structures} structures over ${TREE_MAX_HEIGHT} m dropped, ground occlusion in ${occludedChunks} detail images, ${((performance.now() - started) / 1000).toFixed(0)} s`);
  }

  // 12. Write the asset.
  let minH = Infinity;
  let maxH = -Infinity;
  for (const h of heights) {
    minH = Math.min(minH, h);
    maxH = Math.max(maxH, h);
  }
  const heightScale = 0.05;
  const heightOffset = Math.floor(minH);
  const terrain = new Uint16Array(heights.length);
  for (let i = 0; i < heights.length; i++) terrain[i] = Math.round((heights[i] - heightOffset) / heightScale);

  const path = new Float32Array(samples.length * PATH_STRIDE);
  samples.forEach((s, i) => path.set([s.x, s.z, s.d, waterLevel[i]], i * PATH_STRIDE));

  const water = new Float32Array(mesh.vertices.length * 3);
  mesh.vertices.forEach((v, i) => water.set([v.x, levelAt(v), v.z], i * 3));
  const indices = new Uint32Array(mesh.indices);
  writeFileSync(join(outDir, 'path.bin'), Buffer.from(path.buffer));
  writeFileSync(join(outDir, 'terrain.bin'), Buffer.from(terrain.buffer));
  writeFileSync(join(outDir, 'water.bin'), Buffer.concat([Buffer.from(water.buffer), Buffer.from(indices.buffer)]));

  // Tree chunks (V5): thinned to the total budget, shrubs first, then short trees far from the path.
  const treesDir = join(outDir, 'trees');
  rmSync(treesDir, { recursive: true, force: true });
  let treesMeta: TreesMeta | undefined;
  let thinned = { shrubs: 0, trees: 0 };
  if (treeChunks.length) {
    const others = listAssetFiles(outDir).reduce((s, f) => s + f.bytes, 0) + 64 * 1024; // + route.json
    thinned = thinToBudget(treeChunks, TOTAL_BUDGET - others, distanceToPath, THIN_KEEP_RADIUS);
    mkdirSync(treesDir, { recursive: true });
    treesMeta = { pattern: 'trees/{row}_{col}.bin', size: chunkSize, chunks: [], count: 0, shrubs: 0 };
    for (const c of treeChunks) {
      if (!c.trees.length && !c.shrubs.length) continue;
      const records = c.trees.map((t) => ({ x: t.x, z: t.z, height: t.height, crownRadius: t.crownRadius, r: t.rgb[0], g: t.rgb[1], b: t.rgb[2], conifer: t.conifer }));
      const data = encodeTreeChunk(records, c.shrubs, minX + c.col * chunkSize, minZ + c.row * chunkSize);
      writeFileSync(join(outDir, treeFile(treesMeta, c.row, c.col)), data);
      treesMeta.chunks.push([c.row, c.col]);
      treesMeta.count += c.trees.length;
      treesMeta.shrubs += c.shrubs.length;
    }
    if (thinned.shrubs || thinned.trees) console.log(`  trees: thinned ${thinned.shrubs} shrubs and ${thinned.trees} trees to fit the budget`);
  }

  const meta: RouteMeta = {
    version: ROUTE_FORMAT_VERSION,
    id: def.id,
    name: def.name,
    length: round(length, 1),
    start: def.start,
    end: def.end,
    origin: { lat: def.start.lat, lon: def.start.lon },
    path: { file: 'path.bin', samples: samples.length, spacing: round(spacing, 4) },
    terrain: {
      file: 'terrain.bin',
      width: grid.width,
      height: grid.height,
      cellSize: def.cellSize,
      minX,
      minZ,
      heightScale,
      heightOffset,
      minHeight: round(minH, 1),
      maxHeight: round(maxH, 1),
    },
    water: { file: 'water.bin', vertexCount: mesh.vertices.length, indexCount: indices.length },
    ortho,
    buildings: { file: 'buildings.bin', count: buildings.length },
    vegetation: { file: 'vegetation.bin', ...vegGrid },
    crossings: { file: 'crossings.json' },
    landmarks: { file: 'landmarks.json', count: landmarks.length },
    ...(cyclePaths.length ? { cyclePaths: { file: 'paths.json', count: cyclePaths.length } } : {}),
    ...(treesMeta ? { trees: treesMeta } : {}),
    attribution: treesMeta ? [...ATTRIBUTION, ALS_ATTRIBUTION] : ATTRIBUTION,
  };
  writeFileSync(join(outDir, 'route.json'), JSON.stringify(meta, null, 2) + '\n');
  await buildBridges(def.id);

  // 13. Debug output and checks.
  writeDebugGeoJson(join(debugDir, 'debug.geojson'), samples, clipped, def, proj.toLonLat);
  writePreview(join(debugDir, 'preview.png'), grid, heights, mask, samples, [
    { p: startLocal, rgb: [40, 200, 60] },
    { p: endLocal, rgb: [255, 160, 0] },
  ]);

  const isOnWater = (s: Vec2) => {
    const c = Math.round((s.x - minX) / def.cellSize);
    const r = Math.round((s.z - minZ) / def.cellSize);
    return mask[r * grid.width + c] === 1;
  };
  const onWater = samples.filter(isOnWater).length / samples.length;
  // Report stretches of the path that leave the water mask (for diagnosis).
  let runStart = -1;
  samples.forEach((s, i) => {
    const off = !isOnWater(s);
    if (off && runStart < 0) runStart = i;
    if ((!off || i === samples.length - 1) && runStart >= 0) {
      const endD = off ? s.d : samples[i - 1].d;
      if (endD - samples[runStart].d >= 20) console.log(`  off water: ${samples[runStart].d.toFixed(0)} .. ${endD.toFixed(0)} m`);
      runStart = -1;
    }
  });

  // Where the named bridges cross the path (add-linz-landmarks L1).
  const bridgeAt = (re: RegExp) => {
    const ds = crossings.filter((c) => c.kind === 'bridge' && re.test(c.name ?? '')).map((c) => pathDistanceAt(samples, c.points.map(([x, z]) => ({ x, z }))));
    const hits = ds.filter((d): d is number => d !== undefined);
    return hits.length ? Math.min(...hits) : undefined;
  };
  const voestAt = bridgeAt(/^VOEST-Brücke$/);
  const nibelungenAt = bridgeAt(/Nibelungen/);
  const bridgeOrderOk = voestAt !== undefined && voestAt < 600 && nibelungenAt !== undefined && nibelungenAt >= 1800 && nibelungenAt <= 2200;
  const formatAt = (d: number | undefined) => (d === undefined ? 'missing' : `${d.toFixed(0)} m`);

  // Trees (add-realistic-vegetation V4): plausible heights, and OSM forest within the canopy radius is dense.
  const treeChecks: Array<[string, boolean, string]> = [];
  if (treesMeta) {
    const all = treeChunks.flatMap((c) => c.trees);
    const sorted = all.map((t) => t.height).sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
    const tallest = sorted[sorted.length - 1] ?? 0;
    const vegIndex = (x: number, z: number) => {
      const c = Math.round((x - minX) / VEGETATION_CELL);
      const r = Math.round((z - minZ) / VEGETATION_CELL);
      return c < 0 || r < 0 || c >= vegGrid.width || r >= vegGrid.height ? -1 : r * vegGrid.width + c;
    };
    // Wooded forest: OSM forest cells under canopy of 3 m or more (clearings and young stands excluded).
    const wooded = (i: number) => i >= 0 && vegMask[i] === 1 && underCanopy[i] === 1;
    let forestCells = 0;
    for (let i = 0; i < vegMask.length; i++) if (wooded(i)) forestCells++;
    const inForest = all.filter((t) => wooded(vegIndex(t.x, t.z))).length;
    const hectares = (forestCells * VEGETATION_CELL ** 2) / 1e4;
    const density = hectares ? inForest / hectares : 0;
    treeChecks.push(
      ['tree height median', median >= 10 && median <= 30, `${median.toFixed(1)} m of ${all.length} trees (expected 10-30 m)`],
      ['tree height max', tallest <= 50, `${tallest.toFixed(1)} m (expected <= 50 m)`],
      ['forest density', density >= 100, `${density.toFixed(0)} trees/ha in ${hectares.toFixed(0)} ha of wooded OSM forest (expected >= 100)`],
    );
  }

  const budget = checkBudget(listAssetFiles(outDir));
  const checks: Array<[string, boolean, string]> = [
    ['route length', length >= def.expectedLength[0] && length <= def.expectedLength[1], `${(length / 1000).toFixed(2)} km`],
    ['start near target', dist(samples[0], startLocal) < 150, `${dist(samples[0], startLocal).toFixed(0)} m`],
    ['end near target', dist(samples[samples.length - 1], endLocal) < (def.trimEnd ?? 0) + 300, `${dist(samples[samples.length - 1], endLocal).toFixed(0)} m from ${def.end.label}`],
    ['path on water', onWater > 0.98, `${(onWater * 100).toFixed(1)} %`],
    ['water rises upstream', waterLevel[waterLevel.length - 1] >= waterLevel[0], `${waterLevel[0].toFixed(1)} -> ${waterLevel[waterLevel.length - 1].toFixed(1)} m`],
    ['heights plausible', minH > 150 && maxH > 450 && maxH < 1200, `${minH.toFixed(0)} .. ${maxH.toFixed(0)} m`],
    ['path clear of dams', clearOfDams(samples, crossings), 'no dam or weir within 8 m of the path'],
    ['bridge order', bridgeOrderOk, `VOEST-Brücke at ${formatAt(voestAt)}, Nibelungenbrücke at ${formatAt(nibelungenAt)} (expected < 600 m and 1800-2200 m)`],
    ['vegetation', vegCells > 10000, `${vegCells} cells`],
    ['cycle paths', cyclePaths.length > 0, `${cyclePaths.length} lines`],
    ['buildings', buildings.length > 1000, `${buildings.length}`],
    [
      'pitched roofs',
      pitchedShare >= 0.1 && pitchedShare <= 0.8,
      `${Math.round(pitchedShare * 100)} % of buildings (expected 10-80 %)`,
    ],
    ...treeChecks,
    ...(als
      ? [['measured building heights', heightCounts.measured >= heightCounts.candidates / 2, `${heightCounts.measured} of ${heightCounts.candidates} untagged buildings in the laser scan (expected >= 50 %)`] as [string, boolean, string]]
      : []),
    ['water mesh', mesh.indices.length > 0, `${mesh.vertices.length} vertices, ${mesh.indices.length / 3} triangles`],
    ['startup size', budget.startupOk, formatMB(budget.startup)],
    ['total size', budget.totalOk, formatMB(budget.total)],
  ];
  console.log('Checks:');
  for (const [name, ok, detail] of checks) console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${name.padEnd(22)} ${detail}`);
  console.log(`Wrote ${outDir}`);
  console.log(`Debug: ${debugDir}`);
  if (checks.some(([, ok]) => !ok)) process.exitCode = 1;
}

/** True if no weir or dam lies within 8 m of the rowing path: the boat with oars is about 3.2 m wide each side. */
function clearOfDams(samples: PathSample[], crossings: Crossing[]): boolean {
  const walls = crossings.filter((c) => c.kind !== 'bridge');
  return samples.every((s) =>
    walls.every((c) => {
      const pts = c.points.map(([x, z]) => ({ x, z }));
      if (c.area && pointInRing(s, pts)) return false;
      return pts.every((p, i) => {
        const q = pts[(i + 1) % pts.length];
        if (!c.area && i === pts.length - 1) return true;
        const dx = q.x - p.x;
        const dz = q.z - p.z;
        const t = Math.max(0, Math.min(1, ((s.x - p.x) * dx + (s.z - p.z) * dz) / (dx * dx + dz * dz || 1)));
        return Math.hypot(s.x - (p.x + dx * t), s.z - (p.z + dz * t)) > 8;
      });
    }),
  );
}

/** All files of a route asset; detail imagery and tree chunks are loaded during the ride, everything else at start-up. */
function listAssetFiles(dir: string, prefix = ''): AssetFile[] {
  return readdirSync(dir).flatMap((name) => {
    const rel = prefix + name;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) return listAssetFiles(full, rel + '/');
    return [{ name: rel, bytes: st.size, startup: !rel.startsWith('ortho/detail/') && !rel.startsWith('trees/') }];
  });
}

/** Overpass bounding box [south, west, north, east] around the path plus a margin in metres. */
function lonLatBounds(samples: Vec2[], margin: number, toLonLat: (p: Vec2) => LonLat): BBox {
  const xs = samples.map((s) => s.x);
  const zs = samples.map((s) => s.z);
  const nw = toLonLat({ x: Math.min(...xs) - margin, z: Math.min(...zs) - margin });
  const se = toLonLat({ x: Math.max(...xs) + margin, z: Math.max(...zs) + margin });
  return [se.lat, nw.lon, nw.lat, se.lon];
}

/** Nearest path sample index for any point, via a bucket grid. */
function makeNearestSample(samples: PathSample[]): (p: Vec2) => number {
  const B = 250;
  const buckets = new Map<string, number[]>();
  samples.forEach((s, i) => {
    const k = `${Math.floor(s.x / B)},${Math.floor(s.z / B)}`;
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k)!.push(i);
  });
  return (p) => {
    const bx = Math.floor(p.x / B);
    const bz = Math.floor(p.z / B);
    for (let radius = 1; ; radius++) {
      let best = -1;
      let bestD = Infinity;
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dx = -radius; dx <= radius; dx++) {
          for (const i of buckets.get(`${bx + dx},${bz + dz}`) ?? []) {
            const d = dist(samples[i], p);
            if (d < bestD) {
              bestD = d;
              best = i;
            }
          }
        }
      }
      // A hit within `radius` buckets is guaranteed nearest only if closer than radius * B.
      if (best >= 0 && bestD <= radius * B) return best;
      if (radius > 200) return best >= 0 ? best : 0;
    }
  };
}

function writeDebugGeoJson(
  file: string,
  samples: PathSample[],
  water: LocalPolygon[],
  def: RouteDefinition,
  toLonLat: (p: Vec2) => LonLat,
): void {
  const coord = (p: Vec2) => {
    const ll = toLonLat(p);
    return [round(ll.lon, 7), round(ll.lat, 7)];
  };
  const ring = (r: Vec2[]) => [...r, r[0]].map(coord);
  const features = [
    { type: 'Feature', properties: { kind: 'path', stroke: '#e02020' }, geometry: { type: 'LineString', coordinates: samples.filter((_, i) => i % 4 === 0).map(coord) } },
    ...water.map((p) => ({ type: 'Feature', properties: { kind: 'water', fill: '#2860d0' }, geometry: { type: 'Polygon', coordinates: [ring(p.outer), ...p.holes.map(ring)] } })),
    { type: 'Feature', properties: { kind: 'start', name: def.start.label }, geometry: { type: 'Point', coordinates: [def.start.lon, def.start.lat] } },
    { type: 'Feature', properties: { kind: 'end', name: def.end.label }, geometry: { type: 'Point', coordinates: [def.end.lon, def.end.lat] } },
  ];
  writeFileSync(file, JSON.stringify({ type: 'FeatureCollection', features }));
}

function pairsToRing(flat: Float32Array): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.push({ x: flat[i], z: flat[i + 1] });
  return out;
}

/**
 * Draws one chunk of the canopy model into the debug image: height as green (0-35 m), no data grey,
 * masked water blue and masked footprints red (both 0 in the model).
 */
function drawCanopyDebug(png: PNG, chm: Float32Array, mask: Uint8Array, grid: CanopyGrid, margin: number, x0: number, y0: number, mpp: number): void {
  const inner = grid.size - 1 - 2 * margin;
  for (let j = 0; j < inner / mpp; j++) {
    for (let i = 0; i < inner / mpp; i++) {
      let h = -1;
      let kind = 0;
      let missing = false;
      for (let dj = 0; dj < mpp; dj++) {
        for (let di = 0; di < mpp; di++) {
          const k = (margin + j * mpp + dj) * grid.size + margin + i * mpp + di;
          if (Number.isNaN(chm[k])) missing = true;
          else h = Math.max(h, chm[k]);
          kind = Math.max(kind, mask[k]);
        }
      }
      let rgb: [number, number, number];
      if (h < 0 && missing) rgb = [90, 90, 90];
      else if (kind === MASK_WATER) rgb = [20, 40, 110];
      else if (kind === MASK_FOOTPRINT) rgb = [120, 30, 30];
      else if (kind) rgb = [120, 90, 30];
      else {
        const t = Math.min(1, Math.max(0, h) / 35);
        rgb = h < 0.5 ? [15, 15, 15] : [Math.round(30 + 60 * t), Math.round(80 + 175 * t), Math.round(30 + 40 * t)];
      }
      const o = ((y0 + j) * png.width + x0 + i) * 4;
      png.data[o] = rgb[0];
      png.data[o + 1] = rgb[1];
      png.data[o + 2] = rgb[2];
      png.data[o + 3] = 255;
    }
  }
}

function round(v: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
