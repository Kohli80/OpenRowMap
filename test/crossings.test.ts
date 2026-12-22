import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RoutePath } from '../src/route/route';
import type { Crossing, RouteMeta } from '../src/route/routeFormat';
import { PIER_CLEARANCE, boxAlong, pierPositions } from '../src/world/crossings';
import { BRIDGE_CLEARANCE, clipToWater, crossesWater, crossingHeights, crossingWidth } from '../tools/build-route/lib/crossings';

/** A river 100 m wide along x: z from 0 to 100. */
const river = [
  {
    outer: [
      { x: -1000, z: 0 },
      { x: 1000, z: 0 },
      { x: 1000, z: 100 },
      { x: -1000, z: 100 },
    ],
    holes: [],
  },
];

describe('crossing detection (7.1)', () => {
  it('finds lines over the water, including spans with both ends on the banks', () => {
    expect(crossesWater([{ x: 0, z: -20 }, { x: 0, z: 120 }], river)).toBe(true); // bank to bank
    expect(crossesWater([{ x: 0, z: 50 }, { x: 10, z: 50 }], river)).toBe(true); // inside
    expect(crossesWater([{ x: 0, z: -50 }, { x: 100, z: -20 }], river)).toBe(false); // on land
  });

  it('clips weir and dam lines to the water plus a margin on the banks', () => {
    const runs = clipToWater([{ x: 0, z: -300 }, { x: 0, z: 400 }], river, 20, 5);
    expect(runs).toHaveLength(1);
    expect(runs[0][0].z).toBe(-20);
    // The last sample inside is at 95 (100 lies on the edge), plus 20 m.
    expect(runs[0][runs[0].length - 1].z).toBe(115);
  });

  it('keeps bridge decks at least the shipping clearance above the water', () => {
    const line = [{ x: 0, z: -20 }, { x: 0, z: 120 }];
    const low = crossingHeights('bridge', line, () => 253, 250);
    expect(low.every((h) => h === 250 + BRIDGE_CLEARANCE)).toBe(true);
    // High banks: the deck runs from bank to bank.
    expect(crossingHeights('bridge', line, (p) => (p.z < 0 ? 270 : 280), 250)).toEqual([270, 280]);
  });

  it('takes the width from the tag, else from the road type', () => {
    expect(crossingWidth({ kind: 'bridge', tags: { highway: 'primary', width: '31' } })).toBe(31);
    expect(crossingWidth({ kind: 'bridge', tags: { highway: 'footway' } })).toBe(4);
    expect(crossingWidth({ kind: 'bridge', tags: { railway: 'rail' } })).toBe(9);
  });
});

describe('crossing geometry (7.2)', () => {
  it('builds a deck box from end to end with its top at the deck height', () => {
    const box = boxAlong(0, 260, 0, 0, 260, 100, 20, 1.6)!;
    box.computeBoundingBox();
    const b = box.boundingBox!;
    expect(b.max.y).toBeCloseTo(260);
    expect(b.min.y).toBeCloseTo(258.4);
    expect(b.max.z - b.min.z).toBeCloseTo(100);
    expect(b.max.x - b.min.x).toBeCloseTo(20);
  });

  it('puts piers only where the deck is high above the ground and away from the rowing path', () => {
    // Pier candidates every 60 m from 30 m: at z = -10 (bank), 50 (water), 110 (bank).
    const bridge: Crossing = { kind: 'bridge', points: [[0, -40], [0, 140]], width: 20, heights: [260, 260], waterLevel: 250 };
    const ground = (_x: number, z: number) => (z < 0 || z > 100 ? 258 : 248);
    const pathAlongCentre = (_x: number, z: number) => Math.abs(z - 20);
    const piers = pierPositions(bridge, ground, pathAlongCentre);
    expect(piers.map((p) => p.z)).toEqual([50]);
    // With the path right under the candidate, it is left out.
    expect(pierPositions(bridge, ground, (_x, z) => Math.abs(z - 50))).toEqual([]);
    for (const p of piers) expect(pathAlongCentre(p.x, p.z)).toBeGreaterThan(PIER_CLEARANCE);
  });
});

describe('Linz-Ottensheim crossings', () => {
  const dir = 'public/routes/linz-ottensheim';
  const meta: RouteMeta = JSON.parse(readFileSync(`${dir}/route.json`, 'utf8'));
  const crossings: Crossing[] = JSON.parse(readFileSync(`${dir}/crossings.json`, 'utf8'));
  const b = readFileSync(`${dir}/path.bin`);
  const path = new RoutePath(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), meta.path.spacing);

  it('contains the Nibelungenbruecke and the Ottensheim-Wilhering power plant (7.1)', () => {
    expect(crossings.some((c) => c.kind === 'bridge' && c.name === 'Nibelungenbrücke')).toBe(true);
    expect(crossings.some((c) => c.kind === 'dam' && /Ottensheim-Wilhering/.test(c.name ?? ''))).toBe(true);
  });

  it('spans the Nibelungenbruecke over the boat about 2 km after the start (7.2; add-linz-landmarks 1.1)', () => {
    // The route starts 2 km below the bridge; find where the boat passes under it.
    const under = (d: number) => {
      const p = path.poseAt(d);
      return Math.min(
        ...crossings
          .filter((c) => c.name === 'Nibelungenbrücke')
          .flatMap((c) => c.points.slice(1).map(([bx, bz], i) => Math.hypot(p.x - (bx + c.points[i][0]) / 2, p.z - (bz + c.points[i][1]) / 2))),
      );
    };
    let at = 1800;
    for (let d = 1800; d <= 2200; d += 5) if (under(d) < under(at)) at = d;
    const start = path.poseAt(at);
    const distToBridge = Math.min(
      ...crossings
        .filter((c) => c.name === 'Nibelungenbrücke')
        .flatMap((c) =>
          c.points.slice(1).map(([bx, bz], i) => {
            const [ax, az] = c.points[i];
            const dx = bx - ax;
            const dz = bz - az;
            const t = Math.max(0, Math.min(1, ((start.x - ax) * dx + (start.z - az) * dz) / (dx * dx + dz * dz)));
            return Math.hypot(start.x - ax - dx * t, start.z - az - dz * t) - c.width / 2;
          }),
        ),
    );
    expect(distToBridge).toBeLessThanOrEqual(0); // the boat is under the deck
    const deck = crossings.find((c) => c.name === 'Nibelungenbrücke')!;
    expect(Math.min(...deck.heights) - start.y).toBeGreaterThanOrEqual(BRIDGE_CLEARANCE - 0.5);
  });
});
