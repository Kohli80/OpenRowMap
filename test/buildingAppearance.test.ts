import { describe, expect, it } from 'vitest';
import { minAreaRect, ringArea } from '../src/route/footprint';
import { decodeBuildings, encodeBuildings, type Building } from '../src/route/routeFormat';
import {
  buildingHeight,
  buildingKind,
  chooseRoof,
  parseColour,
  softenColour,
  storeyCount,
  wallColour,
} from '../tools/build-route/lib/buildings';

/** Rectangle of `l` × `w` metres, turned by `angle`, as flat x, z pairs. */
function rect(l: number, w: number, angle = 0, x0 = 100, z0 = 50): number[] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [
    [0, 0],
    [l, 0],
    [l, w],
    [0, w],
  ].flatMap(([u, v]) => [x0 + u * c - v * s, z0 + u * s + v * c]);
}

describe('building record (add-realistic-buildings 1.1)', () => {
  const b: Building = {
    base: 250.5,
    top: 262.3,
    kind: 'house',
    levels: 2,
    roof: 'gabled',
    roofHeight: 3.1,
    color: 0xabcdef,
    rings: [new Float32Array([0, 0, 10, 0, 10, 8, 0, 8])],
  };

  it('round-trips kind, levels, roof and colour through buildings.bin', () => {
    const [back] = decodeBuildings(encodeBuildings([b, { ...b, kind: 'industrial', roof: 'flat', roofHeight: 0 }]), 2);
    expect(back.kind).toBe('house');
    expect(back.levels).toBe(2);
    expect(back.roof).toBe('gabled');
    expect(back.roofHeight).toBeCloseTo(3.1, 5);
    expect(back.color).toBe(0xabcdef);
    expect(decodeBuildings(encodeBuildings([0xffffff, 0].map((color) => ({ ...b, color }))), 2).map((x) => x.color)).toEqual([
      0xffffff, 0,
    ]);
  });

  it('rejects an unknown kind or roof code', () => {
    const data = encodeBuildings([b]);
    data[2] = 99;
    expect(() => decodeBuildings(data, 1)).toThrow(/unknown building kind or roof shape/);
  });
});

describe('kind, storeys and colours (add-realistic-buildings 1.2)', () => {
  it('maps building types to kinds', () => {
    expect(buildingKind({ building: 'detached' })).toBe('house');
    expect(buildingKind({ building: 'apartments' })).toBe('residential');
    expect(buildingKind({ building: 'warehouse' })).toBe('industrial');
    expect(buildingKind({ building: 'garage' })).toBe('small');
    expect(buildingKind({ building: 'church' })).toBe('religious');
    expect(buildingKind({ building: 'yes' })).toBe('other');
  });

  it('takes the storey count from the levels tag, else from the wall height', () => {
    expect(storeyCount({ building: 'yes', 'building:levels': '4' }, 13)).toBe(4);
    expect(storeyCount({ building: 'yes', height: '15' }, 15)).toBe(5);
    expect(storeyCount({ building: 'shed' }, 2.5)).toBe(1);
  });

  it('parses #rgb, #rrggbb and colour names, and nothing else', () => {
    expect(parseColour('#fff')).toBe(0xffffff);
    expect(parseColour('#e0d8c0')).toBe(0xe0d8c0);
    expect(parseColour('#E0D8C0')).toBe(0xe0d8c0);
    expect(parseColour('white')).toBe(0xffffff);
    expect(parseColour('Light Grey')).toBe(0xd3d3d3);
    expect(parseColour('sort of white')).toBeUndefined();
    expect(parseColour(undefined)).toBeUndefined();
  });

  it('softens strongly saturated colours and keeps plaster tones', () => {
    const red = softenColour(0xff0000);
    expect(red).not.toBe(0xff0000);
    expect((red >> 16) & 255).toBeGreaterThan(((red >> 8) & 255) + 100);
    expect(softenColour(0xe0d8c0)).toBe(0xe0d8c0);
  });

  it('uses the tagged colour, else a palette colour fixed by the OSM id', () => {
    expect(wallColour({ building: 'house', 'building:colour': 'white' }, 'house', 1)).toBe(0xffffff);
    expect(wallColour({ building: 'house' }, 'house', 4242)).toBe(wallColour({ building: 'house' }, 'house', 4242));
    const houses = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((id) => wallColour({ building: 'house' }, 'house', id)));
    expect(houses.size).toBeGreaterThan(3);
    // Industrial walls are grey or metal: no channel far from the others.
    for (let id = 0; id < 20; id++) {
      const c = wallColour({ building: 'warehouse' }, 'industrial', id);
      const ch = [(c >> 16) & 255, (c >> 8) & 255, c & 255];
      expect(Math.max(...ch) - Math.min(...ch)).toBeLessThan(40);
    }
  });
});

