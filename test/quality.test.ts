import { describe, expect, it } from 'vitest';
import { QUALITY_SETTINGS } from '../src/world/quality';
import { QualityController, WINDOW_MS } from '../src/world/qualityController';

/** Feeds frames at `fps` for `ms` milliseconds starting at `start`; returns the end time. */
function run(c: QualityController, start: number, fps: number, ms: number): number {
  let t = start;
  const step = 1000 / fps;
  while (t < start + ms) {
    t += step;
    c.frame(t);
  }
  return t;
}

describe('quality levels (8.1)', () => {
  it('cuts cost from high to low', () => {
    const { low, basic, medium, high } = QUALITY_SETTINGS;
    // A smaller mirror image on the tablet; it goes before trees and pictures do.
    expect(medium.reflection!.scale).toBeLessThan(high.reflection!.scale);
    expect(basic).toEqual({ ...medium, reflection: null });
    expect(low.reflection).toBeNull();
    expect(low.detailTextures).toBeLessThan(medium.detailTextures);
    expect(medium.detailTextures).toBeLessThan(high.detailTextures);
    expect(low.treeRange).toBe(400); // spec: trees within at least 400 m at the lowest level
    expect(low.maxPixelRatio).toBeLessThan(high.maxPixelRatio);
  });
});

describe('QualityController (8.1)', () => {
  it('keeps the level while the frame rate is at least 30 fps', () => {
    const changes: string[] = [];
    const c = new QualityController('high', false, 0, (l) => changes.push(l));
    run(c, 0, 45, 60_000);
    expect(c.level).toBe('high');
    expect(changes).toEqual([]);
  });

  it('drops one level after 5 seconds below 30 fps', () => {
    const changes: string[] = [];
    const c = new QualityController('high', false, 0, (l) => changes.push(l));
    // 3 s settle time after start, then one 5 s window at 20 fps.
    const t = run(c, 0, 20, 3000 + WINDOW_MS + 500);
    expect(changes).toEqual(['medium']);
    // Still too slow: after the next settle time and window it drops again, then stops at low.
    run(c, t, 20, 60_000);
    expect(changes).toEqual(['medium', 'basic', 'low']);
    expect(c.level).toBe('low');
  });

  it('does not drop for a short stall', () => {
    const c = new QualityController('high', false, 0);
    let t = run(c, 0, 60, 6000);
    t = run(c, t, 5, 1000); // one slow second, e.g. a texture upload
    run(c, t, 60, 20_000);
    expect(c.level).toBe('high');
  });

  it('never raises the level during a session', () => {
    const c = new QualityController('medium', false, 0);
    const t = run(c, 0, 15, 30_000);
    expect(c.level).toBe('low');
    run(c, t, 120, 60_000);
    expect(c.level).toBe('low');
  });

  it('never changes a forced level', () => {
    const changes: string[] = [];
    const c = new QualityController('high', true, 0, (l) => changes.push(l));
    run(c, 0, 10, 60_000);
    expect(c.level).toBe('high');
    expect(changes).toEqual([]);
  });

  it('starts measuring again after the page was hidden', () => {
    const c = new QualityController('high', false, 0);
    let t = run(c, 0, 60, 6000);
    // Hidden for a minute: no frames. Without a reset the gap would count as 1 frame in 60 s.
    t += 60_000;
    c.reset(t);
    run(c, t, 60, 20_000);
    expect(c.level).toBe('high');
  });
});
