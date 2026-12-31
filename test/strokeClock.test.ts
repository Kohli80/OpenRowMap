import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseAppParams } from '../src/appParams';
import { ConnectionLog } from '../src/rower/connectionLog';
import { hexToDataView, parseRowerData } from '../src/rower/ftmsParser';
import { SimRowerModel } from '../src/rower/simRower';
import { StrokeClock } from '../src/rower/strokeClock';
import { StrokeAnimator } from '../src/world/strokeAnimator';

/** Even random numbers and a bell curve, the same in every run. */
function chance(seed: number) {
  let a = seed;
  const even = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { even, bell: () => Math.sqrt(-2 * Math.log(1 - even())) * Math.cos(2 * Math.PI * even()) };
}

interface Ride {
  /** Ms between messages. */
  gap: number;
  /** Share by which strokes differ in length. */
  vary: number;
  lost?: number;
  /** Each message comes twice. */
  twice?: boolean;
  shift?: number;
}

/** Rows at 24 strokes per minute and compares the catches in the picture with the true ones, ms, from the 6th stroke on. */
function errors({ gap, vary, lost = 0, twice = false, shift = 0 }: Ride, rides = 12, strokes = 50): number[] {
  const out: number[] = [];
  for (let r = 0; r < rides; r++) {
    const { even, bell } = chance(r * 97 + 5);
    const pulls: number[] = [];
    let t = 1500 + even() * 2000;
    for (let i = 0; i < strokes; i++) {
      pulls.push(t);
      t += 2500 * (1 + vary * Math.max(-2.5, Math.min(2.5, bell())));
    }
    const clock = new StrokeClock(shift);
    const animator = new StrokeAnimator();
    const catches: number[] = [];
    let next = even() * gap;
    for (let now = 0; now < pulls[strokes - 1]; now += 1000 / 60) {
      if (now >= next) {
        const strokeCount = pulls.filter((p) => p + shift <= now).length;
        if (even() >= lost) for (let k = 0; k < (twice ? 2 : 1); k++) clock.push({ strokeCount, strokeRate: strokeCount ? 24 : 0 }, now);
        next += gap * (1 + 0.04 * bell());
      }
      const beat = clock.at(now);
      if (animator.update(1 / 60, beat?.rate ?? 0, 4, beat?.cycles).catch) catches.push(now);
    }
    for (const p of pulls.slice(5, -1)) out.push(Math.min(...catches.map((c) => Math.abs(c - p))));
  }
  return out.sort((a, b) => a - b);
}
const share = (sorted: number[], s: number) => sorted[Math.floor(sorted.length * s)];

