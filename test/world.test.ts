import { describe, expect, it } from 'vitest';
import { DistanceSmoother } from '../src/world/distanceSmoother';
import { bladePositions } from '../src/world/boat';
import { CATCH, FINISH, MAX_DRIVE, MIN_DRIVE, StrokeAnimator, driveFraction } from '../src/world/strokeAnimator';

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

describe('blade entry and exit (9.1)', () => {
  it('fires one catch and one finish per stroke while rowing', () => {
    const a = new StrokeAnimator();
    let catches = 0;
    let finishes = 0;
    const times: Array<{ t: number; kind: string }> = [];
    for (let t = 0; t < 60; t += 1 / 60) {
      const e = a.update(1 / 60, 24, 4);
      if (e.catch) (catches++, times.push({ t, kind: 'catch' }));
      if (e.finish) (finishes++, times.push({ t, kind: 'finish' }));
    }
    // 24 strokes in 60 s; the first may be lost while the oars ease in from rest.
    expect(catches).toBeGreaterThanOrEqual(22);
    expect(catches).toBeLessThanOrEqual(24);
    expect(Math.abs(catches - finishes)).toBeLessThanOrEqual(1);
    // A finish follows each catch after the drive, whose length follows the boat speed (R12).
    const firstCatch = times.find((x) => x.kind === 'catch')!;
    const nextFinish = times.find((x) => x.kind === 'finish' && x.t > firstCatch.t)!;
    expect(nextFinish.t - firstCatch.t).toBeCloseTo(driveFraction(4, 24) * 2.5, 1);
  });

  it('fires nothing while resting', () => {
    const a = new StrokeAnimator();
    for (let t = 0; t < 10; t += 1 / 60) {
      const e = a.update(1 / 60, 0);
      expect(e.catch || e.finish).toBe(false);
    }
  });

  it('puts the blades about 2.6 m to each side of the boat, ahead at the catch', () => {
    // Boat at the origin, heading 0 (bow along +z).
    const [left, right] = bladePositions(CATCH, 0, 0, 0);
    expect(left[0]).toBeCloseTo(-right[0]);
    expect(Math.hypot(...right)).toBeGreaterThan(2.3);
    expect(Math.hypot(...right)).toBeLessThan(2.8);
    expect(right[1]).toBeGreaterThan(1); // towards the bow at the catch
    expect(bladePositions(FINISH, 0, 0, 0)[1][1]).toBeLessThan(0); // towards the stern at the finish
  });

  it('turns with the boat', () => {
    // Heading +90°: the bow points along +x, so the right blade (+x in the boat frame) moves to -z.
    const [, right] = bladePositions(0, 100, 50, Math.PI / 2);
    expect(right[0]).toBeCloseTo(100);
    expect(right[1]).toBeLessThan(50 - 2);
  });
});

describe('blades hold in the water (R12, 9.4)', () => {
  /** Rows for `seconds` with the boat moving along +z through still water at `speed`; returns each blade's water z from catch to finish. */
  function drives(speed: number, rate: number, seconds: number) {
    const a = new StrokeAnimator();
    let z = 0;
    let start: number | undefined;
    const moves: number[] = [];
    for (let t = 0; t < seconds; t += 1 / 120) {
      z += speed / 120;
      const e = a.update(1 / 120, rate, speed);
      const bladeZ = bladePositions(a.pose.sweep, 0, z, 0)[1][1];
      if (e.catch) start = bladeZ;
      if (e.finish && start !== undefined) {
        moves.push(bladeZ - start);
        start = undefined;
      }
    }
    return moves;
  }

  it('moves each blade less than 0.6 m through the water during the drive, towards the stern', () => {
    const moves = drives(4.65, 24, 30);
    expect(moves.length).toBeGreaterThan(8);
    for (const m of moves.slice(1)) {
      expect(m).toBeLessThan(0);
      expect(m).toBeGreaterThan(-0.6);
    }
  });

  it('lets the blades sweep back through the water when the boat is slow', () => {
    const moves = drives(0.5, 20, 30);
    for (const m of moves.slice(1)) expect(m).toBeLessThan(-1);
  });

  it('keeps the drive within 18-50 % of the stroke cycle', () => {
    expect(driveFraction(0, 24)).toBe(MAX_DRIVE);
    expect(driveFraction(100, 24)).toBe(MIN_DRIVE);
    const f = driveFraction(4.65, 24);
    expect(f).toBeGreaterThan(MIN_DRIVE);
    expect(f).toBeLessThan(MAX_DRIVE);
  });
});