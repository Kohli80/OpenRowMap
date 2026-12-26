const MIN_INTERVAL = 100;
const MAX_INTERVAL = 2500;
/** Length of a stroke while none is known, ms: 24 strokes per minute. */
const USUAL_STROKE = 2500;
/** Slower strokes than this are not waited for, ms: the boat would fall too far behind. */
const LONGEST_STROKE = 3400;
/** From rest the boat has to answer the oars soon, so the metres are spread over less at first, ms. */
const FIRST_STROKE = 1000;
/**
 * How fast the length of a stroke may change here, as a share of the time that passes. Each change makes the boat fall
 * back or catch up, so this is also about how much of its speed that may take or add.
 */
const FOLLOW = 0.06;
/** The second average is a little longer than a stroke, for when the stroke rate is not known exactly. */
const LONGER = 1.2;
/** The third one hides the steps of whole metres and of the messages, ms. */
const STEPS = 1000;

type Widths = readonly [number, number, number];

/** What is left after three moving averages of these widths of a step from 0 to 1, `t` after it: a soft S curve. */
function softStep(t: number, [a, b, c]: Widths): number {
  if (t <= 0) return 0;
  if (t >= a + b + c) return 1;
  const cube = (from: number) => (t > from ? (t - from) ** 3 : 0);
  return (cube(0) - cube(a) - cube(b) - cube(c) + cube(a + b) + cube(a + c) + cube(b + c)) / (6 * a * b * c);
}

/**
 * Turns distance updates into an even per-frame motion (design D5).
 *
 * A machine reports whole metres in messages of its own rhythm, and many count them only while the rower pulls. Shown
 * as they come, the camera would speed up and slow down with each stroke, and with it everything that is seen from it,
 * most of all a ship that goes about as fast. So the metres of each update are spread over a little more than two
 * strokes, as by a moving average over exactly one stroke, which leaves nothing of the stroke's rhythm. The length of
 * the stroke follows the reported rate only slowly, because no two strokes are the same.
 *
 * The display runs a few seconds behind the rower, but never jumps, never goes backwards and never passes the last
 * reported distance. When readings stop changing, the boat glides on and comes to rest exactly at the last one.
 */
export class DistanceSmoother {
  /** Distance that is shown in full, the metres still being spread, and the last reading. */
  private done = 0;
  private gains: Array<{ metres: number; at: number; widths: Widths }> = [];
  private to = 0;
  private lastPushAt: number | undefined;
  private interval = 1000;
  /** Length of a stroke as used for the spreading, ms of rowing time. */
  private stroke = FIRST_STROKE;

  /**
   * Feed a new distance reading (metres) received at `now` (ms). `strokeRate`: strokes per minute, if known;
   * `pace`: how much faster than real time a simulation runs.
   */
  push(distance: number, now: number, strokeRate = 0, pace = 1): void {
    // Some rowers repeat the distance in every message; only a new one moves the boat.
    if (distance <= this.to) return;
    if (this.lastPushAt !== undefined) {
      const gap = Math.min(MAX_INTERVAL, Math.max(MIN_INTERVAL, now - this.lastPushAt));
      this.interval = this.interval * 0.7 + gap * 0.3;
    }
    if (!this.gains.length) this.stroke = FIRST_STROKE;
    else if (this.lastPushAt !== undefined) {
      const wanted = strokeRate > 0 ? Math.min(LONGEST_STROKE, 60_000 / strokeRate) : USUAL_STROKE;
      const most = FOLLOW * Math.min(MAX_INTERVAL, now - this.lastPushAt) * pace;
      this.stroke += Math.min(most, Math.max(-most, wanted - this.stroke));
    }
    this.lastPushAt = now;
    const stroke = this.stroke / pace;
    // In a fast simulation a stroke is shorter than the time between two messages, which then has to be bridged.
    const widths: Widths = [Math.max(stroke, this.interval), Math.max(LONGER * stroke, this.interval), Math.min(STEPS, this.interval)];
    this.gains.push({ metres: distance - this.to, at: now, widths });
    this.to = distance;
  }

  /** Jump straight to a distance, e.g. when a new session starts. */
  reset(distance: number): void {
    this.done = this.to = distance;
    this.gains = [];
    this.lastPushAt = undefined;
  }

  /** Distance to display at `now` (ms). */
  valueAt(now: number): number {
    let shown = this.done;
    this.gains = this.gains.filter((g) => {
      const share = softStep(now - g.at, g.widths);
      shown += g.metres * share;
      if (share < 1) return true;
      this.done += g.metres;
      return false;
    });
    return this.gains.length ? shown : (this.done = this.to);
  }
}
