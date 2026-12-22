import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Crossing, Landmark, Tower } from '../src/route/routeFormat';
import { appendBridgeStructures, bridgeAxis, waterSpan } from '../src/world/bridgeStyles';
import { appendLandmark, appendTower, spireHeight } from '../src/world/landmarks';
import { Mesher } from '../src/world/mesher';

const maxY = (m: Mesher) => m.positions.filter((_, i) => i % 3 === 1).reduce((a, b) => Math.max(a, b), -Infinity);
const yValues = (m: Mesher) => new Set(m.positions.filter((_, i) => i % 3 === 1).map((y) => Math.round(y * 100) / 100));

describe('church towers at runtime (add-linz-landmarks 3.1)', () => {
  const tower = (spire: Tower['spire'], extra: Partial<Tower> = {}): Tower => ({ x: 0, z: 0, ux: 1, uz: 0, size: 8, height: 50, spire, ...extra });

  it('reaches the tower height with every spire type', () => {
    for (const spire of ['needle', 'pyramid', 'onion'] as const) {
      const m = new Mesher();
      appendTower(m, tower(spire), 300, new THREE.Color(0xeeeeee));
      // The tip sits on the cornice (0.6 m above the shaft top).
      expect(maxY(m)).toBeCloseTo(350.6, 1);
    }
  });

  it('keeps a shaft of at least 1.5 x size, and the Mariendom spire tall', () => {
    expect(spireHeight({ spire: 'needle', size: 8, height: 15 })).toBeCloseTo(3, 5);
    expect(spireHeight({ spire: 'needle', size: 16, height: 134.8 })).toBeCloseTo(41.6, 5);
  });

  it('draws twin towers side by side across the front', () => {
    const m = new Mesher();
    appendTower(m, tower('onion', { twin: true, spacing: 14 }), 0, new THREE.Color(0xeeeeee));
    const zs = m.positions.filter((_, i) => i % 3 === 2);
    expect(Math.min(...zs)).toBeLessThan(-10);
    expect(Math.max(...zs)).toBeGreaterThan(10);
  });

  it('makes all faces with unit normals', () => {
    const m = new Mesher();
    appendTower(m, tower('onion'), 0, new THREE.Color(0xeeeeee));
    for (let i = 0; i < m.normals.length; i += 3) expect(Math.hypot(m.normals[i], m.normals[i + 1], m.normals[i + 2])).toBeCloseTo(1, 5);
  });
});

describe('landmark kinds (add-linz-landmarks 3.2)', () => {
  const rect = (w: number, d: number): Array<[number, number]> => [[0, 0], [w, 0], [w, d], [0, d]];
  const landmark = (kind: Landmark['kind'], extra: Partial<Landmark> = {}): Landmark => ({ kind, rings: [rect(120, 30)], base: 260, top: 280, roofHeight: 0, color: 0xdddddd, ...extra });

  it('steps the Neues Rathaus in terraces', () => {
    const opaque = new Mesher();
    appendLandmark(landmark('rathaus', { rings: [rect(100, 80)], params: { steps: 4, inset: 7 } }), opaque, new Mesher(), new Mesher());
    // Terrace tops at 265, 270, 275 and 280.
    for (const y of [265, 270, 275, 280]) expect(yValues(opaque)).toContain(y);
  });

  it('lifts the middle of the Lentos to leave the passage', () => {
    const opaque = new Mesher();
    const glass = new Mesher();
    appendLandmark(landmark('lentos', { params: { passage: 8 } }), opaque, glass, new Mesher());
    // The passage ceiling faces down at 268.
    const down = opaque.normals.findIndex((n, i) => i % 3 === 1 && n < -0.99 && Math.abs(opaque.positions[i] - 268) < 1e-6);
    expect(down).toBeGreaterThanOrEqual(0);
    expect(glass.indices.length).toBeGreaterThan(0);
  });

  it('puts the AEC facade into the glowing mesh, with the roof sloping', () => {
    const glow = new Mesher();
    appendLandmark(landmark('aec'), new Mesher(), new Mesher(), glow);
    expect(glow.indices.length).toBeGreaterThan(0);
    expect(maxY(glow)).toBeCloseTo(280, 5);
    expect(yValues(glow).size).toBeGreaterThan(2);
  });
});

describe('bridge types (add-linz-landmarks 4.1, 4.2)', () => {
  const lane = (v: number, style: Crossing['style'], params?: Record<string, number>): Crossing => ({
    kind: 'bridge',
    name: 'B',
    points: [[-200, v], [200, v]],
    width: 10,
    heights: [262, 262],
    waterLevel: 252,
    style,
    group: 'g',
    ...(params ? { params } : {}),
  });
  // River from x = -100 to 120, path along z through x = 0.
  const groundAt = (x: number) => (x > -100 && x < 120 ? 245 : 256);
  const clear = (x: number) => Math.abs(x) > 25;

  it('finds the axis, extent and width of several parallel ways', () => {
    const a = bridgeAxis([lane(-6, 'arch'), lane(6, 'arch')]);
    expect(Math.abs(a.ux)).toBeCloseTo(1, 5);
    expect(a.t1 - a.t0).toBeCloseTo(400, 5);
    expect(a.halfWidth).toBeCloseTo(11, 5);
    expect(a.deckAt(0)).toBe(262);
    const span = waterSpan(a, groundAt)!;
    expect(span[1] - span[0]).toBeGreaterThan(200);
  });

  it('draws arches above the deck with a rise of span / 7', () => {
    const m = new Mesher();
    expect(appendBridgeStructures(m, [lane(-6, 'arch', { arches: 3 }), lane(6, 'arch', { arches: 3 })], groundAt, clear)).toBe(1);
    const span = (220 + 30) / 3;
    expect(maxY(m)).toBeGreaterThan(262 + span / 7 - 1);
    expect(maxY(m)).toBeLessThan(262 + span / 7 + 2);
  });

  it('puts the cable-stayed pylon on the bank with the longer land part, clear of the path', () => {
    const m = new Mesher();
    appendBridgeStructures(m, [lane(0, 'cableStayed', { pylon: 69, cables: 8 })], groundAt, clear);
    expect(maxY(m)).toBeGreaterThan(262 + 66);
    // The apex lies on the left bank (x < -100: 100 m of land on the left, 80 m on the right).
    let apexX = 0;
    let top = -Infinity;
    for (let i = 0; i < m.positions.length; i += 3) {
      if (m.positions[i + 1] > top) {
        top = m.positions[i + 1];
        apexX = m.positions[i];
      }
    }
    expect(apexX).toBeLessThan(-90);
  });

  it('hangs the suspension cables from anchors beyond the ends, without pylons', () => {
    const m = new Mesher();
    appendBridgeStructures(m, [lane(0, 'suspension', { anchorRise: 25 })], groundAt, clear);
    const xs = m.positions.filter((_, i) => i % 3 === 0);
    expect(Math.min(...xs)).toBeLessThan(-235);
    expect(Math.max(...xs)).toBeGreaterThan(235);
    expect(maxY(m)).toBeLessThan(262 + 25 + 2);
  });
});
