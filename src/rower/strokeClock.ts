/** Length of a stroke while no rate is known, ms: 24 strokes per minute. */
const USUAL_STROKE = 2500;
/** Share by which the expected moment is drawn to the middle of the time in which the stroke was reported. */
const TO_MIDDLE = 0.2;
/** Share of a deviation that the length of the stroke takes over. */
const LEARN = 0.18;
/** The length of a stroke stays this close to the reported rate, as a share. */
const NEAR_RATE = 0.25;
/** Messages this close together were held back on the way and say nothing about the time between them, ms. */
const BURST = 40;

/** Where the rower is in the stroke. */
export interface StrokeBeat {
  /** Strokes begun, plus the share of the present one that is over; only the fraction has a meaning. */
  cycles: number;
  /** Strokes per minute; 0 when no stroke has come for too long. */
  rate: number;
}

/**
 * Works out when the rower pulls (add-sounds, D0). Machines count the strokes, but tell so only in their next message.
 * So a new count bounds the moment of the stroke: after the message before, up to this one. An expected moment carried
 * on from stroke to stroke is moved into these bounds, which makes it more exact than the messages are frequent.
 *
 * All times are in ms of rowing time; a fast simulation has a faster clock.
 */
export class StrokeClock {
  /** The count reported last, and the messages that carried one: the last, and the usual gap between them. */
  private count: number | undefined;
  private messageAt = 0;
  private gap: number | undefined;
  /** When the last counted stroke came, as far as known; undefined until one was counted. */
  private strokeAt: number | undefined;
  /** What is shown runs later than expected by this much, because a message showed that the next stroke has not come yet. */
  private late = 0;
  private length = USUAL_STROKE;
  private rate = 0;

  /** `shift`: ms from the start of the pull to the moment at which the machine counts and reports it (D0b). */
  constructor(public shift = 0) {}

  /** Takes a message; those without a stroke count only bring the rate. */
  push(message: { strokeCount?: number; strokeRate?: number }, now: number): void {
    const { strokeCount: count, strokeRate } = message;
    if (strokeRate !== undefined) this.rate = strokeRate;
    if (count === undefined) return;
    if (this.count === undefined || count < this.count) {
      // The first message, or the machine began to count anew.
      this.forget();
      this.count = count;
      this.messageAt = now;
      return;
    }
    const since = now - this.messageAt;
    if (count > this.count) this.strokes(count - this.count, now);
    else if (this.strokeAt !== undefined) this.late = Math.max(this.late, now - this.strokeAt - this.length);
    this.count = count;
    if (since <= BURST) return;
    this.messageAt = now;
    // One long silence is no new habit.
    this.gap = this.gap === undefined ? since : this.gap + (Math.min(since, 3 * this.gap) - this.gap) * 0.2;
  }

  private get usualGap(): number {
    return this.gap ?? 1000;
  }

  /** `n` strokes since the message before. */
  private strokes(n: number, now: number): void {
    const from = this.messageAt;
    const middle = (from + now) / 2;
    const told = this.rate > 0 ? 60_000 / this.rate : undefined;
    if (this.strokeAt === undefined || this.restsAt(from)) {
      // The first pull, also after a break: nothing to expect it from.
      this.length = told ?? (this.strokeAt === undefined ? USUAL_STROKE : this.length);
      this.strokeAt = Math.max(middle, now - this.usualGap / 2);
    } else {
      const expected = this.strokeAt + n * this.length;
      let at = Math.min(now, Math.max(from, expected));
      at += (Math.max(middle, now - this.usualGap / 2) - at) * TO_MIDDLE;
      this.length += (LEARN * (at - expected)) / n;
      if (told !== undefined) this.length = Math.min(told * (1 + NEAR_RATE), Math.max(told * (1 - NEAR_RATE), this.length));
      this.strokeAt = at;
    }
    this.late = 0;
  }

  /** No stroke for so long that the rower must have stopped. */
  private restsAt(now: number): boolean {
    return this.strokeAt === undefined || now - this.strokeAt > 1.5 * this.length + this.usualGap;
  }

  /** The stroke at `now`; undefined as long as the machine has not counted one: then only the rate is known. */
  at(now: number): StrokeBeat | undefined {
    if (this.strokeAt === undefined) return undefined;
    const since = now - this.strokeAt;
    // A rate of 0 is told late or early; the stroke under way is still carried to its end.
    const rests = this.restsAt(now) || (this.rate === 0 && since > this.length + this.usualGap / 2);
    return { cycles: (since - this.late + this.shift) / this.length, rate: rests ? 0 : 60_000 / this.length };
  }

  /** The connection was lost: counts and times start anew, the length of the stroke stays. */
  forget(): void {
    this.count = undefined;
    this.strokeAt = undefined;
    this.late = 0;
  }
}
