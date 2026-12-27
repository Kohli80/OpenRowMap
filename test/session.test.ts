import { describe, expect, it, vi } from 'vitest';
import { MetricsStore } from '../src/rower/rowerSource';
import { SimRowerModel } from '../src/rower/simRower';
import { Session, type SessionSummary } from '../src/session/session';
import type { RowerMetrics } from '../src/rower/types';

/** Session with a manual clock in seconds. */
function setup(routeLength = 13_000) {
  let t = 0;
  const session = new Session({ routeLength, now: () => t * 1000 });
  const store = new MetricsStore();
  return {
    session,
    feed: (m: RowerMetrics) => session.update(store.merge(m)),
    advance: (seconds: number) => (t += seconds),
  };
}

describe('Session distance (4.1)', () => {
  it('starts at 0 m when the monitor already shows distance', () => {
    const { session, feed } = setup();
    feed({ totalDistance: 350, strokeRate: 0, strokeCount: 40 });
    expect(session.distance).toBe(0);
    feed({ totalDistance: 360 });
    expect(session.distance).toBe(10);
  });

  it('continues from the same distance after a monitor reset', () => {
    const { session, feed } = setup();
    feed({ totalDistance: 1000 });
    feed({ totalDistance: 1500 }); // 500 m rowed
    feed({ totalDistance: 0 }); // monitor reset
    expect(session.distance).toBe(500);
    feed({ totalDistance: 20 });
    expect(session.distance).toBe(520);
  });

  it('never goes backwards', () => {
    const { session, feed } = setup();
    feed({ totalDistance: 100 });
    feed({ totalDistance: 180 });
    feed({ totalDistance: 179 });
    expect(session.distance).toBe(80);
  });

  it('ignores updates without a distance', () => {
    const { session, feed } = setup();
    feed({ strokeRate: 20, strokeCount: 1 });
    expect(session.distance).toBe(0);
  });
});

describe('Session timing (4.2)', () => {
  it('stays at 0:00 until the first stroke', () => {
    const { session, feed, advance } = setup();
    feed({ totalDistance: 0, strokeRate: 0, strokeCount: 12 });
    advance(30);
    feed({ totalDistance: 0, strokeRate: 0, strokeCount: 12 });
    expect(session.state).toBe('waiting');
    expect(session.elapsed).toBe(0);
  });

  it('starts the clock with the first stroke', () => {
    const { session, feed, advance } = setup();
    feed({ totalDistance: 0, strokeRate: 0, strokeCount: 12 });
    advance(10);
    feed({ strokeRate: 0, strokeCount: 13 }); // first stroke counted
    expect(session.state).toBe('rowing');
    advance(42);
    expect(session.elapsed).toBe(42);
  });

  it('starts the clock on stroke rate or distance when the rower has no stroke count', () => {
    const a = setup();
    a.feed({ strokeRate: 18 });
    expect(a.session.state).toBe('rowing');

    const b = setup();
    b.feed({ totalDistance: 50 });
    b.feed({ totalDistance: 53 });
    expect(b.session.state).toBe('rowing');
  });

  it('pauses while disconnected and freezes progress', () => {
    const { session, feed, advance } = setup();
    feed({ totalDistance: 0, strokeRate: 24, strokeCount: 0 });
    advance(60);
    feed({ totalDistance: 250 });
    session.setConnected(false);
    advance(120); // away for 2 minutes
    feed({ totalDistance: 900 }); // ignored while disconnected
    expect(session.elapsed).toBe(60);
    expect(session.distance).toBe(250);

    session.setConnected(true);
    advance(10);
    expect(session.elapsed).toBe(70);
  });

  it('continues from the same position after reconnecting, whatever the rower reports', () => {
    const { session, feed } = setup();
    feed({ totalDistance: 0, strokeRate: 24 });
    feed({ totalDistance: 400 });
    session.setConnected(false);
    session.setConnected(true);
    feed({ totalDistance: 650 }); // rower kept counting while we were away
    expect(session.distance).toBe(400);
    feed({ totalDistance: 660 });
    expect(session.distance).toBe(410);

    session.setConnected(false);
    session.setConnected(true);
    feed({ totalDistance: 0 }); // rower was switched off and on
    feed({ totalDistance: 5 });
    expect(session.distance).toBe(415);
  });
});