describe('roof decision (add-realistic-buildings 1.3)', () => {
  it('finds the minimum-area rectangle of a turned outline', () => {
    const r = minAreaRect(rect(15, 8, 0.5));
    expect(r.halfLength).toBeCloseTo(7.5, 6);
    expect(r.halfWidth).toBeCloseTo(4, 6);
    expect(Math.abs(r.ux * Math.cos(0.5) + r.uz * Math.sin(0.5))).toBeCloseTo(1, 6);
    expect(ringArea(rect(15, 8, 0.5))).toBeCloseTo(120, 6);
  });

  it('keeps a tagged roof shape, even on a large building', () => {
    const tags = { building: 'school', 'roof:shape': 'hipped' };
    expect(chooseRoof(tags, rect(40, 20), buildingHeight(tags)).roof).toBe('hipped');
    expect(chooseRoof({ building: 'house', 'roof:shape': 'flat' }, rect(15, 8), 7).roof).toBe('flat');
    expect(chooseRoof({ building: 'house', 'roof:shape': 'dome' }, rect(15, 8), 7).roof).toBe('flat');
  });

  it('gives a 120 m² rectangular house a gabled roof with a height from its width', () => {
    const tags = { building: 'house' };
    const c = chooseRoof(tags, rect(15, 8, 0.3), buildingHeight(tags));
    expect(c.roof).toBe('gabled');
    expect(c.roofHeight).toBeCloseTo(4 * Math.tan((38 * Math.PI) / 180), 6);
    expect(c.height).toBe(7);
  });

  it('gives a near-square house a hipped roof on top of its storeys', () => {
    const tags = { building: 'house', 'building:levels': '2' };
    const c = chooseRoof(tags, rect(10, 9), buildingHeight(tags));
    expect(c.roof).toBe('hipped');
    expect(c.height).toBeCloseTo(6 + c.roofHeight, 6);
  });

  it('keeps flat roofs on L-shaped, large and tall buildings', () => {
    const lShape = [0, 0, 12, 0, 12, 6, 6, 6, 6, 12, 0, 12];
    expect(chooseRoof({ building: 'house' }, lShape, 7).roof).toBe('flat');
    expect(chooseRoof({ building: 'house' }, rect(25, 20), 7).roof).toBe('flat');
    const tall = { building: 'yes', 'building:levels': '5' };
    expect(chooseRoof(tall, rect(10, 9), buildingHeight(tall)).roof).toBe('flat');
    expect(chooseRoof({ building: 'apartments' }, rect(15, 8), 12).roof).toBe('flat');
  });

  it('keeps walls at least 2.5 m tall', () => {
    const c = chooseRoof({ building: 'house', height: '5' }, rect(15, 10), 5);
    expect(c.height - c.roofHeight).toBeGreaterThanOrEqual(2.5 - 1e-9);
    // Too little room for a roof: flat.
    expect(chooseRoof({ building: 'bungalow', height: '3' }, rect(12, 7), 3).roof).toBe('flat');
  });
});
