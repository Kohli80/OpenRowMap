// Builds a static route asset from OpenStreetMap and elevation data.
//   node tools/build-route/build.ts linz-ottensheim
// Downloads are cached in tools/build-route/cache/, so re-runs work offline.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PATH_STRIDE, ROUTE_FORMAT_VERSION, detailFile, encodeBuildings, type Building, type Crossing, type Landmark, type OrthoMeta, type RouteMeta, type RoutePoint } from '../../src/route/routeFormat.ts';
import { checkBudget, formatMB, type AssetFile } from './lib/budget.ts';
import { buildingHeight, buildingKind, chooseRoof, fetchBuildings, parseColour, parseMetres, placeOnTerrain, storeyCount, wallColour, withinCorridor } from './lib/buildings.ts';
import { clipToWater, crossesWater, crossingHeights, crossingWidth, fetchCrossings, pathDistanceAt } from './lib/crossings.ts';
import { loadTerrarium } from './lib/dem.ts';
import { CHURCH_BUILDINGS, churchWallHeight, hexColour, placeTower, styleCrossings, validateLandmarkList, type LandmarkList } from './lib/landmarks.ts';
import { minAreaRect } from '../../src/route/footprint.ts';
import { dist, makeProjection, pointInRing, type LonLat, type Vec2 } from './lib/geo.ts';
import { fetchRiverAreas, fetchRiverLines, toPolygons, type BBox } from './lib/osm.ts';
import { chaikin, nearestNode, resample, shortestPath, smoothWaterLevel, trimEnd, type PathSample } from './lib/path.ts';
import { chunksNear, drawPolyline, encodeJpeg, orthoImage } from './lib/ortho.ts';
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
}

const ATTRIBUTION = [
  '© OpenStreetMap contributors (ODbL)',
  'Orthofoto: © basemap.at (CC BY 4.0)',
  'Elevation: © offene Daten Österreichs – Digitales Geländemodell (DGM) Österreich (CC BY 3.0 AT), via Terrain Tiles on AWS (Mapzen)',
];

/** Water surface sits this far below the bank-free terrain under it, so banks never poke through. */
const RIVERBED_DEPTH = 2;
/** Water further than this beyond the first/last path sample takes its level from the DEM. */
const BEYOND_END = 150;
/** Longest allowed water triangle edge, so the surface follows the per-sample water level. */
const WATER_MAX_EDGE = 50;
/** Terrain cells per chunk edge; must match CHUNK in src/world/terrain.ts. */
const CHUNK_CELLS = 64;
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

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');

