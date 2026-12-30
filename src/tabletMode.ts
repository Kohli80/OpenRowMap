/**
 * Fullscreen, landscape and a screen that stays on.
 * A ride enters all of it from the tap that starts it; a double tap switches fullscreen alone. The screen stays on
 * during a ride and as long as the app fills the screen.
 * Every step is best effort: browsers that refuse one still get the others.
 */
export class TabletMode {
  private wakeLock: WakeLockSentinel | undefined;
  private asking = false;
  private riding = false;

  /** `win`: the window that fills the screen; the page around the app, when it runs in a frame. */
  constructor(
    private readonly win: Window = window,
    signal?: AbortSignal,
  ) {
    win.document.addEventListener('fullscreenchange', this.keepAwake, { signal });
    // The browser drops the wake lock when the page is hidden; take it again on return.
    document.addEventListener('visibilitychange', this.keepAwake);
    // Another route was chosen in fullscreen: the lock went with the page before.
    this.keepAwake();
  }

  async enter(): Promise<void> {
    this.riding = true;
    if (!this.full) await this.fill();
    try {
      // Only supported in fullscreen on mobile browsers.
      const orientation = this.win.screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      await orientation.lock?.('landscape');
    } catch {
      // Not supported on desktop.
    }
    this.keepAwake();
  }

  /** The ride is over; fullscreen stays, and with it the screen that does not turn off. */
  exit(): void {
    this.riding = false;
    this.keepAwake();
  }

  /** Must be called from a tap or click. */
  async toggleFullscreen(): Promise<void> {
    if (this.full) await this.win.document.exitFullscreen().catch(() => undefined);
    else await this.fill();
  }

  /** Whether the app fills the screen. */
  get full(): boolean {
    return !!this.win.document.fullscreenElement;
  }

  private async fill(): Promise<void> {
    try {
      await this.win.document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    } catch {
      // Fullscreen may be refused (e.g. iframe, iPhone); the app still works.
    }
  }

  private get wanted(): boolean {
    return (this.riding || this.full) && document.visibilityState === 'visible';
  }

  /** Brings the wake lock in line with what is wanted now. */
  private readonly keepAwake = (): void => {
    if (!this.wanted) {
      void this.wakeLock?.release().catch(() => undefined);
      this.wakeLock = undefined;
      return;
    }
    if (this.asking || (this.wakeLock && !this.wakeLock.released) || !('wakeLock' in navigator)) return;
    this.asking = true;
    navigator.wakeLock
      .request('screen')
      .then(
        (lock) => {
          this.wakeLock = lock;
        },
        () => {
          // Refused, e.g. battery saver. The screen may then dim.
        },
      )
      .then(() => {
        this.asking = false;
        // No longer wanted by the time it came.
        if (!this.wanted) this.keepAwake();
      });
  };
}
