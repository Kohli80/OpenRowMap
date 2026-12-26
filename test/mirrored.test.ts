import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FINE_LAYER } from '../src/world/fineDetail';
import { looksFlat, MirroredBuildings } from '../src/world/mirrored';
import { mirroredObjects } from '../src/world/warmUp';

const building = (x: number, height: number) => new THREE.Mesh(new THREE.BoxGeometry(20, height, 20).translate(x, height / 2, 0), new THREE.MeshBasicMaterial());

describe('buildings in the mirror image', () => {
  it('judges by height above the water and distance to the nearest edge', () => {
    const box = new THREE.Box3(new THREE.Vector3(400, 0, -10), new THREE.Vector3(420, 30, 10));
    expect(looksFlat(box, 0, 0, 10, 0.04)).toBe(false);
    expect(looksFlat(box, 0, 0, 10, 0.06)).toBe(true);
    // Straight ahead of the camera or above it, nothing is flat; and with 0 nothing is left out at all.
    expect(looksFlat(box, 410, 0, 10, 0.06)).toBe(false);
    expect(looksFlat(box, -1e5, 0, 10, 0)).toBe(false);
  });

  it('keeps the walls below a roof that stays', () => {
    const walls = building(1000, 20);
    const roofs = building(1000, 80);
    walls.userData.tile = roofs.userData.tile = '0_0';
    const mirrored = new MirroredBuildings([new THREE.Group().add(walls, roofs)]);
    mirrored.hide(0, 0, 0, 0.05);
    expect([walls.visible, roofs.visible]).toEqual([true, true]);
    mirrored.hide(-2000, 0, 0, 0.05);
    expect([walls.visible, roofs.visible]).toEqual([false, false]);
  });

  it('compiles shaders only for what the mirror image can show', () => {
    const [bank, water, small] = [building(0, 5), building(0, 1), building(0, 1)];
    small.layers.set(FINE_LAYER);
    const scene = new THREE.Scene().add(new THREE.Group().add(bank), water, small);
    expect(mirroredObjects(scene, water).children).toEqual([bank]);
    expect(bank.parent!.parent).toBe(scene);
  });

  it('hides low ones far away and shows exactly those again', () => {
    const near = building(100, 20);
    const far = building(1000, 20);
    const tower = building(1000, 200);
    const off = building(1000, 20);
    off.visible = false;
    const group = new THREE.Group().add(near, far, tower, off);
    const mirrored = new MirroredBuildings([group]);
    mirrored.hide(0, 0, 0, 0.05);
    expect([near, far, tower, off].map((m) => m.visible)).toEqual([true, false, true, false]);
    mirrored.restore();
    expect([near, far, tower, off].map((m) => m.visible)).toEqual([true, true, true, false]);
  });
});
