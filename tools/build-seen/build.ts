// Works out what can be seen from the river and writes public/routes/<id>/seen.bin, so that the app need not draw the rest.
//   npm run build:seen -- [route …]
// Run after every change to the path, ground, water or buildings of a route; a test tells when it was forgotten.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PATH_STRIDE, decodeBuildings, type RouteMeta } from '../../src/route/routeFormat.ts';
import { coveredCells, encodeSeen, fingerprint, lookAround } from '../../src/route/seen.ts';

const routes = join(dirname(fileURLToPath(import.meta.url)), '../../public/routes');
const all = readdirSync(routes).filter((id) => existsSync(join(routes, id, 'route.json')));
for (const id of process.argv.length > 2 ? process.argv.slice(2) : all) {
  const start = performance.now();
  const meta: RouteMeta = JSON.parse(readFileSync(join(routes, id, 'route.json'), 'utf8'));
  const read = (file: string) => {
    const b = readFileSync(join(routes, id, file));
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  };
  const data = new Float32Array(read(meta.path.file));
  const raw = new Uint16Array(read(meta.terrain.file));
  const heights = Float32Array.from(raw, (v) => v * meta.terrain.heightScale + meta.terrain.heightOffset);
  const water = read(meta.water.file);
  const positions = new Float32Array(water, 0, meta.water.vertexCount * 3);
  const indices = new Uint32Array(water, meta.water.vertexCount * 12, meta.water.indexCount);
  const boxes = meta.buildings ? new Float32Array(read(meta.buildings.file)) : new Float32Array(0);
  const houses = meta.buildings ? decodeBuildings(boxes, meta.buildings.count) : [];
  const samples = data.length / PATH_STRIDE;
  const length = data[(samples - 1) * PATH_STRIDE + 2];
  const poseAt = (d: number) => {
    const i = Math.min(samples - 2, Math.max(0, Math.floor((d / length) * (samples - 1))));
    const t = Math.min(1, Math.max(0, (d / length) * (samples - 1) - i));
    const [a, b] = [i * PATH_STRIDE, (i + 1) * PATH_STRIDE];
    const [dx, dz] = [data[b] - data[a], data[b + 1] - data[a + 1]];
    const n = Math.hypot(dx, dz) || 1;
    return { x: data[a] + dx * t, z: data[a + 1] + dz * t, y: data[a + 3], dirX: dx / n, dirZ: dz / n };
  };
  const seen = { ...lookAround(meta.terrain, heights, houses, { length, poseAt }), bed: coveredCells(meta.terrain, heights, positions, indices) };
  const out = encodeSeen(seen, fingerprint(data, raw, positions, boxes));
  writeFileSync(join(routes, id, 'seen.bin'), out);
  const share = (l: Uint8Array) => `${((100 * l.reduce((a, b) => a + b, 0)) / (l.length || 1)).toFixed(0)} %`;
  console.log(`${id}: ground seen ${share(seen.ground)}, under water ${share(seen.bed)}, houses seen ${share(seen.houses)}; ${(out.length / 1024).toFixed(0)} KB, ${((performance.now() - start) / 1000).toFixed(0)} s`);
}
