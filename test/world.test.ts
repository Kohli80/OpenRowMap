import { describe, expect, it } from 'vitest';
import { DistanceSmoother } from '../src/world/distanceSmoother';
import { StrokeAnimator } from '../src/world/strokeAnimator';

describe('DistanceSmoother (6.4)', () => {
  /** Rower reporting `speed` m/s once per second, rendered at 60 fps. */
  function run(readings: number[], frameMs = 1000 / 60) {
    const s = new DistanceSmoother();
    const frames: Array<{ t: number; value: number; lastReported: number }> = [];
    let lastReported = 0;
    for (let i = 0; i < readings.length; i++) {
      s.push(readings[i], i * 1000);
      lastReported = readings[i];
      for (let t = i * 1000; t < (i + 1) * 1000; t += frameMs) frames.push({ t, value: s.valueAt(t), lastReported });
    }
    return frames;
  }

  const steady = Array.from({ length: 30 }, (_, i) => i * 4); // 4 m/s

  it('never decreases', () => {
    const frames = run(steady);
    for (let i = 1; i < frames.length; i++) expect(frames[i].value).toBeGreaterThanOrEqual(frames[i - 1].value);
  });

  it('never exceeds the last reported distance', () => {
    for (const f of run(steady)) expect(f.value).toBeLessThanOrEqual(f.lastReported + 1e-9);
  });

  it('glides instead of stepping once per second', () => {
    const frames = run(steady).filter((f) => f.t >= 5000 && f.t < 10000);
    // Steady rowing: the boat moves a little every frame, never more than ~2x the average step.
    const steps = frames.slice(1).map((f, i) => f.value - frames[i].value);
    const avg = steps.reduce((a, b) => a + b, 0) / steps.length;
    expect(Math.min(...steps)).toBeGreaterThan(0);
    expect(Math.max(...steps)).toBeLessThan(avg * 2.5);
  });

  it('comes to rest exactly at the last reading when rowing stops', () => {
    const readings = [...steady.slice(0, 10), ...Array(10).fill(36)];
    const frames = run(readings);
    expect(frames.at(-1)!.value).toBe(36);
    expect(Math.max(...frames.map((f) => f.value))).toBe(36);
  });

  it('ignores a reading lower than what is shown', () => {
    const s = new DistanceSmoother();
    s.push(100, 0);
    s.push(100, 1000);
    s.push(90, 2000);
    expect(s.valueAt(3000)).toBe(100);
  });

  it('adapts to faster update rates (sim speed, other rowers)', () => {
    const s = new DistanceSmoother();
    for (let i = 0; i < 20; i++) s.push(i, i * 250);
    // With 250 ms updates the glide takes ~250 ms, so 250 ms after the last push it has arrived.
    expect(s.valueAt(19 * 250 + 260)).toBeCloseTo(19, 1);
  });
});

describe('StrokeAnimator (6.3)', () => {
  it('completes 24 oar cycles per minute at 24 spm', () => {
    const a = new StrokeAnimator();
    for (let t = 0; t < 60 * 60; t++) a.update(1 / 60, 24);
    expect(a.completedStrokes).toBe(24);
  });

  it('holds the oars still and rests them when strokes stop', () => {
    const a = new StrokeAnimator();
    for (let t = 0; t < 120; t++) a.update(1 / 60, 24);
    for (let t = 0; t < 300; t++) a.update(1 / 60, 0);
    const resting = a.pose;
    expect(a.isResting).toBe(true);
    for (let t = 0; t < 60; t++) a.update(1 / 60, 0);
    expect(a.pose).toEqual(resting);
  });

  it('puts the blades in the water during the drive and lifts them on the recovery', () => {
    const a = new StrokeAnimator();
    for (let t = 0; t < 240; t++) a.update(1 / 60, 20); // settle into rowing
    const lifts: number[] = [];
    for (let t = 0; t < 180; t++) {
      a.update(1 / 60, 20);
      lifts.push(a.pose.lift);
    }
    expect(Math.min(...lifts)).toBeLessThan(0.01);
    expect(Math.max(...lifts)).toBeGreaterThan(0.2);
  });
});
