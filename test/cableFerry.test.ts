import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RoutePath, type LoadedRoute } from '../src/route/route';
import type { Crossing, RouteMeta } from '../src/route/routeFormat';
import { DOCKS, FERRY_CLEARANCE, FERRY_HALF, FERRY_LINE, FerryTimetable, ferryCrossing, ferryLine, ferryModel, ferryPlace, landingsModel } from '../src/world/cableFerry';
import { SHIP_KINDS, SHIP_TYPES, Traffic, laneAt, narrows, ownSpans, shipModel } from '../src/world/traffic';

// The cable ferry at Ottensheim (model-linz-landmarks D8).

const dir = 'public/routes/linz-ottensheim';
const meta: RouteMeta = JSON.parse(readFileSync(`${dir}/route.json`, 'utf8'));
const crossings: Crossing[] = JSON.parse(readFileSync(`${dir}/crossings.json`, 'utf8'));
const p = readFileSync(`${dir}/path.bin`);
const path = new RoutePath(new Float32Array(p.buffer.slice(p.byteOffset, p.byteOffset + p.byteLength)));
const route = { meta, crossings, path } as unknown as LoadedRoute;
const crossing = ferryCrossing(route)!;
const t = readFileSync(`${dir}/terrain.bin`);
const cells = new Uint16Array(t.buffer.slice(t.byteOffset, t.byteOffset + t.byteLength));
const ground = (x: number, z: number) => {
  const g = meta.terrain;
  return cells[Math.round((z - g.minZ) / g.cellSize) * g.width + Math.round((x - g.minX) / g.cellSize)] * g.heightScale + g.heightOffset;
};
const water = path.poseAt(crossing.at).y;
const place = (u: number, v: number) => ground(...ferryPlace(u, v));

/** Distance from the boat to the pontoons and flaps of the ferry. */
const apart = (boat: number, u: number): number => {
  const b = path.poseAt(boat);
  const [bu, bv] = ferryLine(b.x, b.z);
  return Math.hypot(Math.max(0, Math.abs(bu - u) - FERRY_HALF.across), Math.max(0, Math.abs(bv) - FERRY_HALF.along));
};

/** Rows past the ferry; `speed` gives m/s by the time and the distance to the line. */
function row(way: 1 | -1, speed: (time: number, gap: number) => number, from = 900, limit = 1500, dt = 1 / 30) {
  const ferry = new FerryTimetable(crossing.u);
  let gap = from;
  let least = Infinity;
  const crossed: number[] = [];
  let before = ferry.u;
  for (let time = 0; time < limit && gap > -400; time += dt) {
    gap -= speed(time, gap) * dt;
    ferry.update(dt, gap);
    least = Math.min(least, apart(crossing.at - gap * way, ferry.u));
    if ((before - crossing.u) * (ferry.u - crossing.u) < 0) crossed.push(gap);
    before = ferry.u;
  }
  return { least, crossed, gap };
}

