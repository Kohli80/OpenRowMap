const MIN_INTERVAL = 100;
const MAX_INTERVAL = 2500;

/**
 * Turns ~1 Hz distance updates into smooth per-frame motion (design D5).
 *
 * Each new reading starts a glide from the currently displayed distance to the
 * new reading, spread over one typical update interval. The display therefore
 * runs about one update behind the rower, but never jumps, never goes
 * backwards and never passes the last reported distance. When readings stop
 * changing, the boat comes to rest exactly at the last one.
 */
export class DistanceSmoother {
  private from = 0;
  private to = 0;
  private startedAt = 0;
  private lastPushAt: number | undefined;
  private interval = 1000;

  /** Feed a new distance reading (metres) received at `now` (ms). */
  push(distance: number, now: number): void {
    // Some rowers repeat the distance in every message; only a new one starts a glide.
    if (distance <= this.to) return;
    if (this.lastPushAt !== undefined) {
      const gap = Math.min(MAX_INTERVAL, Math.max(MIN_INTERVAL, now - this.lastPushAt));
      this.interval = this.interval * 0.7 + gap * 0.3;
    }
    this.lastPushAt = now;
    this.from = this.valueAt(now);
    this.to = Math.max(this.from, distance);
    this.startedAt = now;
  }

  /** Jump straight to a distance, e.g. when a new session starts. */
  reset(distance: number, now: number): void {
    this.from = this.to = distance;
    this.startedAt = now;
    this.lastPushAt = undefined;
  }

  /** Distance to display at `now` (ms). */
  valueAt(now: number): number {
    const t = Math.min(1, Math.max(0, (now - this.startedAt) / this.interval));
    return this.from + (this.to - this.from) * t;
  }
}
