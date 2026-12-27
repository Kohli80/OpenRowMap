import { describe, expect, it } from 'vitest';
import { CURRENT, PUSH_SPEED, PUSH_TAU, RIPPLE_COUNT, RIPPLE_LIFE, RippleField, flowAt, wakeSpeed } from '../src/world/ripples';

describe('river current (R12, 9.3)', () => {
  it('flows downstream, against the route heading, at the current speed', () => {
    // Heading 0: the route (upstream) runs along +z, so the water flows along -z.
    const [x, z] = flowAt(0);
    expect(x).toBeCloseTo(0);
    expect(z).toBeCloseTo(-CURRENT);
    // Heading -90°: upstream is -x (west, as from Linz towards Ottensheim); the water flows east.
    const [ex, ez] = flowAt(-Math.PI / 2);
    expect(ex).toBeCloseTo(CURRENT);
    expect(ez).toBeCloseTo(0);
  });

  it('gives no wake at rest and adds the current once the boat moves', () => {
    expect(wakeSpeed(0)).toBe(0);
    expect(wakeSpeed(4)).toBeCloseTo(4 + CURRENT);
    // Rowed the other way round, the boat goes with the current.
    expect(wakeSpeed(4, true)).toBeCloseTo(4 - CURRENT);
    expect(wakeSpeed(0.1, true)).toBeGreaterThanOrEqual(0);
  });
});

describe('splash and puddle sources (R12, 9.5)', () => {
  const source = (start: number, push = 0) => ({
    kind: 'finish' as const,
    x: 0,
    z: 0,
    start,
    strength: 1,
    shaftX: 1,
    shaftZ: 0,
    pushX: 0,
    pushZ: -push,
  });

  it('drifts with the current', () => {
    const f = new RippleField();
    f.add(source(0));
    for (let t = 1 / 60; t <= 2 + 1e-9; t += 1 / 60) f.update(t, 1 / 60, 0.8, 0);
    const [s] = f.live(2);
    expect(s.x).toBeCloseTo(1.6, 2);
    expect(s.z).toBeCloseTo(0, 6);
  });

  it('carries the thrown-back water a little further, fading', () => {
    const f = new RippleField();
    f.add(source(0, PUSH_SPEED));
    for (let t = 1 / 120; t <= 5 + 1e-9; t += 1 / 120) f.update(t, 1 / 120, 0, 0);
    const [s] = f.live(5);
    const expected = PUSH_SPEED * PUSH_TAU * (1 - Math.exp(-5 / PUSH_TAU));
    expect(-s.z).toBeCloseTo(expected, 2);
    expect(-s.z).toBeLessThan(PUSH_SPEED * PUSH_TAU);
  });

  it('keeps at most RIPPLE_COUNT sources and drops those older than RIPPLE_LIFE', () => {
    const f = new RippleField();
    for (let i = 0; i < RIPPLE_COUNT + 4; i++) f.add(source(i * 0.05));
    expect(f.live(3).length).toBe(RIPPLE_COUNT);
    expect(f.live(RIPPLE_LIFE + 2.2).length).toBe(0);
    const seeds = new Set(f.live(3).map((s) => s.seed));
    expect(seeds.size).toBe(RIPPLE_COUNT);
  });
});
