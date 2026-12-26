import type { RowerMetrics } from './types';

/** Concept2's relation of power and speed: P = 2.8 · v³. */
const POWER_FACTOR = 2.8;
/** Slower than this is a boat at rest; machines send all kinds of huge values then. */
const SLOWEST_PACE = 1800;
/** Rowing for this long before a value that stays 0 is filled in; some monitors begin late. */
const WAIT_MS = 6000;
/** The same when the machine has never sent the field; packets may carry the fields in turns. */
const WAIT_WITHOUT_FIELD_MS = 1500;
/** Metres rowed while waiting are caught up with this much extra speed, so the boat does not leap. */
const CATCH_UP = 0.5;
/** Worked out distances are passed on no faster than this; packets in quick turns make the boat jerk. */
const ESTIMATE_EVERY_MS = 400;
/** Without packets for longer than this, nothing is known about the time between. */
const MAX_GAP_MS = 3000;
/** Pace from distance: measured over this time, because machines count in whole metres. */
const PACE_WINDOW_MS = 6000;

/**
 * Fills in what a machine does not send: the distance from pace or power, the pace from power or
 * distance. What the machine does send is always used as it is. A distance counts as sent once it
 * has grown, a pace once it was above zero, because some machines have these fields but leave them 0.
 */
export class MetricsCompleter {
  private last: number | undefined;
  /** Milliseconds of rowing without a distance or a pace from the machine. */
  private rowedWithoutDistance = 0;
  private rowedWithoutPace = 0;
  private hasDistance = false;
  private hasPace = false;
  private firstDistance: number | undefined;
  private pace = 0;
  private power = 0;
  private strokeRate: number | undefined;
  /** The machine has shown a stroke rate above zero, so its zero means rest. */
  private knowsStrokeRate = false;
  /** Pace and stroke count it began with; a change proves that somebody rows. */
  private firstPace: number | undefined;
  private paceMoved = false;
  private strokes: number | undefined;
  private strokesMoved = false;
  private strokeOffset = 0;
  /** Metres rowed while waiting for the machine's own distance. */
  private pending = 0;
  private estimating = false;
  private estimatedAt = -Infinity;
  /** Last distance passed on, and what is added to the machine's own to join it. */
  private distance: number | undefined;
  private offset = 0;
  private joinNext = false;
  private joinStrokes = false;
  private readonly track: Array<{ at: number; distance: number }> = [];

  /** True while the distance is worked out instead of measured. */
  get estimatesDistance(): boolean {
    return this.estimating;
  }

  /** The next distance comes from another counter; go on from the last one without a jump. */
  changeCounter(): void {
    this.joinNext = true;
    this.hasDistance = false;
    this.firstDistance = undefined;
    this.hasPace = false;
    this.strokeRate = undefined;
    this.knowsStrokeRate = false;
    this.firstPace = undefined;
    this.paceMoved = false;
    this.strokesMoved = false;
    this.joinStrokes = true;
    this.track.length = 0;
  }