describe('Session finish (4.2)', () => {
  it('counts strokes on when the machine starts its count again after a reconnect', () => {
    const { session, feed, advance } = setup(10_000);
    feed({ totalDistance: 0, strokeRate: 24, strokeCount: 0 });
    advance(300);
    feed({ totalDistance: 1200, strokeCount: 120 });
    session.setConnected(false);
    advance(60);
    session.setConnected(true);
    feed({ totalDistance: 0, strokeCount: 0 });
    advance(300);
    feed({ totalDistance: 1200, strokeCount: 120 });
    expect(session.distance).toBe(2400);
    expect(session.summary().avgStrokeRate).toBe(24);
  });

  it('finishes at the route length with a summary', () => {
    const { session, feed, advance } = setup(1000);
    const finished: SessionSummary[] = [];
    session.onFinish((s) => finished.push(s));

    feed({ totalDistance: 0, strokeRate: 24, strokeCount: 0 });
    advance(130);
    feed({ totalDistance: 500, strokeRate: 24, strokeCount: 52 });
    advance(130);
    feed({ totalDistance: 1012, strokeRate: 24, strokeCount: 104 });

    expect(session.state).toBe('finished');
    expect(session.distance).toBe(1000); // clamped to the end point
    expect(session.remaining).toBe(0);
    expect(finished).toHaveLength(1);
    expect(finished[0].distance).toBe(1000);
    expect(finished[0].elapsed).toBe(260);
    expect(finished[0].avgPace).toBe(130);
    expect(finished[0].avgStrokeRate).toBe(24);
  });

  it('stops counting time and distance after finishing', () => {
    const { session, feed, advance } = setup(100);
    feed({ totalDistance: 0, strokeRate: 20 });
    advance(30);
    feed({ totalDistance: 120 });
    advance(60);
    feed({ totalDistance: 300 });
    expect(session.elapsed).toBe(30);
    expect(session.distance).toBe(100);
  });

  it('falls back to averaging stroke rate when there is no stroke count', () => {
    const { session, feed, advance } = setup(100);
    feed({ totalDistance: 0, strokeRate: 20 });
    advance(10);
    feed({ totalDistance: 50, strokeRate: 24 });
    advance(10);
    feed({ totalDistance: 100, strokeRate: 22 });
    expect(session.summary().avgStrokeRate).toBe(22);
  });
});

describe('Session that goes on with an earlier ride (save-ride-progress)', () => {
  /** 400 m rowed in 100 s with 40 strokes, then a new session from there. */
  const resumed = (routeLength = 1000) => {
    const first = setup(routeLength);
    first.feed({ totalDistance: 70, strokeRate: 24, strokeCount: 3 });
    first.advance(100);
    first.feed({ totalDistance: 470, strokeCount: 43 });
    let t = 5000;
    const session = new Session({ routeLength, from: first.session.progress(), now: () => t * 1000 });
    const store = new MetricsStore();
    return { session, feed: (m: RowerMetrics) => session.update(store.merge(m)), advance: (s: number) => (t += s) };
  };

  it('waits at the old place until the first stroke, whatever the monitor shows', () => {
    const { session, feed, advance } = resumed();
    advance(60);
    feed({ totalDistance: 0, strokeRate: 0, strokeCount: 0 });
    advance(60);
    expect(session.state).toBe('waiting');
    expect(session.distance).toBe(400);
    expect(session.elapsed).toBe(100);
    feed({ totalDistance: 10, strokeRate: 24, strokeCount: 1 });
    expect(session.state).toBe('rowing');
    expect(session.distance).toBe(410);
  });

  it('sums up both parts at the end', () => {
    const { session, feed, advance } = resumed();
    feed({ totalDistance: 900, strokeRate: 24, strokeCount: 500 });
    advance(150);
    feed({ totalDistance: 1500, strokeCount: 560 });
    expect(session.state).toBe('finished');
    const s = session.summary();
    expect(s.distance).toBe(1000);
    expect(s.elapsed).toBe(250);
    expect(s.avgPace).toBe(125);
    expect(s.avgStrokeRate).toBeCloseTo(24);
  });
});

