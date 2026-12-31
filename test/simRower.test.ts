import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseAppParams } from '../src/appParams';
import { encodeRowerData } from '../src/rower/ftmsEncoder';
import { parseRowerData } from '../src/rower/ftmsParser';
import { MetricsStore } from '../src/rower/rowerSource';
import { SIM_SPEED_STEPS, SimRowerModel, SimRowerSource, stepSimSpeed } from '../src/rower/simRower';
import { ScaledClock } from '../src/session/scaledClock';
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

  it('has a pulse that climbs while rowing and falls in a pause', () => {
    const model = new SimRowerModel({ seed: 4, rowSeconds: 240, pauseSeconds: 60 });
    const start = model.step(1).heartRate!;
    const rowing = model.step(239).heartRate!;
    const rested = model.step(55).heartRate!;
    expect(start).toBeLessThan(80);
    expect(rowing).toBeGreaterThan(120);
    expect(rowing).toBeLessThan(175);
    expect(rested).toBeLessThan(rowing - 25);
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
    expect(parseAppParams('?at=3500&debug=1')).toEqual({ route: undefined, sim: false, speed: 1, at: 3500, debug: true, quality: undefined, light: undefined, view: undefined });
    expect(parseAppParams('?at=').at).toBeUndefined();
    expect(parseAppParams('?reverse=1').reverse).toBe(true);
    expect(parseAppParams('?reverse=0').reverse).toBe(false);
    expect(parseAppParams('').reverse).toBeUndefined();
    expect(parseAppParams('?at=-5').at).toBe(0);
  });

  it('reads a fixed debug camera and ignores incomplete ones', () => {
    expect(parseAppParams('?view=-50,30,0,-200,0,40').view).toEqual([-50, 30, 0, -200, 0, 40]);
    expect(parseAppParams('?view=1,2,3').view).toBeUndefined();
    expect(parseAppParams('?view=1,2,3,4,5,x').view).toBeUndefined();
  });

  it('reads a forced quality level and ignores unknown ones (8.1)', () => {
    expect(parseAppParams('?quality=low').quality).toBe('low');
    expect(parseAppParams('?light=Evening').light).toBe('evening');
    expect(parseAppParams('?light=night').light).toBe('night');
    expect(parseAppParams('?light=dusk').light).toBeUndefined();
    expect(parseAppParams('?quality=HIGH').quality).toBe('high');
    expect(parseAppParams('?quality=ultra').quality).toBeUndefined();
    expect(parseAppParams('').quality).toBeUndefined();
  });
});

describe('simulation speed from the keyboard (add-keyboard-controls 1.1, 1.2)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('steps through 1, 2, 5, 10, 20, 50, 100 and stays at the ends', () => {
    const up: number[] = [];
    let s = 1;
    for (let i = 0; i < 7; i++) up.push((s = stepSimSpeed(s, 1)));
    expect(up).toEqual([2, 5, 10, 20, 50, 100, 100]);
    expect(stepSimSpeed(1, -1)).toBe(1);
    expect(stepSimSpeed(100, -1)).toBe(50);
    expect([...SIM_SPEED_STEPS]).toEqual([1, 2, 5, 10, 20, 50, 100]);
  });

  it('moves from a start value between steps to the next step in the pressed direction', () => {
    expect(stepSimSpeed(3, -1)).toBe(2);
    expect(stepSimSpeed(3, 1)).toBe(5);
    expect(stepSimSpeed(0.5, 1)).toBe(1);
  });

  it('applies a new speed from the next tick on', async () => {
    vi.useFakeTimers();
    const slow = new SimRowerSource({ seed: 1, rowSeconds: 0, split: false });
    const fast = new SimRowerSource({ seed: 1, rowSeconds: 0, split: false, speed: 10 });
    let a = 0;
    let b = 0;
    slow.onMetrics((m) => (a = m.elapsedTime ?? 0));
    fast.onMetrics((m) => (b = m.elapsedTime ?? 0));
    await slow.connect();
    await fast.connect();
    vi.advanceTimersByTime(3000);
    slow.setSpeed(10);
    expect(slow.speed).toBe(10);
    vi.advanceTimersByTime(3000);
    // 3 s at 1x + 3 s at 10x = 33 simulated seconds (a reference at 10x throughout: 60 s).
    expect(a).toBeGreaterThanOrEqual(32);
    expect(a).toBeLessThanOrEqual(33);
    expect(b).toBeGreaterThanOrEqual(59);
    slow.setSpeed(500);
    expect(slow.speed).toBe(100);
    slow.disconnect();
    fast.disconnect();
  });

  it('keeps the scaled session clock continuous when the scale changes', () => {
    const clock = new ScaledClock(1, 1000);
    expect(clock.now(61_000)).toBe(61_000);
    clock.setScale(10, 61_000);
    expect(clock.now(61_000)).toBe(61_000);
    expect(clock.now(62_000)).toBe(71_000);
    clock.setScale(2, 62_000);
    expect(clock.now(63_000)).toBe(73_000);
    expect(clock.scale).toBe(2);
  });
});