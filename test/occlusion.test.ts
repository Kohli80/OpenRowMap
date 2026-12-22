import { describe, expect, it } from 'vitest';
import { OCCLUSION_STRENGTH, boxBlur, gridSample, groundLight, occlusionFade } from '../tools/build-route/lib/occlusion';

describe('ground occlusion', () => {
  const size = 41;
  const grid = { minX: 0, minZ: 0, size };
  // A round crown of radius 6 m, 12 m high, in the middle; a 1 m post (not an occluder) at the side.
  const raw = new Float32Array(size * size).map((_, i) => {
    const x = (i % size) - 20;
    const z = Math.floor(i / size) - 20;
    if (Math.hypot(x, z) <= 6) return 12;
    if (x === 15 && z === 0) return 1;
    return Number.NaN;
  });

  it('darkens the ground under a crown, softly towards its edge, and leaves the open ground alone', () => {
    const light = groundLight(raw, grid, () => 0);
    const at = (x: number, z: number) => light[(z + 20) * size + x + 20];
    expect(at(0, 0)).toBeCloseTo(1 - OCCLUSION_STRENGTH, 5);
    // At the crown edge partly covered, a few metres out lighter still, far away open.
    expect(at(6, 0)).toBeGreaterThan(at(0, 0));
    expect(at(6, 0)).toBeLessThan(1);
    expect(at(9, 0)).toBeGreaterThan(at(6, 0));
    expect(at(11, 0)).toBe(1);
    expect(at(15, 0)).toBe(1);
  });

  it('fades out away from the path', () => {
    expect(occlusionFade(0)).toBe(1);
    expect(occlusionFade(950)).toBeCloseTo(0.5, 6);
    expect(occlusionFade(1200)).toBe(0);
    const light = groundLight(raw, grid, () => 2000);
    expect(Math.min(...light)).toBe(1);
  });

  it('box blur keeps a constant field and spreads a spike evenly', () => {
    const flat = boxBlur(new Float32Array(25).fill(3), 5, 1);
    expect([...flat].every((v) => Math.abs(v - 3) < 1e-6)).toBe(true);
    const spike = new Float32Array(25);
    spike[12] = 9;
    const b = boxBlur(spike, 5, 1);
    expect(b[12]).toBeCloseTo(1, 6);
    expect(b[6]).toBeCloseTo(1, 6);
    expect(b[0]).toBe(0);
  });

  it('samples a grid bilinearly', () => {
    const v = new Float32Array([0, 1, 2, 3]);
    expect(gridSample(v, { minX: 10, minZ: 20, size: 2 }, 10.5, 20.5)).toBeCloseTo(1.5, 6);
  });
});
