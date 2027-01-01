// @vitest-environment happy-dom
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Pose } from '../src/route/route';
import { attachCameraControls } from '../src/world/cameraControls';
import { ChaseCamera } from '../src/world/chaseCamera';

const pose = { x: 100, y: 250, z: 50, heading: 0, dirX: 0, dirZ: 1 } as unknown as Pose;
const settle = (c: ChaseCamera) => {
  for (let i = 0; i < 200; i++) c.update(pose, 0.05);
  return c.camera.position;
};

describe('camera the user can move', () => {
  it('starts behind and above the boat and returns there', () => {
    const c = new ChaseCamera(new THREE.PerspectiveCamera());
    const usual = settle(c).clone();
    expect(usual.toArray()).toEqual([expect.closeTo(100, 5), expect.closeTo(255, 5), expect.closeTo(36, 5)]);
    c.orbit(2, 0.5);
    c.zoom(2);
    expect(settle(c).distanceTo(usual)).toBeGreaterThan(10);
    c.reset();
    expect(settle(c).distanceTo(usual)).toBeLessThan(1e-3);
  });

  it('can look to one side as its usual view and returns there', () => {
    // The boat heads south, so its left is east: the camera stands west of it, behind.
    const c = new ChaseCamera(new THREE.PerspectiveCamera(), undefined, 0.4);
    const usual = settle(c).clone();
    expect(usual.x).toBeLessThan(96);
    expect(usual.z).toBeLessThan(40);
    expect(c.camera.getWorldDirection(new THREE.Vector3()).x).toBeGreaterThan(0.3);
    c.orbit(-2, 0);
    settle(c);
    c.reset();
    expect(settle(c).distanceTo(usual)).toBeLessThan(1e-3);
  });

  it('stays out of the water and the ground, near the boat, and never tips over', () => {
    const c = new ChaseCamera(new THREE.PerspectiveCamera(), (x) => (x > 110 ? 270 : 240));
    c.orbit(0, -10);
    expect(settle(c).y).toBeGreaterThanOrEqual(250.7 - 1e-6);
    c.orbit(-Math.PI / 2, 0);
    c.zoom(100);
    const p = settle(c);
    expect(p.x).toBeGreaterThan(110);
    expect(p.y).toBeGreaterThanOrEqual(270.7 - 1e-6);
    expect(Math.abs(p.x - 100)).toBeLessThanOrEqual(70);
    c.orbit(0, 10);
    expect(settle(c).y).toBeLessThan(250 + 70);
  });

  const setup = () => {
    const canvas = document.createElement('canvas');
    const camera = { orbit: vi.fn(), zoom: vi.fn(), reset: vi.fn() };
    const onDoubleTap = vi.fn();
    attachCameraControls(canvas, camera, onDoubleTap);
    let time = 1000;
    const fire = (type: string, id: number, x: number, y: number, after = 20) => {
      const e = new Event(type) as Event & Record<string, unknown>;
      Object.assign(e, { pointerId: id, clientX: x, clientY: y, button: 0, pointerType: 'touch' });
      Object.defineProperty(e, 'timeStamp', { value: (time += after) });
      canvas.dispatchEvent(e);
    };
    return { canvas, camera, fire, onDoubleTap };
  };

  it('turns with one finger, zooms with two', () => {
    const { camera, fire } = setup();
    fire('pointermove', 1, 50, 0);
    expect(camera.orbit).not.toHaveBeenCalled();
    fire('pointerdown', 1, 0, 0);
    fire('pointermove', 1, 100, 0);
    expect(camera.orbit.mock.calls[0][0]).toBeGreaterThan(0);
    fire('pointerdown', 2, 200, 0);
    fire('pointermove', 2, 300, 0);
    expect(camera.zoom).toHaveBeenLastCalledWith(0.5);
    fire('pointerup', 2, 300, 0);
    fire('pointerup', 1, 100, 0);
    expect(camera.reset).not.toHaveBeenCalled();
  });

  it('goes back on a double tap, not on two drags or slow taps, and tells the app', () => {
    const { camera, fire, onDoubleTap } = setup();
    const tap = (x: number, after: number) => {
      fire('pointerdown', 1, x, 0, after);
      fire('pointerup', 1, x, 0);
    };
    tap(0, 0);
    tap(0, 1000);
    expect(camera.reset).not.toHaveBeenCalled();
    tap(5, 100);
    expect(camera.reset).toHaveBeenCalledTimes(1);
    for (const _ of [0, 1]) {
      fire('pointerdown', 1, 0, 0);
      fire('pointermove', 1, 60, 0);
      fire('pointerup', 1, 60, 0);
    }
    expect(camera.reset).toHaveBeenCalledTimes(1);
    expect(onDoubleTap).toHaveBeenCalledTimes(1);
  });

  it('zooms with the wheel and keeps the page still', () => {
    const { canvas, camera } = setup();
    const e = new Event('wheel', { cancelable: true });
    Object.assign(e, { deltaY: 100, deltaMode: 0 });
    canvas.dispatchEvent(e);
    expect(camera.zoom.mock.calls[0][0]).toBeGreaterThan(1);
    expect(e.defaultPrevented).toBe(true);
  });
});
