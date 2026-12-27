// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearRide, loadRide, saveRide, type SavedRide } from '../src/session/savedRide';

const ride = (more: Partial<SavedRide> = {}): SavedRide => ({ kind: 'ble', distance: 4200, elapsed: 1160, strokes: 460, strokeRateSum: 0, strokeRateSamples: 0, ...more });

describe('saved ride (save-ride-progress)', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('keeps one ride per route', () => {
    saveRide('a', ride());
    saveRide('b', ride({ distance: 900 }));
    expect(loadRide('a')).toEqual(ride());
    expect(loadRide('b')!.distance).toBe(900);
    clearRide('a', 'ble');
    expect(loadRide('a')).toBeUndefined();
    expect(loadRide('b')).toBeDefined();
  });

  it('keeps power and pulse, and reads rides saved without them', () => {
    const full = ride({ powerSum: 900, powerSamples: 6, heartRateSum: 840, heartRateSamples: 6 });
    saveRide('a', full);
    expect(loadRide('a')).toEqual(full);
    localStorage.setItem('openrowmap.ride.a', JSON.stringify({ ...ride(), powerSum: 'x', powerSamples: 3 }));
    expect(loadRide('a')).toEqual(ride());
  });

  it('does not bother with the first metres', () => {
    saveRide('a', ride());
    saveRide('a', ride({ distance: 20 }));
    expect(loadRide('a')!.distance).toBe(4200);
  });

  it('protects what was rowed on a machine from the simulation, not the other way round', () => {
    saveRide('a', ride({ kind: 'sim', distance: 500 }));
    expect(loadRide('a')!.distance).toBe(500);
    saveRide('a', ride());
    saveRide('a', ride({ kind: 'sim', distance: 9000 }));
    clearRide('a', 'sim');
    expect(loadRide('a')).toEqual(ride());
  });

  it('ignores what it cannot read', () => {
    for (const bad of ['', '{', 'null', '[]', '{"kind":"ble"}', JSON.stringify(ride({ distance: -5 })), JSON.stringify({ ...ride(), elapsed: 'x' })]) {
      localStorage.setItem('openrowmap.ride.a', bad);
      expect(loadRide('a')).toBeUndefined();
    }
  });

  it('works without storage', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } });
    expect(() => saveRide('a', ride())).not.toThrow();
    expect(() => clearRide('a', 'ble')).not.toThrow();
    expect(loadRide('a')).toBeUndefined();
    vi.unstubAllGlobals();
  });
});
