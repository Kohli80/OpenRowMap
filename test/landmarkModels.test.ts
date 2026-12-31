import { existsSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Crossing, Tower } from '../src/route/routeFormat';
import { LIGHT_MOODS } from '../src/world/atmosphere';
import { eveningLight, nightLight, setNightLight } from '../src/world/nightLight';
import { LitBridges } from '../src/world/bridgeLight';
import { lampsOf } from '../src/world/bridgeStyles';
import { Lamps } from '../src/world/lamps';
import { appendBridgeStructures, bridgeAxis, waterSpan } from '../src/world/bridgeStyles';
import { appendTower, spireHeight } from '../src/world/landmarks';
import { Mesher } from '../src/world/mesher';

const maxY = (m: Mesher) => m.positions.filter((_, i) => i % 3 === 1).reduce((a, b) => Math.max(a, b), -Infinity);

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

  it('lights only the arches of a bridge with that parameter, brightest near the deck, with 84 lamps along its sides', () => {
    const [m, lamps] = [new Mesher(), new Lamps()];
    const lit = new LitBridges(lamps);
    appendBridgeStructures(m, [lane(0, 'arch', { arches: 3 })], groundAt, clear, new LitBridges());
    expect(lit.steel.vertexCount + lamps.list.length).toBe(0);
    const dark = m.vertexCount;
    appendBridgeStructures(m, [lane(0, 'arch', { arches: 3, light: 1 })], groundAt, clear, lit);
    expect(m.vertexCount).toBe(dark);
    expect(lit.steel.vertexCount).toBe(dark);
    expect(lit.glow).toHaveLength(dark * 4);
    const at = (y0: number, y1: number) => lit.glow.filter((_, i) => i % 4 === 3).filter((_, i) => lit.steel.positions[i * 3 + 1] >= y0 && lit.steel.positions[i * 3 + 1] < y1);
    expect(Math.min(...at(261, 263))).toBeGreaterThan(0.8);
    expect(Math.max(...at(273, 280))).toBeLessThan(0.7);
    expect(Math.max(0, ...at(0, 260))).toBe(0);
    expect(lamps.list).toHaveLength(84);
    for (const { at: [, y, z] } of lamps.list) {
      expect(y).toBeCloseTo(263.3, 5);
      expect(Math.abs(z)).toBeCloseTo(5.1, 5);
    }
  });

  it('lights the girders between their ribs, the heads of the piers, masts and cables, and draws a line along the deck', () => {
    const lamps = new Lamps();
    const lit = new LitBridges(lamps);
    appendBridgeStructures(new Mesher(), [{ ...lane(0, 'girder', { girder: 2.2, light: 1 }), traffic: 'road' }], groundAt, clear, lit);
    const strength = lit.glow.filter((_, i) => i % 4 === 3);
    expect(strength).toHaveLength(lit.steel.vertexCount);
    // Both sides in panels; pier heads warm, that is with little blue.
    expect(strength.filter((s, i) => s > 0.8 && lit.along[i] > 0).length).toBeGreaterThan(100);
    expect(lit.glow.filter((b, i) => i % 4 === 2 && b < 0.4).length).toBe(28);
    expect(lamps.list.filter((l) => l.colour === 'warm').length).toBeGreaterThan(20);
    const mast = new LitBridges();
    appendBridgeStructures(new Mesher(), [lane(0, 'cableStayed', { light: 1, mastX: 0, mastZ: 0, dirX: 1, dirZ: 0, height: 60, cable: 40, towardsStart: 90, towardsEnd: 90, cables: 3, thick: 2 })], groundAt, clear, mast);
    expect(mast.steel.vertexCount).toBeGreaterThan(0);
    expect(mast.lines.vertexCount).toBeGreaterThan(0);
  });

  it('gives lamps to every bridge of Linz where people drive or walk, none where only trains run', () => {
    const crossings = JSON.parse(readFileSync('public/routes/linz-ottensheim/crossings.json', 'utf8')) as Crossing[];
    const groups = new Map<string, Crossing[]>();
    crossings.forEach((c, i) => c.kind === 'bridge' && groups.set(c.group ?? `${i}`, [...(groups.get(c.group ?? `${i}`) ?? []), c]));
    for (const g of groups.values()) expect(g[0].params?.light ?? lampsOf(g)).toBeTruthy();
    expect(lampsOf(crossings.filter((c) => /Stadtbahn/.test(c.name ?? '')))).toBeUndefined();
    expect(lampsOf([{ ...lane(0, 'arch'), traffic: 'rail' }])).toBeUndefined();
    expect(lampsOf([{ ...lane(0, 'arch'), traffic: 'road' }])).toBe('masts');
    expect(lampsOf([{ ...lane(0, 'arch'), traffic: 'foot' }])).toBe('railing');
  });

  it('floodlights three bridges in Linz only, and lights go on with the mood', () => {
    for (const id of ['linz-ottensheim', 'london-thames', 'geirangerfjord', 'sydney-harbour']) {
      const file = `public/routes/${id}/crossings.json`;
      const lit = (existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Crossing[]) : []).filter((c) => c.params?.light);
      expect([...new Set(lit.map((c) => c.style))].sort()).toEqual(id === 'linz-ottensheim' ? ['arch', 'cableStayed', 'girder'] : []);
    }
    const on = LIGHT_MOODS.map((mood) => {
      setNightLight(mood);
      return [mood, eveningLight.value, nightLight.value];
    });
    expect(on).toEqual([['noon', 0, 0], ['morning', 0, 0], ['evening', 1, 0], ['night', 1, 1]]);
    setNightLight('noon');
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
