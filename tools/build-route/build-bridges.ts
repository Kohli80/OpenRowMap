// Sets the deck heights of a finished route's bridges, adds the roads beyond them (raise-bridges) and the streets
// along the banks (add-riverside-streets).
//   node tools/build-route/build-bridges.ts linz-ottensheim
// Runs at the end of build.ts and build-city.ts, and alone after changes to the bridges only.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bridgeUse, type BridgeUse } from '../../src/route/bridgeUse.ts';
import { PATH_STRIDE, type Crossing, type RouteMeta, type Street } from '../../src/route/routeFormat.ts';
import { DECK_SPACING, alongOf, densify, fitDeck, joinHeights, leadOn, rampHeights, smooth, toRoadWays, type RoadWay } from './lib/bridgeDecks.ts';
import { CogRaster } from './lib/cog.ts';
import { dist, makeProjection, type Vec2 } from './lib/geo.ts';
import { toLaea } from './lib/laea.ts';
import { overpass, type OsmWay } from './lib/osm.ts';
import { applyLayout } from './lib/bridgeLayout.ts';
import type { LandmarkList } from './lib/landmarks.ts';
import { buildRoads, restoreGround } from './build-roads.ts';
import { cutStreet, joinStreets, simplify, type StreetWay } from './lib/streets.ts';

/** Roads and tracks are followed this far beyond a bridge, metres; one sees further on the open Danube. */
const REACH = { city: 380, open: 700 };
/** Streets are kept up to this far from the rowing path, metres, by rank (side street, through street, main road). */
const STREET_RANGE = [230, 420, 520];
/** Shorter pieces are left out, by rank. */
const STREET_LENGTH = [90, 70, 50];
/** A street this near to a road that carries a bridge's traffic is that road. */
const SAME_ROAD = 7;
/** Steepest slope of the ramps. */
const SLOPE: Record<BridgeUse, number> = { road: 0.05, foot: 0.08, tram: 0.05, bus: 0.05, rail: 0.004, none: 0 };
const WAYS: Record<BridgeUse, RegExp> = {
  road: /^h:(motorway|trunk|primary|secondary|tertiary|unclassified|residential)(_link)?$/,
  foot: /^h:(footway|pedestrian|steps|living_street)$/,
  rail: /^r:rail$/,
  tram: /^r:(tram|light_rail)$/,
  bus: /^h:(motorway|trunk|primary|secondary|tertiary|unclassified|residential|service)(_link)?$/,
  none: /^$/,
};

const round = (v: number, digits = 2) => Math.round(v * 10 ** digits) / 10 ** digits;
const local = ([x, z]: readonly number[]): Vec2 => ({ x, z });

