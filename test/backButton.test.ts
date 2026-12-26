import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BackButton } from '../src/backButton';

/** A browser history of one tab; steps back arrive later, as in a browser. */
class Tab {
  entries: unknown[] = ['other site', null];
  at = 1;
  private listener = () => {};
  readonly win: Pick<Window, 'history' | 'addEventListener'>;

  constructor(state: unknown[] = ['other site', null]) {
    this.entries = state;
    this.at = state.length - 1;
    const tab = this;
    this.win = {
      history: {
        get state() {
          return tab.entries[tab.at];
        },
        pushState(state: unknown) {
          tab.entries = [...tab.entries.slice(0, tab.at + 1), state];
          tab.at++;
        },
        back: () => setTimeout(() => tab.go(-1)),
      } as unknown as History,
      addEventListener: ((_: string, f: () => void) => (this.listener = f)) as unknown as Window['addEventListener'],
    };
  }

  go(by: number): void {
    this.at += by;
    if (this.at > 0) this.listener();
  }

  get left(): boolean {
    return this.at === 0;
  }
}

describe('back button of the browser', () => {
  beforeEach(() => void vi.useFakeTimers());

  it('leads from a ride to the start screen, and only from there away from the page', () => {
    const tab = new Tab();
    const toStart = vi.fn(() => back.atStart());
    const back = new BackButton(toStart, tab.win);
    back.leaveStart();
    tab.go(-1);
    vi.runAllTimers();
    expect(toStart).toHaveBeenCalledOnce();
    expect(tab.left).toBe(false);
    tab.go(-1);
    expect(tab.left).toBe(true);
  });

  it('leaves no spare step when the start screen came by another way, ride after ride', () => {
    const tab = new Tab();
    const toStart = vi.fn();
    const back = new BackButton(toStart, tab.win);
    for (let i = 0; i < 3; i++) {
      back.leaveStart();
      back.leaveStart(); // e.g. the rower connects again
      back.atStart();
      back.atStart();
      vi.runAllTimers();
    }
    expect(toStart).not.toHaveBeenCalled();
    expect(tab.at).toBe(1);
    // It still works for the next ride.
    back.leaveStart();
    tab.go(-1);
    expect(toStart).toHaveBeenCalledOnce();
  });

  it('starts no ride and ends none when the user goes forward again', () => {
    const tab = new Tab();
    const toStart = vi.fn(() => back.atStart());
    const back = new BackButton(toStart, tab.win);
    back.leaveStart();
    tab.go(-1);
    tab.go(1);
    vi.runAllTimers();
    expect(toStart).toHaveBeenCalledOnce();
    // Off the spare entry again: the next ride needs one step back, and the start screen one more.
    expect(tab.at).toBe(1);
    back.leaveStart();
    tab.go(-1);
    expect(toStart).toHaveBeenCalledTimes(2);
    tab.go(-1);
    expect(tab.left).toBe(true);
  });

  it('takes the spare step off after a reload during a ride', () => {
    const tab = new Tab();
    new BackButton(vi.fn(), tab.win).leaveStart();
    const reloaded = new Tab(tab.entries);
    const toStart = vi.fn();
    new BackButton(toStart, reloaded.win);
    vi.runAllTimers();
    expect(toStart).not.toHaveBeenCalled();
    expect(reloaded.at).toBe(1);
  });
});
