import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bridgesAlong, nextBridge } from '../src/route/bridgesAhead';
import { COURSES, coursePoints, rowedPart, usualTime } from '../src/route/courses';
import { RoutePath, backwards } from '../src/route/route';
import type { Crossing, RouteMeta } from '../src/route/routeFormat';
import { ROUTES, tripKey, tripText, type RouteId } from '../src/route/routes';

function load(id: RouteId): { path: RoutePath; crossings: Crossing[] } {
  const dir = `public/routes/${id}/`;
  const meta = JSON.parse(readFileSync(`${dir}route.json`, 'utf8')) as RouteMeta;
  const b = readFileSync(`${dir}path.bin`);
  const bridges = `${dir}crossings.json`;
  const data = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  return { path: new RoutePath(data, meta.path.spacing), crossings: existsSync(bridges) ? (JSON.parse(readFileSync(bridges, 'utf8')) as Crossing[]) : [] };
}

describe.each(ROUTES.map((r) => r.id))('course of %s in the menus (new-hud-and-menus)', (id) => {
  const { path } = load(id);
  const course = COURSES[id];

  it('is the way that is rowed', () => {
    expect(Math.abs(course.length - path.length)).toBeLessThan(1);
    const points = coursePoints(course, course.width);
    const poses = points.map((_, i) => path.poseAt((path.length * i) / (points.length - 1)));
    const [left, top] = [Math.min(...poses.map((p) => p.x)), Math.min(...poses.map((p) => p.z))];
    points.forEach(([x, y], i) => {
      // One unit of the drawing is up to 13 m.
      expect(Math.abs(x - (poses[i].x - left))).toBeLessThan(40);
      expect(Math.abs(y - (poses[i].z - top))).toBeLessThan(40);
    });
  });

  it('can be rowed from the other end', () => {
    const back = backwards(path);
    const [there, here] = [path.poseAt(path.length - 500), back.poseAt(500)];
    expect([here.x, here.z]).toEqual([there.x, there.z]);
    expect(here.dirX).toBeCloseTo(-there.dirX);
    expect(here.dirZ).toBeCloseTo(-there.dirZ);
    // The heading belongs to the direction, as on the usual way.
    expect(Math.sin(here.heading)).toBeCloseTo(-Math.sin(there.heading));
    expect(Math.cos(here.heading)).toBeCloseTo(-Math.cos(there.heading));
    const on = back.poseAt(510);
    expect((on.x - here.x) * here.dirX + (on.z - here.z) * here.dirZ).toBeGreaterThan(9);
  });
});

describe('drawing of the way rowed', () => {
  const points: Array<[number, number]> = [[0, 0], [10, 0], [10, 10]];
  it('ends where the boat is', () => {
    expect(rowedPart(points, 0)).toEqual([[0, 0], [0, 0]]);
    expect(rowedPart(points, 0.75)).toEqual([[0, 0], [10, 0], [10, 5]]);
    expect(rowedPart(points, 2).at(-1)).toEqual([10, 10]);
  });
});

describe('usual time', () => {
  it.each([[100, 'etwa 1 Minute'], [4131.5, 'etwa 18 Minuten'], [13488, 'etwa 1 Stunde'], [19726, 'etwa 1 Stunde 25'], [28000, 'etwa 2 Stunden']])('%d m: %s', (metres, text) => {
    expect(usualTime(metres)).toBe(text);
  });
});

describe('trips', () => {
  it('have a name, a goal and a memory of their own in each direction', () => {
    expect(tripText({ route: 'linz-ottensheim', back: false }).goal).toBe('Ottensheim');
    expect(tripText({ route: 'linz-ottensheim', back: true }).goal).toBe('Linz');
    // The usual direction keeps the name under which rides were saved before.
    expect(tripKey({ route: 'linz-ottensheim', back: false })).toBe('linz-ottensheim');
    expect(tripKey({ route: 'linz-ottensheim', back: true })).toBe('linz-ottensheim.back');
  });
});

describe('next bridge', () => {
  it('knows the bridges of Linz in their order, in both directions', () => {
    const { path, crossings } = load('linz-ottensheim');
    const there = bridgesAlong(path, crossings).map((b) => b.name);
    expect(there).toEqual(expect.arrayContaining(['Eisenbahnbrücke', 'Nibelungenbrücke', 'Donautalbrücke']));
    expect(bridgesAlong(backwards(path), crossings).map((b) => b.name)).toEqual([...there].reverse());
  });

  it('names each bridge of the Thames once and none that is gone', () => {
    const { path, crossings } = load('london-thames');
    const names = bridgesAlong(path, crossings).map((b) => b.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual(expect.arrayContaining(['Westminster Bridge', 'Millennium Bridge', 'London Bridge', 'Tower Bridge']));
    expect(names.some((n) => n.startsWith('Old '))).toBe(false);
  });

  it('is announced from 1 km on until the boat is there', () => {
    const bridges = [{ name: 'A', at: 1500 }, { name: 'B', at: 1800 }];
    expect(nextBridge(bridges, 400)).toBeUndefined();
    expect(nextBridge(bridges, 600)).toEqual({ name: 'A', distance: 900 });
    expect(nextBridge(bridges, 1500)).toEqual({ name: 'B', distance: 300 });
    expect(nextBridge(bridges, 1900)).toBeUndefined();
  });
});
