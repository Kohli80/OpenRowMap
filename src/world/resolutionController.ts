/** Render resolution steps relative to the quality level's pixel ratio. */
export const RESOLUTION_STEPS: readonly number[] = [0.7, 0.8, 0.9, 1];
/** Below this frame rate the resolution goes down one step. */
export const TARGET_FPS = 40;
const WINDOW_MS = 1000;
/** Frames right after a reset are not judged: shaders compile and textures upload then. */
const SETTLE_MS = 3000;
/** First wait at a good frame rate before trying a higher step; doubles whenever the try fails, and starts anew once one has held. */
export const RAISE_AFTER_MS = 3000;
const RAISE_AFTER_MAX_MS = 96_000;
/** Going all the way down must bring at least this much, otherwise pixels are not what costs the time. */
const MIN_GAIN = 1.1;
const TOP = RESOLUTION_STEPS.length - 1;

/**
 * Keeps the frame rate up by drawing fewer pixels, before QualityController takes scenery away.
 * Unlike the quality level, the resolution also goes up again.
 */
export class ResolutionController {
  private step = TOP;
  private settleUntil: number;
  private windowStart: number | undefined;
  private frames = 0;
  /** Highest frame rate seen, close to the display's refresh rate. */
  private best = 0;
  /** Frame rate at full resolution, before the first step down. */
  private fullFps: number | undefined;
  private goodSince: number | undefined;
  private raiseAfter = RAISE_AFTER_MS;
  /** The last change was a step up that has not proven itself yet. */
  private trying = false;
  private triedAt = 0;
  private useless = false;

  constructor(
    now: number,
    private readonly onChange: (scale: number) => void = () => undefined,
  ) {
    this.settleUntil = now + SETTLE_MS;
  }

  get scale(): number {
    return RESOLUTION_STEPS[this.step];
  }

  /** True when the resolution can do no more, so the quality level has to give. */
  get exhausted(): boolean {
    return this.useless || this.step === 0;
  }

  /** Call once per frame, before drawing: changing the resolution clears the canvas. */
  frame(now: number): void {
    if (now < this.settleUntil) return;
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
    this.judge(fps, now);
  }

  /** Start measuring again, e.g. after the page was hidden or the quality level changed; keeps the resolution. */
  reset(now: number): void {
    this.settleUntil = now + SETTLE_MS;
    this.windowStart = undefined;
    this.goodSince = undefined;
    this.fullFps = undefined;
    this.useless = false;
  }

  private judge(fps: number, now: number): void {
    this.best = Math.max(this.best, fps);
    if (this.useless) return;
    if (fps < TARGET_FPS) {
      this.goodSince = undefined;
      if (this.trying) {
        this.trying = false;
        this.raiseAfter = Math.min(this.raiseAfter * 2, RAISE_AFTER_MAX_MS);
      }
      if (this.step === TOP) this.fullFps = fps;
      if (this.step > 0) this.set(this.step - 1);
      else if (this.fullFps !== undefined && fps < this.fullFps * MIN_GAIN) {
        // Limited by the processor or the display: a blurred picture would gain nothing.
        this.useless = true;
        this.set(TOP);
      }
      return;
    }
    if (this.trying && now - this.triedAt >= RAISE_AFTER_MS) {
      this.trying = false;
      this.raiseAfter = RAISE_AFTER_MS;
    }
    // Room to spare: enough frames even if each took longer by all the pixels of the next step, or close to the best
    // seen, because the display's refresh rate hides how much room there is.
    const more = this.step === TOP ? 1 : (RESOLUTION_STEPS[this.step + 1] / this.scale) ** 2;
    if (this.step === TOP || (fps < TARGET_FPS * more && fps < this.best * 0.92)) {
      this.goodSince = undefined;
      return;
    }
    this.goodSince ??= now;
    if (now - this.goodSince < this.raiseAfter) return;
    this.goodSince = undefined;
    this.trying = true;
    this.triedAt = now;
    this.set(this.step + 1);
  }

  private set(step: number): void {
    this.step = step;
    this.onChange(this.scale);
  }
}