describe('average power and pulse (show-power-and-pulse)', () => {
  it('counts rests for the power only, and goes on after a saved ride', () => {
    const first = new Session({ routeLength: 1000 });
    first.update({ strokeRate: 24, power: 0, heartRate: 0 });
    expect(first.summary().avgPower).toBeUndefined();
    expect(first.summary().avgHeartRate).toBeUndefined();
    first.update({ strokeRate: 24, power: 200, heartRate: 140 });
    first.update({ strokeRate: 0, power: 0, heartRate: 0 });
    const second = new Session({ routeLength: 1000, from: first.progress() });
    second.update({ strokeRate: 24, power: 160, heartRate: 150 });
    expect(second.summary().avgPower).toBe(120);
    expect(second.summary().avgHeartRate).toBe(145);
  });
});

describe('Session with the simulated rower', () => {
  it('reaches the end of a 2 km route at a plausible average pace', () => {
    let t = 0;
    const session = new Session({ routeLength: 2000, now: () => t * 1000 });
    const store = new MetricsStore();
    const model = new SimRowerModel({ seed: 7, rowSeconds: 0 });
    for (let s = 0; s < 1200 && session.state !== 'finished'; s++) {
      t += 1;
      session.update(store.merge(model.step(1)));
    }
    const summary = session.summary();
    expect(session.state).toBe('finished');
    expect(summary.avgPace!).toBeGreaterThan(115);
    expect(summary.avgPace!).toBeLessThan(145);
    expect(summary.avgStrokeRate!).toBeGreaterThan(21);
    expect(summary.avgStrokeRate!).toBeLessThan(27);
  });
});

describe('Session pause (new-hud-and-menus)', () => {
  /** 100 m and 3 strokes rowed, then paused. */
  function paused(strokeResumes?: boolean) {
    const s = setup();
    s.feed({ totalDistance: 0, strokeCount: 0 });
    s.feed({ totalDistance: 100, strokeCount: 3 });
    s.advance(20);
    s.session.pause(strokeResumes);
    return s;
  }

  it('freezes distance and time, whatever the machine still counts', () => {
    const { session, feed, advance } = paused();
    advance(1);
    feed({ totalDistance: 108 });
    advance(60);
    expect(session.paused).toBe(true);
    expect(session.distance).toBe(100);
    expect(session.elapsed).toBe(20);
  });

  it('goes on with the next stroke', () => {
    const { session, feed, advance } = paused();
    const onResume = vi.fn();
    session.onResume(onResume);
    advance(60);
    feed({ totalDistance: 112, strokeCount: 4 });
    expect(session.paused).toBe(false);
    expect(onResume).toHaveBeenCalledOnce();
    expect(session.distance).toBe(100);
    feed({ totalDistance: 122, strokeCount: 5 });
    advance(5);
    expect(session.distance).toBe(110);
    expect(session.elapsed).toBe(25);
  });

  it('does not take a late report of the last stroke for a new one', () => {
    const { session, feed, advance } = paused();
    advance(0.8);
    feed({ totalDistance: 104, strokeCount: 4 });
    expect(session.paused).toBe(true);
    advance(10);
    feed({ totalDistance: 104, strokeCount: 4 });
    expect(session.paused).toBe(true);
    feed({ totalDistance: 109, strokeCount: 5 });
    expect(session.paused).toBe(false);
  });

  it('waits for the button when strokes do not end it (simulation)', () => {
    const { session, feed, advance } = paused(false);
    advance(30);
    feed({ totalDistance: 200, strokeCount: 12 });
    expect(session.paused).toBe(true);
    session.resume();
    feed({ totalDistance: 210, strokeCount: 13 });
    feed({ totalDistance: 216, strokeCount: 14 });
    expect(session.distance).toBe(106);
  });

  it('keeps the time standing after a new connection until it ends', () => {
    const { session, advance } = paused();
    session.setConnected(false);
    session.setConnected(true);
    advance(30);
    expect(session.elapsed).toBe(20);
    session.resume();
    advance(3);
    expect(session.elapsed).toBe(23);
  });
});
