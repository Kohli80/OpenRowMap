import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RetryDelay } from '../src/assets/retry';
import type { RouteMeta } from '../src/route/routeFormat';
import { decodeSeen, encodeSeen, fingerprint, lookAround } from '../src/route/seen';
import { buildBridgeTraffic } from '../src/world/bridgeTraffic';
import { CELL, GROUND, sortGround, thinGround } from '../src/world/groundMesh';
import { RiverRange } from '../src/world/riverRange';
import { TreeChunkLoader, nearestFirst } from '../src/world/trees';

const routes = join(__dirname, '../public/routes');

describe('what can be seen from the river', () => {
  it.each(readdirSync(routes).filter((id) => existsSync(join(routes, id, 'route.json'))))('%s: seen.bin fits the route; otherwise run npm run build:seen', (id) => {
    const meta: RouteMeta = JSON.parse(readFileSync(join(routes, id, 'route.json'), 'utf8'));
    const read = (file: string) => new Uint8Array(readFileSync(join(routes, id, file))).buffer;
    const seen = decodeSeen(read('seen.bin'));
    const water = new Float32Array(read(meta.water.file), 0, meta.water.vertexCount * 3);
    expect(seen.print).toBe(fingerprint(new Float32Array(read(meta.path.file)), new Uint16Array(read(meta.terrain.file)), water, meta.buildings ? new Float32Array(read(meta.buildings.file)) : []));
    expect(seen.ground.length).toBe((meta.terrain.width - 1) * (meta.terrain.height - 1));
    expect(seen.houses.length).toBe(meta.buildings?.count ?? 0);
    // Something must be left out, and most of what is near must stay.
    const share = seen.ground.reduce((a, b) => a + b, 0) / seen.ground.length;
    expect(share).toBeGreaterThan(0.1);
    expect(share).toBeLessThan(0.95);
  });

  it('comes back from the file as it was', () => {
    const list = (n: number, k: number) => Uint8Array.from({ length: n }, (_, i) => +(i % k === 0));
    const seen = { ground: list(19, 3), bed: list(19, 5), houses: list(11, 2) };
    expect(decodeSeen(encodeSeen(seen, 4e9).buffer as ArrayBuffer)).toEqual({ ...seen, print: 4e9 });
  });

  it('hides the ground behind a ridge, but not the ridge', () => {
    const [width, height, cellSize] = [61, 41, 10];
    // The river runs south at x = 50; a ridge 40 m high stands from x = 240 to 270.
    const heights = new Float32Array(width * height).map((_, i) => (i % width >= 24 && i % width <= 27 ? 40 : 0));
    const path = { length: 400, poseAt: (d: number) => ({ x: 50, z: d, y: 0, dirX: 0, dirZ: 1 }) };
    const { ground } = lookAround({ width, height, cellSize, minX: 0, minZ: 0 }, heights, [], path);
    const at = (x: number) => ground[20 * (width - 1) + x / 10];
    expect([at(100), at(200), at(230)]).toEqual([1, 1, 1]);
    expect([at(310), at(400)]).toEqual([0, 0]);
  });
});

