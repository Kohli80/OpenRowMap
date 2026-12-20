import { describe, expect, it } from 'vitest';
import { RowerFlags as F, parseRowerData, hexToDataView } from '../src/rower/ftmsParser';
import { Emitter, MetricsStore } from '../src/rower/rowerSource';

describe('MetricsStore', () => {
  it('combines split notifications into one set of metrics', () => {
    const store = new MetricsStore();
    // Notification 1: stroke rate 22 spm, stroke count 10 (bit 0 cleared)
    store.merge(parseRowerData(hexToDataView('00 00 2c 0a 00')));
    // Notification 2: MORE_DATA | TOTAL_DISTANCE | INSTANT_PACE -> 250 m, 131 s/500m
    const flags = F.MORE_DATA | F.TOTAL_DISTANCE | F.INSTANT_PACE;
    const merged = store.merge(parseRowerData(hexToDataView(`${flags.toString(16).padStart(2, '0')} 00 fa 00 00 83 00`)));
    expect(merged).toEqual({ strokeRate: 22, strokeCount: 10, totalDistance: 250, pace: 131 });
  });

  it('keeps fields that were never reported unavailable', () => {
    const store = new MetricsStore();
    store.merge({ totalDistance: 100 });
    expect(store.isAvailable('totalDistance')).toBe(true);
    expect(store.isAvailable('power')).toBe(false);
    expect(store.metrics.power).toBeUndefined();
  });

  it('replaces a field with its newer value and keeps the others', () => {
    const store = new MetricsStore();
    store.merge({ strokeRate: 20, totalDistance: 100 });
    expect(store.merge({ totalDistance: 110 })).toEqual({ strokeRate: 20, totalDistance: 110 });
  });

  it('returns snapshots that later merges do not change', () => {
    const store = new MetricsStore();
    const first = store.merge({ totalDistance: 1 });
    store.merge({ totalDistance: 2 });
    expect(first.totalDistance).toBe(1);
  });

  it('forgets everything on reset', () => {
    const store = new MetricsStore();
    store.merge({ pace: 120 });
    store.reset();
    expect(store.metrics).toEqual({});
  });
});

describe('Emitter', () => {
  it('delivers to listeners until they unsubscribe', () => {
    const emitter = new Emitter<number>();
    const seen: number[] = [];
    const off = emitter.on((v) => seen.push(v));
    emitter.emit(1);
    off();
    emitter.emit(2);
    expect(seen).toEqual([1]);
  });
});
