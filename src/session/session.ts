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
  /** Average watts and beats per minute, undefined if the rower reports none. */
  avgPower?: number;
  avgHeartRate?: number;
}

/** What a ride has got to, to go on from later. */
export interface Progress {
  /** Metres along the route. */
  distance: number;
  /** Seconds of session time. */
  elapsed: number;
  strokes: number;
  strokeRateSum: number;
  strokeRateSamples: number;
  /** Missing in rides saved before power and pulse were shown. */
  powerSum?: number;
  powerSamples?: number;
  heartRateSum?: number;
  heartRateSamples?: number;
}

export interface SessionOptions {
  /** Length of the route in metres; reaching it finishes the session. */
  routeLength: number;
  /** An earlier ride on this route to go on with. */
  from?: Progress;
  /** Clock in milliseconds. Defaults to performance.now. */
  now?: () => number;
}

/** Strokes this soon after pausing still belong to the rowing before, ms. */
const PAUSE_SETTLES = 1500;

/**
 * One rowing session along a route.
 *
 * Progress comes from the rower's total distance, measured from the value at
 * session start. It never goes backwards: when the reported total drops
 * (monitor reset) or after a reconnect, the offset is moved so progress
 * continues from where it was. Session time starts with the first stroke and
 * pauses while the rower is disconnected. It can also be paused by hand; the
 * next stroke then goes on with it.
 */
export class Session {
  private readonly routeLength: number;
  private readonly now: () => number;
  private readonly finishListeners = new Set<(summary: SessionSummary) => void>();
  private readonly resumeListeners = new Set<() => void>();

  private _state: SessionState = 'waiting';
  private _distance = 0;
  private connected = true;
  /** Clock value since when the session is paused by hand, if it is, and whether a stroke ends that. */
  private pausedSince: number | undefined;
  private strokeResumes = true;
  /** Where the session began: 0, or what an earlier ride had got to. */
  private startDistance = 0;
  private startStrokes = 0;

  /** Reported total that corresponds to the start of the route. */
  private base: number | undefined;
  private lastTotal: number | undefined;
  private rebaseOnNextSample = false;

  /** Strokes of this session, and the count reported last; undefined until there is one to go on from. */
  private strokes = 0;
  private lastStrokeCount: number | undefined;
  private strokeRateSum = 0;
  private strokeRateSamples = 0;
  private powerSum = 0;
  private powerSamples = 0;
  private heartRateSum = 0;
  private heartRateSamples = 0;

  /** Accumulated time of finished running periods, ms. */
  private elapsedMs = 0;
  /** Clock value when the current running period started, if running. */
  private runningSince: number | undefined;

  constructor(options: SessionOptions) {
    this.routeLength = options.routeLength;
    this.now = options.now ?? (() => performance.now());
    if (options.from) {
      const { distance, elapsed, strokes, strokeRateSum, strokeRateSamples } = options.from;
      this._distance = this.startDistance = Math.min(distance, this.routeLength);
      this.elapsedMs = elapsed * 1000;
      this.strokes = this.startStrokes = strokes;
      this.strokeRateSum = strokeRateSum;
      this.strokeRateSamples = strokeRateSamples;
      const { powerSum = 0, powerSamples = 0, heartRateSum = 0, heartRateSamples = 0 } = options.from;
      Object.assign(this, { powerSum, powerSamples, heartRateSum, heartRateSamples });
    }
  }

  get state(): SessionState {
    return this._state;
  }

  /** Metres along the route, 0 .. routeLength. */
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
    if (this.pausedSince !== undefined && !this.endsPause(m)) return;

    if (m.strokeCount !== undefined) {
      // Like the distance, the count may start again at 0.
      if (this.lastStrokeCount !== undefined) this.strokes += Math.max(0, m.strokeCount - this.lastStrokeCount);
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
    // Rests count for the power as they do for the pace, but not before the machine has shown any.
    if (this._state === 'rowing' && m.power !== undefined && (m.power > 0 || this.powerSamples > 0)) {
      this.powerSum += m.power;
      this.powerSamples++;
    }
    if (this._state === 'rowing' && m.heartRate !== undefined && m.heartRate > 0) {
      this.heartRateSum += m.heartRate;
      this.heartRateSamples++;
    }

    if (this._distance >= this.routeLength) this.finish();
  }