export async function buildBridges(id: string): Promise<void> {
  restoreGround(id);
  const here = dirname(fileURLToPath(import.meta.url));
  const out = join(here, '../../public/routes', id);
  const cache = join(here, 'cache');
  const json = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
  const city = existsSync(join(here, 'routes', `${id}.city.json`));
  const def = json(join(here, 'routes', city ? `${id}.city.json` : `${id}.json`));
  const meta: RouteMeta = json(join(out, 'route.json'));
  const crossings: Crossing[] = json(join(out, 'crossings.json'));
  const bridges = crossings.filter((c) => c.kind === 'bridge' && !c.area);
  const proj = makeProjection(meta.origin);

  // Ground of the finished route.
  const t = meta.terrain;
  const raw = readFileSync(join(out, t.file));
  const cells = new Uint16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const ground = (p: Vec2): number => {
    const fc = Math.min(t.width - 1.0001, Math.max(0, (p.x - t.minX) / t.cellSize));
    const fr = Math.min(t.height - 1.0001, Math.max(0, (p.z - t.minZ) / t.cellSize));
    const [c, r] = [Math.floor(fc), Math.floor(fr)];
    const v = (dc: number, dr: number) => cells[(r + dr) * t.width + c + dc] * t.heightScale + t.heightOffset;
    const [tx, tz] = [fc - c, fr - r];
    return (v(0, 0) * (1 - tx) + v(1, 0) * tx) * (1 - tz) + (v(0, 1) * (1 - tx) + v(1, 1) * tx) * tz;
  };

  // Surface of roads in the laser scan: the second lowest of five samples, so posts and cables do not count.
  const dsm = def.als ? await CogRaster.open(join(cache, 'als', 'dsm'), def.als.dsm) : undefined;
  const scan = async (line: Vec2[]): Promise<number[]> => {
    const at = line.map((p) => {
      const g = proj.toLonLat(p);
      return toLaea(g.lat, g.lon);
    });
    const [e, n] = [at.map((p) => p.e), at.map((p) => p.n)];
    await dsm!.preload(Math.min(...e) - 3, Math.min(...n) - 3, Math.max(...e) + 3, Math.max(...n) + 3);
    const sample = dsm!.sampler(await dsm!.snapshot());
    dsm!.release();
    return at.map((p) => {
      const v = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => sample(p.e + x, p.n + y)).filter((h) => !Number.isNaN(h)).sort((a, b) => a - b);
      return v[1] ?? v[0] ?? NaN;
    });
  };

  // 1. Decks: scanned, or in a city as listed (start, middle, end).
  if (dsm) {
    const lines: Array<{ c: Crossing; points: Vec2[]; heights: number[] }> = [];
    for (const c of bridges) {
      const points = densify(c.points.map(local));
      const heights = fitDeck(alongOf(points), await scan(points));
      if (heights.some(Number.isNaN)) console.warn(`  WARNING: no scan of ${c.name ?? 'a bridge'} at ${c.points[0]}`);
      else lines.push({ c, points, heights });
    }
    joinHeights(lines);
    for (const { c, points, heights } of lines) {
      c.points = points.map((p) => [round(p.x), round(p.z)]);
      c.heights = heights.map((h) => round(h));
    }
  } else {
    const decks = new Map<string, [number, number, number]>(def.bridges.map((b: { name: string; deck: [number, number, number] }) => [b.name, b.deck]));
    for (const c of bridges) {
      const [h0, hm, h1] = decks.get(c.name!)!;
      const n = c.points.length - 1;
      c.heights = c.points.map((_, i) => round(h0 + ((h1 - h0) * i) / n + 4 * (i / n) * (1 - i / n) * (hm - (h0 + h1) / 2)));
    }
  }
  for (const c of bridges) if (c.style === 'girder' && c.params) {
    const list = json(join(here, 'routes', `${id}.landmarks.json`)).bridges as Array<{ style: string; params: Record<string, number> }>;
    c.params = { ...list.find((b) => b.style === 'girder')!.params };
  }

  if (!city) for (const layout of (json(join(here, 'routes', `${id}.landmarks.json`)) as LandmarkList).layouts ?? []) console.log(`  layout: ${applyLayout(bridges, layout, proj.toLocal)} bridges`);

  // 2. Roads and tracks beyond the ends.
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const c of bridges) for (const [x, z] of c.points) {
    const g = proj.toLonLat({ x, z });
    box[0] = Math.min(box[0], g.lat - 0.008);
    box[1] = Math.min(box[1], g.lon - 0.012);
    box[2] = Math.max(box[2], g.lat + 0.008);
    box[3] = Math.max(box[3], g.lon + 0.012);
  }
  const area = box.map((v) => v.toFixed(3)).join(',');
  const found = (await overpass(
    join(cache, 'osm'),
    `[out:json][timeout:180];(way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|footway|pedestrian|steps|living_street)(_link)?$"](${area});way["railway"~"^(rail|tram|light_rail|construction)$"](${area});way["bus"="yes"]["highway"="service"](${area}););out body geom;`,
  )) as OsmWay[];
  const kindOf = (w: OsmWay) => (w.tags?.highway ? `h:${w.tags.highway}` : `r:${w.tags?.railway}`);
  const ofUse = (use: BridgeUse): RoadWay[] => toRoadWays(found.filter((w) => WAYS[use].test(kindOf(w)) && !(use === 'road' && w.tags?.access === 'no')), proj.toLocal);
  const ways = { road: ofUse('road'), foot: ofUse('foot'), rail: ofUse('rail'), tram: ofUse('tram'), bus: ofUse('bus'), none: [] };

  // Lanes for buses alone.
  const buses = toRoadWays(found.filter((w) => w.tags?.bus === 'yes' && w.tags.access === 'no' && w.tags.highway), proj.toLocal);
  const ends = (c: Crossing) => [local(c.points[0]), local(c.points[c.points.length - 1])];
  const fitsOn = (c: Crossing) => {
    const [p0, p1] = ends(c);
    return (w: RoadWay) => [0, 1].some((k) => dist(w.points[k ? w.points.length - 1 : 0], p0) < 1 && dist(w.points[k ? 0 : w.points.length - 1], p1) < 1);
  };
  for (const c of bridges) {
    const fits = fitsOn(c);
    delete c.oneway;
    delete c.before;
    delete c.after;
    delete c.traffic;
    const given = city && (def.bridges as Array<{ name: string; traffic?: BridgeUse }>).find((b) => b.name === c.name)?.traffic;
    if (given) c.traffic = given;
    const [p0, p1] = ends(c);
    if (!city) {
      if (ways.tram.some(fits)) c.traffic = 'tram';
      else if (buses.some(fits)) c.traffic = 'bus';
      else if (ways.road.some(fits)) c.traffic = 'road';
    }
    // Slip roads that run onto another bridge stay empty: their cars would drive through those on it. A named
    // bridge is no slip road, though one may join it.
    const other = (o: Crossing) => o !== c && !(o.name === c.name && o.width === c.width) && !o.area && (c.name ? !!o.name && o.width > c.width : o.width >= c.width || !!o.name);
    if (!city && c.width >= 5 && [p0, p1].some((p) => bridges.some((o) => other(o) && ends(o).some((q) => dist(p, q) < 1.5)))) c.traffic = 'none';
  }
  // The other pieces of such a slip road are empty as well.
  for (let more = !city; more; ) {
    more = false;
    for (const c of bridges) {
      if (c.name || c.width < 5 || c.traffic !== 'road') continue;
      if (!bridges.some((o) => !o.name && o.width === c.width && o.traffic === 'none' && ends(o).some((p) => ends(c).some((q) => dist(p, q) < 1.5)))) continue;
      c.traffic = 'none';
      more = true;
    }
  }
  // The use of every piece is known now.
  for (const c of bridges) {
    const [p0, p1] = ends(c);
    const fits = fitsOn(c);
    const use = bridgeUse(c);
    if (use === 'none') continue;
    if (!city) {
      const own = ways[use].find(fits);
      if (own?.oneway) c.oneway = dist(own.points[0], p0) < 1 ? 1 : -1;
    }
    for (const side of ['before', 'after'] as const) {
      const first = side === 'before';
      const end = first ? p0 : p1;
      const next = local(first ? c.points[1] : c.points[c.points.length - 2]);
      if (bridges.some((o) => o !== c && o.name === c.name && o.width === c.width && (o.traffic ?? use) === use && ends(o).some((p) => dist(p, end) < 1.5))) continue;
      const len = dist(end, next);
      const dir = { x: (end.x - next.x) / len, z: (end.z - next.z) / len };
      const lead = leadOn(end, dir, ways[use], city ? REACH.city : REACH.open, city ? 30 : 2);
      // The end of the bridge may lie beside the middle of the road: no step sideways, but on ahead to it.
      const ahead = (q: Vec2) => ((q.x - end.x) * dir.x + (q.z - end.z) * dir.z) / (dist(q, end) || 1);
      if (def.course) while (lead.length > 1 && dist(lead[0], end) < 30 && ahead(lead[0]) < 0.5) lead.shift();
      // Never back over the river on another bridge.
      const wetEnd = ground(end) < c.waterLevel - 0.3;
      const wet = city || wetEnd ? -1 : lead.findIndex((p, i) => densify([i ? lead[i - 1] : end, p]).some((q) => ground(q) < c.waterLevel - 0.3));
      if (wet >= 0) lead.length = wet;
      if (lead.length === 0) {
        console.warn(`  WARNING: nothing leads on from ${c.name} (${side})`);
        continue;
      }
      // Dense points keep the mark of the piece they lie on.
      const line = [end];
      const raised = [false];
      const tunnel = [false];
      for (const p of lead) for (const q of densify([line[line.length - 1], p]).slice(1)) {
        line.push(q);
        raised.push(p.raised);
        tunnel.push(p.tunnel);
      }
      const at = alongOf(line);
      const land = line.map((p) => Math.max(ground(p), c.waterLevel + 1));
      // In a tunnel the road goes on level under the hill.
      tunnel.forEach((inside, i) => inside && (land[i] = Math.min(land[i], land[i - 1])));
      const scanned = dsm && raised.includes(true) ? smooth(await scan(line)) : undefined;
      const deck = first ? c.heights[0] : c.heights[c.heights.length - 1];
      const heights = rampHeights(at, deck, land.map((h, i) => (raised[i] && scanned && scanned[i] > h ? scanned[i] : h)), SLOPE[use]);
      c[side] = line.slice(1).map((p, i) => [round(p.x, 1), round(p.z, 1), round(heights[i + 1])]);
      console.log(`  ${c.name} ${side}: ${at[at.length - 1].toFixed(0)} m, above ground ${heights.filter((_, i) => i % 4 === 0).map((h, i) => (h - land[i * 4]).toFixed(1)).join(' ')}`);
    }
  }
  writeFileSync(join(out, 'crossings.json'), JSON.stringify(crossings) + '\n');

  // 3. Streets along the banks.
  const rankOf = (h = ''): 0 | 1 | 2 | undefined => (/^(motorway|trunk|primary|secondary)(_link)?$/.test(h) ? 2 : /^tertiary(_link)?$/.test(h) ? 1 : /^(unclassified|residential)$/.test(h) ? 0 : undefined);
  const streetWays: StreetWay[] = [];
  for (const w of found) {
    const rank = rankOf(w.tags?.highway);
    if (rank === undefined || w.tags?.access === 'no' || w.tags?.access === 'private' || def.dropStreets?.includes(`w${w.id}`)) continue;
    const [way] = toRoadWays([w], proj.toLocal);
    if (!way || way.tunnel || way.raised) continue;
    const lanes = Number(w.tags?.lanes);
    streetWays.push({ ...way, rank, ...(lanes > 0 ? { lanes } : {}) });
  }
  const p = readFileSync(join(out, meta.path.file));
  const path = new Float32Array(p.buffer.slice(p.byteOffset, p.byteOffset + p.byteLength));
  const river: Vec2[] = [];
  for (let i = 0; i < path.length; i += PATH_STRIDE * Math.max(1, Math.round(20 / meta.path.spacing))) river.push({ x: path[i], z: path[i + 1] });
  const fromRiver = (q: Vec2) => river.reduce((m, r) => Math.min(m, dist(r, q)), Infinity);
  const taken: Vec2[] = bridges.flatMap((c) => [...c.points, ...(c.before ?? []), ...(c.after ?? [])].map(local));
  const streets: Array<Omit<Street, 'heights'>> = [];
  for (const line of joinStreets(streetWays)) {
    const dense = { ...line, points: densify(line.points, 12) };
    const keep = (q: Vec2) => fromRiver(q) <= STREET_RANGE[line.rank] && !taken.some((t) => dist(t, q) < SAME_ROAD);
    for (const s of cutStreet(dense, keep, STREET_LENGTH[line.rank])) {
      streets.push({ points: simplify(s.points, 0.4).map((q) => [round(q.x, 1), round(q.z, 1)]), rank: s.rank, ...(s.oneway ? { oneway: true as const } : {}), ...(s.lanes ? { lanes: s.lanes } : {}) });
    }
  }
  writeFileSync(join(out, 'streets.json'), JSON.stringify(streets) + '\n');
  meta.streets = { file: 'streets.json', count: streets.length };
  writeFileSync(join(out, 'route.json'), JSON.stringify(meta, null, 2) + '\n');
  const km = (rank: number) => (streets.filter((s) => s.rank === rank).reduce((m, s) => m + alongOf(s.points.map(local)).at(-1)!, 0) / 1000).toFixed(1);
  console.log(`  streets: ${streets.length} lines, main ${km(2)} km, through ${km(1)} km, side ${km(0)} km`);
  console.log(`  bridges: ${bridges.length} decks, spacing ${DECK_SPACING} m, ${bridges.filter((c) => c.oneway).length} one-way`);

  // 4. Even roads and the ground under them.
  buildRoads(id);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await buildBridges(process.argv[2]);
