import type { RowerMetrics } from '../rower/types';

export type SessionState = 'waiting' | 'rowing' | 'finished';

export interface SessionSummary {
  /** Metres rowed in this session (equals the route length when finished). */
  distance: number;
  /** Seconds of session time (from the first stroke, excluding disconnects). */
  elapsed: number;
  /** Average pace in seconds per 500 m, undefined if no distance. */
  avgPace: number | undefined;
  /** Average strokes per minute, undefined if the rower reports no strokes. */
  avgStrokeRate: number | undefined;
}

export interface SessionOptions {
  /** Length of the route in metres; reaching it finishes the session. */
  routeLength: number;
  /** Clock in milliseconds. Defaults to performance.now. */
  now?: () => number;
}

/**
 * One rowing session along a route.
 *
 * Progress comes from the rower's total distance, measured from the value at
 * session start. It never goes backwards: when the reported total drops
 * (monitor reset) or after a reconnect, the offset is moved so progress
 * continues from where it was. Session time starts with the first stroke and
 * pauses while the rower is disconnected.
 */
export class Session {
  private readonly routeLength: number;
  private readonly now: () => number;
  private readonly finishListeners = new Set<(summary: SessionSummary) => void>();

  private _state: SessionState = 'waiting';
  private _distance = 0;
  private connected = true;

  /** Reported total that corresponds to session distance 0. */
  private base: number | undefined;
  private lastTotal: number | undefined;
  private rebaseOnNextSample = false;

  private startStrokeCount: number | undefined;
  private lastStrokeCount: number | undefined;
  private strokeRateSum = 0;
  private strokeRateSamples = 0;

  /** Accumulated time of finished running periods, ms. */
  private elapsedMs = 0;
  /** Clock value when the current running period started, if running. */
  private runningSince: number | undefined;

  constructor(options: SessionOptions) {
    this.routeLength = options.routeLength;
    this.now = options.now ?? (() => performance.now());
  }

  get state(): SessionState {
    return this._state;
  }

  /** Metres rowed in this session, 0 .. routeLength. */
  get distance(): number {
    return this._distance;
  }

  get remaining(): number {
    return this.routeLength - this._distance;
  }

  /** Session time in seconds. */
  get elapsed(): number {
    const running = this.runningSince !== undefined ? this.now() - this.runningSince : 0;
    return (this.elapsedMs + running) / 1000;
  }

  /** Feed the current (merged) metrics after every notification. */
  update(m: Readonly<RowerMetrics>): void {
    if (this._state === 'finished' || !this.connected) return;

    if (m.strokeCount !== undefined) {
      this.startStrokeCount ??= m.strokeCount;
      this.lastStrokeCount = m.strokeCount;
    }

    if (m.totalDistance !== undefined) this.updateDistance(m.totalDistance);

    if (this._state === 'waiting' && this.hasStarted(m)) {
      this._state = 'rowing';
      this.startClock();
    }

    if (this._state === 'rowing' && m.strokeRate !== undefined && m.strokeRate > 0) {
      this.strokeRateSum += m.strokeRate;
      this.strokeRateSamples++;
    }

    if (this._distance >= this.routeLength) this.finish();
  }

  /** Tell the session whether the rower is connected. Disconnects freeze progress and time. */
  setConnected(connected: boolean): void {
    if (connected === this.connected) return;
    this.connected = connected;
    if (!connected) {
      this.stopClock();
      // The rower may keep counting (or reset) while we are away: re-anchor on the next sample.
      this.rebaseOnNextSample = true;
    } else if (this._state === 'rowing') {
      this.startClock();
    }
  }

  onFinish(listener: (summary: SessionSummary) => void): () => void {
    this.finishListeners.add(listener);
    return () => this.finishListeners.delete(listener);
  }

  summary(): SessionSummary {
    const elapsed = this.elapsed;
    const strokes =
      this.startStrokeCount !== undefined && this.lastStrokeCount !== undefined
        ? this.lastStrokeCount - this.startStrokeCount
        : undefined;
    let avgStrokeRate: number | undefined;
    if (strokes !== undefined && strokes > 0 && elapsed > 0) avgStrokeRate = strokes / (elapsed / 60);
    else if (this.strokeRateSamples > 0) avgStrokeRate = this.strokeRateSum / this.strokeRateSamples;
    return {
      distance: this._distance,
      elapsed,
      avgPace: this._distance > 0 && elapsed > 0 ? (elapsed / this._distance) * 500 : undefined,
      avgStrokeRate,
    };
  }

  private updateDistance(total: number): void {
    const dropped = this.lastTotal !== undefined && total < this.lastTotal;
    if (this.base === undefined) {
      this.base = total;
    } else if (dropped || this.rebaseOnNextSample) {
      this.base = total - this._distance;
    }
    this.rebaseOnNextSample = false;
    this.lastTotal = total;
    this._distance = Math.min(this.routeLength, Math.max(this._distance, total - this.base));
  }

  private hasStarted(m: Readonly<RowerMetrics>): boolean {
    return (
      this._distance > 0 ||
      (m.strokeRate !== undefined && m.strokeRate > 0) ||
      (m.strokeCount !== undefined && this.startStrokeCount !== undefined && m.strokeCount > this.startStrokeCount)
    );
  }

  private finish(): void {
    this.stopClock();
    this._state = 'finished';
    const summary = this.summary();
    for (const listener of this.finishListeners) listener(summary);
  }

  private startClock(): void {
    this.runningSince ??= this.now();
  }

  private stopClock(): void {
    if (this.runningSince === undefined) return;
    this.elapsedMs += this.now() - this.runningSince;
    this.runningSince = undefined;
  }
}
