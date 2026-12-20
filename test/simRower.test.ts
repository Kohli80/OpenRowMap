import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseAppParams } from '../src/appParams';
import { encodeRowerData } from '../src/rower/ftmsEncoder';
import { parseRowerData } from '../src/rower/ftmsParser';
import { MetricsStore } from '../src/rower/rowerSource';
import { SimRowerModel, SimRowerSource } from '../src/rower/simRower';
import type { RowerMetrics } from '../src/rower/types';

describe('encodeRowerData', () => {
  it('round-trips through parseRowerData', () => {
    const m: RowerMetrics = {
      strokeRate: 23.5, strokeCount: 412, avgStrokeRate: 22, totalDistance: 123_456,
      pace: 128, avgPace: 131, power: 175, avgPower: -3, resistanceLevel: 2,
      totalEnergy: 90, energyPerHour: 650, energyPerMinute: 11, heartRate: 140,
      met: 7.5, elapsedTime: 2100, remainingTime: 60,
    };
    expect(parseRowerData(encodeRowerData(m))).toEqual(m);
  });

  it('sets MORE_DATA when stroke fields are absent', () => {
    expect(parseRowerData(encodeRowerData({ totalDistance: 5 }))).toEqual({ totalDistance: 5 });
  });

  it('keeps a missing energy field unavailable', () => {
    expect(parseRowerData(encodeRowerData({ totalEnergy: 10 }))).toEqual({ totalEnergy: 10 });
  });
});

describe('SimRowerModel', () => {
  it('rows at a plausible, steadily increasing pace', () => {
    const model = new SimRowerModel({ seed: 1, rowSeconds: 0 });
    let last = model.step(10); // warm up past the start acceleration
    const start = last.totalDistance!;
    for (let s = 0; s < 300; s++) {
      const m = model.step(1);
      expect(m.totalDistance!).toBeGreaterThanOrEqual(last.totalDistance!);
      expect(m.strokeRate!).toBeGreaterThanOrEqual(21);
      expect(m.strokeRate!).toBeLessThanOrEqual(27);
      expect(m.pace!).toBeGreaterThan(110);
      expect(m.pace!).toBeLessThan(150);
      last = m;
    }
    // 300 s at roughly 2:10/500m is about 1150 m.
    const avgPace = (300 / (last.totalDistance! - start)) * 500;
    expect(avgPace).toBeGreaterThan(115);
    expect(avgPace).toBeLessThan(145);
  });

  it('glides to a stop during a pause and holds the distance', () => {
    const model = new SimRowerModel({ seed: 2, rowSeconds: 60, pauseSeconds: 30 });
    model.step(60); // row
    const paused = model.step(15); // coast and stop
    expect(paused.strokeRate).toBe(0);
    expect(paused.pace).toBe(0);
    expect(paused.power).toBe(0);
    const later = model.step(10);
    expect(later.totalDistance).toBe(paused.totalDistance);
    expect(later.elapsedTime).toBe(paused.elapsedTime);
  });

  it('resumes rowing after the pause', () => {
    const model = new SimRowerModel({ seed: 3, rowSeconds: 60, pauseSeconds: 30 });
    const afterPause = model.step(90).totalDistance!;
    expect(model.step(20).totalDistance!).toBeGreaterThan(afterPause);
  });

  it('is reproducible with the same seed', () => {
    const a = new SimRowerModel({ seed: 42 }).step(120);
    const b = new SimRowerModel({ seed: 42 }).step(120);
    expect(a).toEqual(b);
  });
});

describe('SimRowerSource', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('emits split FTMS notifications that merge into full metrics', async () => {
    vi.useFakeTimers();
    const source = new SimRowerSource({ seed: 5, rowSeconds: 0 });
    const store = new MetricsStore();
    const partials: RowerMetrics[] = [];
    source.onMetrics((p) => {
      partials.push(p);
      store.merge(p);
    });
    await source.connect();
    expect(source.state).toBe('connected');

    vi.advanceTimersByTime(5000);
    expect(partials).toHaveLength(10); // 5 ticks x 2 notifications
    expect(Object.keys(partials[0]).sort()).toEqual(['strokeCount', 'strokeRate']);
    expect(partials[1].totalDistance).toBeDefined();
    expect(store.metrics.totalDistance).toBeGreaterThan(0);
    expect(store.metrics.strokeRate).toBeGreaterThan(0);

    source.disconnect();
    vi.advanceTimersByTime(5000);
    expect(partials).toHaveLength(10);
    expect(source.state).toBe('disconnected');
  });

  it('advances simulated time by the speed multiplier', async () => {
    vi.useFakeTimers();
    const distanceAfter = async (speed: number) => {
      const source = new SimRowerSource({ seed: 9, rowSeconds: 0, speed, split: false });
      let distance = 0;
      source.onMetrics((p) => (distance = p.totalDistance ?? distance));
      await source.connect();
      vi.advanceTimersByTime(10_000);
      source.disconnect();
      return distance;
    };
    const normal = await distanceAfter(1);
    const fast = await distanceAfter(10);
    expect(fast).toBeGreaterThan(normal * 8);
  });

  it('reports state changes', async () => {
    const source = new SimRowerSource();
    const states: string[] = [];
    source.onStateChange((s) => states.push(s));
    await source.connect();
    source.disconnect();
    expect(states).toEqual(['connecting', 'connected', 'disconnected']);
  });
});

describe('parseAppParams', () => {
  it.each([
    ['', { sim: false, speed: 1 }],
    ['?sim=1', { sim: true, speed: 1 }],
    ['?sim=true&speed=10', { sim: true, speed: 10 }],
    ['?sim=0', { sim: false, speed: 1 }],
    ['?sim=1&speed=abc', { sim: true, speed: 1 }],
    ['?sim=1&speed=-3', { sim: true, speed: 1 }],
    ['?sim=1&speed=1000', { sim: true, speed: 100 }],
  ])('%s', (search, expected) => {
    expect(parseAppParams(search)).toMatchObject(expected);
  });

  it('reads the debug view parameters', () => {
    expect(parseAppParams('?at=3500&debug=1')).toEqual({ sim: false, speed: 1, at: 3500, debug: true, quality: undefined, view: undefined });
    expect(parseAppParams('?at=').at).toBeUndefined();
    expect(parseAppParams('?at=-5').at).toBe(0);
  });

  it('reads a fixed debug camera and ignores incomplete ones', () => {
    expect(parseAppParams('?view=-50,30,0,-200,0,40').view).toEqual([-50, 30, 0, -200, 0, 40]);
    expect(parseAppParams('?view=1,2,3').view).toBeUndefined();
    expect(parseAppParams('?view=1,2,3,4,5,x').view).toBeUndefined();
  });

  it('reads a forced quality level and ignores unknown ones (8.1)', () => {
    expect(parseAppParams('?quality=low').quality).toBe('low');
    expect(parseAppParams('?quality=HIGH').quality).toBe('high');
    expect(parseAppParams('?quality=ultra').quality).toBeUndefined();
    expect(parseAppParams('').quality).toBeUndefined();
  });
});
