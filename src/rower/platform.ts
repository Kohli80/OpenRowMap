import { t } from '../i18n';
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
  return browser && system ? `${browser} ${t('auf', 'on')} ${system}` : (browser ?? system);
}

/** What stands in the way and what to do about it here. */
export function bluetoothAdvice(reason: Exclude<BluetoothSupport, { ok: true }>['reason'], p: Platform): { problem: string; remedy: string } {
  const here = platformName(p);
  if (reason === 'insecure-context') return { problem: t('Diese Seite ist nicht über eine sichere Verbindung geöffnet.', 'This page was not opened over a secure connection.'), remedy: t('Öffne die App mit https:// am Anfang der Adresse.', 'Open the app with https:// at the beginning of the address.') };
  if (reason === 'no-adapter') {
    return {
      problem: t('Der Browser passt, aber auf diesem Gerät ist kein Bluetooth verfügbar.', 'The browser is fine, but there is no Bluetooth on this device.'),
      remedy: t('Schalte Bluetooth ein und prüfe noch einmal. Hat das Gerät kein Bluetooth, hilft bei einem Computer ein Bluetooth-Stecker für USB.', 'Switch on Bluetooth and check again. If a computer has no Bluetooth, a USB Bluetooth adapter helps.'),
    };
  }
  const problem = here ? t(`${here} kann keine Verbindung zu Bluetooth-Geräten aufbauen.`, `${here} cannot connect to Bluetooth devices.`) : t('Dieser Browser kann keine Verbindung zu Bluetooth-Geräten aufbauen.', 'This browser cannot connect to Bluetooth devices.');
  if (p.system === 'iOS' || p.system === 'iPadOS') {
    const device = p.system === 'iOS' ? 'iPhone' : 'iPad';
    if (p.browser === 'Bluefy') return { problem, remedy: t('Aktualisiere Bluefy im App Store und öffne die Adresse noch einmal.', 'Update Bluefy in the App Store and open the address again.') };
    return { problem, remedy: t(
      `Installiere auf dem ${device} den Browser „Bluefy“ aus dem App Store und öffne diese Adresse dort. Safari, Chrome und Edge können es auf dem ${device} nicht.`,
      `Install the browser “Bluefy” from the App Store on the ${device} and open this address there. Safari, Chrome and Edge cannot do it on the ${device}.`,
    ) };
  }
  if (p.inApp) return { problem: t('Die Seite ist innerhalb einer anderen App geöffnet. Dort gibt es kein Bluetooth.', 'The page is open inside another app. There is no Bluetooth there.'), remedy: t('Öffne die Adresse direkt in Chrome.', 'Open the address directly in Chrome.') };
  if (p.browser === 'Brave') return { problem, remedy: t('Brave sperrt Web Bluetooth. Öffne die Adresse in Chrome oder Edge.', 'Brave blocks Web Bluetooth. Open the address in Chrome or Edge.') };
  if (p.system === 'Linux') return { problem, remedy: t('Unter Linux ist Web Bluetooth in Chrome nur ein Versuch: Schalte unter chrome://flags „Experimental Web Platform features“ ein.', 'On Linux, Web Bluetooth in Chrome is only experimental: switch on “Experimental Web Platform features” at chrome://flags.') };
  if (p.browser === 'Firefox' || p.browser === 'Safari' || !p.browser) return { problem, remedy: t('Öffne die Adresse in Chrome oder Edge.', 'Open the address in Chrome or Edge.') };
  return { problem, remedy: t(
      `Aktualisiere ${p.browser}. Hilft das nicht, ist Web Bluetooth in den Einstellungen oder von der Verwaltung des Geräts gesperrt.`,
      `Update ${p.browser}. If that does not help, Web Bluetooth is blocked in the settings or by whoever manages the device.`,
    ) };
}

/** Where it works, for the list in the window. */
export const requirements = (): ReadonlyArray<{ system: string; needs: string }> => [
  { system: 'Android', needs: t('ab Version 6 mit Chrome, Edge, Opera oder Samsung Internet', 'version 6 or later with Chrome, Edge, Opera or Samsung Internet') },
  { system: 'Windows', needs: t('ab Windows 10 mit Chrome, Edge oder Opera', 'Windows 10 or later with Chrome, Edge or Opera') },
  { system: 'macOS', needs: t('mit Chrome, Edge oder Opera', 'with Chrome, Edge or Opera') },
  { system: 'ChromeOS', needs: t('mit Chrome', 'with Chrome') },
  { system: t('iPhone und iPad', 'iPhone and iPad'), needs: t('mit dem Browser Bluefy aus dem App Store (mit einem Rudergerät noch nicht erprobt)', 'with the browser Bluefy from the App Store (not yet tried with a rowing machine)') },
];
