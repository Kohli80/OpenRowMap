import { QUALITY_LEVELS, type QualityLevel } from './quality';

/** Below this frame rate, averaged over WINDOW_MS, the level drops one step (design R9). */
export const MIN_FPS = 30;
export const WINDOW_MS = 5000;
/** Frames right after a level change are not judged: shaders compile and textures upload then. */
const SETTLE_MS = 3000;

/** Starting level when none is forced: medium on touch devices (the tablet), high otherwise. */
export function defaultQuality(): QualityLevel {
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  return touch ? 'medium' : 'high';
}

/**
 * Lowers the quality level when the frame rate stays below MIN_FPS for WINDOW_MS.
 * Never raises it during a session, so the picture does not flicker between levels.
 * A forced level (`?quality=`) is never changed.
 */
export class QualityController {
  private windowStart: number | undefined;
  private frames = 0;
  private settleUntil: number;

  constructor(
    private current: QualityLevel,
    private readonly forced: boolean,
    now: number,
    private readonly onChange: (level: QualityLevel) => void = () => undefined,
  ) {
    this.settleUntil = now + SETTLE_MS;
  }

  get level(): QualityLevel {
    return this.current;
  }

  /** Call once per rendered frame. */
  frame(now: number): void {
    if (this.forced || now < this.settleUntil) return;
    if (this.windowStart === undefined) {
      this.windowStart = now;
      this.frames = 0;
      return;
    }
    this.frames++;
    const elapsed = now - this.windowStart;
    if (elapsed < WINDOW_MS) return;
    const fps = (this.frames * 1000) / elapsed;
    this.windowStart = now;
    this.frames = 0;
    if (fps >= MIN_FPS) return;
    const i = QUALITY_LEVELS.indexOf(this.current);
    if (i <= 0) return;
    this.current = QUALITY_LEVELS[i - 1];
    this.settleUntil = now + SETTLE_MS;
    this.windowStart = undefined;
    this.onChange(this.current);
  }

  /** Restart measuring, e.g. after the page was hidden and the frame loop paused. */
  reset(now: number): void {
    this.windowStart = undefined;
    this.settleUntil = now + SETTLE_MS;
  }
}