describe('strokes in time with the rower (add-sounds, D0)', () => {
  it.each([
    [{ gap: 100, vary: 0.02 }, 120, 220],
    [{ gap: 100, vary: 0.05 }, 170, 380],
    [{ gap: 1000, vary: 0.02 }, 170, 380],
    [{ gap: 1000, vary: 0.05 }, 200, 500],
    [{ gap: 2000, vary: 0.05 }, 280, 650],
    [{ gap: 1000, vary: 0.05, lost: 0.1 }, 230, 600],
    [{ gap: 1000, vary: 0.05, twice: true }, 200, 500],
    [{ gap: 500, vary: 0.05, shift: 700 }, 200, 500],
  ])('%o: half of the catches within %i ms, nine of ten within %i ms', (ride, half, most) => {
    const e = errors(ride);
    expect(share(e, 0.5)).toBeLessThan(half);
    expect(share(e, 0.9)).toBeLessThan(most);
  });

  it('knows nothing before the first stroke is counted, nor from a machine that never counts', () => {
    const clock = new StrokeClock();
    for (let t = 0; t < 20_000; t += 1000) clock.push({ strokeCount: 0, strokeRate: 24 }, t);
    expect(clock.at(20_000)).toBeUndefined();
    const other = new StrokeClock();
    other.push({ strokeRate: 24 }, 0);
    expect(other.at(1000)).toBeUndefined();
  });

  it('comes to rest when no more strokes are counted, even if the rate goes on, and wakes with the next', () => {
    const clock = new StrokeClock();
    for (let t = 0; t <= 20_000; t += 500) clock.push({ strokeCount: Math.floor(t / 2500), strokeRate: 24 }, t);
    expect(clock.at(20_500)!.rate).toBeCloseTo(24, 0);
    for (let t = 20_500; t <= 26_000; t += 500) clock.push({ strokeCount: 8, strokeRate: 24 }, t);
    expect(clock.at(26_000)!.rate).toBe(0);
    clock.push({ strokeCount: 9, strokeRate: 24 }, 60_000);
    expect(clock.at(60_100)!.rate).toBeGreaterThan(20);
    expect(clock.at(60_100)!.cycles % 1).toBeLessThan(0.3);
  });

  it('goes on after the machine began to count anew', () => {
    const clock = new StrokeClock();
    for (let t = 0; t <= 10_000; t += 500) clock.push({ strokeCount: 100 + Math.floor(t / 2500), strokeRate: 24 }, t);
    for (let t = 10_500; t <= 20_000; t += 500) clock.push({ strokeCount: Math.floor((t - 10_500) / 2500), strokeRate: 24 }, t);
    expect(clock.at(20_100)!.rate).toBeCloseTo(24, 0);
  });

  it('stays calm in a fast simulation, with 40 strokes between two messages', () => {
    const clock = new StrokeClock();
    for (let i = 0; i < 30; i++) clock.push({ strokeCount: i * 40, strokeRate: 24 }, i * 100_000);
    const beat = clock.at(2_950_000)!;
    expect(beat.rate).toBeGreaterThan(22);
    expect(beat.rate).toBeLessThan(26);
  });

  it('follows the strokes of the simulated rower', () => {
    const model = new SimRowerModel({ seed: 3, rowSeconds: 0 });
    const clock = new StrokeClock();
    const off: number[] = [];
    let shown = 0;
    for (let s = 0; s < 120; s += 0.05) {
      const m = model.step(0.05);
      if (Math.round(s * 20) % 20 === 0) clock.push(m, s * 1000);
      const now = Math.floor(clock.at(s * 1000)?.cycles ?? 0);
      if (s > 20 && now !== shown) off.push(Math.min(Math.abs(s - model.lastCatch!), Math.abs(2.5 - (s - model.lastCatch!))));
      shown = now;
    }
    expect(share(off.sort((a, b) => a - b), 0.5)).toBeLessThan(0.25);
  });

  it('moves the oars at most a fifth faster or slower, never backwards, once per stroke', () => {
    const a = new StrokeAnimator();
    let catches = 0;
    let finishes = 0;
    let before = 0;
    const phase = () => (a as unknown as { cycles: number }).cycles;
    for (let i = 0; i < 60 * 60; i++) {
      // The rower is a little faster than told and leaps half a stroke after 30 s.
      const t = i / 60;
      const e = a.update(1 / 60, 24, 4, t * 0.41 + (t > 30 ? 0.45 : 0));
      const step = phase() - before;
      if (i > 60) {
        expect(step).toBeGreaterThanOrEqual((0.4 / 60) * 0.799);
        expect(step).toBeLessThanOrEqual((0.4 / 60) * 1.201);
      }
      before = phase();
      if (e.catch) catches++;
      if (e.finish) finishes++;
    }
    expect(catches).toBeGreaterThanOrEqual(23);
    expect(catches).toBeLessThanOrEqual(26);
    expect(Math.abs(catches - finishes)).toBeLessThanOrEqual(1);
  });
});

describe('recording of a machine', () => {
  it('keeps every packet of the last minutes with its time, for the copied text', () => {
    let now = 0;
    const log = new ConnectionLog(() => now);
    log.begin('Versuch');
    for (let i = 0; i < 1000; i++) {
      now = i * 500;
      log.record(`2ad1 ${i}`);
    }
    const lines = log.toText().split('--- Alle Pakete der letzten Minuten ---\n')[1].split('\n');
    expect(lines.at(-1)).toBe('499.500 2ad1 999');
    expect(lines.length).toBeGreaterThan(290);
    expect(lines.length).toBeLessThan(420);
  });

  it('takes the shift from the address', () => {
    expect(parseAppParams('?stroke=300').stroke).toBe(300);
    expect(parseAppParams('?stroke=-250').stroke).toBe(-250);
    expect(parseAppParams('?stroke=99999').stroke).toBe(3000);
    for (const q of ['', '?stroke=', '?stroke=x']) expect(parseAppParams(q).stroke).toBeUndefined();
  });

  // Lines as "Kopieren" gives them with ?debug=1: seconds, characteristic, bytes (task 1.1).
  const FILE = 'test/fixtures/mr380-strokes.txt';
  it.skipIf(!existsSync(FILE))('gives an even stroke from the recorded packets', () => {
    const clock = new StrokeClock();
    let rowed = 0;
    for (const line of readFileSync(FILE, 'utf8').split('\n')) {
      const [, at, hex] = /^(\d+\.\d+) 2ad1 (.+?)\s*$/i.exec(line) ?? [];
      if (!hex) continue;
      clock.push(parseRowerData(hexToDataView(hex)), Number(at) * 1000);
      if ((clock.at(Number(at) * 1000)?.rate ?? 0) > 0) rowed++;
    }
    expect(rowed).toBeGreaterThan(20);
  });
});
