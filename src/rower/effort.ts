import type { RowerMetrics } from './types';

/** Without a new pulse for this long the strap has lost contact; some machines then just leave the field out. */
const PULSE_LASTS_MS = 10_000;

/**
 * Power and pulse as far as the machine really measures them: many send the fields but leave them 0,
 * so each counts as there only once it has been above zero.
 */
export class Effort {
  private watts: number | undefined;
  private pulse: number | undefined;
  private pulseAt = -Infinity;

  update({ power, heartRate }: Readonly<RowerMetrics>, now: number): void {
    if (power !== undefined && (power > 0 || this.watts !== undefined)) this.watts = Math.max(0, power);
    if (heartRate !== undefined && (heartRate > 0 || this.pulse !== undefined)) {
      this.pulse = heartRate;
      this.pulseAt = now;
    }
  }

  /** Watts, 0 at rest; undefined if the machine does not send them. */
  get power(): number | undefined {
    return this.watts;
  }

  /** Beats per minute, 0 when the pulse has been lost; undefined if there never was one. */
  heartRate(now: number): number | undefined {
    return this.pulse !== undefined && now - this.pulseAt > PULSE_LASTS_MS ? 0 : this.pulse;
  }

  reset(): void {
    this.watts = this.pulse = undefined;
  }
}
