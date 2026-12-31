import { describe, expect, it } from 'vitest';
import { RAISE_AFTER_MS, RESOLUTION_STEPS, ResolutionController } from '../src/world/resolutionController';

/** Runs frames for `ms`; the frame rate may depend on the resolution. Returns the end time. */
function run(c: ResolutionController, start: number, ms: number, fps: (scale: number) => number): number {
  let t = start;
  while (t < start + ms) {
    t += 1000 / fps(c.scale);
    c.frame(t);
  }
  return t;
}
const LOWEST = RESOLUTION_STEPS[0];

describe('ResolutionController', () => {
  it('stays at full resolution at a good frame rate', () => {
    const changes: number[] = [];
    const c = new ResolutionController(0, (s) => changes.push(s));
    run(c, 0, 60_000, () => 60);
    expect(changes).toEqual([]);
    expect(c.exhausted).toBe(false);
  });

  it('goes down only as far as needed', () => {
    const c = new ResolutionController(0);
    run(c, 0, 9000, (s) => (s > 0.85 ? 38 : 58));
    expect(c.scale).toBe(0.8);
    expect(c.exhausted).toBe(false);
  });

  it('is exhausted at the lowest step when pixels help but not enough', () => {
    const c = new ResolutionController(0);
    run(c, 0, 20_000, (s) => 20 / (s * s));
    expect(c.scale).toBe(LOWEST);
    expect(c.exhausted).toBe(true);
  });

  it('returns to full resolution when fewer pixels gain nothing', () => {
    const c = new ResolutionController(0);
    run(c, 0, 20_000, () => 25);
    expect(c.scale).toBe(1);
    expect(c.exhausted).toBe(true);
  });

  it('goes up again after a heavy stretch', () => {
    const c = new ResolutionController(0);
    let t = run(c, 0, 4000, () => 60);
    t = run(c, t, 8000, (s) => (s > 0.75 ? 30 : 50));
    expect(c.scale).toBe(LOWEST);
    run(c, t, 60_000, () => 60);
    expect(c.scale).toBe(1);
  });

  it('is back at full resolution within 15 seconds, also far below the best frame rate seen', () => {
    const c = new ResolutionController(0);
    let t = run(c, 0, 6000, () => 120);
    t = run(c, t, 8000, (s) => (s > 0.75 ? 30 : 50));
    expect(c.scale).toBe(LOWEST);
    run(c, t, 15_000, (s) => 55 / (s * s));
    expect(c.scale).toBe(1);
  });

  it('does not wait long again once a step up has held', () => {
    const c = new ResolutionController(0);
    // Many tries in vain, then room for good, then another heavy stretch.
    let t = run(c, 0, 120_000, (s) => (s > 0.95 ? 36 : 60));
    t = run(c, t, 110_000, () => 60);
    expect(c.scale).toBe(1);
    t = run(c, t, 8000, (s) => (s > 0.75 ? 30 : 60));
    // It may be trying the next step at this moment.
    expect(c.scale).toBeLessThanOrEqual(0.8);
    run(c, t, 15_000, () => 60);
    expect(c.scale).toBe(1);
  });

  it('leaves 41 frames per second alone', () => {
    const c = new ResolutionController(0);
    run(c, 0, 30_000, () => 41);
    expect(c.scale).toBe(1);
  });

  it('tries a step that is too much less and less often', () => {
    const changes: number[] = [];
    const c = new ResolutionController(0, (s) => changes.push(s));
    run(c, 0, 300_000, (s) => (s > 0.95 ? 36 : 60));
    // Without the growing wait there would be about 60 tries in 5 minutes.
    expect(changes.filter((s) => s === 1).length).toBeLessThanOrEqual(7);
    expect(c.scale).toBe(0.9);
  });

  it('ignores the pause of a hidden page', () => {
    const c = new ResolutionController(0);
    const t = run(c, 0, 6000, () => 60) + 60_000;
    c.reset(t);
    run(c, t, RAISE_AFTER_MS, () => 60);
    expect(c.scale).toBe(1);
  });
});
