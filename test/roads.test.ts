import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { streetWidth } from '../src/route/bridgeUse';
import type { Crossing, RouteMeta, Street } from '../src/route/routeFormat';
import { buildBridgeTraffic } from '../src/world/bridgeTraffic';
import { layStreet } from '../src/world/streets';
import { evenCourse, evenRoads, limitSlope, resample, smoothHeights } from '../tools/build-route/lib/roads';

const IDS = ['linz-ottensheim', 'london-thames', 'geirangerfjord', 'sydney-harbour'];
const json = <T>(id: string, file: string): T => JSON.parse(readFileSync(`public/routes/${id}/${file}.json`, 'utf8'));
const bytes = (id: string, file: string) => {
  const b = readFileSync(`public/routes/${id}/${file}`);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
/** Ground height on the triangles of the mesh, from the heights of a grid. */
const groundOf = ({ width, height, cellSize, minX, minZ }: RouteMeta['terrain'], h: ArrayLike<number>) => (x: number, z: number) => {
  const [fc, fr] = [Math.min(width - 1.001, Math.max(0, (x - minX) / cellSize)), Math.min(height - 1.001, Math.max(0, (z - minZ) / cellSize))];
  const [c, r] = [Math.floor(fc), Math.floor(fr)];
  const [tx, tz] = [fc - c, fr - r];
  const [a, b, d, e] = [h[r * width + c], h[r * width + c + 1], h[(r + 1) * width + c], h[(r + 1) * width + c + 1]];
  return tx + tz <= 1 ? a + (b - a) * tx + (d - a) * tz : e + (d - e) * (1 - tx) + (b - e) * (1 - tz);
};
const line = Array.from({ length: 101 }, (_, i) => i * 6);
const bend = (h: readonly number[], step: number) => Math.max(...h.slice(2).map((v, i) => Math.abs(v - 2 * h[i + 1] + h[i]) / step));

describe('smooth heights of roads (smooth-street-heights)', () => {
  it('leaves an even slope as it is and flattens short waves', () => {
    const slope = line.map((d) => 200 + d * 0.05);
    smoothHeights(line, slope, line.map(() => 1), 200).forEach((h, i) => expect(h).toBeCloseTo(slope[i], 3));
    const wavy = line.map((d) => Math.sin((d * 2 * Math.PI) / 40));
    expect(Math.max(...smoothHeights(line, wavy, line.map(() => 1), 200).slice(15, -15).map(Math.abs))).toBeLessThan(0.02);
  });

  it('ignores outliers, single ones and groups', () => {
    const measured = line.map((d, i) => 260 + d * 0.01 + (i === 30 || (i >= 60 && i < 63) ? 4 : i === 45 ? -5 : i % 2 ? 0.1 : -0.1));
    const course = evenCourse(line, measured, new Map(), 170, 0.13);
    course.forEach((h, i) => expect(Math.abs(h - 260 - line[i] * 0.01)).toBeLessThan(0.35));
    expect(bend(course, 6)).toBeLessThan(0.02);
  });

  it('keeps to the steepest slope and to given heights', () => {
    const step = line.map((d) => (d < 300 ? 0 : 20));
    const h = limitSlope(line, step, 0.1);
    h.slice(1).forEach((v, i) => expect(Math.abs(v - h[i])).toBeLessThan(0.601));
    const course = evenCourse(line, line.map(() => 10), new Map([[0, { height: 11, weight: 1e4 }]]), 170, 0.13);
    expect(course[0]).toBeCloseTo(11, 1);
    expect(course[100]).toBeCloseTo(10, 1);
  });

  it('joins streets where they meet and fits the ground without touching the water', () => {
    const terrain = { file: '', width: 61, height: 61, cellSize: 10, minX: 0, minZ: 0, heightScale: 0.05, heightOffset: 0, minHeight: 0, maxHeight: 30 };
    const heights = Float32Array.from({ length: 61 * 61 }, (_, n) => 10 + ((n % 61) % 3 === 0 ? 3 : 0) + (Math.floor(n / 61) % 4 === 0 ? 2 : 0));
    const streets = [{ points: [[20, 300], [580, 300]] as Array<[number, number]>, rank: 2 as const }, { points: [[300, 300], [300, 560]] as Array<[number, number]>, rank: 0 as const }];
    const wet = (_: number, r: number) => r < 5;
    const even = evenRoads({ terrain, chunkCells: 128, heights, streets, crossings: [], buildings: [], models: [], wet, quay: false });
    const [main, side] = even.streets.map(layStreet);
    const at = main.points.findIndex(([x]) => x >= 299);
    expect(Math.abs(side.heights[0] - main.heights[at])).toBeLessThan(0.1);
    const ground = groundOf(terrain, even.heights);
    for (const s of [main, side]) s.points.forEach(([x, z], i) => {
      expect(ground(x, z)).toBeLessThan(s.heights[i] + 0.03);
      expect(ground(x, z)).toBeGreaterThan(s.heights[i] - 0.6);
    });
    for (let n = 0; n < 61 * 5; n++) expect(even.heights[n]).toBe(heights[n]);
  });
});

describe.each(IDS)('roads of %s (smooth-street-heights)', (id) => {
  const meta = json<RouteMeta>(id, 'route');
  const streets = json<Street[]>(id, 'streets');
  const crossings = meta.crossings ? json<Crossing[]>(id, 'crossings') : [];
  const t = meta.terrain;
  const ground = groundOf(t, Float32Array.from(new Uint16Array(bytes(id, t.file)), (v) => v * t.heightScale + t.heightOffset));

  it('have an even course without steps', () => {
    for (const s of streets) {
      const { points, heights } = layStreet(s);
      const step = Math.hypot(points[1][0] - points[0][0], points[1][1] - points[0][1]);
      expect(step).toBeLessThan(9.1);
      expect(Math.max(...heights.slice(1).map((h, i) => Math.abs(h - heights[i]) / step))).toBeLessThan(0.19);
      if (heights.length > 2) expect(bend(heights, step)).toBeLessThan(0.095);
    }
  });

  it('are not covered by the ground', () => {
    let [covered, all] = [0, 0];
    for (const s of streets) {
      const { points, heights } = layStreet(s);
      for (let i = 1; i < points.length; i++) for (const f of [0, 0.5]) for (const side of [-0.45, 0, 0.45]) {
        const [[ax, az], [bx, bz]] = [points[i - 1], points[i]];
        const l = Math.hypot(bx - ax, bz - az) || 1;
        const v = side * streetWidth(s);
        all++;
        if (ground(ax + (bx - ax) * f - ((bz - az) / l) * v, az + (bz - az) * f + ((bx - ax) / l) * v) > heights[i - 1] + (heights[i] - heights[i - 1]) * f) covered++;
      }
    }
    expect(covered / all).toBeLessThan(0.002);
  });

  it('have no steps where they meet', () => {
    const laid = streets.map((s) => ({ ...layStreet(s), half: streetWidth(s) / 2 }));
    const steps: unknown[] = [];
    laid.forEach((a, i) => laid.forEach((b, j) => {
      if (i === j) return;
      for (const end of [0, a.points.length - 1]) for (let k = 1; k < b.points.length; k++) {
        const [[x, z], [px, pz], [qx, qz]] = [a.points[end], b.points[k - 1], b.points[k]];
        if (Math.abs(x - px) > 30 || Math.abs(z - pz) > 30) continue;
        const [dx, dz] = [qx - px, qz - pz];
        const f = Math.min(1, Math.max(0, ((x - px) * dx + (z - pz) * dz) / (dx * dx + dz * dz || 1)));
        const off = Math.abs(b.heights[k - 1] + (b.heights[k] - b.heights[k - 1]) * f - a.heights[end]);
        if (Math.hypot(px + dx * f - x, pz + dz * f - z) < b.half && off > 0.35) steps.push([i, j, x, z, off]);
      }
    }));
    expect(steps).toEqual([]);
  });

  it('let no vehicle jump', () => {
    const path = new Float32Array(bytes(id, 'path.bin'));
    const traffic = buildBridgeTraffic(crossings, meta.banks?.kind === 'quay', [], 0, streets);
    const cars = traffic.group.children.filter((c) => c.name === 'car') as THREE.InstancedMesh[];
    const m = new THREE.Matrix4();
    let seen = 0;
    const jumps: number[][] = [];
    for (let at = 0; at < path.length; at += Math.floor(path.length / 4 / 8) * 4) {
      const state = (time: number) => {
        traffic.update(path[at], path[at + 1], time);
        return cars.flatMap((mesh) => Array.from({ length: mesh.count }, (_, i) => (mesh.getMatrixAt(i, m), new THREE.Vector3().setFromMatrixPosition(m))));
      };
      let last = state(100);
      for (let k = 1; k <= 30; k++) {
        const now = state(100 + k / 10);
        for (const p of now) {
          // Other vehicles may be as near as its own last place: one of them has to fit.
          const before = last.filter((q) => Math.hypot(q.x - p.x, q.z - p.z) < 3 && Math.abs(q.y - p.y) < 4);
          if (!before.length) continue;
          seen++;
          if (Math.min(...before.map((q) => Math.abs(q.y - p.y) - 0.2 * Math.hypot(q.x - p.x, q.z - p.z))) > 0.05) jumps.push([p.x, p.y, p.z]);
        }
        last = now;
      }
    }
    expect(jumps).toEqual([]);
    expect(seen).toBeGreaterThan(100);
  }, 20000);
});

it('spreads points evenly along a line', () => {
  expect(resample([[0, 0], [30, 0], [30, 30]], 4)).toEqual([[0, 0], [15, 0], [30, 0], [30, 15], [30, 30]]);
});
