import { HullMotion } from './hullMotion';

/** Drive share of the stroke cycle before the first catch has set one from the boat speed. */
export const DRIVE_FRACTION = 0.4;
/** Limits for the drive share of the cycle (design R12). */
export const MIN_DRIVE = 0.18;
export const MAX_DRIVE = 0.5;

/** Distance from the oarlock to the middle of the blade in metres. */
export const BLADE_LEVER = 1.85;
/** How far a blade slips back through the water during a drive, in metres (R12). */
export const BLADE_SLIP = 0.3;

/** While the oars come into time with the rower, they go at most this much faster or slower, as a share (add-sounds, D0a). */
const CATCH_UP = 0.2;
/** How soon a difference is made up for: share of it per stroke. */
const CATCH_UP_SHARE = 0.8;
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

export const CATCH = -1.05;
export const FINISH = 0.65;
/** How far the blade moves towards the stern relative to the boat from catch to finish. */
export const BLADE_CHORD = BLADE_LEVER * (Math.sin(FINISH) - Math.sin(CATCH));

/**
 * Drive share of the stroke cycle (R12): the blade holds in the water while the boat moves past
 * it, so the drive lasts as long as the boat needs to cover the chord minus the slip, at its
 * speed through the water; limited to 18-50 % of the cycle.
 */
export function driveFraction(waterSpeed: number, strokeRate: number): number {
  const cycle = 60 / strokeRate;
  const drive = (BLADE_CHORD - BLADE_SLIP) / Math.max(waterSpeed, 0.01);
  return Math.min(MAX_DRIVE, Math.max(MIN_DRIVE, drive / cycle));
}
const RECOVERY_LIFT = 0.25;
const SLIDE = 0.35;
const REST: OarPose = { sweep: 0, lift: 0.15, slide: 0 };

/**
 * Drives the oar animation from the stroke rate, in time with the rower's own strokes where these are known. The cycle advances at
 * strokeRate strokes per minute; at a stroke rate of 0 it stops and the
 * oars ease into a resting position.
 */
export class StrokeAnimator {
  /** Completed cycles plus the fraction of the current one. */
  private cycles = 0;
  private blend = 0; // 0 = resting, 1 = rowing
  /** Drive share of the current stroke, set at its catch. */
  private drive = DRIVE_FRACTION;
  /** How the hull moves with the strokes. */
  readonly hull = new HullMotion();

  /**
   * Advance by `dt` seconds at `strokeRate` strokes per minute, with the boat moving at
   * `waterSpeed` m/s through the water. Reports whether the blades entered the water (catch,
   * start of the drive) or left it (finish) during this step. `beat`: where the rower is in the stroke at the end
   * of this step, if known; only its fraction counts.
   */
  update(dt: number, strokeRate: number | undefined, waterSpeed = 0, beat?: number): StrokeEvents {
    const rowing = strokeRate !== undefined && strokeRate > 0;
    const before = this.cycles;
    if (rowing) {
      const step = (strokeRate / 60) * dt;
      this.cycles += step;
      if (beat !== undefined) {
        // The shorter way round, at most half a stroke.
        const off = beat - this.cycles - Math.round(beat - this.cycles);
        // Oars at rest start where the rower is; else they catch up little by little, never backwards.
        if (this.blend < 0.05) this.cycles = Math.max(0, this.cycles + off);
        else this.cycles += Math.min(CATCH_UP * step, Math.max(-CATCH_UP * step, off * Math.min(1, CATCH_UP_SHARE * step)));
      }
    }
    // Only strokes the oars really show: not while easing in from or out to rest.
    const visible = rowing && this.blend > 0.5;
    const newStroke = Math.floor(this.cycles) > Math.floor(before);
    const phaseBefore = before - Math.floor(before);
    const phase = this.cycles - Math.floor(this.cycles);
    // A finish still due in the stroke that just ended (only on very long steps).
    let finish = newStroke && phaseBefore < this.drive;
    if (newStroke && rowing) this.drive = driveFraction(waterSpeed, strokeRate);
    finish ||= phase >= this.drive && (newStroke || phaseBefore < this.drive);
    const events: StrokeEvents = { catch: visible && newStroke, finish: visible && rowing && finish };
    const target = rowing ? 1 : 0;
    this.blend += (target - this.blend) * (1 - Math.exp(-dt / SETTLE_TIME));
    if (!rowing && this.blend < 0.01) this.blend = 0;
    this.hull.update(dt, { phase, drive: this.drive, blend: this.blend, seat: this.pose.slide / SLIDE }, strokeRate ?? 0, waterSpeed);
    return events;
  }

  /** Number of completed stroke cycles so far. */
  get completedStrokes(): number {
    return Math.floor(this.cycles);
  }

  get isResting(): boolean {
    return this.blend === 0;
  }

  /** How hard the blades pull through the water, 0 to 1; 0 while they are out of it. */
  get pull(): number {
    const t = (this.cycles % 1) / this.drive;
    return t < 1 && this.blend > 0.5 ? Math.sin(Math.PI * Math.sqrt(t)) : 0;
  }

  get pose(): OarPose {
    const phase = this.cycles % 1;
    let sweep: number;
    let lift: number;
    if (phase < this.drive) {
      // Drive: the blade's offset along the boat moves steadily towards the stern, so the blade
      // holds in the water while the boat moves past it (R12).
      const t = phase / this.drive;
      sweep = Math.asin(Math.sin(CATCH) + (Math.sin(FINISH) - Math.sin(CATCH)) * t);
      lift = 0;
    } else {
      // Recovery: blades lifted and carried back to the catch.
      const t = (phase - this.drive) / (1 - this.drive);
      sweep = FINISH + (CATCH - FINISH) * ease(t);
      lift = RECOVERY_LIFT * Math.sin(Math.PI * t);
    }
    // The legs push first: the seat has arrived when the oars have covered 80 % of their way.
    const way = Math.min(1, (sweep - CATCH) / (FINISH - CATCH) / 0.8);
    const slide = SLIDE * (2 * Math.sin((Math.PI / 2) * Math.max(0, way)) - 1);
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
