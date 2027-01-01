import type { Language } from './i18n';
import type { BleRowerSource } from './rower/bleRower';

/**
 * What lasts when another route is chosen (keep-rower-connected). The app runs in a frame that is loaded again for each
 * route; the page around it (`src/frame.ts`) stays and with it the Bluetooth connection, fullscreen and the history.
 */
export interface Host {
  /** The window that stays: for fullscreen, orientation, history and address. */
  readonly win: Window;
  readonly ble: BleRowerSource;
  /** Loads the app again with this query, e.g. `?route=london-thames`. */
  open(query: string): void;
  /** The errors of the Bluetooth connection are written out here. */
  setLanguage?(id: Language): Promise<void>;
  /** Tells the page in the frame how much the edges of the screen cover. */
  passInsets?(): void;
}

declare global {
  interface Window {
    openRowMap?: Host;
  }
}

/** The page around this one offers a host; opened by itself, the app is its own. */
export function findHost(own: () => BleRowerSource, win: Window = window): Host {
  try {
    if (win.parent !== win && win.parent.openRowMap) return win.parent.openRowMap;
  } catch {
    // In a frame of another site.
  }
  return { win, ble: own(), open: (query) => win.location.replace(win.location.pathname + query) };
}

/**
 * Aborted when this page goes. Everything it listens to at the host has to end with it, or the host would keep the old
 * page and its whole 3D world in memory.
 */
export function pageEnd(win: Window = window): AbortSignal {
  const end = new AbortController();
  win.addEventListener('pagehide', (e) => {
    // A page that the browser only puts aside goes on when the user comes back.
    if (!(e as PageTransitionEvent).persisted) end.abort();
  });
  return end.signal;
}