async function main(): Promise<void> {
  const id = process.argv[2] ?? 'linz-ottensheim';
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

  // 4. Water level along the path: DEM at the centreline, median-smoothed, rising upstream.
  const waterLevel = smoothWaterLevel(
    samples.map((s) => dem.height(proj.toLonLat(s))),
    Math.round(500 / spacing),
  );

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
  const nearest = makeNearestSample(samples);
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
  rmSync(orthoDir, { recursive: true, force: true });
  mkdirSync(join(orthoDir, 'detail'), { recursive: true });
  const orthoCache = join(cache, 'ortho');
  const base = { minX, minZ, width: Math.ceil(sizeX / ORTHO_BASE_MPP), height: Math.ceil(sizeZ / ORTHO_BASE_MPP), metresPerPixel: ORTHO_BASE_MPP };
  const baseImage = await orthoImage(orthoCache, proj, base, ORTHO_BASE_ZOOM);
  writeFileSync(join(orthoDir, 'base.jpg'), await encodeJpeg(baseImage, 82));

  const chunkSize = CHUNK_CELLS * def.cellSize;
  const detailChunks = chunksNear(
    samples.filter((_, i) => i % 10 === 0),
    { minX, minZ, rows: Math.ceil((grid.height - 1) / CHUNK_CELLS), cols: Math.ceil((grid.width - 1) / CHUNK_CELLS), size: chunkSize },
    DETAIL_RADIUS,
  );
  const ortho: OrthoMeta = {
    minX,
    minZ,
    sizeX,
    sizeZ,
    base: { file: 'ortho/base.jpg', width: base.width, height: base.height },
    detail: { pattern: 'ortho/detail/{row}_{col}.jpg', size: chunkSize, pixels: ORTHO_DETAIL_PIXELS, chunks: detailChunks },
  };
  const startChunk = [Math.floor((startLocal.z - minZ) / chunkSize), Math.floor((startLocal.x - minX) / chunkSize)];
  for (const [row, col] of detailChunks) {
    const rect = { minX: minX + col * chunkSize, minZ: minZ + row * chunkSize, width: ORTHO_DETAIL_PIXELS, height: ORTHO_DETAIL_PIXELS, metresPerPixel: chunkSize / ORTHO_DETAIL_PIXELS };
    const img = await orthoImage(orthoCache, proj, rect, ORTHO_DETAIL_ZOOM);
    writeFileSync(join(outDir, detailFile(ortho, row, col)), await encodeJpeg(img, 75));
    if (row === startChunk[0] && col === startChunk[1]) {
      // Check image: OSM water outline over the photo, to judge the alignment (task 2.2).
      for (const p of clipped) for (const ring of [p.outer, ...p.holes]) drawPolyline(img, rect, [...ring, ring[0]], [255, 0, 0]);
      writeFileSync(join(debugDir, 'ortho-check.jpg'), await encodeJpeg(img, 90));
    }
  }
  for (const p of clipped) for (const ring of [p.outer, ...p.holes]) drawPolyline(baseImage, base, [...ring, ring[0]], [255, 0, 0]);
  drawPolyline(baseImage, base, samples.filter((_, i) => i % 4 === 0), [255, 255, 0]);
  writeFileSync(join(debugDir, 'ortho-base.jpg'), await encodeJpeg(baseImage, 85));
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
  const distanceToPath = (p: Vec2) => dist(samples[nearest(p)], p);
  const corridorBox = lonLatBounds(samples, CORRIDOR, proj.toLonLat);
  const insideGrid = (p: Vec2) => p.x >= minX && p.x <= maxX && p.z >= minZ && p.z <= maxZ;
  const buildings: Building[] = [];
  const roofCounts = { flat: 0, gabled: 0, hipped: 0 };
  let taggedColours = 0;
  const landmarks: Landmark[] = [];
  const landmarkEntries = new Map(landmarkList.buildings.map((e) => [e.osm, e]));
  const foundLandmarks = new Set<string>();
  const toPairs = (r: Vec2[]): Array<[number, number]> => r.map((p) => [round(p.x, 2), round(p.z, 2)]);
  for (const b of await fetchBuildings(join(cache, 'osm'), corridorBox)) {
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
        ...(entry.params ? { params: entry.params } : {}),
      });
      continue;
    }
    if (CHURCH_BUILDINGS.has(b.tags.building)) {
      const override = landmarkList.churches[b.osm];
      if (override) foundLandmarks.add(b.osm);
      const rect = minAreaRect(flat);
      const tagged = parseMetres(b.tags.height);
      const roofHeight = Math.min(rect.halfWidth * Math.tan((50 * Math.PI) / 180), 16);
      const wall = tagged !== undefined ? Math.max(4, tagged - roofHeight) : churchWallHeight(b.tags.building, rect.halfLength * 2);
      const { base, top } = placeOnTerrain(outer, wall, terrainAt);
      const tower = placeTower(flat, b.tags.building, b.id, override);
      landmarks.push({
        kind: 'church',
        ...(b.tags.name ? { name: b.tags.name } : {}),
        rings: keptRings,
        base: round(base, 1),
        top: round(top, 1),
        roofHeight: round(roofHeight, 1),
        color: wallColour(b.tags, 'religious', b.id),
        ...(tower ? { tower } : {}),
      });
      continue;
    }
    const kind = buildingKind(b.tags);
    const choice = chooseRoof(b.tags, outer.flatMap((p) => [p.x, p.z]), buildingHeight(b.tags));
    const { base, top } = placeOnTerrain(outer, choice.height, terrainAt);
    roofCounts[choice.roof]++;
    if (parseColour(b.tags['building:colour']) !== undefined) taggedColours++;
    buildings.push({
      base: round(base, 1),
      top: round(top, 1),
      kind,
      levels: storeyCount(b.tags, choice.height - choice.roofHeight),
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
  console.log(`  landmarks: ${landmarks.length - churches.length} named, ${churches.length} churches (${churches.filter((c) => c.tower).length} with towers)`);
  const pitchedShare = buildings.length ? (roofCounts.gabled + roofCounts.hipped) / buildings.length : 0;
  console.log(`  buildings: ${buildings.length} within ${CORRIDOR} m of the path; roofs ${roofCounts.gabled} gabled, ${roofCounts.hipped} hipped, ${roofCounts.flat} flat; ${taggedColours} with a tagged colour`);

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
    attribution: ATTRIBUTION,
  };
  writeFileSync(join(outDir, 'route.json'), JSON.stringify(meta, null, 2) + '\n');
  writeFileSync(join(outDir, 'path.bin'), Buffer.from(path.buffer));
  writeFileSync(join(outDir, 'terrain.bin'), Buffer.from(terrain.buffer));
  writeFileSync(join(outDir, 'water.bin'), Buffer.concat([Buffer.from(water.buffer), Buffer.from(indices.buffer)]));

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
    ['buildings', buildings.length > 1000, `${buildings.length}`],
    [
      'pitched roofs',
      pitchedShare >= 0.1 && pitchedShare <= 0.8,
      `${Math.round(pitchedShare * 100)} % of buildings (expected 10-80 %)`,
    ],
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

/** All files of a route asset; detail imagery is loaded during the ride, everything else at start-up. */
function listAssetFiles(dir: string, prefix = ''): AssetFile[] {
  return readdirSync(dir).flatMap((name) => {
    const rel = prefix + name;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) return listAssetFiles(full, rel + '/');
    return [{ name: rel, bytes: st.size, startup: !rel.startsWith('ortho/detail/') }];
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

function round(v: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
