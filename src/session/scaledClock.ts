/**
 * A clock that runs `scale` times faster than the real clock and stays continuous
 * when the scale changes (design K2 of add-keyboard-controls).
 */
export class ScaledClock {
  private realBase: number;
  private scaledBase: number;
  private _scale: number;

  constructor(scale: number, realNow: number) {
    this._scale = scale;
    this.realBase = realNow;
    this.scaledBase = realNow * scale;
  }

  get scale(): number {
    return this._scale;
  }

  /** Scaled time in the unit of `realNow`. */
  now(realNow: number): number {
    return this.scaledBase + (realNow - this.realBase) * this._scale;
  }

  /** Changes the scale from `realNow` on, keeping the current scaled time. */
  setScale(scale: number, realNow: number): void {
    this.scaledBase = this.now(realNow);
    this.realBase = realNow;
    this._scale = scale;
  }
}