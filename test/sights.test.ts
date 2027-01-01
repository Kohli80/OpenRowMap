import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { placeName, type Rect } from '../src/hud/sightName';
import { COURSES } from '../src/route/courses';
import { RoutePath, backwards } from '../src/route/route';
import { ROUTES, viewTurn } from '../src/route/routes';
import { GAP_MS, NAME_MS, SightGuide, sightsOf, type Sight } from '../src/world/sights';

const TRIPS = ROUTES.flatMap(({ id }) => [{ route: id, back: false }, { route: id, back: true }]);

describe.each(TRIPS)('sights of $route, back: $back (new-hud-and-menus)', (trip) => {
  const dir = `public/routes/${trip.route}/`;
  const b = readFileSync(`${dir}path.bin`);
  const path = new RoutePath(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer));
  const way = trip.back ? backwards(path) : path;
  const sights = sightsOf(trip);

  it('are named while they lie ahead', () => {
    expect(sights.length).toBeGreaterThanOrEqual(3);
    for (const s of sights) {
      expect(s.from, s.name).toBeLessThan(s.to);
      expect(s.to, s.name).toBeLessThanOrEqual(COURSES[trip.route].length);
      for (const d of [s.from, s.to]) {
        const p = way.poseAt(d);
        const [dx, dz] = [s.x - p.x, s.z - p.z];
        // Along and across the usual view, which on some routes is turned to one side.
        const [sin, cos] = [Math.sin(viewTurn(trip)), Math.cos(viewTurn(trip))];
        const [vx, vz] = [p.dirX * cos + p.dirZ * sin, p.dirZ * cos - p.dirX * sin];
        const ahead = dx * vx + dz * vz;
        const aside = Math.abs(dx * -vz + dz * vx);
        // Half the width of the picture, seen from the camera behind the boat.
        expect(aside, `${s.name} at ${d}`).toBeLessThan((ahead + 14) * 0.85);
      }
    }
  });
});

describe('guide', () => {
  const sight = (name: string, from: number, to: number): Sight => ({ name, from, to, x: 0, y: 0, z: 0 });
  const [a, b] = [sight('A', 100, 200), sight('B', 150, 250)];
  const yes = () => true;

  it('names one sight at a time, each once, with a break between', () => {
    const guide = new SightGuide([a, b]);
    expect(guide.update(50, 0, yes)).toBeUndefined();
    expect(guide.update(160, 1000, yes)).toBe(a);
    expect(guide.update(170, 1000 + NAME_MS - 1, yes)).toBe(a);
    const end = 1000 + NAME_MS;
    expect(guide.update(171, end, yes)).toBeUndefined();
    expect(guide.update(180, end + GAP_MS - 1, yes)).toBeUndefined();
    expect(guide.update(181, end + GAP_MS, yes)).toBe(b);
    expect(guide.update(190, end + 100_000, yes)).toBeUndefined();
    expect(guide.update(190, end + 200_000, yes)).toBeUndefined();
  });

  it('waits for a place in the picture', () => {
    const guide = new SightGuide([a]);
    expect(guide.update(110, 0, () => false)).toBeUndefined();
    expect(guide.update(120, 10, yes)).toBe(a);
    expect(guide.update(130, 20, () => false)).toBeUndefined();
  });

  it('begins anew with a new ride', () => {
    const guide = new SightGuide([a]);
    guide.update(110, 0, yes);
    guide.hide(10);
    expect(guide.update(110, 100_000, yes)).toBeUndefined();
    guide.reset();
    expect(guide.update(110, 100_001, yes)).toBe(a);
  });
});

describe('place of a name', () => {
  const view = { width: 1280, height: 800 };
  const name = { width: 200, height: 30 };
  const place = (x: number, y: number, taken: Rect[] = [], before?: 'left') => placeName({ x, y }, name, view, taken, 1, before);

  it('is above the sight if it can be', () => {
    expect(place(600, 300)).toEqual({ side: 'above', x: 500, y: 226 });
  });

  it('is beside it near the upper edge, towards the middle', () => {
    expect(place(300, 60)!.side).toBe('right');
    expect(place(1000, 60)!.side).toBe('left');
  });

  it('keeps clear of the corners that are taken, and of the edges', () => {
    const corner = { x: 0, y: 0, width: 560, height: 140 };
    expect(place(300, 180, [corner])!.side).toBe('right');
    expect(place(300, 100, [corner])).toBeUndefined();
    expect(place(-5, 300)).toBeUndefined();
  });

  it('stays on its side as long as there is room', () => {
    expect(place(600, 300, [], 'left')!.side).toBe('left');
    expect(place(100, 300, [], 'left')!.side).toBe('right');
  });
});
