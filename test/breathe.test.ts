import { describe, expect, it, vi } from 'vitest';
import { atOnce, inPieces, type Steps } from '../src/breathe';

/** `n` steps of `ms` milliseconds each; notes when it runs. */
function* work(n: number, ms: number, log: string[] = [], during = () => {}): Steps<number> {
  for (let i = 0; i < n; i++) {
    const until = performance.now() + ms;
    while (performance.now() < until);
    during();
    log.push('work');
    yield;
  }
  return n;
}

describe('long work in pieces', () => {
  it('gives the same result either way', async () => {
    expect(atOnce(work(5, 0))).toBe(5);
    expect(await inPieces(work(5, 0))).toBe(5);
  });

  it('lets others run in between, but not after every small step', async () => {
    const log: string[] = [];
    const taps = setInterval(() => log.push('tap'), 1);
    await inPieces(work(60, 5, log));
    clearInterval(taps);
    const pauses = log.filter((x, i) => x === 'tap' && log[i - 1] === 'work').length;
    expect(pauses).toBeGreaterThan(2);
    expect(pauses).toBeLessThan(15);
  });

  it('waits while the page is being left, and goes on if the user stays after all', async () => {
    vi.useFakeTimers();
    vi.resetModules();
    const { inPieces: pieces, stopWork } = await import('../src/breathe');
    const log: string[] = [];
    const done = vi.fn();
    // One long step, so that the work wants a pause at once.
    void pieces(work(3, 0, log, () => vi.advanceTimersByTime(50))).then(done);
    stopWork();
    await vi.advanceTimersByTimeAsync(5000);
    expect(done).not.toHaveBeenCalled();
    expect(log).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(8000);
    expect(done).toHaveBeenCalledWith(3);
    vi.useRealTimers();
  });
});
