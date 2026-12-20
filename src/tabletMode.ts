/**
 * Tablet session mode: fullscreen, landscape and a screen wake lock.
 * Must be entered from a user gesture (the tap that starts the session).
 * Every step is best effort: browsers that refuse one still get the others.
 */
export class TabletMode {
  private wakeLock: WakeLockSentinel | undefined;
  private active = false;

  async enter(): Promise<void> {
    this.active = true;
    document.addEventListener('visibilitychange', this.onVisibility);
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    } catch {
      // Fullscreen may be refused (e.g. iframe, desktop settings); the app still works.
    }
    try {
      // Only supported in fullscreen on mobile browsers.
      const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      await orientation.lock?.('landscape');
    } catch {
      // Not supported on desktop.
    }
    await this.requestWakeLock();
  }

  async exit(): Promise<void> {
    this.active = false;
    document.removeEventListener('visibilitychange', this.onVisibility);
    await this.wakeLock?.release().catch(() => undefined);
    this.wakeLock = undefined;
  }

  private async requestWakeLock(): Promise<void> {
    if (!('wakeLock' in navigator)) return;
    try {
      this.wakeLock = await navigator.wakeLock.request('screen');
    } catch {
      // Refused, e.g. battery saver. The screen may then dim.
    }
  }

  /** The browser drops the wake lock when the tab is hidden; take it again on return. */
  private readonly onVisibility = (): void => {
    if (this.active && document.visibilityState === 'visible') void this.requestWakeLock();
  };
}
