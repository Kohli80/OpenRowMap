import { describe, expect, it } from 'vitest';
import { StrokeAnimator } from '../src/world/strokeAnimator';

const DT = 1 / 60;

/** Rows at a steady `speed` and records each frame. */
function row(speed: number, rate: number, seconds: number, a = new StrokeAnimator(), distance = 0) {
  const frames = [];
  let before = distance + a.hull.surge;
  for (let t = 0; t < seconds; t += DT) {
    distance += speed * DT;
    a.update(DT, rate, speed);
    const at = distance + a.hull.surge;
    frames.push({ t, speed: (at - before) / DT, behind: a.hull.surge, pulling: a.pose.lift < 0.001, sweep: a.pose.sweep, pitch: a.hull.pitch, heave: a.hull.heave });
    before = at;
  }
  return { a, distance, frames };
}

const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;

describe('boat within a stroke', () => {
  it('gets faster while the blades pull and slower while they are carried back', () => {
    const { frames } = row(4.5, 22, 40);
    const late = frames.filter((f) => f.t > 15);
    let gained = 0;
    let lost = 0;
    late.forEach((f, i) => {
      const next = late[i + 1];
      if (!next || next.pulling !== f.pulling) return;
      if (f.pulling) gained += next.speed - f.speed;
      else lost += next.speed - f.speed;
    });
    expect(gained).toBeGreaterThan(0);
    expect(lost).toBeLessThan(0);
    // Slightly: between a tenth and a quarter of the speed, and the mean stays what the rower reports.
    const speeds = late.map((f) => f.speed);
    const change = Math.max(...speeds) - Math.min(...speeds);
    expect(change / 4.5).toBeGreaterThan(0.1);
    expect(change / 4.5).toBeLessThan(0.27);
    expect(mean(speeds)).toBeCloseTo(4.5, 1);
  });

  it('never moves backwards or ahead of the distance rowed, through start, new pace and stop', () => {
    let r = row(0.4, 18, 4);
    const all = [...r.frames];
    for (const [speed, rate, seconds] of [[2, 18, 5], [4.5, 22, 9], [5.6, 34, 7.3], [3.5, 17, 8.1], [0, 0, 6]]) {
      r = row(speed, rate, seconds, r.a, r.distance);
      all.push(...r.frames);
    }
    for (const f of all) {
      expect(f.speed).toBeGreaterThan(-0.02);
      expect(f.behind).toBeLessThanOrEqual(1e-9);
      expect(f.behind).toBeGreaterThan(-0.8);
    }
    // At rest it lies exactly at the distance rowed, level and still.
    expect(r.a.hull.surge).toBeCloseTo(0, 6);
    expect(r.a.hull.pitch).toBeCloseTo(0, 4);
    expect(r.a.hull.heave).toBeCloseTo(0, 4);
  });

  it('rocks gently: bow up near the catch, down near the finish, lifted by the pull', () => {
    const late = row(4.5, 22, 40).frames.filter((f) => f.t > 15);
    const at = (lo: number, hi: number) => mean(late.filter((f) => f.sweep > lo && f.sweep < hi).map((f) => f.pitch));
    expect(at(-1.05, -0.85)).toBeGreaterThan(0.003);
    expect(at(0.4, 0.65)).toBeLessThan(-0.003);
    // Up to about 7 cm at the bow, 4.1 m from the middle.
    for (const f of late) expect(Math.abs(f.pitch) * 4.1).toBeLessThan(0.075);
    expect(Math.max(...late.map((f) => f.heave))).toBeGreaterThan(0.01);
    expect(Math.max(...late.map((f) => Math.abs(f.heave)))).toBeLessThan(0.035);
  });

  it('does not slide back when the rower goes on after a pause', () => {
    // Stops at different places in the stroke; the distance grows again 1 s after the first stroke.
    for (let stop = 0; stop < 2.7; stop += 0.3) {
      const { a } = row(4.6, 22, 20 + stop);
      row(0, 0, 15, a);
      let distance = 0;
      let speed = 0;
      let before = a.hull.surge;
      let back = 0;
      for (let t = 0; t < 8; t += DT) {
        const raw = t > 1 ? 4.6 : 0;
        distance += raw * DT;
        a.update(DT, 22, speed);
        speed += (raw - speed) * DT * 2;
        const at = distance + a.hull.surge;
        back += Math.max(0, before - at);
        before = at;
      }
      expect(back).toBeLessThan(0.01);
    }
  });

  it('stays calm with very long steps (simulation at 100 times the speed)', () => {
    const a = new StrokeAnimator();
    for (let i = 0; i < 500; i++) {
      a.update(1.7, 24, 8.8);
      expect(Math.abs(a.hull.surge)).toBeLessThan(1e-9);
      expect(Math.abs(a.hull.pitch)).toBeLessThan(0.05);
      expect(Math.abs(a.hull.heave)).toBeLessThan(0.08);
    }
  });
});
