/** Boat, oars and rower together, kg. */
const MASS = 95;
/** Drag of a single scull in N per (m/s)², from the power it takes: P = 2.8 v³. */
const DRAG = 2.8;
/** The speed changes by at most this share within a stroke. */
const MAX_CHANGE = 0.25;
/** Time constant (s) for a new pace or stroke rate to show. */
const EASE_TIME = 1;

/** Bow up at the catch and down at the finish, radians: about 5 cm at the ends of the hull, a little more than in reality. */
const PITCH = 0.012;
/** How far the pull of the blades lifts the hull, metres. */
const LIFT = 0.025;
/** The hull answers like a weight on a soft spring: natural frequency (rad/s) and damping. */
const SPRING = 7;
const DAMPING = 0.45;
const STEPS = 5;

/** A value that follows its target like a weight on a damped spring. */
class Spring {
  value = 0;
  private speed = 0;

  update(target: number, dt: number): void {
    const h = Math.min(dt, 0.1) / STEPS;
    for (let i = 0; i < STEPS; i++) {
      this.speed += (SPRING * SPRING * (target - this.value) - 2 * DAMPING * SPRING * this.speed) * h;
      this.value += this.speed * h;
    }
  }
}

export interface StrokePhase {
  /** Position in the stroke, 0 (catch) to 1. */
  phase: number;
  /** Share of the stroke in which the blades pull. */
  drive: number;
  /** 0 = oars at rest, 1 = rowing. */
  blend: number;
  /** Seat, -1 (catch, near the stern) to 1 (finish). */
  seat: number;
}

/**
 * How the hull moves within a stroke. The rower reports only the mean speed; in truth the pull of the blades makes
 * the boat faster, and while they are carried back the water slows it down. (Left out: the push that the hull gets from
 * the rower rolling to the stern.)
 */
export class HullMotion {
  /** Change of speed within a stroke times the length of the stroke, metres. */
  private swing = 0;
  private readonly tilt = new Spring();
  private readonly rise = new Spring();
  private stroke: StrokePhase = { phase: 0, drive: 0.4, blend: 0, seat: 0 };

  update(dt: number, stroke: StrokePhase, strokeRate: number, waterSpeed: number): void {
    this.stroke = stroke;
    const { phase, drive, blend, seat } = stroke;
    if (strokeRate > 0) {
      const cycle = 60 / strokeRate;
      // Coasting through the recovery costs this much speed, and the next drive brings it back.
      const lost = ((DRAG * waterSpeed * waterSpeed) / MASS) * (1 - drive) * cycle;
      // Gone in a fast simulation, where a stroke lasts a few frames and the boat would only tremble.
      const shown = Math.max(0, 1 - (4 * dt) / cycle);
      const swing = Math.min(lost, MAX_CHANGE * waterSpeed) * cycle * shown;
      this.swing += (swing - this.swing) * (1 - Math.exp(-dt / EASE_TIME));
    } else if (blend === 0) {
      // After a pause the boat starts from rest, not with the swing of before.
      this.swing = 0;
    }
    const pull = phase < drive ? Math.sin((Math.PI * phase) / drive) ** 2 : 0;
    this.tilt.update(-seat * PITCH, dt);
    this.rise.update(pull * LIFT * blend, dt);
  }

  /**
   * Metres between the boat and the place that a steady speed would give it. Never ahead of that place, so the boat
   * does not pass the distance rowed; it comes to rest exactly there.
   */
  get surge(): number {
    return this.sway - (this.swing / 8) * this.stroke.blend;
  }

  /** The part of `surge` that changes within a stroke: 0 at catch and finish, behind in the drive, ahead after it. */
  get sway(): number {
    const { phase, drive, blend } = this.stroke;
    let way: number;
    if (phase < drive) {
      // The speed rises along a smoothstep from half the change below the mean to half above it.
      const t = phase / drive;
      way = drive * (t ** 3 - t ** 4 / 2 - t / 2);
    } else {
      // It falls evenly back.
      const t = (phase - drive) / (1 - drive);
      way = ((1 - drive) * (t - t * t)) / 2;
    }
    return this.swing * way * blend;
  }

  /** Radians, positive: bow up. */
  get pitch(): number {
    return this.tilt.value;
  }

  /** Metres above the usual place in the water. */
  get heave(): number {
    return this.rise.value;
  }
}