describe('ground with as many triangles as its shape needs', () => {
  const side = 33;
  const positions = (y: (r: number, c: number) => number) => Array.from({ length: side * side }, (_, i) => [(i % side) * 10, y(Math.floor(i / side), i % side), Math.floor(i / side) * 10]).flat();
  const area = (p: number[], [a, b, c]: number[]) => ((p[b * 3 + 2] - p[a * 3 + 2]) * (p[c * 3] - p[a * 3]) - (p[b * 3] - p[a * 3]) * (p[c * 3 + 2] - p[a * 3 + 2])) / 2;
  const triangles = (index: number[]) => Array.from({ length: index.length / 3 }, (_, t) => index.slice(t * 3, t * 3 + 3));
  const hills = positions((r, c) => 12 * Math.sin(r / 4) + 9 * Math.cos(c / 5) + (r > 20 ? (c % 3) * 2 : 0));

  it('covers the whole chunk once, facing up, without cracks and with its border unchanged', () => {
    const cells = new Uint8Array(32 * 32).map((_, i) => (i % 32 < 6 && i > 300 && i < 600 ? CELL.FIXED : CELL.FREE));
    for (const list of thinGround(hills, side, [0.2, 1, 4], cells)) {
      const areas = triangles(list).map((t) => area(hills, t));
      expect(Math.min(...areas)).toBeGreaterThan(0);
      expect(areas.reduce((a, b) => a + b, 0)).toBeCloseTo(320 * 320, 5);
      const edges = new Map<string, number>();
      for (const t of triangles(list)) for (let k = 0; k < 3; k++) {
        const key = [t[k], t[(k + 1) % 3]].sort((a, b) => a - b).join('-');
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
      // Edges of one triangle only are the border, piece by piece.
      expect([...edges.values()].filter((n) => n === 1).length).toBe(4 * 32);
      expect(Math.max(...edges.values())).toBe(2);
    }
  });

  it('is never further off than allowed at the vertices left out', () => {
    for (const tolerance of [0.2, 1, 4]) {
      const [list] = thinGround(hills, side, [tolerance]);
      let worst = 0;
      for (const t of triangles(list)) {
        const total = area(hills, t);
        const [rows, cols] = [t.map((v) => Math.floor(v / side)), t.map((v) => v % side)];
        for (let r = Math.min(...rows); r <= Math.max(...rows); r++) for (let c = Math.min(...cols); c <= Math.max(...cols); c++) {
          const v = r * side + c;
          const w = [area(hills, [v, t[1], t[2]]), area(hills, [t[0], v, t[2]]), area(hills, [t[0], t[1], v])].map((a) => a / total);
          if (Math.min(...w) < -1e-9) continue;
          worst = Math.max(worst, Math.abs(w[0] * hills[t[0] * 3 + 1] + w[1] * hills[t[1] * 3 + 1] + w[2] * hills[t[2] * 3 + 1] - hills[v * 3 + 1]));
        }
      }
      // Errors of nested triangles add up a little.
      expect(worst).toBeLessThan(tolerance * 3);
    }
  });

  it('saves most triangles on flat ground, leaves openings open and fixed cells as they are', () => {
    const flat = positions(() => 5);
    const cells = new Uint8Array(32 * 32);
    cells[10 * 32 + 10] = CELL.OPEN;
    cells[20 * 32 + 20] = CELL.FIXED;
    const [list] = thinGround(flat, side, [0.1], cells);
    expect(list.length).toBeLessThan(32 * 32 * 6 * 0.35);
    expect(triangles(list).reduce((sum, t) => sum + area(flat, t), 0)).toBeCloseTo(320 * 320 - 100, 5);
    const a = 20 * side + 20;
    const text = triangles(list).map(String);
    expect(text).toContain(String([a, a + side, a + 1]));
    expect(text).toContain(String([a + 1, a + side, a + side + 1]));
  });

  it('puts first what is seen and last the river bed', () => {
    // Four cells in a row: bed, hidden, seen, and one triangle across the first two.
    const kinds = [GROUND.BED, GROUND.HIDDEN, GROUND.SEEN, GROUND.BED];
    const cell = (c: number) => [c, c + 5, c + 1];
    const { index, low, high } = sortGround([...cell(0), ...cell(1), ...cell(2), 0, 5, 2], 5, (_, c) => kinds[c]);
    expect(index).toEqual([...cell(2), ...cell(1), 0, 5, 2, ...cell(0)]);
    expect([low, high]).toEqual([3, 9]);
  });
});

describe('long meshes along the river', () => {
  it('draws only the pieces in the picture and in its mirror', () => {
    const path = Array.from({ length: 81 }, (_, i): [number, number] => [i * 50, 0]);
    const g = new THREE.BufferGeometry();
    // One triangle every 10 m, in reverse order.
    g.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: 400 }, (_, i) => [3990 - i * 10, 0, 0, 3995 - i * 10, 2, 0, 3990 - i * 10, 0, 5]).flat(), 3));
    const range = new RiverRange([new THREE.Mesh(g)], path);
    const camera = new THREE.PerspectiveCamera(50, 1, 1, 500);
    camera.position.set(2000, 5, 0);
    camera.lookAt(2100, 0, 0);
    camera.updateMatrixWorld();
    range.update(camera, 0);
    const { start, count } = g.drawRange;
    const shown = Array.from({ length: count }, (_, i) => g.getAttribute('position').getX(g.index!.getX(start + i)));
    for (let x = 2010; x < 2480; x += 10) expect(shown).toContain(x);
    expect(count).toBeLessThan(400 * 3 * 0.35);
    range.showAll();
    expect(g.drawRange.count).toBe(Infinity);
    camera.lookAt(2000, 5, 900);
    camera.position.z = 3000;
    camera.updateMatrixWorld();
    range.update(camera, 0);
    expect(g.drawRange.count).toBe(0);
  });

  it('places only vehicles that the camera sees', () => {
    const traffic = buildBridgeTraffic([], true, [], 0, [{ points: [[-300, 0], [300, 0]], rank: 2, heights: [10, 10] }]);
    const count = () => traffic.group.children.reduce((n, m) => n + (m as THREE.InstancedMesh).count, 0);
    traffic.update(0, 0, 5);
    const all = count();
    const camera = new THREE.PerspectiveCamera(50, 1, 1, 9000);
    const view = () => new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    camera.position.set(0, 12, 0);
    camera.lookAt(100, 12, 0);
    camera.updateMatrixWorld();
    traffic.update(0, 0, 5, view());
    expect(all).toBeGreaterThan(4);
    expect(count()).toBeGreaterThan(0);
    expect(count()).toBeLessThan(all);
  });
});

