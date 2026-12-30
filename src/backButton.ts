/** Marks the history entry that stands for "away from the start screen". */
const AWAY = 'openrowmap-away';

/**
 * The browser's way back (button or gesture on a tablet) leads to the start screen first and leaves the page only
 * from there. Away from the start screen the page has one more history entry, which going back takes off again.
 */
export class BackButton {
  private away = false;
  /** The next step back is our own. */
  private stepping = false;

  constructor(
    private readonly toStart: () => void,
    private readonly win: Pick<Window, 'history' | 'addEventListener'> = window,
    signal?: AbortSignal,
  ) {
    win.addEventListener('popstate', () => {
      if (this.stepping) {
        this.stepping = false;
        return;
      }
      if (!this.away) {
        // Forward to the entry of a ride that is over: it would be a spare step for the next one.
        if (win.history.state === AWAY) this.stepBack();
        return;
      }
      this.away = false;
      this.toStart();
    }, { signal });
    // Reloaded during a ride: the page begins at the start screen again.
    if (win.history.state === AWAY) this.stepBack();
  }

  /** A ride or another page takes the place of the start screen. */
  leaveStart(): void {
    if (this.away) return;
    this.away = true;
    this.win.history.pushState(AWAY, '');
  }

  /** The start screen is shown again. */
  atStart(): void {
    if (!this.away) return;
    this.away = false;
    this.stepBack();
  }

  private stepBack(): void {
    this.stepping = true;
    this.win.history.back();
  }
}
