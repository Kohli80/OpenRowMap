/** Share of a stroke cycle spent in the drive (blades in the water). */
export const DRIVE_FRACTION = 0.4;

/** Time constant (s) for oars to settle into the resting position after strokes stop. */
const SETTLE_TIME = 0.6;

export interface OarPose {
  /** Sweep angle in radians: negative = catch (blades towards the bow), positive = finish (blades towards the stern). */
  sweep: number;
  /** Blade height above the water in metres (0 = in the water). */
  lift: number;
  /** Seat slide from the centre in metres (negative = towards the stern, at the catch). */
  slide: number;
}

export interface StrokeEvents {
  /** Blades entered the water. */
  catch: boolean;
  /** Blades left the water. */
  finish: boolean;
}

const CATCH = -0.85;
const FINISH = 0.55;
const RECOVERY_LIFT = 0.25;
const SLIDE = 0.35;
const REST: OarPose = { sweep: 0, lift: 0.15, slide: 0 };

/**
 * Drives the oar animation from the stroke rate. The cycle advances at
 * strokeRate strokes per minute; at a stroke rate of 0 it stops and the
 * oars ease into a resting position.
 */
export class StrokeAnimator {
  /** Completed cycles plus the fraction of the current one. */
  private cycles = 0;
  private blend = 0; // 0 = resting, 1 = rowing

  /**
   * Advance by `dt` seconds at `strokeRate` strokes per minute. Reports whether the blades
   * entered the water (catch, start of the drive) or left it (finish) during this step.
   */
  update(dt: number, strokeRate: number | undefined): StrokeEvents {
    const rowing = strokeRate !== undefined && strokeRate > 0;
    const before = this.cycles;
    if (rowing) this.cycles += (strokeRate / 60) * dt;
    // Only strokes the oars really show: not while easing in from or out to rest.
    const visible = rowing && this.blend > 0.5;
    const events: StrokeEvents = {
      catch: visible && Math.floor(this.cycles) > Math.floor(before),
      finish: visible && Math.floor(this.cycles - DRIVE_FRACTION) > Math.floor(before - DRIVE_FRACTION),
    };
    const target = rowing ? 1 : 0;
    this.blend += (target - this.blend) * (1 - Math.exp(-dt / SETTLE_TIME));
    if (!rowing && this.blend < 0.01) this.blend = 0;
    return events;
  }

  /** Number of completed stroke cycles so far. */
  get completedStrokes(): number {
    return Math.floor(this.cycles);
  }

  get isResting(): boolean {
    return this.blend === 0;
  }

  get pose(): OarPose {
    const phase = this.cycles % 1;
    let sweep: number;
    let lift: number;
    if (phase < DRIVE_FRACTION) {
      // Drive: blades in the water, pulled from catch to finish.
      const t = phase / DRIVE_FRACTION;
      sweep = CATCH + (FINISH - CATCH) * ease(t);
      lift = 0;
    } else {
      // Recovery: blades lifted and carried back to the catch.
      const t = (phase - DRIVE_FRACTION) / (1 - DRIVE_FRACTION);
      sweep = FINISH + (CATCH - FINISH) * ease(t);
      lift = RECOVERY_LIFT * Math.sin(Math.PI * t);
    }
    const slide = SLIDE * ((sweep - (CATCH + FINISH) / 2) / ((FINISH - CATCH) / 2));
    const b = this.blend;
    return {
      sweep: REST.sweep + (sweep - REST.sweep) * b,
      lift: REST.lift + (lift - REST.lift) * b,
      slide: REST.slide + (slide - REST.slide) * b,
    };
  }
}

function ease(t: number): number {
  return t * t * (3 - 2 * t);
}