describe('failed downloads', () => {
  it('waits longer after every failure', () => {
    let now = 0;
    const retry = new RetryDelay(() => now);
    expect(retry.ready('a')).toBe(true);
    retry.failed('a');
    expect([retry.ready('a'), retry.ready('b')]).toEqual([false, true]);
    now = 2000;
    expect(retry.ready('a')).toBe(true);
    retry.failed('a');
    now = 5999;
    expect(retry.ready('a')).toBe(false);
    now = 6000;
    expect(retry.ready('a')).toBe(true);
    retry.loaded('a');
    retry.failed('a');
    now = 8000;
    expect(retry.ready('a')).toBe(true);
  });

  it('loads other tree files meanwhile and does not ask for the broken one in every frame', async () => {
    let now = 0;
    const requested: string[] = [];
    const meta = { pattern: '{row}_{col}', size: 1000, chunks: [[0, 0], [0, 1], [1, 0]] as Array<[number, number]>, count: 0, shrubs: 0 };
    const loader = new TreeChunkLoader(meta, { minX: 0, minZ: 0 }, (file) => (requested.push(file), Promise.reject(new Error('offline'))), () => {}, () => now);
    const frame = async () => {
      loader.update(500, 500, 900);
      await new Promise((r) => setTimeout(r, 0));
    };
    for (let i = 0; i < 5; i++) await frame();
    expect(requested.sort()).toEqual(['0_0', '0_1', '1_0']);
    now = 2500;
    for (let i = 0; i < 5; i++) await frame();
    expect(requested.length).toBe(6);
  });

  it('puts trees roughly from near to far', () => {
    const items = Array.from({ length: 500 }, (_, i) => ({ item: i, distance: (i * 379) % 900, fade: 1 }));
    const sorted = nearestFirst(items, 900);
    expect(sorted.length).toBe(500);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i].distance).toBeGreaterThan(sorted[i - 1].distance - 900 / 160);
  });
});
