import type { BluetoothSupport } from './bleRower';

// What the visitor uses, as far as the browser tells, and what is missing there for a rowing machine over Web Bluetooth.
// Whether it works is decided by `checkBluetoothSupport`; the names here only choose the words.

export type System = 'Android' | 'Windows' | 'macOS' | 'ChromeOS' | 'Linux' | 'iPadOS' | 'iOS';
export type Browser = 'Chrome' | 'Edge' | 'Opera' | 'Samsung Internet' | 'Firefox' | 'Safari' | 'Brave' | 'Bluefy';

export interface Platform {
  system?: System;
  browser?: Browser;
  /** The page is shown inside another app, which has no Web Bluetooth. */
  inApp: boolean;
}

export function platformOf(nav: { userAgent: string; maxTouchPoints?: number; brave?: unknown }): Platform {
  const ua = nav.userAgent;
  const system: System | undefined =
    /iPhone|iPod/.test(ua) ? 'iOS'
    // An iPad says it is a Mac, but no Mac has a touch screen.
    : /iPad/.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1) ? 'iPadOS'
    : /Android/.test(ua) ? 'Android'
    : /CrOS/.test(ua) ? 'ChromeOS'
    : /Windows/.test(ua) ? 'Windows'
    : /Macintosh/.test(ua) ? 'macOS'
    : /Linux/.test(ua) ? 'Linux'
    : undefined;
  const browser: Browser | undefined =
    nav.brave ? 'Brave'
    : /Bluefy\//.test(ua) ? 'Bluefy'
    : /EdgA?\/|EdgiOS\//.test(ua) ? 'Edge'
    : /OPR\/|OPT\//.test(ua) ? 'Opera'
    : /SamsungBrowser\//.test(ua) ? 'Samsung Internet'
    : /Firefox\/|FxiOS\//.test(ua) ? 'Firefox'
    : /Chrome\/|CriOS\//.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari'
    : undefined;
  return { system, browser, inApp: /; wv\)|FBAN|FBAV|Instagram/.test(ua) };
}

/** `Firefox auf Windows`; undefined when neither is known. */
export function platformName({ system, browser }: Platform): string | undefined {
  return browser && system ? `${browser} auf ${system}` : (browser ?? system);
}

/** What stands in the way and what to do about it here. */
export function bluetoothAdvice(reason: Exclude<BluetoothSupport, { ok: true }>['reason'], p: Platform): { problem: string; remedy: string } {
  const here = platformName(p);
  if (reason === 'insecure-context') return { problem: 'Diese Seite ist nicht über eine sichere Verbindung geöffnet.', remedy: 'Öffne die App mit https:// am Anfang der Adresse.' };
  if (reason === 'no-adapter') {
    return {
      problem: 'Der Browser passt, aber auf diesem Gerät ist kein Bluetooth verfügbar.',
      remedy: 'Schalte Bluetooth ein und prüfe noch einmal. Hat das Gerät kein Bluetooth, hilft bei einem Computer ein Bluetooth-Stecker für USB.',
    };
  }
  const problem = here ? `${here} kann keine Verbindung zu Bluetooth-Geräten aufbauen.` : 'Dieser Browser kann keine Verbindung zu Bluetooth-Geräten aufbauen.';
  if (p.system === 'iOS' || p.system === 'iPadOS') {
    const device = p.system === 'iOS' ? 'iPhone' : 'iPad';
    if (p.browser === 'Bluefy') return { problem, remedy: 'Aktualisiere Bluefy im App Store und öffne die Adresse noch einmal.' };
    return { problem, remedy: `Installiere auf dem ${device} den Browser „Bluefy“ aus dem App Store und öffne diese Adresse dort. Safari, Chrome und Edge können es auf dem ${device} nicht.` };
  }
  if (p.inApp) return { problem: 'Die Seite ist innerhalb einer anderen App geöffnet. Dort gibt es kein Bluetooth.', remedy: 'Öffne die Adresse direkt in Chrome.' };
  if (p.browser === 'Brave') return { problem, remedy: 'Brave sperrt Web Bluetooth. Öffne die Adresse in Chrome oder Edge.' };
  if (p.system === 'Linux') return { problem, remedy: 'Unter Linux ist Web Bluetooth in Chrome nur ein Versuch: Schalte unter chrome://flags „Experimental Web Platform features“ ein.' };
  if (p.browser === 'Firefox' || p.browser === 'Safari' || !p.browser) return { problem, remedy: 'Öffne die Adresse in Chrome oder Edge.' };
  return { problem, remedy: `Aktualisiere ${p.browser}. Hilft das nicht, ist Web Bluetooth in den Einstellungen oder von der Verwaltung des Geräts gesperrt.` };
}

/** Where it works, for the list in the window. */
export const REQUIREMENTS: ReadonlyArray<{ system: string; needs: string }> = [
  { system: 'Android', needs: 'ab Version 6 mit Chrome, Edge, Opera oder Samsung Internet' },
  { system: 'Windows', needs: 'ab Windows 10 mit Chrome, Edge oder Opera' },
  { system: 'macOS', needs: 'mit Chrome, Edge oder Opera' },
  { system: 'ChromeOS', needs: 'mit Chrome' },
  { system: 'iPhone und iPad', needs: 'mit dem Browser Bluefy aus dem App Store (mit einem Rudergerät noch nicht erprobt)' },
];