describe('cable ferry at Ottensheim', () => {
  it('crosses the rowing path once, on water only', () => {
    expect(crossing.at).toBeGreaterThan(11050);
    expect(crossing.at).toBeLessThan(11160);
    let times = 0;
    let last = ferryLine(path.poseAt(0).x, path.poseAt(0).z)[1];
    for (let d = 5; d <= path.length; d += 5) {
      const [u, v] = ferryLine(path.poseAt(d).x, path.poseAt(d).z);
      if (last * v < 0 && u > -50 && u < 210) times++;
      last = v;
    }
    expect(times).toBe(1);
    // From one landing to the other, over the whole length of the pontoons.
    for (let u = DOCKS[0] - 5; u <= DOCKS[1] + 5; u += 3) for (const v of [-10, 0, 10]) expect(place(u, v)).toBeLessThan(water);
    // And only on this route.
    expect(ferryCrossing({ path, meta: { id: 'london-thames' } })).toBeUndefined();
  });

  it.each([1, -1] as const)('crosses in sight of a boat at 1 to 6 m/s and keeps clear (way %i)', (way) => {
    for (const v of [1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6]) {
      const { least, crossed } = row(way, () => v);
      expect(least, `${v} m/s`).toBeGreaterThan(FERRY_CLEARANCE);
      // In front of the boat, near enough to see it.
      expect(crossed.filter((gap) => gap > 60 && gap < 340).length, `${v} m/s`).toBeGreaterThan(0);
    }
  });

  it('keeps clear when the boat stops or sprints at any place', () => {
    for (let at = 20; at < 600; at += 20) for (const [slow, fast] of [[2, 6.5], [0.3, 7], [6.5, 1]]) {
      expect(row(1, (_, gap) => (gap > at ? slow : fast), 640, 700, 1 / 10).least).toBeGreaterThan(FERRY_CLEARANCE);
    }
    for (let k = 0; k < 40; k++) expect(row(k % 2 ? 1 : -1, (time) => 3.3 + 3.2 * Math.sin(time / (4 + k) + k), 600, 900, 1 / 10).least).toBeGreaterThan(FERRY_CLEARANCE);
  });

  it('waits at its landing for a boat that stands on its line, and goes on when it has left', () => {
    const ferry = new FerryTimetable(crossing.u);
    for (const gap of [0, 15, -15]) for (let i = 0; i < 3000; i++) {
      ferry.update(1 / 30, gap);
      expect(ferry.docked).toBe(true);
    }
    for (let i = 0; i < 1500; i++) ferry.update(1 / 30, -80);
    expect(ferry.u).toBe(DOCKS[1]);
  });

  it('never touches the boat in a simulation of up to 100 times', () => {
    for (const times of [8, 20, 50, 100]) for (const way of [1, -1] as const) for (const from of [900, 910, 3000]) {
      expect(row(way, () => 3 * times, from, 400, 1 / 30).least).toBeGreaterThan(FERRY_CLEARANCE);
    }
    // Made faster while the ferry is under way.
    for (let at = 50; at < 450; at += 10) expect(row(1, (_, gap) => (gap > at ? 3 : 300), 460, 400, 1 / 60).least).toBeGreaterThan(FERRY_CLEARANCE);
  });

  it('never meets another ship, and they pass under the cable', () => {
    const marks = narrows(route);
    const spans = ownSpans(route, marks);
    const heights = Object.fromEntries(SHIP_KINDS.map((k) => [k, shipModel(k).positions.filter((_, i) => i % 3 === 1).reduce((a, b) => Math.max(a, b))]));
    const { positions } = landingsModel(place, water);
    let cable = Infinity;
    // The ferry's rope hangs from the cable, which is lowest in its middle.
    for (let i = 0; i < positions.length; i += 3) if (positions[i + 2] > 107 && positions[i] > 15 && positions[i] < 150) cable = Math.min(cable, positions[i + 1]);
    for (const k of SHIP_KINDS) expect(cable - heights[k]).toBeGreaterThan(3);
    let nearest = Infinity;
    let crossed = 0;
    for (let run = 0; run < 24; run++) {
      let seed = run + 1;
      const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const way = run % 2 ? -1 : 1;
      const traffic = new Traffic(route, marks, random, SHIP_TYPES, spans);
      const ferry = new FerryTimetable(crossing.u);
      const v = 1.5 + (run % 6) * 0.9;
      const dt = 0.2;
      let before = ferry.u;
      for (let gap = 2200; gap > -300; gap -= v * dt) {
        const ships = traffic.update(dt, crossing.at - gap * way, way);
        ferry.update(dt, gap, ships.map((s) => {
          const [, a] = ferryLine(s.x, s.z);
          const [, b] = ferryLine(s.x + s.dirX, s.z + s.dirZ);
          return { before: -a * Math.sign(b - a), speed: s.speed, length: s.length };
        }));
        if (before < crossing.u !== ferry.u < crossing.u) crossed++;
        before = ferry.u;
        for (const s of ships) {
          const [u, a] = ferryLine(s.x, s.z);
          nearest = Math.min(nearest, Math.max(Math.abs(u - ferry.u) - FERRY_HALF.across - s.beam / 2, Math.abs(a) - FERRY_HALF.along - s.length / 2));
        }
      }
    }
    expect(nearest).toBeGreaterThan(5);
    expect(crossed).toBeGreaterThan(24);
  });

  it('leaves room for passing ships while it lies at a landing', () => {
    const marks = narrows(route);
    for (const kind of SHIP_KINDS) {
      const pose = path.poseAt(crossing.at);
      const lane = laneAt(kind, crossing.at, marks);
      const [u] = ferryLine(pose.x - pose.dirZ * lane, pose.z + pose.dirX * lane);
      for (const dock of DOCKS) expect(Math.abs(u - dock) - FERRY_HALF.across - SHIP_TYPES[kind].beam / 2).toBeGreaterThan(8);
    }
  });

  it('has the size of the laser scan and lies between its landings', () => {
    expect(Math.hypot(FERRY_LINE.to[0] - FERRY_LINE.from[0], FERRY_LINE.to[1] - FERRY_LINE.from[1])).toBeCloseTo(156.6, 0);
    const { positions } = ferryModel();
    const size = (k: number) => {
      const c = positions.filter((_, i) => i % 3 === k);
      return [c.reduce((a, b) => Math.min(a, b)), c.reduce((a, b) => Math.max(a, b))];
    };
    expect(size(0)[1]).toBeLessThanOrEqual(FERRY_HALF.across + 0.3);
    expect(size(0)[0]).toBeGreaterThanOrEqual(-FERRY_HALF.across - 0.3);
    expect(size(2)[1]).toBeLessThanOrEqual(FERRY_HALF.along + 0.1);
    expect(size(2)[0]).toBeGreaterThanOrEqual(-FERRY_HALF.along - 0.1);
  });
});
