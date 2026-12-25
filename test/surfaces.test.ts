import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Building } from '../src/route/routeFormat';
import { wallPaint } from '../src/world/buildings';
import { appendDeckDetails } from '../src/world/crossings';
import { FINE_LAYER, fineDetail } from '../src/world/fineDetail';
import { Mesher } from '../src/world/mesher';
import { appendRoofDetails } from '../src/world/roofDetails';
import { SURFACES, SURFACE_PIXELS } from '../src/world/surfaceList';
import { SURFACE, surfaceOf } from '../src/world/surfaces';

const house = (over: Partial<Building> = {}): Building => ({
  base: 0, top: 20, kind: 'residential', levels: 6, roof: 'flat', roofHeight: 0, color: 0xe8e0d0,
  rings: [new Float32Array([0, 0, 40, 0, 40, 15, 0, 15])],
  ...over,
});
const heights = (m: Mesher) => m.positions.filter((_, i) => i % 3 === 1);

describe('surfaces (add-realistic-surfaces)', () => {
  it('guesses the material from the colour', () => {
    const at = (hex: number, deck = false) => surfaceOf(new THREE.Color(hex), SURFACE.stone, deck);
    expect(at(0xc9bfa8)).toBe(SURFACE.stone);
    expect(at(0x1f6b4a)).toBe(SURFACE.steel);
    expect(at(0xa98f6c, true)).toBe(SURFACE.wood);
    expect(at(0x1f2a33, true)).toBe(SURFACE.none);
  });

  it('keeps a surface set by hand', () => {
    const m = new Mesher();
    const tri: Array<[number, number, number]> = [[0, 0, 0], [1, 0, 0], [0, 1, 0]];
    m.surface = SURFACE.sheet;
    m.face(tri, [0, 0, 1], new THREE.Color(0xc9bfa8));
    m.surface = -1;
    m.face(tri, [0, 0, 1], new THREE.Color(0xc9bfa8));
    expect(Array.from(m.geometry().getAttribute('surface').array)).toEqual([...Array(3).fill(SURFACE.sheet), ...Array(3).fill(SURFACE.concrete)]);
  });

  it('has one square picture per surface', () => {
    const jpg = readFileSync('public/textures/surfaces.jpg');
    let i = 2;
    while (jpg[i + 1] < 0xc0 || jpg[i + 1] > 0xc2) i += 2 + jpg.readUInt16BE(i + 2);
    expect([jpg.readUInt16BE(i + 7), jpg.readUInt16BE(i + 5)]).toEqual([SURFACE_PIXELS, SURFACE_PIXELS * SURFACES.length]);
  });
});

describe('roof and bridge details', () => {
  it('puts a parapet and machines on flat roofs, the same each time', () => {
    const [a, b] = [new Mesher(), new Mesher()];
    appendRoofDetails(house(), a);
    appendRoofDetails(house(), b);
    expect(Math.min(...heights(a))).toBeGreaterThanOrEqual(20);
    expect(Math.max(...heights(a))).toBeGreaterThan(20.5);
    expect(a.positions).toEqual(b.positions);
  });

  it('puts chimneys above the ridge of pitched roofs and nothing on sheds', () => {
    const m = new Mesher();
    appendRoofDetails(house({ roof: 'gabled', roofHeight: 5 }), m);
    expect(Math.max(...heights(m))).toBeGreaterThan(20.8);
    const shed = new Mesher();
    appendRoofDetails(house({ kind: 'small', top: 3 }), shed);
    expect(shed.vertexCount).toBe(0);
  });

  it('paints houses without a colour, but keeps colours from the map', () => {
    expect(wallPaint(house({ color: 0x123456 })).getHex()).toBe(0x123456);
    expect(wallPaint(house({ top: 8 })).getHex()).not.toBe(0xe8e0d0);
  });

  it('hangs railings over the deck and girders under it', () => {
    const m = new Mesher();
    appendDeckDetails(m, [0, 10, 0], [60, 10, 0], 12);
    expect(Math.max(...heights(m))).toBeGreaterThan(10.9);
    expect(Math.min(...heights(m))).toBeLessThan(9);
  });

  it('shows fine parts only nearby and not to the mirror camera', () => {
    const m = new Mesher();
    m.box(500, 0, 1, 0, 2, 2, 0, 2, new THREE.Color());
    const mesh = new THREE.Mesh(m.geometry());
    const lod = fineDetail(mesh, 100);
    lod.updateMatrixWorld(true);
    expect(new THREE.Vector3(500, 1, 0).applyMatrix4(mesh.matrixWorld).distanceTo(new THREE.Vector3(500, 1, 0))).toBeLessThan(1e-6);
    const camera = new THREE.PerspectiveCamera();
    expect(mesh.layers.test(camera.layers)).toBe(false);
    camera.layers.enable(FINE_LAYER);
    expect(mesh.layers.test(camera.layers)).toBe(true);
    camera.updateMatrixWorld(true);
    lod.update(camera);
    expect(mesh.visible).toBe(false);
    camera.position.set(460, 0, 0);
    camera.updateMatrixWorld(true);
    lod.update(camera);
    expect(mesh.visible).toBe(true);
  });
});