  get paused(): boolean {
    return this.pausedSince !== undefined;
  }

  /** Freezes progress and time until `resume`, or until the next stroke if `strokeResumes`. */
  pause(strokeResumes = true): void {
    if (this.paused || this._state === 'finished') return;
    this.stopClock();
    this.pausedSince = this.now();
    this.strokeResumes = strokeResumes;
    // What the machine counts meanwhile, for example while its flywheel runs out, is not rowed.
    this.rebaseOnNextSample = true;
  }

  resume(): void {
    if (!this.paused) return;
    this.pausedSince = undefined;
    if (this._state === 'rowing' && this.connected) this.startClock();
    for (const listener of this.resumeListeners) listener();
  }

  /** Called when a pause ends, by hand or by a stroke. */
  onResume(listener: () => void): () => void {
    this.resumeListeners.add(listener);
    return () => this.resumeListeners.delete(listener);
  }

  /** Tell the session whether the rower is connected. Disconnects freeze progress and time. */
  setConnected(connected: boolean): void {
    if (connected === this.connected) return;
    this.connected = connected;
    if (!connected) {
      this.stopClock();
      // The rower may keep counting (or reset) while we are away: re-anchor on the next sample.
      this.rebaseOnNextSample = true;
      this.lastStrokeCount = undefined;
    } else if (this._state === 'rowing' && !this.paused) {
      this.startClock();
    }
  }

  onFinish(listener: (summary: SessionSummary) => void): () => void {
    this.finishListeners.add(listener);
    return () => this.finishListeners.delete(listener);
  }

  progress(): Progress {
    const { strokes, strokeRateSum, strokeRateSamples, powerSum, powerSamples, heartRateSum, heartRateSamples } = this;
    return { distance: this._distance, elapsed: this.elapsed, strokes, strokeRateSum, strokeRateSamples, powerSum, powerSamples, heartRateSum, heartRateSamples };
  }

  summary(): SessionSummary {
    const elapsed = this.elapsed;
    let avgStrokeRate: number | undefined;
    if (this.strokes > 0 && elapsed > 0) avgStrokeRate = this.strokes / (elapsed / 60);
    else if (this.strokeRateSamples > 0) avgStrokeRate = this.strokeRateSum / this.strokeRateSamples;
    return {
      distance: this._distance,
      elapsed,
      avgPace: this._distance > 0 && elapsed > 0 ? (elapsed / this._distance) * 500 : undefined,
      avgStrokeRate,
      avgPower: this.powerSamples > 0 ? this.powerSum / this.powerSamples : undefined,
      avgHeartRate: this.heartRateSamples > 0 ? this.heartRateSum / this.heartRateSamples : undefined,
    };
  }

  /** During a pause: takes note of the strokes and ends it with a new one. */
  private endsPause({ strokeCount }: Readonly<RowerMetrics>): boolean {
    if (strokeCount === undefined) return false;
    const pulled = this.lastStrokeCount !== undefined && strokeCount > this.lastStrokeCount;
    if (pulled && this.strokeResumes && this.now() - this.pausedSince! >= PAUSE_SETTLES) {
      this.resume();
      return true;
    }
    this.lastStrokeCount = strokeCount;
    return false;
  }

  private updateDistance(total: number): void {
    const dropped = this.lastTotal !== undefined && total < this.lastTotal;
    if (this.base === undefined) {
      this.base = total - this._distance;
    } else if (dropped || this.rebaseOnNextSample) {
      this.base = total - this._distance;
    }
    this.rebaseOnNextSample = false;
    this.lastTotal = total;
    this._distance = Math.min(this.routeLength, Math.max(this._distance, total - this.base));
  }

  private hasStarted(m: Readonly<RowerMetrics>): boolean {
    return (
      this._distance > this.startDistance ||
      (m.strokeRate !== undefined && m.strokeRate > 0) ||
      this.strokes > this.startStrokes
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
