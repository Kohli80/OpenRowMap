// Gives the roads of a finished route an even course and fits the ground under them (smooth-street-heights).
//   node tools/build-route/build-roads.ts linz-ottensheim
// Runs at the end of every route build and of build-bridges.ts.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeBuildings, decodeParts, encodeBuildings, type Crossing, type Landmark, type RouteMeta, type Street } from '../../src/route/routeFormat.ts';
import { evenRoads, waterCells } from './lib/roads.ts';

const here = dirname(fileURLToPath(import.meta.url));
const routeFile = (id: string, file: string) => join(here, '../../public/routes', id, file);
const json = <T>(id: string, file: string): T => JSON.parse(readFileSync(routeFile(id, file), 'utf8'));
const bytes = (path: string): ArrayBuffer => new Uint8Array(readFileSync(path)).buffer;
/**
 * What the last run changed, as triples of number, value before and value after: grid points of the ground, and the
 * bottoms of buildings in centimetres. The first number says how many grid points there are.
 */
const changesFile = (id: string) => join(here, 'ground', `${id}.bin`);
/** Heights of the roads beyond the bridges, by crossing and end: before the last run and after it. */
const leadsFile = (id: string) => join(here, 'ground', `${id}.leads.json`);
type Leads = Array<{ crossing: number; end: 'before' | 'after'; measured: number[]; even: number[] }>;
const centimetres = (h: number) => Math.round(h * 100);

/** Puts the measured ground back, so that fitting it again does not dig deeper each time. New data stays as it is. */
export function restoreGround(id: string): void {
  if (!existsSync(changesFile(id))) return;
  const [points, ...list] = new Int32Array(bytes(changesFile(id)));
  const meta = json<RouteMeta>(id, 'route.json');
  const cells = new Uint16Array(bytes(routeFile(id, meta.terrain.file)));
  for (let i = 0; i < points * 3; i += 3) if (cells[list[i]] === list[i + 2]) cells[list[i]] = list[i + 1];
  writeFileSync(routeFile(id, meta.terrain.file), Buffer.from(cells.buffer));
  if (meta.crossings && existsSync(leadsFile(id))) {
    const crossings = json<Crossing[]>(id, meta.crossings.file);
    for (const { crossing, end, measured, even } of JSON.parse(readFileSync(leadsFile(id), 'utf8')) as Leads) {
      const lead = crossings[crossing]?.[end];
      if (lead?.length === even.length && lead.every((p, i) => p[2] === even[i])) lead.forEach((p, i) => (p[2] = measured[i]));
    }
    writeFileSync(routeFile(id, meta.crossings.file), JSON.stringify(crossings) + '\n');
  }
  if (!meta.buildings) return;
  const buildings = decodeBuildings(new Float32Array(bytes(routeFile(id, meta.buildings.file))), meta.buildings.count);
  for (let i = points * 3; i < list.length; i += 3) {
    const b = buildings[list[i]];
    if (b && centimetres(b.base) === list[i + 2]) b.base = list[i + 1] / 100;
  }
  writeFileSync(routeFile(id, meta.buildings.file), Buffer.from(encodeBuildings(buildings).buffer));
}

export function buildRoads(id: string): void {
  restoreGround(id);
  const meta = json<RouteMeta>(id, 'route.json');
  const { terrain } = meta;
  if (!meta.streets) return;
  const cells = new Uint16Array(bytes(routeFile(id, terrain.file)));
  const before = Float32Array.from(cells, (v) => v * terrain.heightScale + terrain.heightOffset);
  const buildings = meta.buildings ? decodeBuildings(new Float32Array(bytes(routeFile(id, meta.buildings.file))), meta.buildings.count) : [];
  const bridges = meta.crossings ? json<Crossing[]>(id, meta.crossings.file) : [];
  const { heights, streets, crossings, deeper } = evenRoads({
    terrain,
    chunkCells: Math.round(meta.ortho.detail.size / terrain.cellSize),
    heights: before,
    streets: json<Street[]>(id, meta.streets.file),
    crossings: bridges,
    buildings,
    models: [
      ...(meta.landmarks ? json<Landmark[]>(id, meta.landmarks.file).map((l) => ({ base: l.base, ring: l.rings[0] })) : []),
      ...(meta.parts ? decodeParts(new Float32Array(bytes(routeFile(id, meta.parts.file))), meta.parts.count).map((p) => ({ base: p.bottom, ring: Array.from({ length: p.rings[0].length / 2 }, (_, k): [number, number] => [p.rings[0][k * 2], p.rings[0][k * 2 + 1]]) })) : []),
    ],
    wet: waterCells(terrain, bytes(routeFile(id, meta.water.file)), meta.water.vertexCount),
    quay: meta.banks?.kind === 'quay',
  });
  const changes = [0];
  let most = 0;
  heights.forEach((h, i) => {
    const off = Math.abs(h - before[i]);
    if (off < terrain.heightScale / 2) return;
    const fitted = Math.max(0, Math.round((h - terrain.heightOffset) / terrain.heightScale));
    changes.push(i, cells[i], fitted);
    changes[0]++;
    cells[i] = fitted;
    most = Math.max(most, off);
  });
  deeper.forEach((base, b) => {
    changes.push(buildings.indexOf(b), centimetres(b.base), centimetres(base));
    b.base = base;
  });
  writeFileSync(routeFile(id, terrain.file), Buffer.from(cells.buffer));
  writeFileSync(routeFile(id, meta.streets.file), JSON.stringify(streets) + '\n');
  if (meta.crossings) writeFileSync(routeFile(id, meta.crossings.file), JSON.stringify(crossings) + '\n');
  if (meta.buildings) writeFileSync(routeFile(id, meta.buildings.file), Buffer.from(encodeBuildings(buildings).buffer));
  mkdirSync(dirname(changesFile(id)), { recursive: true });
  writeFileSync(changesFile(id), Buffer.from(Int32Array.from(changes).buffer));
  const leads: Leads = crossings.flatMap((c, crossing) => (['before', 'after'] as const).flatMap((end) => {
    const [was, is] = [bridges[crossing][end], c[end]];
    return was?.length && is ? [{ crossing, end, measured: was.map((p) => p[2]), even: is.map((p) => p[2]) }] : [];
  }));
  if (meta.crossings) writeFileSync(leadsFile(id), JSON.stringify(leads) + '\n');
  console.log(`  roads: ${streets.length} streets even, ${changes[0]} grid points of the ground fitted, by at most ${most.toFixed(1)} m; ${deeper.size} buildings with deeper walls`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) buildRoads(process.argv[2]);