  complete(partial: RowerMetrics, now: number): RowerMetrics {
    const m: RowerMetrics = { ...partial };
    const dt = Math.min(MAX_GAP_MS, now - (this.last ?? now));
    this.last = now;
    if (m.power !== undefined) this.power = m.power;
    if (m.strokeRate !== undefined) {
      this.strokeRate = m.strokeRate;
      if (m.strokeRate > 0) this.knowsStrokeRate = true;
    }
    if (m.strokeCount !== undefined) {
      if (this.joinStrokes) this.strokeOffset = (this.strokes ?? m.strokeCount) - m.strokeCount;
      else if (this.strokes !== undefined && m.strokeCount + this.strokeOffset > this.strokes) this.strokesMoved = true;
      this.joinStrokes = false;
      m.strokeCount += this.strokeOffset;
      this.strokes = m.strokeCount;
    }
    if (m.pace !== undefined) {
      this.pace = m.pace > 0 && m.pace <= SLOWEST_PACE ? m.pace : 0;
      if (this.pace > 0) {
        this.hasPace = true;
        this.firstPace ??= this.pace;
        if (this.pace !== this.firstPace) this.paceMoved = true;
      }
      m.pace = this.pace;
    }
    if (m.totalDistance !== undefined) this.ownDistance(m.totalDistance, now, dt);

    const speed = this.speed();
    let starts = false;
    if (this.distance === undefined && speed > 0) {
      // Progress is measured from the first distance, so there must be one before the first metre.
      starts = true;
      this.distance = 0;
      this.joinNext = true;
    }
    if (!this.hasDistance) {
      const metres = (speed * dt) / 1000;
      if (speed > 0) this.rowedWithoutDistance += dt;
      if (this.estimating) {
        const late = Math.min(this.pending, metres * CATCH_UP);
        this.pending -= late;
        this.distance! += metres + late;
      } else {
        this.pending += metres;
        this.estimating = this.rowedWithoutDistance >= (this.firstDistance === undefined ? WAIT_WITHOUT_FIELD_MS : WAIT_MS);
      }
    }
    if (this.estimating) {
      delete m.totalDistance;
      if (now - this.estimatedAt >= ESTIMATE_EVERY_MS) {
        this.estimatedAt = now;
        m.totalDistance = this.distance;
      }
    } else if (m.totalDistance !== undefined || starts) {
      m.totalDistance = this.distance;
    }

    if (!this.hasPace) {
      if (speed > 0) this.rowedWithoutPace += dt;
      if (this.rowedWithoutPace >= (partial.pace === undefined ? WAIT_WITHOUT_FIELD_MS : WAIT_MS)) {
        m.pace = speed > 0 ? 500 / speed : 0;
        if (m.pace > SLOWEST_PACE) m.pace = 0;
      }
    }
    return m;
  }

  private ownDistance(value: number, now: number, dt: number): void {
    if (this.firstDistance === undefined || value < this.firstDistance) {
      // First reading, or the monitor went back to 0: count from here, and nothing is missing yet.
      this.firstDistance = value;
      if (!this.estimating) {
        this.pending = 0;
        this.rowedWithoutDistance = 0;
      }
    }
    if (!this.hasDistance && value > this.firstDistance) {
      // Metres worked out before stay; the machine's count goes on from there.
      if (this.estimating) {
        this.distance! += (this.speed() * dt) / 1000;
        this.joinNext = true;
      }
      this.estimating = false;
      this.hasDistance = true;
    }
    if (this.estimating) return;
    if (this.joinNext) this.offset = (this.distance ?? value) - value;
    this.joinNext = false;
    this.distance = value + this.offset;
    const newest = this.track.at(-1);
    if (newest && value < newest.distance) this.track.length = 0; // counter set back
    this.track.push({ at: now, distance: value });
    while (this.track.length > 2 && now - this.track[1].at >= PACE_WINDOW_MS) this.track.shift();
  }

  /** Metres per second, from the best value there is. */
  private speed(): number {
    if (!this.hasDistance && this.rests()) return 0;
    if (this.hasPace) return this.pace > 0 ? 500 / this.pace : 0;
    if (this.hasDistance) return this.speedFromTrack();
    return this.power > 0 ? Math.cbrt(this.power / POWER_FACTOR) : 0;
  }

  /** Some monitors keep showing the last pace, so a stroke rate of 0 needs proof that somebody rows. */
  private rests(): boolean {
    if (this.strokeRate !== 0) return false;
    return this.knowsStrokeRate || !(this.power > 0 || this.paceMoved || this.strokesMoved);
  }

  private speedFromTrack(): number {
    const from = this.track[0];
    const to = this.track.at(-1);
    return from && to && to.at > from.at ? ((to.distance - from.distance) * 1000) / (to.at - from.at) : 0;
  }
}
